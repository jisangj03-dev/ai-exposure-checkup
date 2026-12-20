// 진단서 한 장을 만든다. 숫자는 GenRank.com이 준 원래 값만 쓰고, 다시 가중하거나 새 지수를 만들지 않는다.
// 호출: overview 1 + matrix·detail·questions·citations 4 + 놓친 질문 답변 최대 3(질문당 1) = 최대 8.

const TYPE_KO = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '업체 목록', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

// 가장 좁은(level 큰) 순위 업종을 고른다. 같으면 질문이 많은 쪽.
export function pickCategory(cats) {
  return [...cats].sort((a, b) => b.level - a.level || (b.questions ?? 0) - (a.questions ?? 0))[0];
}

// 매트릭스에서 표면(AI)마다 우리 칸과 그 표면에서 가장 많이 나온 경쟁자를 뽑는다.
export function surfaceCells(matrix, entityId) {
  const rows = matrix.rows || [];
  const me = rows.find((r) => r.id === entityId) || rows.find((r) => r.pinned);
  return (matrix.surfaces || []).map((s, i) => {
    const cell = me?.cells?.[i];
    const others = rows.filter((r) => r !== me);
    let rival = null;
    for (const r of others) {
      const c = r.cells?.[i];
      if (c && c.mentions > 0 && (!rival || c.mentions > rival.mentions)) rival = { name: r.name, id: r.id, mentions: c.mentions };
    }
    const measured = cell && cell.trials > 0;
    return {
      modelId: s.model_id,
      name: s.name,
      scored: s.role === 'scored',
      weight: s.weight,
      measured,
      trials: measured ? cell.trials : null,
      mentions: measured ? cell.mentions : null,
      rival,
    };
  });
}

// 이 업종 질문 가운데 GenRank 질문 순위(rank.score)가 높은데 최근 4주 이 업체가 한 번도 안 나온 질문 후보.
export function missedCandidates(catQuestions, entityQuestions, n = 3) {
  const seen = new Map((entityQuestions || []).map((q) => [q.slug, q]));
  return (catQuestions || [])
    .filter((q) => q.status !== 'retired')
    .filter((q) => !(seen.get(q.slug)?.inclusion_rate_4w > 0))
    .sort((a, b) => (b.rank?.score ?? 0) - (a.rank?.score ?? 0))
    .slice(0, n);
}

// 원래 답변 글에서 이름 주변을 짧게 자른다(앞뒤 40자).
export function quoteAround(text, name) {
  if (!text) return null;
  const i = name ? text.indexOf(name) : -1;
  const at = i < 0 ? 0 : Math.max(0, i - 40);
  const s = text.slice(at, at + 110).replace(/\s+/g, ' ').trim();
  return (at > 0 ? '…' : '') + s + (at + 110 < text.length ? '…' : '');
}

// 한 질문의 이번 주 원래 답변들에서 우리 이름이 나왔는지, 누가 나왔는지 센다.
export function readAnswers(result, entityId, models) {
  const nameOf = new Map((models || []).map((m) => [m.model_id, m.name]));
  const answers = (result.responses || []).filter((r) => r.status === 'ok');
  const rivals = new Map();
  let named = 0;
  const perModel = answers.map((r) => {
    const ents = [...(r.entities || [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    const mine = ents.some((e) => e.id === entityId);
    if (mine) named++;
    for (const e of ents) if (e.id !== entityId) rivals.set(e.name, (rivals.get(e.name) || 0) + 1);
    const top = ents.filter((e) => e.id !== entityId)[0];
    return {
      model: nameOf.get(r.model_id) || r.model_id,
      mine,
      names: ents.slice(0, 3).map((e) => e.name),
      quote: top ? quoteAround(r.response_text, top.name) : null,
    };
  });
  return {
    weekStart: result.week_start,
    answers: answers.length,
    named,
    rivals: [...rivals].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count })),
    perModel,
  };
}

// 업종 답변이 많이 인용한 출처 중, 이 업체가 나온 답변에서는 인용되지 않은 곳.
export function sourceGaps(citations, mySources, n = 5) {
  const mine = new Set((mySources || []).map((s) => s.domain));
  return (citations.domains || [])
    .filter((d) => !mine.has(d.domain))
    .slice(0, n)
    .map((d) => ({
      domain: d.domain,
      type: TYPE_KO[d.type] || d.type,
      responses: d.responses,
      questions: d.questions,
      page: d.urls?.[0] ? { url: d.urls[0].url, title: d.urls[0].title } : null,
    }));
}

// 이번 주 할 일 3가지. 이 앱의 해석이며 화면에도 그렇게 적는다.
export function actions({ missed, gaps, surfaces }) {
  const out = [];
  const m = missed.find((q) => q.answers && q.answers.answers > 0 && q.answers.named === 0);
  if (m) {
    const who = m.answers.rivals.map((r) => r.name).join(', ');
    out.push({
      kind: 'question',
      title: `“${m.text}”에 답하는 글을 만드세요`,
      why: `이번 주 이 질문에 AI 답 ${m.answers.answers}개가 나왔고 당신 이름은 0번이었습니다.${who ? ` 대신 나온 곳: ${who}.` : ''}`,
    });
  }
  const g = gaps[0];
  if (g) {
    out.push({
      kind: 'source',
      title: `${g.domain}에 당신 정보가 실리게 하세요`,
      why: `이 업종 AI 답 ${g.responses}개가 이 ${g.type} 사이트를 인용했는데, 당신 이름이 나온 답에서는 인용되지 않았습니다.`,
    });
  }
  const weak = surfaces
    .filter((s) => s.measured && s.scored && s.rival && s.mentions < s.rival.mentions)
    // 한 번도 안 나온 표면 먼저, 그다음 경쟁자와 차이가 큰 표면
    .sort((a, b) => (b.mentions === 0) - (a.mentions === 0) || (b.rival.mentions - b.mentions) - (a.rival.mentions - a.mentions))[0];
  if (weak) {
    out.push({
      kind: 'surface',
      title: `${weak.name}에서 밀리고 있습니다`,
      why: `최근 4주 ${weak.name} 답 ${weak.trials}개 중 당신 이름은 ${weak.mentions}번, ${weak.rival.name} 이름은 ${weak.rival.mentions}번 나왔습니다.`,
      tip: surfaceTip(weak.name),
    });
  }
  return out;
}

function surfaceTip(name) {
  if (/네이버/.test(name)) return '네이버 AI는 네이버 안의 글을 많이 봅니다. 플레이스 정보와 블로그 후기부터 채우세요.';
  if (/구글|Google/i.test(name)) return '구글 AI 개요는 구글 검색 결과를 요약합니다. 자기 사이트에 이 질문의 답을 적어 두세요.';
  return '대화형 AI는 웹에서 자주 인용되는 출처를 따라갑니다. 위 출처 목록에 이름을 올리는 것이 먼저입니다.';
}

export async function buildReport(gr, id) {
  const ov = await gr(`/entities/${encodeURIComponent(id)}/overview`);
  const e = ov.entity;
  const base = {
    entity: { id: e.id, slug: e.slug, name: e.name, website: e.website || null },
    partial: ov.partial || [],
    measuredWeek: (ov.runs || [])
      .filter((r) => r.status === 'completed' && r.scope !== 'regional')
      .map((r) => r.week_start)
      .sort()
      .at(-1) || null,
  };
  const cats = ov.categories || [];
  if (!cats.length) return { ...base, unmeasured: true };

  const cat = pickCategory(cats);
  const [matrix, detail, cq, cit] = await Promise.all([
    gr(`/categories/${cat.key}/matrix`, { pin: e.id, limit: 10 }),
    gr(`/entities/${encodeURIComponent(e.id)}`),
    gr(`/categories/${cat.key}/questions`, { limit: 200 }),
    gr(`/categories/${cat.key}/citations`, { limit: 20, urls: 1 }),
  ]);

  const surfaces = surfaceCells(matrix, e.id);
  const cand = missedCandidates(cq.questions, detail.questions);
  let missed = cand.map((q) => ({
    slug: q.slug,
    text: q.text,
    intent: q.intent,
    signals: q.signals ? { naverPc: q.signals.naver_pc, naverMobile: q.signals.naver_mobile, google: q.signals.google } : null,
    answers: null,
  }));
  if (cand.length) {
    const bulk = await gr('/questions/results', { slugs: cand.map((q) => q.slug).join(',') });
    for (const r of bulk.results || []) {
      const q = missed.find((x) => x.slug === r.question?.slug);
      if (q) q.answers = readAnswers(r, e.id, r.models);
    }
  }

  const trend = (ov.trend || []).find((t) => t.category?.key === cat.key)?.points || [];
  const pts = [...trend].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const last = pts.at(-1), prev = pts.at(-2);
  const gaps = sourceGaps(cit, ov.sources);

  return {
    ...base,
    category: { key: cat.key, name: cat.name_ko, rank: cat.rank, total: cat.total, mentions4w: cat.mentions_4w, questions: cat.questions },
    rankMove: last && prev && last.rank && prev.rank ? { from: prev.rank, to: last.rank, week: last.week_start } : null,
    window: matrix.window,
    surfaces,
    coMentions: (ov.co_mentions || []).slice(0, 5).map((c) => ({ id: c.id, name: c.name, answers: c.answers, questions: c.questions })),
    citedWeek: cit.week_start,
    gaps,
    missed,
    regions: (ov.regions || []).filter((r) => r.category_key === cat.key).slice(0, 5).map((r) => ({ slug: r.region_slug, rank: r.rank })),
    actions: actions({ missed, gaps, surfaces }),
  };
}
