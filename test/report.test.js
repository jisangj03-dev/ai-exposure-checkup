import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, quoteAround, plain, surfaceTip, pickCategory, readAnswers, sourceGaps, notBusiness, isBranch, rivalRows, brandOf, ownOrMeta, actions, eul, topicFit } from '../src/report.js';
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
  // 네이버 AI 브리핑(API 이름 Naver AI Briefing): 답 36개 중 0번, 최다 경쟁자 예시B치과 14번
  const nb = r.surfaces.find((s) => s.name === '네이버 AI 브리핑');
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
  assert.match(r.actions[2].title, /네이버 AI 브리핑/);
  // blog.naver.com은 이미 우리 이름이 나온 답의 출처라 팁에서 빠지고, modoodoc은 할 일 2와 겹쳐 빠진다.
  assert.match(r.actions[2].tip, /20개 가운데 2개가 namu\.example/);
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

test('업체 아닌 이름: 원두 산지·일반 명사·플랫폼은 거르고 가게 이름은 남긴다', () => {
  for (const x of ['Brazil Cerrado coffee bean', '콜롬비아 수프리모', '브라질 산토스', '네이버 예약', '카카오맵']) assert.ok(notBusiness(x), x);
  for (const x of ['모모스커피', '준오헤어', '스타벅스']) assert.ok(!notBusiness(x), x);
});

test('지점 판정: 우리 이름 + 지점 꼬리만 우리, 호환 제품은 아님', () => {
  assert.ok(isBranch('준오헤어 홍대1호점', ['준오헤어']));
  assert.ok(isBranch('스타벅스 강남R점', ['스타벅스']));
  assert.ok(isBranch('스타벅스', ['스타벅스']));
  assert.ok(!isBranch('스타벅스 호환 캡슐', ['스타벅스']));
});

test('경쟁자 행: 우리·우리 지점·산지·다른 업체의 제품 행은 빠진다', () => {
  const rows = [
    { id: 'me', name: '준오헤어', pinned: true }, { id: 'b1', name: '준오헤어 홍대1호점' },
    { id: 'm', name: '모모스커피' }, { id: 'm2', name: '모모스커피 스페셜티 아메리카노 스틱' },
    { id: 'o', name: 'Brazil Cerrado coffee bean' }, { id: 'n', name: '네이버 예약' }, { id: 'r', name: '리안헤어' },
  ];
  assert.deepEqual(rivalRows(rows, 'me', ['준오헤어']).map((r) => r.id), ['m', 'r']);
});

test('답 세기: 제품 행은 업체로 묶고, 호환 캡슐은 우리도 경쟁자도 아니며, 업체를 고르지 않은 답은 따로 센다', () => {
  const rows = [{ id: 'me', name: '스타벅스', pinned: true }, { id: 'm', name: '모모스커피' }, { id: 'm2', name: '모모스커피 스페셜티 아메리카노 스틱' }, { id: 'o', name: '브라질 산토스' }];
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '모모스커피 스틱과 스타벅스 호환 캡슐을 추천합니다.', entities: [
      { id: 'm2', name: '모모스커피 스페셜티 아메리카노 스틱', rank: 1 }, { id: 'x', name: '스타벅스 호환 캡슐', rank: 2 }, { id: 'o', name: '브라질 산토스', rank: 3 }] },
    { status: 'ok', model_id: 'b', response_text: '어느 지역이세요? 알려 주시면 찾아 드릴게요.', entities: [] },
  ] };
  const a = readAnswers(res, 'me', [{ model_id: 'b', name: 'Naver AI Tab' }], ['스타벅스'], rows);
  assert.deepEqual(a.rivals, [{ name: '모모스커피', count: 1 }]);
  assert.equal(a.noPick, 1);
  assert.equal(a.perModel.find((p) => p.model === '네이버 AI 탭').mine, false);
});

test('빈 출처: 홈페이지가 없어도 영문 별칭 도메인, 쇼핑 연결·앱 장터, 인용이 얇은 곳은 뺀다', () => {
  const names = ['올리브영', 'Olive Young'];
  assert.ok(ownOrMeta({ domain: 'oliveyoung.co.kr', urls: [] }, names, null));
  assert.ok(ownOrMeta({ domain: 'product.shopping.naver.com', urls: [] }, names, null));
  assert.ok(ownOrMeta({ domain: 'play.google.com', urls: [] }, names, null));
  assert.ok(!ownOrMeta({ domain: 'hwahae.co.kr', urls: [] }, names, null));
  const gaps = sourceGaps({ domains: [{ domain: 'thin.example', responses: 2 }, { domain: 'hwahae.co.kr', responses: 7, urls: [{ url: 'https://hwahae.co.kr/a', title: '수분크림 순위' }] }] }, [], 5, names, null);
  assert.deepEqual(gaps.map((g) => g.domain), ['hwahae.co.kr']);
});

test('할 일: 대신 나온 업체가 없는 질문은 올리지 않고, 출처 팁은 할 일 2와 같은 곳을 피한다', () => {
  const missed = [{ text: '드라이기 추천', answers: { answers: 4, named: 0, noPick: 0, rivals: [], weekStart: '2026-12-20' } }];
  const citations = { domains: [
    { domain: 'a.example', responses: 9, urls: [{ url: 'https://a.example/1', title: '드라이기 비교' }], by_model: [{ model_id: 'm', responses: 5, answers: 10 }] },
    { domain: 'b.example', responses: 4, by_model: [{ model_id: 'm', responses: 3, answers: 10 }] }] };
  const gaps = sourceGaps(citations, [], 5);
  const surfaces = [{ modelId: 'm', name: '네이버 AI 탭', measured: true, scored: true, trials: 20, mentions: 0, rival: { name: '가', mentions: 5 } }];
  const out = actions({ missed, gaps, surfaces, citations, citedWeek: '2026-12-20', rivalPool: 10 });
  assert.deepEqual(out.map((a) => a.kind), ['source', 'surface']);
  assert.match(out[0].title, /있는지 확인하세요/);
  assert.match(out[1].tip, /b\.example을\(를\) 인용/);
});

test('서식 정리: 묶음 각주·글머리·링크 조각을 지운다', () => {
  const t = plain('예약은 JsAw_32 이나 [1.2.6] 전화 [1, 2, 3] * 특징: 친절');
  assert.doesNotMatch(t, /JsAw|\[|\*/);
  assert.equal(eul('스타벅스'), '를');
  assert.equal(eul('올리브영'), '을');
  assert.equal(eul('kurly.com'), '을');
  assert.equal(eul('unpa.me'), '를');
  assert.equal(eul('example.xyz'), '을(를)');
});

test('검색 AI 팁: 그 AI 답 한 개만 인용한 곳은 붙이지 않는다', () => {
  const cit = { domains: [{ domain: 'blog.naver.com', by_model: [{ model_id: 'm', responses: 1, answers: 146 }] }] };
  assert.equal(surfaceTip('m', cit, ''), null);
  cit.domains[0].by_model[0].responses = 2;
  assert.match(surfaceTip('m', cit, ''), /146개 가운데 2개/);
});

test('대신 나온 이름: 같은 브랜드의 제품 두 개와 ○호점은 첫 낱말 브랜드로 한 번만 센다', () => {
  const rows = [{ id: 'me', name: '스타벅스', pinned: true }, { id: 'p1', name: '바리스타룰스 플란넬드립 라떼' }, { id: 'p2', name: '바리스타룰스 에스프레소라떼' },
    { id: 'g', name: '고정현헤어 청라 1호점' }, { id: 'k', name: '강남 새로치과' }, { id: 'c', name: '카페 노티드' }];
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '바리스타룰스 두 가지, 고정현헤어, 강남 새로치과, 카페 노티드', entities: [
      { id: 'p1', name: '바리스타룰스 플란넬드립 라떼', rank: 1 }, { id: 'p2', name: '바리스타룰스 에스프레소라떼', rank: 2 },
      { id: 'g', name: '고정현헤어 청라 1호점', rank: 3 }, { id: 'k', name: '강남 새로치과', rank: 4 }, { id: 'c', name: '카페 노티드', rank: 5 }] },
  ] };
  const a = readAnswers(res, 'me', [], ['스타벅스'], rows);
  assert.deepEqual(a.rivals.map((r) => r.name), ['바리스타룰스', '고정현헤어', '강남 새로치과']);
  assert.ok(a.rivals.every((r) => r.count === 1));
  assert.equal(brandOf('카페 노티드'), '카페 노티드');
  assert.equal(brandOf('맥심 모카골드'), '맥심');
});

test('브랜드·출처: 영문 여러 낱말 브랜드는 자르지 않고, 경쟁 브랜드 사이트·해외 쪽·쇼핑은 빈 출처가 아니다', () => {
  assert.equal(brandOf('La Roche-Posay'), 'La Roche-Posay');
  assert.equal(brandOf('Round Lab'), 'Round Lab');
  const cit = { domains: [
    { domain: 'aestura.com', type: 'other', responses: 17, urls: [{ url: 'https://aestura.com', title: 'AESTURA' }] },
    { domain: 'aad.org', type: 'other', responses: 20, urls: [{ url: 'https://aad.org/x', title: 'Retinoid or retinol?' }] },
    { domain: 'kurly.com', type: 'shopping', responses: 9, urls: [] },
    { domain: 'map.naver.com', type: 'portal', responses: 8, urls: [] },
    { domain: 'place.naver.com', type: 'portal', responses: 6, urls: [] },
    { domain: 'unpa.me', type: 'other', responses: 44, urls: [{ url: 'https://unpa.me/x', title: '겨울 수분크림 추천' }] },
  ] };
  const g = sourceGaps(cit, [], 5, ['올리브영'], null, ['Aestura', '라운드랩']);
  assert.deepEqual(g.map((x) => x.domain), ['map.naver.com', 'unpa.me']);
});

test('대신 나온 이름: 개체로 뽑힌 답이 하나여도, 답 글에 그 이름이 적힌 답을 모두 센다', () => {
  const rows = [{ id: 'me', name: '리안헤어' }, { id: 'j', name: '준오헤어' }];
  const res = { week_start: '2026-12-20', responses: [
    { status: 'ok', model_id: 'a', response_text: '준오헤어가 좋습니다', entities: [{ id: 'j', name: '준오헤어', rank: 1 }] },
    { status: 'ok', model_id: 'b', response_text: '준오헤어나 동네 미용실', entities: [] },
  ] };
  assert.deepEqual(readAnswers(res, 'me', [], ['리안헤어'], rows).rivals, [{ name: '준오헤어', count: 2 }]);
});

test('주제 맞추기: 질문 낱말과 겹치고 남의 지역이 아닌 글만, 고양이는 고양시가 아니다', () => {
  const fits = topicFit(['강남 미용실 추천', '펌 잘하는 곳'], ['창원시', '고양시', '강남구'], ['강남구']);
  assert.ok(fits('강남 미용실 베스트 10'));
  assert.ok(!fits('창원 미용실 순위'));
  assert.ok(fits('고양이 미용실 후기'));
  assert.ok(!fits('구강세정기 비교'));
  assert.ok(!fits(null));
});

test('출처 할 일: 커뮤니티는 답하라는 문구, 쇼핑 연결·제목 없는 곳·주제 밖 글은 뺀다', () => {
  assert.ok(ownOrMeta({ domain: 'kr.poizon.com', urls: [] }, [], null));
  const cit = { domains: [
    { domain: 'notitle.example', type: 'other', responses: 9, urls: [{ url: 'https://notitle.example/' }] },
    { domain: 'off.example', type: 'other', responses: 8, urls: [{ url: 'https://off.example/1', title: '구강세정기 비교' }] },
    { domain: 'kin.naver.com', type: 'community', responses: 5, urls: [{ url: 'https://kin.naver.com/q', title: '캡슐 커피 머신 뭐가 좋나요' }] }] };
  const fits = topicFit(['캡슐 커피 추천'], []);
  const gaps = sourceGaps(cit, [], 5, [], null, [], fits);
  assert.deepEqual(gaps.map((g) => g.domain), ['kin.naver.com']);
  const out = actions({ missed: [], gaps, surfaces: [], citations: cit, citedWeek: '2026-12-20', rivalPool: 5 });
  assert.match(out[0].title, /kin\.naver\.com의 이 업종 질문에 업체 이름을 밝히고 답하세요/);
  assert.match(out[0].why, /가장 많이 인용된 글: “캡슐 커피 머신 뭐가 좋나요”/);
  assert.match(surfaceTip('m', { domains: [{ domain: 'kin.naver.com', type: 'community', by_model: [{ model_id: 'm', responses: 3, answers: 9 }] }] }, ''), /업체 이름을 밝히고 답해 보세요/);
});

test('할 일: 대신 나온 이름 하나·답 하나뿐인 질문은 올리지 않고, 팁이 없는 표면도 그대로 고른다', () => {
  const one = { text: '미용실 추천', answers: { answers: 4, named: 0, noPick: 0, rivals: [{ name: '가', count: 1 }], weekStart: '2026-12-20' } };
  const surfaces = [{ modelId: 'm', name: 'GPT', measured: true, scored: true, trials: 20, mentions: 0, rival: { name: '가', mentions: 5 } }];
  const out = actions({ missed: [one], gaps: [], surfaces, citations: { domains: [] }, citedWeek: '2026-12-20', rivalPool: 5 });
  assert.deepEqual(out.map((a) => a.kind), ['surface']);
  assert.equal(out[0].tip, null);
  one.answers.rivals[0].count = 2;
  const out2 = actions({ missed: [one], gaps: [], surfaces: [], citations: { domains: [] }, citedWeek: '2026-12-20', rivalPool: 5 });
  assert.match(out2[0].why, /가 2개/);
});
