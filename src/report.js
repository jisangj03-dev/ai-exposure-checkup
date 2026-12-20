// 진단서 한 장을 만든다. GenRank.com이 준 값과, 그 원래 답변에서 이 앱이 센 횟수(답 몇 개 중 몇 번)만 쓴다. 다시 가중하거나 새 지수를 만들지 않는다.
// 요청: overview 1 + matrix·detail·questions·citations 4 + 놓친 질문 답변 1(하루 한도는 질문 수만큼, 최대 6) + 지역 이름 1 = 하루 한도로 최대 12. 순위 밖 업체는 overview 1 + rankings 1.

const weekKo = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일 주` : '');

const TYPE_KO = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '업체 목록', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

// 맨 위 업종(level 1: 제품·조직 등)은 AI별 성적·추이가 비어 오므로, 아래 업종이 있으면 그것만 쓴다.
export const usableCats = (cats) => (cats.some((c) => c.level > 1) ? cats.filter((c) => c.level > 1) : cats);

// 고른 업종이 있으면 그것. 없으면 최근 4주 이름이 가장 많이 나온 업종의 3분의 1 이상 나온 업종 가운데 가장 좁은 것
// (스타벅스: 식품보다 커피), 같은 깊이면 이름이 많이 나온 순, 그다음 질문 수.
export function pickCategory(cats, key) {
  const pool = usableCats(cats);
  const top = Math.max(...pool.map((c) => c.mentions_4w ?? 0));
  return cats.find((c) => c.key === key) ||
    pool
      .filter((c) => (c.mentions_4w ?? 0) * 3 >= top) // 가장 많은 곳의 3분의 1 이상(리안헤어: 미용실 32 · 뷰티 및 미용 서비스 68)
      .sort((a, b) => b.level - a.level || (b.mentions_4w ?? 0) - (a.mentions_4w ?? 0) || (b.questions ?? 0) - (a.questions ?? 0))[0];
}

// API가 주는 AI 이름 가운데 영문인 것을 화면 말로 바꾼다.
const AI_KO = { 'Naver AI Briefing': '네이버 AI 브리핑', 'Naver AI Tab': '네이버 AI 탭', 'Google AI Overviews': '구글 AI 개요' };
export const aiKo = (n) => AI_KO[n] || n;

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// 업체가 아닌 이름: 플랫폼·쇼핑몰, 원두 산지, 원두 같은 일반 명사. AI 답과 순위 행에 섞여 나오지만 손님이 고르는 가게가 아니다.
const PLATFORM = /^(네이버|카카오|구글|google|naver|kakao|쿠팡|coupang|배달의민족|배민|요기요|당근|인스타그램|instagram|유튜브|youtube|야놀자|여기어때|11번가|지마켓|g마켓|옥션|무신사|에이블리|지그재그)/i;
const ORIGIN = /(브라질|콜롬비아|에티오피아|케냐|과테말라|코스타리카|인도네시아|베트남|자메이카|하와이|예멘|brazil|colombia|ethiopia|kenya|guatemala)/i;
const GENERIC = /(coffee ?bean|원두)/i;
export const notBusiness = (name) => PLATFORM.test(String(name || '').trim()) || ORIGIN.test(name || '') || GENERIC.test(name || '');

// 우리 이름 뒤에 아무것도 없거나 지점 표시(○○점·호점·본점·매장)만 붙은 이름이면 우리 지점이다. '스타벅스 호환 캡슐' 같은 제품은 아니다.
export const isBranch = (name, own) => {
  const n = norm(name);
  return own.some((o) => o.length >= 2 && n.startsWith(o) && /^(.*(점|매장))?$/.test(n.slice(o.length)));
};

// 여러 낱말 이름은 첫 낱말을 브랜드로 본다: '바리스타룰스 플란넬드립 라떼' → '바리스타룰스', '고정현헤어 청라 1호점' → '고정현헤어'.
// 첫 낱말이 한글이 아니거나('Round Lab'·'La Roche-Posay'는 여러 낱말이 한 브랜드), 한 글자이거나, 일반 말(카페·커피·헤어)·동네 이름(강남·홍대·○○역)이면 묶지 않고 이름 그대로 쓴다.
// ponytail: 동네 이름은 자주 나오는 것만 적은 목록이라, 목록 밖 동네로 시작하는 두 가게가 한 이름으로 묶일 수 있다.
const LEAD = /^(카페|커피|더|닥터|헤어|미용실|뷰티|살롱|salon|치과|병원|의원|한의원|서울|부산|대구|인천|광주|대전|울산|세종|경기|제주|강남|강북|강서|강동|서초|송파|홍대|신촌|명동|건대|잠실|청라|분당|판교|일산|수원|성수|합정|연남|이태원|압구정|청담|신사|역삼|선릉|논현|종로|여의도|목동|노원|마포|용산|성남|부천|안양|해운대|서면|동성로)$|(역|동|구|시)$/i;
export const brandOf = (name) => {
  const s = String(name || '').trim();
  const w = s.split(/\s+/);
  return w.length > 1 && /^[가-힣]{2,}$/.test(w[0]) && !LEAD.test(w[0]) ? w[0] : s;
};

// 경쟁자로 셀 순위 행: 우리, 우리 이름으로 시작하거나 우리 이름의 앞부분인 행(지점·제품·본사), 업체 아닌 이름,
// 더 짧은 다른 행 이름으로 시작하는 행(그 업체의 지점·제품: '모모스커피 스페셜티 아메리카노 스틱')을 뺀다.
export function rivalRows(rows, entityId, names = []) {
  const own = names.map(norm).filter((x) => x.length >= 2);
  const me = rows.find((r) => r.id === entityId) || rows.find((r) => r.pinned);
  return rows.filter((r) => {
    const n = norm(r.name);
    if (r === me || n.length < 2 || notBusiness(r.name)) return false;
    if (own.some((o) => n.startsWith(o) || o.startsWith(n))) return false;
    return !rows.some((x) => x !== r && norm(x.name).length >= 2 && norm(x.name).length < n.length && n.startsWith(norm(x.name)));
  });
}

// 업체 이름·별칭 가운데 답 글에 나온 첫 이름(두 글자 이상만 본다).
export function nameIn(text, names) {
  const t = norm(plain(text || ''));
  return names.find((n) => norm(n).length >= 2 && t.includes(norm(n))) || null;
}

// 매트릭스에서 표면(AI)마다 우리 칸과 그 표면에서 가장 많이 나온 경쟁자를 뽑는다.
export function surfaceCells(matrix, entityId, names = []) {
  const rows = matrix.rows || [];
  const me = rows.find((r) => r.id === entityId) || rows.find((r) => r.pinned);
  const others = rivalRows(rows, entityId, names);
  return (matrix.surfaces || []).map((s, i) => {
    const cell = me?.cells?.[i];
    let rival = null;
    for (const r of others) {
      const c = r.cells?.[i];
      if (c && c.mentions > 0 && (!rival || c.mentions > rival.mentions)) rival = { name: brandOf(r.name), id: r.id, mentions: c.mentions };
    }
    const measured = cell && cell.trials > 0;
    return {
      modelId: s.model_id,
      name: aiKo(s.name),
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
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [글](주소) → 글
    .replace(/\[\d+(?:[.,]\s*\d+)*\]/g, '') // [2] · [1.2.6] · [1, 2, 3] 각주
    .replace(/https?:\/\/\S+/g, '') // 맨 주소
    .replace(/\b(?=\w*[A-Za-z])(?=\w*\d)\w*_\w*\b/g, '') // JsAw_32 같은 링크 조각(영문·숫자·밑줄)
    .replace(/(^|\s)[*-]\s+(?=\S)/g, '$1') // 글머리 기호
    .replace(/\*\*/g, '')
    .replace(/:?-{3,}:?/g, ' ') // 표 구분 줄(:---)
    .replace(/#{1,6} |\|[-| ]*\||\|/g, ' ');
}

const clean = (text) => plain(text || '').replace(/\s+/g, ' ').trim();

// 답 글 안에서 이름들 가운데 실제로 적힌 첫 위치(띄어쓰기·대소문자 무시, 두 글자 이상). 없으면 -1.
export function findName(text, names) {
  let best = -1;
  for (const n of names || []) {
    const chars = [...String(n || '').replace(/\s+/g, '')];
    if (chars.length < 2) continue;
    const m = new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'i').exec(text);
    if (m && (best < 0 || m.index < best)) best = m.index;
  }
  return best;
}

// 원래 답변 글에서 이름 주변을 짧게 자른다(앞 40자, 모두 110자). 이름을 못 찾으면 글 맨 앞.
export function quoteAround(text, name) {
  if (!text) return null;
  text = clean(text);
  const i = findName(text, [].concat(name || []));
  const at = i < 0 ? 0 : Math.max(0, i - 40);
  const s = text.slice(at, at + 110).trim();
  return (at > 0 ? '…' : '') + s + (at + 110 < text.length ? '…' : '');
}

// 한 질문의 이번 주 원래 답변들에서 우리 이름이 나왔는지, 누가 나왔는지 센다.
// 우리 이름: 답 글 안에 이름·별칭이 적혔거나, GenRank가 그 답에서 우리 개체를 뽑은 것(글에 그대로 없으면 inText:false).
// 대신 나온 이름: GenRank가 답에서 뽑은 개체 가운데 이 업종 순위 행(rows)에 든 이름만, 지점·제품은 브랜드(더 짧은 순위 행 또는 첫 낱말)로 묶는다.
// 센 값은 그 브랜드·개체 이름이 글에 적혔거나 GenRank가 그 답에서 그 개체를 뽑은 답 수(뽑지 않았어도 글에 있으면 센다).
// rows가 없으면(시험) 개체마다 따로 센다.
export function readAnswers(result, entityId, models, names = [], rows = null) {
  const nameOf = new Map((models || []).map((m) => [m.model_id, aiKo(m.name)]));
  const answers = (result.responses || []).filter((r) => r.status === 'ok');
  const own = names.map(norm).filter((x) => x.length >= 2);
  const isMine = (e) => e.id === entityId || isBranch(e.name, own);
  const ownish = (e) => own.some((o) => norm(e.name).startsWith(o)); // 우리 제품·호환품: 우리도 경쟁자도 아님
  const pool = rows ? rivalRows(rows, entityId, names) : null;
  // 개체 → 묶을 업체 {key, name}. 이름이 앞에 붙는 가장 짧은 순위 행을 먼저 본다(지점·제품을 업체로 묶음).
  // 경쟁자로 셀 행이 아니거나(산지·플랫폼·우리 지점) 업체가 아닌 이름이면 null.
  const rowOf = (e) => {
    if (notBusiness(e.name)) return null;
    if (!pool) return { key: e.id || norm(e.name), name: e.name };
    const n = norm(e.name);
    const pre = rows.filter((x) => norm(x.name).length >= 2 && n.startsWith(norm(x.name))).sort((a, b) => a.name.length - b.name.length)[0];
    const r = pre || rows.find((x) => x.id === e.id);
    if (!r || !pool.includes(r)) return null;
    const b = brandOf(r.name);
    return own.includes(norm(b)) ? null : { key: norm(b), name: b };
  };
  const rivals = new Map(); // key → {name, alts: 답에서 뽑힌 개체 이름들}
  const texts = [], picked = [];
  let named = 0, noPick = 0;
  const perModel = answers.map((r) => {
    const text = clean(r.response_text);
    texts.push(text);
    const ents = [...(r.entities || [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    const mineEnts = ents.filter(isMine);
    const ownNames = [...mineEnts.map((e) => e.name), ...names];
    const inText = findName(text, ownNames) >= 0;
    const mine = inText || mineEnts.length > 0;
    if (mine) named++;
    else if (!ents.length) noPick++; // 업체를 하나도 고르지 않은 답(되묻기·일반 안내)
    const seen = new Set();
    let top = null;
    for (const e of ents) {
      if (isMine(e) || ownish(e)) continue;
      const g0 = rowOf(e);
      if (!g0 || g0.key === entityId || seen.has(g0.key)) continue;
      seen.add(g0.key);
      if (!top && findName(text, [e.name, g0.name]) >= 0) top = e;
      const g = rivals.get(g0.key) || { name: g0.name, alts: new Set() };
      g.alts.add(e.name);
      rivals.set(g0.key, g);
    }
    picked.push(seen);
    return {
      model: nameOf.get(r.model_id) || r.model_id,
      mine,
      inText: mine ? inText : null,
      // 우리 이름이 글에 있으면 그 주변, 없으면 글에 실제로 적힌 대신 나온 업체 주변. 둘 다 없으면 글 맨 앞.
      quote: quoteAround(r.response_text, inText ? ownNames : top ? [top.name, rowOf(top).name] : null),
    };
  });
  // 횟수 = 그 이름(브랜드나 뽑힌 개체 이름)이 글에 적혔거나 GenRank가 그 답에서 뽑은 답의 수. 한 답에 한 번.
  const counted = [...rivals].map(([key, g]) => ({
    name: g.name,
    count: texts.filter((t, i) => picked[i].has(key) || findName(t, [g.name, ...g.alts]) >= 0).length,
  }));
  return {
    weekStart: result.week_start,
    answers: answers.length,
    named,
    noPick,
    // 답 개수 순, 같으면 먼저 나온 순(Map 순서)
    rivals: counted.sort((a, b) => b.count - a.count).slice(0, 3),
    // 우리 이름이 나온 답을 먼저
    perModel: perModel.sort((a, b) => b.mine - a.mine),
  };
}

// 가게가 정보를 올릴 곳이 아닌 출처: 상품 쇼핑 연결과 앱 장터.
const NOT_PLACE = /(^|\.)(shopping\.naver\.com|smartstore\.naver\.com|brand\.naver\.com|play\.google\.com|apps\.apple\.com|poizon\.com)$/;

// 우리가 손댈 수 없거나 이미 우리 이야기인 출처: 측정 사이트 자신, 쇼핑 연결·앱 장터, 우리 홈페이지,
// 도메인이나 가장 많이 인용된 쪽 주소에 우리 영문 이름(홈페이지 주소 앞부분·영문 별칭, 4글자 이상)이 든 곳, 그 쪽 제목에 우리 이름이 든 곳.
export function ownOrMeta(d, names, website) {
  const host = (website || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:]/)[0].toLowerCase();
  const labels = [host.split('.')[0], ...names.map(norm).filter((n) => /^[a-z0-9-]+$/.test(n))].filter((l) => l.length >= 4);
  if (d.domain === 'genrank.com' || d.domain.endsWith('.genrank.com') || NOT_PLACE.test(d.domain)) return true;
  if (host && (d.domain === host || d.domain.endsWith('.' + host))) return true;
  if (labels.some((l) => d.domain.replace(/[.-]/g, '').includes(l.replace(/-/g, '')))) return true;
  return (d.urls || []).slice(0, 1).some((u) => labels.some((l) => norm(u.url).includes(l)) || nameIn(u.title, names));
}

// 할 일로 올릴 만큼 인용된 출처: 한 주 답 3개 이상.
const MIN_CITED = 3;

// 업종 답변이 많이 인용한 출처 중, GenRank가 집계한 이 업체 이름이 나온 답의 출처(overview sources)에 없는 곳.
// 쇼핑몰·공공 사이트는 가게가 정보를 올릴 곳이 아니라 뺀다. 네이버 지도와 플레이스는 같은 곳이라 한 줄로 친다.
const siteKey = (d) => (/(^|\.)(map|place)\.naver\.com$/.test(d) ? 'naver-place' : d);
// 쪽 제목이 이 업종 질문 낱말과 겹치는지(한쪽 낱말이 다른 쪽에 들어 있어도 겹침으로 봄): 질문 낱말(흔한 말 뺌)과 겹치는 낱말이 있고, 남의 지역 이름이 없어야 한다.
const STOP = new Set(['추천', '추천해', '좋은', '어디', '순위', '비교', '리뷰', '후기', '가격', '제품', '브랜드', '요즘', '정리', '방법', '가성비', '인기', '최고', '베스트', 'top', '어떤', '뭐가', '있을까요', '해줘', '알려줘', '부탁']);
const words = (s) => (String(s || '').toLowerCase().match(/[가-힣a-z0-9]{2,}/g) || []).filter((w) => !STOP.has(w));
const regionBase = (n) => String(n || '').replace(/(특별자치시|특별자치도|광역시|특별시|시|군|구|도)$/, '');
export function topicFit(questionTexts, regionNames = [], myRegionNames = []) {
  const qw = new Set((questionTexts || []).flatMap(words));
  const mine = new Set(myRegionNames.map(regionBase));
  const bases = [...new Set(regionNames.map(regionBase))].filter((b) => b.length >= 2 && !mine.has(b));
  // 지역 이름 뒤가 끝·한글 아님·시군구도역동·에·의일 때만 지역으로 본다('고양이'의 '고양'은 지역이 아니다).
  const away = (t) => bases.some((b) => new RegExp(b + '(?=$|[^가-힣]|[시군구도역동에의])').test(t));
  return (title) => {
    if (!title || away(title)) return false;
    return words(title).some((w) => [...qw].some((q) => w.includes(q) || q.includes(w)));
  };
}

// 가게가 정보를 올릴 만한 출처만 남긴다. 쇼핑·공공, 이미 우리 이름이 나온 답의 출처, 우리 사이트·측정 사이트,
// 경쟁 브랜드 자기 사이트(도메인에 순위 행의 영문 이름, 4글자 이상), 많이 인용된 쪽 제목에 한글이 없는 곳,
// 쪽 제목을 모르는 곳(네이버 지도·플레이스는 예외), fits가 있으면 제목이 이 업종 질문과 안 맞는 곳을 뺀다.
// 인용 수 거르기를 같은 곳 하나로 줄이기보다 먼저 해서, 덜 인용된 지도 주소가 더 인용된 플레이스 주소를 밀어내지 않게 한다.
function placeable(citations, mySources, names, website, rivalNames, fits, min = 0) {
  const rivalLabels = rivalNames.map(norm).filter((x) => /^[a-z0-9.-]{4,}$/.test(x)).map((x) => x.replace(/[.-]/g, ''));
  const away = (d) => rivalLabels.some((l) => d.domain.replace(/[.-]/g, '').includes(l)) || (d.urls?.[0]?.title && !/[가-힣]/.test(d.urls[0].title));
  const mine = new Set((mySources || []).map((s) => siteKey(s.domain)));
  const seen = new Set();
  return (citations?.domains || [])
    .filter((d) => d.responses >= min && d.type !== 'shopping' && d.type !== 'public' && !mine.has(siteKey(d.domain)) && !ownOrMeta(d, names, website))
    .filter((d) => siteKey(d.domain) === 'naver-place' || (d.urls?.[0]?.title && (!fits || fits(d.urls[0].title))))
    .filter((d) => !away(d) && !seen.has(siteKey(d.domain)) && seen.add(siteKey(d.domain)));
}

export function sourceGaps(citations, mySources, n = 5, names = [], website = null, rivalNames = [], fits = null) {
  return placeable(citations, mySources, names, website, rivalNames, fits, MIN_CITED)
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
  // 다른 업체 이름이 대신 나온 질문만 할 일로 올린다(대신 나온 업체가 없으면 손님이 가게를 고르는 질문이 아닐 수 있다).
  // 근거가 이름 하나·답 하나뿐이면 올리지 않는다.
  const m = missed.find((q) => q.answers && q.answers.named === 0 && q.answers.rivals.length > 0
    && (q.answers.rivals.length >= 2 || q.answers.rivals[0].count >= 2));
  if (m) {
    const who = m.answers.rivals.map((r) => `${r.name} ${r.count}개`).join(', ');
    const a = m.answers;
    out.push({
      kind: 'question',
      title: `“${m.text}”에 답하는 글을 만드세요`,
      why: `${weekKo(a.weekStart)} 측정에서 이 질문에 AI 답 ${a.answers}개가 나왔고${a.noPick ? `(그중 ${a.noPick}개는 업체를 고르지 않은 답)` : ''}, 답 글 어디에도 당신 이름은 없었습니다. 대신 나온 이름과 그 이름이 답 글에 적혔거나 GenRank가 그 답에서 뽑은 답 수(이 업종 순위 상위 50곳 가운데, 제품·지점은 브랜드 이름으로): ${who}.`,
    });
  }
  const g = gaps[0];
  if (g) {
    out.push({
      kind: 'source',
      title: g.type === '커뮤니티'
        ? `${g.domain}의 이 업종 질문에 업체 이름을 밝히고 답하세요`
        : `${g.domain}에 ${g.type === '언론' ? '당신 업체를 다룬 글이' : g.type === '백과·자료' ? '당신 업체 항목이' : '당신 업체 정보가'} 있는지 확인하세요`,
      why: `${weekKo(citedWeek)} 이 업종 AI 답 ${g.responses}개가 이 ${g.type === '기타' ? '' : g.type + ' '}사이트를 인용했습니다. GenRank가 집계한 ‘당신 이름이 나온 답의 출처’에는 이 사이트가 없습니다.${g.page?.title ? ` 가장 많이 인용된 글: “${g.page.title}”.` : ''}`,
    });
  }
  const tipOf = (s) => surfaceTip(s.modelId, citations, weekKo(citedWeek), names, website, g?.domain);
  const weakList = surfaces
    .filter((s) => s.measured && s.scored && s.rival && s.mentions < s.rival.mentions)
    // 한 번도 안 나온 표면 먼저, 그다음 경쟁자와 차이가 큰 표면
    .sort((a, b) => (b.mentions === 0) - (a.mentions === 0) || (b.rival.mentions - b.mentions) - (a.rival.mentions - a.mentions));
  const weak = weakList[0];
  if (weak) {
    out.push({
      kind: 'surface',
      title: `${weak.name}에서 밀리고 있습니다`,
      why: `최근 4주 ${weak.name} 답 ${weak.trials}개 중 당신 이름은 ${weak.mentions}번 나왔습니다. 이 업종 순위 상위 행 가운데 당신 지점·업체가 아닌 브랜드 ${rivalPool}곳 중 이 AI 답에 이름이 가장 많이 나온 행은 ${weak.rival.name}, ${weak.rival.mentions}번입니다(같은 브랜드의 다른 행은 더하지 않음).`,
      tip: tipOf(weak),
    });
  }
  return out;
}

// 그 AI가 이 업종 답에서 가장 많이 인용한 사이트(업종 인용 자료, 한 주). 없으면 팁을 붙이지 않는다.
// 받침 있는 글자 뒤엔 '을', 없으면 '를'. 사이트 주소는 끝 도메인을 읽는 소리로(.com 컴·.net 넷·.kr 케이알 → 을, .io 아이오·.me 미·.co 코 → 를).
// 그 밖에 영문·숫자로 끝나면 읽는 소리를 알 수 없어 '을(를)'.
const TLD_EUL = { com: '을', net: '을', kr: '을', org: '를', io: '를', me: '를', co: '를', ai: '를' };
export const eul = (w) => {
  const s = String(w);
  const tld = /\.([a-z]+)$/i.exec(s)?.[1].toLowerCase();
  if (tld && TLD_EUL[tld]) return TLD_EUL[tld];
  const c = s.at(-1)?.charCodeAt(0) ?? 0;
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? '을' : '를';
  return '을(를)';
};

// 답 한 개만 인용한 곳은 근거가 약해 붙이지 않는다.
export function surfaceTip(modelId, citations, week, names = [], website = null, skip = null) {
  let best = null;
  for (const d of citations?.domains || []) {
    if (d.domain === skip || d.type === 'shopping' || d.type === 'public' || ownOrMeta(d, names, website)) continue;
    const b = (d.by_model || []).find((x) => x.model_id === modelId);
    if (b?.responses >= 2 && (!best || b.responses > best.responses)) best = { domain: d.domain, type: d.type, responses: b.responses, answers: b.answers };
  }
  if (!best) return null;
  return `${week ? week + ' ' : ''}이 AI의 이 업종 답${best.answers ? ` ${best.answers}개` : ''} 가운데 ${best.responses}개가 ${best.domain}${eul(best.domain)} 인용했습니다. ${best.type === 'community' ? '그곳의 이 업종 질문에 업체 이름을 밝히고 답해 보세요.' : '그곳에 당신 정보가 있는지부터 보세요.'}`;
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
  const [matrix, detail, cq, cit, rg] = await Promise.all([
    gr(`/categories/${cat.key}/matrix`, { pin: e.id, limit: 50 }),
    gr(`/entities/${encodeURIComponent(e.id)}`),
    gr(`/categories/${cat.key}/questions`, { limit: 200 }),
    gr(`/categories/${cat.key}/citations`, { limit: 20, urls: 1 }),
    // 지역 이름: 지역 순위 표시와, 남의 지역 글을 할 일에서 거르는 데 쓴다.
    gr('/regions').catch(() => ({ regions: [] })),
  ]);
  const regionName = new Map((rg.regions || []).map((x) => [x.id, x.name_ko]));

  const surfaces = surfaceCells(matrix, e.id, names);
  const cand = missedCandidates(cq.questions, detail.questions, 6);
  let missed = cand.map((q) => ({
    slug: q.slug,
    text: q.text,
    intent: q.intent,
    signals: q.signals ? { naverPc: q.signals.naver_pc ?? null, naverMobile: q.signals.naver_mobile ?? null, google: q.signals.google ?? null } : null,
    answers: null,
  }));
  if (cand.length) {
    const bulk = await gr('/questions/results', { slugs: cand.map((q) => q.slug).join(',') });
    // 업종 질문에는 아래 업종 질문도 섞인다(뷰티 서비스 → 발 마사지). 질문 업종이 이 업체의 업종과 하나도 안 겹치면 뺀다.
    const myKeys = new Set([...cats, ...(e.categories || [])].map((c) => c.key));
    for (const r of bulk.results || []) {
      const q = missed.find((x) => x.slug === r.question?.slug);
      if (!q) continue;
      const qc = r.question?.categories || [];
      if (qc.length && !qc.some((k) => myKeys.has(k))) q.offTopic = true;
      else q.answers = readAnswers(r, e.id, r.models, names, matrix.rows || []);
    }
    missed = missed.filter((q) => !q.offTopic);
  }
  // 놓친 질문 = 4주 집계에 없고, 측정 주 답 글에도 이름이 한 번도 없는 질문(GenRank 질문 순위 순, 최대 3).
  // 4주 집계엔 없는데 측정 주 답에 이름이 나온 질문은 따로 둔다(제품·지점 이름으로 나온 경우 등).
  const nearly = missed.filter((q) => (q.answers?.named ?? 0) > 0).slice(0, 3);
  missed = missed.filter((q) => !((q.answers?.named ?? 0) > 0)).slice(0, 3);

  const trend = (ov.trend || []).find((t) => t.category?.key === cat.key)?.points || [];
  const pts = [...trend].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const last = pts.at(-1), prev = pts.at(-2);
  const myRegions = (ov.regions || []).filter((r) => r.category_key === cat.key);
  const rivalNames = rivalRows(matrix.rows || [], e.id, names).map((r) => r.name);
  const fits = topicFit((cq.questions || []).map((q) => q.text).concat(cat.name_ko), [...regionName.values()], myRegions.map((r) => regionName.get(r.region_id)).filter(Boolean));
  const gaps = sourceGaps(cit, ov.sources, 5, names, e.website, rivalNames, fits);
  // 상위 행 가운데 경쟁자로 센 이름 수(같은 브랜드 행은 한 곳).
  const rivalPool = new Set(rivalRows(matrix.rows || [], e.id, names).map((r) => norm(brandOf(r.name)))).size;

  const regions = myRegions.length ? regionRanks(myRegions, cat.key, regionName) : [];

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
    nearly,
    regions,
    actions: actions({ missed, gaps, surfaces, citations: { domains: placeable(cit, ov.sources, names, e.website, rivalNames, fits) }, citedWeek: cit.week_start, rivalPool, names, website: e.website }),
  };
}
