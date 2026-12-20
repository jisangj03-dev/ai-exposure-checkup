// 로컬 개발·시험용 가짜 응답(MOCK=1일 때만). 이름과 숫자는 모두 지어낸 예시이며 실제 GenRank 데이터가 아니다.
// 모양은 API v2 문서의 응답 스키마를 그대로 따른다.

const W = '2026-12-13';
const S = [
  // model_id와 이름은 실제 API가 주는 값의 모양 그대로(영문 이름).
  ['openai/gpt-6-luna', 'GPT-6 Luna', 25], ['serpapi/naver-ai-overview', 'Naver AI Briefing', 23], ['anthropic/claude-haiku-5.5', 'Claude Haiku 5.5', 19],
  ['google/gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 16], ['serpapi/google-ai-overview', 'Google AI Overviews', 9], ['serpapi/naver-ai-mode', 'Naver AI Tab', 8],
];
const E = [
  ['ex-a', '예시A치과'], ['ex-b', '예시B치과'], ['ex-me', '예시치과'], ['ex-c', '예시C치과'], ['ex-d', '예시D치과'],
];
// 표면마다 [trials, A, B, 나, C, D]. 나의 Gemini 칸은 측정 안 됨을 보이려 trials 0.
const CELLS = [[40, 18, 11, 6, 4, 2], [36, 9, 14, 0, 5, 3], [40, 15, 8, 9, 2, 1], [0, 0, 0, 0, 0, 0], [30, 7, 6, 2, 3, 0], [28, 5, 9, 1, 2, 2]];
const Q = [
  ['q-best', '임플란트 잘하는 치과 어디야?', 0.91, [1200, 5400, 800]],
  ['q-price', '임플란트 가격 싼 치과 추천', 0.84, [900, 4100, 600]],
  ['q-night', '야간 진료하는 치과 알려줘', 0.62, [300, 2100, 200]],
  ['q-kids', '아이 치과 무서워하지 않는 곳', 0.55, [150, 1300, 90]],
];

function cat() {
  return { key: 'mock-dental', name_ko: '치과(예시)', name_en: 'Dental (mock)', level: 3, geo_mode: 'country' };
}

const routes = {
  '/entities/search': () => ({
    meta: {},
    entities: E.map(([id, name]) => ({
      id, slug: id, name, type: 'brand', aliases: [], website: `https://${id}.example`,
      categories: [cat()], score_summary: { inclusion_rate_4w: null, trials_4w: 174, mentions_4w: 20, questions: 4 },
      match: { kind: 'name', score: 1 },
    })),
  }),
  '/entities/ex-me/overview': () => ({
    meta: {},
    entity: { id: 'ex-me', slug: 'ex-me', name: '예시치과', type: 'brand', aliases: [], website: 'https://ex-me.example', categories: [cat()], description: '', region: null, parent: null },
    score_summary: { inclusion_rate_4w: null, trials_4w: 174, mentions_4w: 18, questions: 4 },
    categories: [{ ...cat(), rank: 3, total: 41, score: 0.2, mentions_4w: 18, questions: 4 }],
    questions: [],
    co_mentions: [['ex-a', '예시A치과', 14], ['ex-b', '예시B치과', 9], ['ex-c', '예시C치과', 4]].map(([id, name, answers]) => ({ id, slug: id, name, answers, questions: 2, surfaces: 3 })),
    sources: [{ domain: 'blog.naver.com', type: 'portal', answers: 7, questions: 2, surfaces: 2 }],
    regions: [
      { region_id: 'rg-1', region_slug: 'seoul-ex', category_key: 'mock-dental', question_id: 'q-best--seoul-ex', rank: 2, score: 1, week_start: W },
      { region_id: 'rg-1', region_slug: 'seoul-ex', category_key: 'mock-dental', question_id: 'q-price--seoul-ex', rank: 5, score: 1, week_start: W },
    ],
    trend: [{ category: cat(), points: [['2026-11-22', 5], ['2026-11-29', 5], ['2026-12-06', 4], [W, 3]].map(([week_start, rank]) => ({ week_start, methodology_version: '7.0', rank, total: 41 })) }],
    runs: [{ id: 'run-1', week_start: W, scope: 'national', language: 'ko', status: 'completed' }],
    partial: [],
  }),
  '/categories/mock-dental/matrix': () => ({
    meta: {}, category: cat(), window: { from_week: '2026-11-22', to_week: W },
    surfaces: S.map(([model_id, name, weight]) => ({ model_id, name, role: 'scored', weight })),
    rows: E.map(([id, name], j) => ({
      id, slug: id, name, rank: j + 1, pinned: id === 'ex-me',
      cells: S.map(([model_id], i) => ({ model_id, trials: CELLS[i][0], mentions: CELLS[i][j + 1] })),
      total: { trials: 174, mentions: CELLS.reduce((s, c) => s + c[j + 1], 0) },
    })),
  }),
  '/entities/ex-me': () => ({
    meta: {},
    entity: { id: 'ex-me', slug: 'ex-me', name: '예시치과' },
    questions: [
      { slug: 'q-best', text: Q[0][1], status: 'active', inclusion_rate_4w: 0.2, mean_rank: 3, models: [] },
      { slug: 'q-price', text: Q[1][1], status: 'active', inclusion_rate_4w: 0, mean_rank: null, models: [] },
    ],
  }),
  '/categories/mock-dental/questions': () => ({
    meta: {}, category: cat(),
    questions: Q.map(([slug, text, score, [pc, mo, g]]) => ({
      id: slug, slug, text, intent: 'best', topic: '', status: 'active',
      rank: { score, search_component: score, estimate_component: 0, basis: 'search_only' },
      signals: { naver_pc: pc, naver_mobile: mo, google: g, fetched_at: W }, estimates: [],
      first_measured_week: '2026-10-04', weeks_measured: 11,
    })),
  }),
  '/categories/mock-dental/citations': () => ({
    meta: {}, category: cat(), week_start: W, weeks: [W],
    domains: [
      ['modoodoc.example', 'directory', 31], ['blog.naver.com', 'portal', 27], ['namu.example', 'reference', 12], ['news.example', 'media', 8],
    ].map(([domain, type, responses]) => ({
      domain, type, responses, questions: 3, models: 4,
      // 네이버 표면은 blog.naver.com을, 나머지는 modoodoc.example을 가장 많이 인용한 것으로 둔다.
      by_model: S.map(([model_id]) => ({ model_id, answers: 20, questions: 4, responses: model_id.includes('naver') === (domain === 'blog.naver.com') ? 9 : 2 })),
      urls: [{ url: `https://${domain}/page`, title: `${domain} 치과 목록`, responses }],
    })),
  }),
  '/regions': () => ({ meta: {}, regions: [{ id: 'rg-1', slug: 'seoul-ex', level: 'sigungu', parent_id: null, name_ko: '예시구', name_en: 'Ex-gu', aliases: [], leaves: [] }] }),
  // 순위에 든 업종이 없는 업체: 자기 업종의 상위 업체를 보여 준다.
  '/entities/ex-new/overview': () => ({
    meta: {}, entity: { id: 'ex-new', slug: 'ex-new', name: '예시새치과', categories: [cat()] },
    categories: [], runs: [{ week_start: W, scope: 'national', status: 'completed' }], partial: [],
  }),
  '/categories/mock-dental/rankings': () => ({
    meta: {}, category: cat(), week_start: W, total: 41,
    rankings: E.slice(0, 3).map(([id, name], i) => ({ id, slug: id, name, rank: i + 1, score: 1, previous_rank: null })),
  }),
  '/questions/results': (p) => ({
    meta: {},
    results: p.slugs.split(',').map((slug) => {
      const q = Q.find((x) => x[0] === slug);
      return {
        question: { id: slug, slug, text: q[1], status: 'active', intent: 'best', categories: ['mock-dental'] },
        week_start: W, methodology_version: '7.0',
        models: S.map(([model_id, name, weight]) => ({ model_id, name, provider: '', weight, web_search: true, collection: 'api' })),
        responses: S.filter((_, i) => i !== 3).map(([model_id]) => ({
          model_id, week_start: W, route: 'direct', status: 'ok',
          // 실제 답처럼 **굵게**, [강조 표시 시작/끝], 각주 [2]를 섞는다.
          response_text: `## ${q[1]}\n**${q[1]}**라면 [강조 표시 시작] 예시A치과 [강조 표시 끝]와 예시B치과가 자주 꼽힙니다.[2] 예시A치과는 상담이 자세하다는 후기가 많습니다.`,
          entities: [{ id: 'ex-a', slug: 'ex-a', name: '예시A치과', rank: 1, role: 'answer' }, { id: 'ex-b', slug: 'ex-b', name: '예시B치과', rank: 2, role: 'answer' }],
          citations: [],
        })),
        cells_4w: { from_week: '2026-11-22', to_week: W, cells: [] },
      };
    }),
    missing: [], unchanged: [],
  }),
};

export async function mockFetch(path, params) {
  const f = routes[path];
  if (!f) {
    const { ApiError } = await import('./worker.js');
    throw new ApiError(404, 'NOT_FOUND');
  }
  return structuredClone(f(params));
}
