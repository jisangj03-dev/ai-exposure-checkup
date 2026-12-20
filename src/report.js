// 진단서 한 장을 만든다. GenRank.com이 준 값과, 그 원래 답변에서 이 앱이 센 횟수(답 몇 개 중 몇 번)만 쓴다. 다시 가중하거나 새 지수를 만들지 않는다.
// 요청: overview 1 + matrix·detail·questions·citations 4 + 놓친 질문 답변 1(하루 한도는 질문 수만큼, 최대 3) + 지역 이름 0~1 = 하루 한도로 최대 9. 순위 밖 업체는 overview 1 + rankings 1.

const weekKo = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 주` : '');

const TYPE_KO = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '업체 목록', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

// 맨 위 업종(level 1: 제품·조직 등)은 AI별 성적·추이가 비어 오므로, 아래 업종이 있으면 그것만 쓴다.
export const usableCats = (cats) => (cats.some((c) => c.level > 1) ? cats.filter((c) => c.level > 1) : cats);

// 고른 업종이 있으면 그것. 없으면 최근 4주 이름이 가장 많이 나온 업종의 절반 이상 나온 업종 가운데 가장 좁은 것
// (스타벅스: 식품보다 커피), 같은 깊이면 이름이 많이 나온 순, 그다음 질문 수.
export function pickCategory(cats, key) {
  const pool = usableCats(cats);
  const top = Math.max(...pool.map((c) => c.mentions_4w ?? 0));
  return cats.find((c) => c.key === key) ||
    pool
      .filter((c) => (c.mentions_4w ?? 0) * 2 >= top)
      .sort((a, b) => b.level - a.level || (b.mentions_4w ?? 0) - (a.mentions_4w ?? 0) || (b.questions ?? 0) - (a.questions ?? 0))[0];
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// 업체 이름·별칭 가운데 답 글에 나온 첫 이름(두 글자 이상만 본다).
export function nameIn(text, names) {
  const t = norm(plain(text || ''));
  return names.find((n) => norm(n).length >= 2 && t.includes(norm(n))) || null;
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
    .replace(/\*\*/g, '')
    .replace(/#{1,6} |\|[-| ]*\||\|/g, ' ');
}

// 원래 답변 글에서 이름 주변을 짧게 자른다(앞 40자, 모두 110자). 대소문자는 가리지 않는다.
export function quoteAround(text, name) {
  if (!text) return null;
  text = plain(text).replace(/\s+/g, ' ').trim();
  const i = name ? text.toLowerCase().indexOf(name.toLowerCase()) : -1;
  const at = i < 0 ? 0 : Math.max(0, i - 40);
  const s = text.slice(at, at + 110).trim();
  return (at > 0 ? '…' : '') + s + (at + 110 < text.length ? '…' : '');
}

// 한 질문의 이번 주 원래 답변들에서 우리 이름이 나왔는지, 누가 나왔는지 센다.
// 우리 이름: GenRank가 답에서 뽑은 이름(개체 id) 또는 답 글 안의 이름·별칭. 대신 나온 이름: 개체 id로 묶어 답마다 한 번.
export function readAnswers(result, entityId, models, names = []) {
  const nameOf = new Map((models || []).map((m) => [m.model_id, m.name]));
  const answers = (result.responses || []).filter((r) => r.status === 'ok');
  const own = new Set(names.map(norm));
  // 이름이 우리 이름으로 시작하는 개체(우리 제품·지점, 예: '스타벅스 더블샷 돌체')는 대신 나온 이름이 아니라 우리로 본다
  const ownList = [...own].filter((x) => x.length >= 2);
  const isMe = (e) => e.id === entityId || ownList.some((o) => norm(e.name).startsWith(o));
  const rivals = new Map();
  let named = 0;
  const perModel = answers.map((r) => {
    const ents = [...(r.entities || [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    const said = ents.some(isMe) ? ents.find(isMe).name : nameIn(r.response_text, names);
    if (said) named++;
    const seen = new Set();
    for (const e of ents) {
      const k = e.id || norm(e.name);
      if (isMe(e) || seen.has(k)) continue;
      seen.add(k);
      const g = rivals.get(k) || { name: e.name, count: 0 };
      g.count++;
      rivals.set(k, g);
    }
    const top = ents.filter((e) => !isMe(e))[0];
    return {
      model: nameOf.get(r.model_id) || r.model_id,
      mine: !!said,
      quote: said ? quoteAround(r.response_text, said) : top ? quoteAround(r.response_text, top.name) : null,
    };
  });
  return {
    weekStart: result.week_start,
    answers: answers.length,
    named,
    // 답 개수 순, 같으면 먼저 나온 순(Map 순서)
    rivals: [...rivals.values()].sort((a, b) => b.count - a.count).slice(0, 3),
    // 우리 이름이 나온 답을 먼저
    perModel: perModel.sort((a, b) => b.mine - a.mine),
  };
}

// 우리가 손댈 수 없거나 이미 우리 이야기인 출처: 측정 사이트 자신, 우리 홈페이지, 가장 많이 인용된 쪽에 우리 이름·주소가 든 곳.
export function ownOrMeta(d, names, website) {
  const host = (website || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:]/)[0];
  const label = host.split('.')[0];
  if (d.domain === 'genrank.com' || d.domain.endsWith('.genrank.com')) return true;
  if (host && (d.domain === host || d.domain.endsWith('.' + host))) return true;
  return (d.urls || []).slice(0, 1).some((u) =>
    (label.length >= 4 && norm(u.url).includes(label.toLowerCase())) || nameIn(u.title, names));
}

// 업종 답변이 많이 인용한 출처 중, GenRank가 집계한 이 업체 이름이 나온 답의 출처(overview sources)에 없는 곳.
export function sourceGaps(citations, mySources, n = 5, names = [], website = null) {
  const mine = new Set((mySources || []).map((s) => s.domain));
  return (citations.domains || [])
    .filter((d) => !mine.has(d.domain) && !ownOrMeta(d, names, website))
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
export function actions({ missed, gaps, surfaces, citations, citedWeek, rivalPool, names = [], website = null }) {
  const out = [];
  const m = missed.find((q) => q.answers && q.answers.answers > 0 && q.answers.named === 0);
  if (m) {
    const who = m.answers.rivals.map((r) => r.name).join(', ');
    out.push({
      kind: 'question',
      title: `“${m.text}”에 답하는 글을 만드세요`,
      why: `${weekKo(m.answers.weekStart)} 측정에서 이 질문에 AI 답 ${m.answers.answers}개가 나왔고, 답 글 어디에도 당신 이름은 없었습니다.${who ? ` 대신 나온 이름: ${who}.` : ''}`,
    });
  }
  const g = gaps[0];
  if (g) {
    out.push({
      kind: 'source',
      title: `${g.domain}에 당신 정보가 실리게 하세요`,
      why: `${weekKo(citedWeek)} 이 업종 AI 답 ${g.responses}개가 이 ${g.type} 사이트를 인용했습니다. GenRank가 집계한 ‘당신 이름이 나온 답의 출처’에는 이 사이트가 없습니다.`,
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
      why: `최근 4주 ${weak.name} 답 ${weak.trials}개 중 당신 이름은 ${weak.mentions}번, 이 업종 상위 ${rivalPool}곳 가운데 이 AI 답에 가장 많이 나온 ${weak.rival.name}은(는) ${weak.rival.mentions}번 나왔습니다.`,
      tip: surfaceTip(weak.modelId, citations, weekKo(citedWeek), names, website),
    });
  }
  return out;
}

// 그 AI가 이 업종 답에서 가장 많이 인용한 사이트(업종 인용 자료, 한 주). 없으면 팁을 붙이지 않는다.
export function surfaceTip(modelId, citations, week, names = [], website = null) {
  let best = null;
  for (const d of citations?.domains || []) {
    if (ownOrMeta(d, names, website)) continue;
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
  const names = [e.name, ...(e.aliases || [])].filter(Boolean);
  const base = {
    entity: { id: e.id, slug: e.slug, name: e.name, website: e.website || null, mentions4w: (ov.score_summary ?? e.score_summary)?.mentions_4w ?? null },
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
    gr(`/categories/${cat.key}/matrix`, { pin: e.id, limit: 50 }),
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
      if (q) q.answers = readAnswers(r, e.id, r.models, names);
    }
    // 답 글에서도 정말 이름이 안 나온 질문을 먼저(GenRank 집계엔 0이어도 제품·지점 이름으로 나온 질문은 뒤로)
    missed = missed.map((q, i) => ({ q, i })).sort((x, y) => ((x.q.answers?.named ?? 0) > 0) - ((y.q.answers?.named ?? 0) > 0) || x.i - y.i).map((x) => x.q);
  }

  const trend = (ov.trend || []).find((t) => t.category?.key === cat.key)?.points || [];
  const pts = [...trend].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const last = pts.at(-1), prev = pts.at(-2);
  const gaps = sourceGaps(cit, ov.sources, 5, names, e.website);
  const rivalPool = (matrix.rows || []).filter((r) => r.id !== e.id).length;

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
    categories: usableCats(cats)
      .sort((a, b) => (b.mentions_4w ?? 0) - (a.mentions_4w ?? 0))
      .slice(0, 6)
      .map((c) => ({ key: c.key, name: c.name_ko, rank: c.rank, total: c.total, mentions4w: c.mentions_4w })),
    rankMove: last && prev && last.rank && prev.rank ? { from: prev.rank, to: last.rank, fromWeek: prev.week_start, week: last.week_start } : null,
    trend: pts.filter((p) => p.rank).map((p) => ({ week: p.week_start, rank: p.rank, total: p.total })),
    window: matrix.window,
    rivalPool,
    surfaces,
    coMentions: (ov.co_mentions || []).slice(0, 5).map((c) => ({ id: c.id, name: c.name, answers: c.answers, questions: c.questions })),
    citedWeek: cit.week_start,
    gaps,
    missed,
    regions,
    actions: actions({ missed, gaps, surfaces, citations: cit, citedWeek: cit.week_start, rivalPool, names, website: e.website }),
  };
}
