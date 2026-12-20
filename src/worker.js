// AI 노출 진단서 서버. GenRank.com API v2를 서버에서만 부르고(키는 비밀 값), 한 업체의 진단서 한 장을 만든다.
import { buildReport } from './report.js';
import { mockFetch } from './mock.js';

const API = 'https://www.genrank.com/api/v2';
const REPORT_TTL = 6 * 3600; // 한국 지수는 주 1회 갱신이라 6시간 캐시면 충분하다
const SEARCH_TTL = 24 * 3600;
const KEY = 'v11:'; // 캐시 판: 진단서 모양이 바뀌면 올려 옛 캐시를 버린다
const QUOTA_FLOOR = 20; // 마지막으로 본 하루 남은 호출이 이보다 적으면 1시간 동안 새 검색·진단을 멈추고 캐시만 내준다

export class ApiError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

// GenRank 호출 하나. ctx.quota에 가장 낮게 본 하루 남은 호출 수를 모은다.
export function makeClient(env, ctx) {
  return async function gr(path, params = {}) {
    if (env.MOCK) return mockFetch(path, params);
    const u = new URL(API + path);
    u.searchParams.set('language', 'ko');
    for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
    const r = await fetch(u, {
      headers: { Authorization: `Bearer ${env.GENRANK_API_KEY}` },
      redirect: 'manual',
    });
    const q = r.headers.get('X-Quota-Remaining');
    if (q != null) ctx.quota = Math.min(ctx.quota ?? Infinity, Number(q));
    if (r.ok) return r.json();
    const body = await r.json().catch(() => ({}));
    // redirected_to가 id 글자이든 {id} 객체이든 화면에는 {id}로 넘긴다.
    if (r.status === 301) throw new ApiError(301, 'MOVED', { to: typeof body.redirected_to === 'string' ? { id: body.redirected_to } : body.redirected_to });
    throw new ApiError(r.status, body.code || 'UPSTREAM', {
      retryAfter: Number(r.headers.get('Retry-After')) || undefined,
    });
  };
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function fail(e) {
  if (!(e instanceof ApiError)) {
    console.error(e);
    return json({ code: 'INTERNAL' }, 500);
  }
  const status = [301, 404, 410, 429, 503].includes(e.status) ? (e.status === 301 ? 200 : e.status) : 502;
  return json({ code: e.code, retryAfter: e.retryAfter, to: e.to }, status);
}

async function search(env, q) {
  q = (q || '').trim();
  // 홈페이지 주소를 넣으면 https://·www.·경로를 떼고 주소 앞부분(starbucks.co.kr → starbucks)으로 찾고, 홈페이지가 같은 곳을 맨 앞에 둔다.
  const host = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/:?#]\S*)?$/i.exec(q)?.[1].toLowerCase() || null;
  if (host) q = host.split('.')[0];
  if (q.length < 2 || q.length > 100) return json({ code: 'BAD_QUERY' }, 400);
  const key = KEY + 's:' + (host || q.toLowerCase());
  const hit = await env.CACHE.get(key, 'json');
  if (hit) return json(hit);
  if (await quotaLow(env)) return json({ code: 'QUOTA_LOW' }, 503);
  const ctx = {};
  const r = await makeClient(env, ctx)('/entities/search', { q, limit: 8 }).finally(() => saveQuota(env, ctx));
  const want = q.toLowerCase().replace(/\s+/g, '');
  const flat = (it) => it.name.toLowerCase().replace(/\s+/g, '');
  const exact = (it) => flat(it) === want;
  const has = (it) => flat(it).includes(want); // 이름에 검색어가 든 곳을, 이름만 비슷한 곳보다 위로
  const site = (it) => !!host && (it.website || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0].toLowerCase() === host;
  const out = {
    items: (r.entities || r.results || []).map((e) => ({
      id: e.id,
      slug: e.slug,
      name: e.name,
      website: e.website || null,
      categories: (e.categories || []).map((c) => c.name_ko),
      mentions4w: e.score_summary?.mentions_4w ?? null,
      trials4w: e.score_summary?.trials_4w ?? null,
    }))
      // 홈페이지가 넣은 주소와 같은 곳, 이름이 검색어와 똑같은 곳 먼저, 그다음 이름에 검색어가 든 곳, 그다음 최근 4주 AI 답에 이름이 나온 곳(진단할 숫자가 있는 곳). 같은 무리 안에서는 GenRank가 준 순서를 지킨다.
      // 주소로 찾을 때는 주소 앞부분이 이름에 든 곳이 지점·제품 행으로 많아서, 그 무리 대신 최근 4주 AI 답에 이름이 많이 나온 순으로 둔다.
      .map((it, i) => ({ it, i }))
      .sort((a, b) => site(b.it) - site(a.it) || exact(b.it) - exact(a.it)
        || (host ? (b.it.mentions4w ?? 0) - (a.it.mentions4w ?? 0) : has(b.it) - has(a.it) || ((b.it.mentions4w ?? 0) > 0) - ((a.it.mentions4w ?? 0) > 0))
        || a.i - b.i)
      .map(({ it }) => it),
  };
  // 홈페이지가 그 주소인 곳이 없으면 주소 앞부분 이름으로만 찾은 결과임을 화면에 알린다(GenRank에 홈페이지가 비어 있는 업체가 많다).
  if (host && !out.items.some(site)) out.byName = q;
  await env.CACHE.put(key, JSON.stringify(out), { expirationTtl: SEARCH_TTL });
  return json(out);
}

async function saveQuota(env, ctx) {
  if (ctx.quota != null && Number.isFinite(ctx.quota))
    await env.CACHE.put('quota', String(ctx.quota), { expirationTtl: 3600 });
}

// 마지막으로 본 하루 남은 호출 수(1시간 동안 기억)가 바닥 아래면 새 호출을 멈춘다.
async function quotaLow(env) {
  const left = await env.CACHE.get('quota');
  return left != null && Number(left) < QUOTA_FLOOR;
}

async function report(env, id, cat) {
  if (!/^[\w.-]{1,120}$/.test(id) || (cat && !/^[\w-]{1,120}$/.test(cat))) return json({ code: 'BAD_ID' }, 400);
  const key = KEY + 'r:' + id + (cat ? ':' + cat : '');
  const hit = await env.CACHE.get(key, 'json');
  if (hit) return json(hit);
  if (await quotaLow(env)) return json({ code: 'QUOTA_LOW' }, 503);
  const ctx = {};
  // 오류로 끝나도 마지막으로 본 남은 호출 수는 기억한다
  const out = await buildReport(makeClient(env, ctx), id, cat).finally(() => saveQuota(env, ctx));
  out.generatedAt = new Date().toISOString();
  await env.CACHE.put(key, JSON.stringify(out), { expirationTtl: REPORT_TTL });
  return json(out);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/api/search') return await search(env, url.searchParams.get('q'));
      const m = url.pathname.match(/^\/api\/report\/([^/]+)$/);
      if (m) return await report(env, decodeURIComponent(m[1]), url.searchParams.get('cat') || '');
      return json({ code: 'NOT_FOUND' }, 404);
    } catch (e) {
      return fail(e);
    }
  },
};
