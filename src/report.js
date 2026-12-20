// 진단서 한 장을 만든다. GenRank.com이 준 값과, 그 원래 답변에서 이 앱이 센 횟수(답 몇 개 중 몇 번)만 쓴다. 다시 가중하거나 새 지수를 만들지 않는다.
// 요청: overview 1 + matrix·detail·questions·citations 4 + 놓친 질문 답변 1(하루 한도는 질문 수만큼, 최대 3) + 지역 이름 0~1 = 하루 한도로 최대 9. 순위 밖 업체는 overview 1 + rankings 1.

const weekKo = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 주` : '');

const TYPE_KO = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '업체 목록', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

// 고른 업종이 있으면 그것, 없으면 최근 4주 이름이 가장 많이 나온 업종(같으면 질문 수, 그다음 좁은 업종).
// 맨 위 업종(level 1: 제품·조직 등)은 AI별 성적·추이가 비어 오므로, 아래 업종이 있으면 그중에서 고른다.
export function pickCategory(cats, key) {
  const pool = cats.some((c) => c.level > 1) ? cats.filter((c) => c.level > 1) : cats;
  return cats.find((c) => c.key === key) ||
    [...pool].sort((a, b) => (b.mentions_4w ?? 0) - (a.mentions_4w ?? 0) || (b.questions ?? 0) - (a.questions ?? 0) || b.level - a.level)[0];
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

// 답변 글의 서식 기호(**, ##, 표 칸, [2] 같은 각주, 구글 AI 개요의 [강조 표시 시작/끝])를 걷어 낸다.
export function plain(text) {
  return text
    .replace(/\[강조 표시 (시작|끝)\]/g, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\*\*|#{1,6} |\|[-| ]*\||\|/g, ' ');
}

// 원래 답변 글에서 이름 주변을 짧게 자른다(앞 40자, 모두 110자).
export function quoteAround(text, name) {
  if (!text) return null;
  text = plain(text).replace(/\s+/g, ' ').trim();
  const i = name ? text.indexOf(name) : -1;
  const at = i < 0 ? 0 : Math.max(0, i - 40);
  const s = text.slice(at, at + 110).trim();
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
export function actions({ missed, gaps, surfaces, citations, citedWeek }) {
  const out = [];
  const m = missed.find((q) => q.answers && q.answers.answers > 0 && q.answers.named === 0);
  if (m) {
    const who = m.answers.rivals.map((r) => r.name).join(', ');
    out.push({
      kind: 'question',
      title: `“${m.text}”에 답하는 글을 만드세요`,
      why: `${weekKo(m.answers.weekStart)} 측정에서 이 질문에 AI 답 ${m.answers.answers}개가 나왔고 당신 이름은 0번이었습니다.${who ? ` 대신 나온 곳: ${who}.` : ''}`,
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
      tip: surfaceTip(weak.modelId, citations, weekKo(citedWeek)),
    });
  }
  return out;
}

// 그 AI가 이 업종 답에서 가장 많이 인용한 사이트(업종 인용 자료, 한 주). 없으면 팁을 붙이지 않는다.
export function surfaceTip(modelId, citations, week) {
  let best = null;
  for (const d of citations?.domains || []) {
    const b = (d.by_model || []).find((x) => x.model_id === modelId);
    if (b?.responses > 0 && (!best || b.responses > best.responses)) best = { domain: d.domain, responses: b.responses, answers: b.answers };
  }
  if (!best) return null;
  return `${week ? week + ' ' : ''}이 AI의 이 업종 답${best.answers ? ` ${best.answers}개` : ''} 가운데 ${best.responses}개가 ${best.domain}을 인용했습니다. 그곳에 당신 정보가 있는지부터 보세요.`;
}

// 지역 지수에서 이 업체가 순위에 든 (지역, 질문) 쌍을 지역마다 하나로 묶는다: 질문 수와 가장 좋은 순위.
export function regionRanks(regions, catKey, names) {
  const by = new Map();
  for (const r of regions || []) {
    if (catKey && r.category_key !== catKey) continue;
    const g = by.get(r.region_id) || { id: r.region_id, name: names.get(r.region_id) || r.region_slug, questions: 0, best: null };
    g.questions++;
    if (r.rank && (g.best == null || r.rank < g.best)) g.best = r.rank;
    by.set(r.region_id, g);
  }
  return [...by.values()].sort((a, b) => (a.best ?? 99) - (b.best ?? 99)).slice(0, 5);
}

export async function buildReport(gr, id, catKey) {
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
  if (!cats.length) {
    // 순위에 든 업종이 없으면 막다른 화면 대신, 업체가 속한 업종에서 AI 답에 오르는 곳들을 보여 준다(호출 1).
    const own = (e.categories || []).sort((a, b) => b.level - a.level)[0];
    if (!own) return { ...base, unmeasured: true, leaders: null };
    const rk = await gr(`/categories/${own.key}/rankings`, { limit: 5 });
    return {
      ...base,
      unmeasured: true,
      leaders: { key: own.key, name: own.name_ko, week: rk.week_start, total: rk.total, list: (rk.rankings || []).map((x) => ({ id: x.id, name: x.name, rank: x.rank })) },
    };
  }

  const cat = pickCategory(cats, catKey);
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
    signals: q.signals ? { naverPc: q.signals.naver_pc ?? null, naverMobile: q.signals.naver_mobile ?? null, google: q.signals.google ?? null } : null,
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

  // 지역 순위가 있을 때만 지역 이름을 읽는다(호출 1).
  const myRegions = (ov.regions || []).filter((r) => r.category_key === cat.key);
  let regions = [];
  if (myRegions.length) {
    const rg = await gr('/regions').catch(() => ({ regions: [] }));
    regions = regionRanks(myRegions, cat.key, new Map((rg.regions || []).map((x) => [x.id, x.name_ko])));
  }

  return {
    ...base,
    category: { key: cat.key, name: cat.name_ko, rank: cat.rank, total: cat.total, mentions4w: cat.mentions_4w, questions: cat.questions },
    categories: [...cats]
      .sort((a, b) => (b.mentions_4w ?? 0) - (a.mentions_4w ?? 0))
      .slice(0, 6)
      .map((c) => ({ key: c.key, name: c.name_ko, rank: c.rank, total: c.total, mentions4w: c.mentions_4w })),
    rankMove: last && prev && last.rank && prev.rank ? { from: prev.rank, to: last.rank, week: last.week_start } : null,
    trend: pts.filter((p) => p.rank).map((p) => ({ week: p.week_start, rank: p.rank, total: p.total })),
    window: matrix.window,
    surfaces,
    coMentions: (ov.co_mentions || []).slice(0, 5).map((c) => ({ id: c.id, name: c.name, answers: c.answers, questions: c.questions })),
    citedWeek: cit.week_start,
    gaps,
    missed,
    regions,
    actions: actions({ missed, gaps, surfaces, citations: cit, citedWeek: cit.week_start }),
  };
}
