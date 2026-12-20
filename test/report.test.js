import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, quoteAround, plain, surfaceTip, pickCategory, readAnswers, sourceGaps } from '../src/report.js';
import { mockFetch } from '../src/mock.js';

test('진단서: 가짜 응답으로 한 장 만들기', async () => {
  const r = await buildReport(mockFetch, 'ex-me');
  assert.equal(r.entity.name, '예시치과');
  assert.equal(r.measuredWeek, '2026-12-13');
  assert.deepEqual(r.rankMove, { from: 4, to: 3, fromWeek: '2026-12-06', week: '2026-12-13' });
  assert.equal(r.trend.length, 4);
  // Gemini 칸은 trials 0 → 측정 안 됨(0이 아니라 null)
  const gem = r.surfaces.find((s) => s.modelId === 'google/gemini-3.5-flash-lite');
  assert.equal(gem.measured, false);
  assert.equal(gem.mentions, null);
  // Naver AI Briefing: 답 36개 중 0번, 최다 경쟁자 예시B치과 14번
  const nb = r.surfaces.find((s) => s.name === 'Naver AI Briefing');
  assert.deepEqual([nb.trials, nb.mentions, nb.rival.name, nb.rival.mentions], [36, 0, '예시B치과', 14]);
  // 4주 동안 나온 q-best는 놓친 질문이 아니다
  assert.deepEqual(r.missed.map((q) => q.slug), ['q-price', 'q-night', 'q-kids']);
  assert.equal(r.missed[0].answers.named, 0);
  assert.equal(r.missed[0].answers.answers, 5);
  // 인용문에 서식 기호가 남지 않는다
  for (const p of r.missed[0].answers.perModel) assert.doesNotMatch(p.quote, /\*\*|\[강조|\[\d+\]|## /);
  // 내가 인용된 blog.naver.com은 빈 출처에서 빠진다
  assert.ok(!r.gaps.some((g) => g.domain === 'blog.naver.com'));
  assert.equal(r.gaps[0].domain, 'modoodoc.example');
  assert.deepEqual(r.actions.map((a) => a.kind), ['question', 'source', 'surface']);
  // 네이버 표면 팁은 그 표면이 가장 많이 인용한 곳(blog.naver.com)을 숫자와 함께 말한다
  assert.match(r.actions[2].title, /Naver AI Briefing/);
  assert.match(r.actions[2].tip, /20개 가운데 9개가 blog\.naver\.com/);
  // 지역 순위: 이름은 /regions에서, 가장 좋은 순위와 질문 수
  assert.deepEqual(r.regions, [{ id: 'rg-1', name: '예시구', questions: 2, best: 2 }]);
});

test('업종을 골라 다시 만들기', async () => {
  const r = await buildReport(mockFetch, 'ex-me', 'mock-dental');
  assert.equal(r.category.key, 'mock-dental');
  assert.equal(r.categories.length, 1);
});

test('순위 밖 업체는 자기 업종 상위 업체로 이어 준다', async () => {
  const r = await buildReport(mockFetch, 'ex-new');
  assert.equal(r.unmeasured, true);
  assert.deepEqual(r.leaders.list.map((x) => x.name), ['예시A치과', '예시B치과', '예시치과']);
});

test('업종도 없는 업체는 unmeasured', async () => {
  const gr = async () => ({ entity: { id: 'x', slug: 'x', name: 'X' }, categories: [], runs: [] });
  const r = await buildReport(gr, 'x');
  assert.equal(r.unmeasured, true);
  assert.equal(r.leaders, null);
});

test('인용 자료가 없으면 팁을 지어내지 않는다', () => {
  assert.equal(surfaceTip('serpapi/naver-ai-overview', { domains: [] }), null);
});

// 실제 API 답에 들어 있던 서식(1차 판 진단서에서 옮긴 짧은 조각).
test('실제 답 서식 정리', () => {
  const raw = [
    '한국(국내) 기준으로는 [강조 표시 시작] 무신사·에이블리·지그재그 [강조 표시 끝] 가 사용자 규모 면에서 가장 무난한 출발점',
    '**무신사**는 남녀 캐주얼과 디자이너 브랜드를 비교하기 좋고, **에이블리**는',
    '주요 플랫폼으로는 쿠팡, G마켓, 11번가, 옥션 등이 있습니다.[2] [5] ### 주요 오픈마켓 순위 및 특징[2] [5] | 순위 (20',
  ];
  for (const t of raw) assert.doesNotMatch(quoteAround(t, ''), /\*\*|\[강조 표시|\[\d+\]|#|\|/);
});

test('업종 고르기: 맨 위 업종은 아래 업종이 있으면 건너뛴다', () => {
  const cats = [
    { key: 'products', level: 1, mentions_4w: 111 },
    { key: 'products-beauty', level: 2, mentions_4w: 96 },
    { key: 'products-beauty-makeup', level: 3, mentions_4w: 22 },
  ];
  assert.equal(pickCategory(cats).key, 'products-beauty');
  assert.equal(pickCategory(cats, 'products').key, 'products');
  assert.equal(pickCategory([{ key: 'software', level: 1, mentions_4w: 1 }]).key, 'software');
});

test('업종 고르기: 이름이 3분의 1 이상 나온 업종 가운데 가장 좁은 것', () => {
  // 스타벅스형: 식품(넓음)보다 커피(좁음, 3분의 1 넘게 나옴)
  const sb = [
    { key: 'food', level: 2, mentions_4w: 120 },
    { key: 'food-coffee', level: 3, mentions_4w: 100 },
    { key: 'food-dessert', level: 3, mentions_4w: 10 },
  ];
  assert.equal(pickCategory(sb).key, 'food-coffee');
});

test('이름 세기: 답 글에 이름이 있으면 0번으로 세지 않고, 같은 곳은 한 번만', () => {
  const res = {
    week_start: '2026-12-20',
    responses: [
      { model_id: 'a', status: 'ok', response_text: '**올리브영**에서 확인한 가격 기준으로는 라운드랩이 좋습니다.',
        entities: [{ id: 'p1', name: '라운드랩', rank: 1 }, { id: 'p1', name: 'Round Lab', rank: 2 }] },
      { model_id: 'b', status: 'ok', response_text: '라운드랩과 토리든을 추천합니다.',
        entities: [{ id: 'p1', name: '라운드랩', rank: 1 }, { id: 'p2', name: '토리든', rank: 2 }] },
    ],
  };
  const a = readAnswers(res, 'me', [], ['올리브영', 'OLIVE YOUNG']);
  assert.equal(a.named, 1);
  assert.deepEqual(a.rivals, [{ name: '라운드랩', count: 2 }, { name: '토리든', count: 1 }]);
  assert.equal(a.perModel[0].mine, true);
  assert.match(a.perModel[0].quote, /올리브영에서 확인한/);
});

test('빈 출처: 측정 사이트·우리 이름이 든 쪽은 빼고 고친다', () => {
  const cit = { domains: [
    { domain: 'genrank.com', type: 'other', responses: 65, urls: [] },
    { domain: 'beauticslab.com', type: 'media', responses: 27, urls: [{ url: 'https://beauticslab.com/blog/oliveyoung-whitening', title: '미백 앰플' }] },
    { domain: 'www.oliveyoung.co.kr', type: 'shopping', responses: 20, urls: [] },
    { domain: 'hwahae.co.kr', type: 'community', responses: 24, urls: [{ url: 'https://hwahae.co.kr/x', title: '화해 랭킹' }] },
  ] };
  const g = sourceGaps(cit, [], 5, ['올리브영'], 'https://www.oliveyoung.co.kr');
  assert.deepEqual(g.map((x) => x.domain), ['hwahae.co.kr']);
});

test('답 세기: 우리 이름으로 시작하는 제품·지점은 대신 나온 이름이 아니다', () => {
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '스타벅스 더블샷 돌체와 바리스타룰스가 맛있어요.', entities: [{ id: 'p1', name: '스타벅스 더블샷 돌체', rank: 1 }, { id: 'b1', name: '바리스타룰스', rank: 2 }] },
  ] };
  const a = readAnswers(res, 'sb', [], ['스타벅스']);
  assert.equal(a.named, 1);
  assert.deepEqual(a.rivals, [{ name: '바리스타룰스', count: 1 }]);
});

test('업종 고르기: 미용실이 넓은 업종의 3분의 1을 넘으면 미용실', () => {
  const cats = [
    { key: 'beauty', level: 2, mentions_4w: 68 },
    { key: 'hair', level: 3, mentions_4w: 32 },
    { key: 'barber', level: 3, mentions_4w: 1 },
  ];
  assert.equal(pickCategory(cats).key, 'hair');
});

test('인용: 우리 개체만 뽑히고 글에 이름이 없으면 "글에 이름 나옴"으로 치지 않는다', () => {
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '커트는 동네 디자이너에게 맡기세요. 준오헤어 홍대1호점도 괜찮습니다.', entities: [{ id: 'me', name: '리안헤어', rank: 1 }, { id: 'j2', name: '준오헤어 홍대1호점', rank: 2 }] },
  ] };
  const a = readAnswers(res, 'me', [], ['리안헤어']);
  assert.equal(a.perModel[0].mine, true);
  assert.equal(a.perModel[0].inText, false);
  assert.match(a.perModel[0].quote, /준오헤어/);
});

test('대신 나온 이름: 업종 순위 행만 세고 지점은 본점으로 묶는다', () => {
  const rows = [{ id: 'me', name: '리안헤어' }, { id: 'j', name: '준오헤어' }];
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '준오헤어, 준오헤어 홍대1호점, 네이버 예약, 다이슨', entities: [{ id: 'j', name: '준오헤어', rank: 1 }, { id: 'j2', name: '준오헤어 홍대1호점', rank: 2 }, { id: 'nv', name: '네이버 예약', rank: 3 }, { id: 'dy', name: '다이슨', rank: 4 }] },
  ] };
  const a = readAnswers(res, 'me', [], ['리안헤어'], rows);
  assert.deepEqual(a.rivals, [{ name: '준오헤어', count: 1 }]);
  assert.equal(a.named, 0);
});

test('서식 정리: 마크다운 링크는 글자만, 표 구분 줄은 지운다', () => {
  assert.equal(plain('[스타벅스 메뉴](https://x.example/a) 보기').trim(), '스타벅스 메뉴 보기');
  assert.doesNotMatch(plain('| a | b |\n|:---|---:|'), /---/);
});
