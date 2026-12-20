import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/report.js';
import { mockFetch } from '../src/mock.js';

test('진단서: 가짜 응답으로 한 장 만들기', async () => {
  const r = await buildReport(mockFetch, 'ex-me');
  assert.equal(r.entity.name, '예시치과');
  assert.equal(r.measuredWeek, '2026-12-13');
  assert.deepEqual(r.rankMove, { from: 4, to: 3, week: '2026-12-13' });
  // Gemini 칸은 trials 0 → 측정 안 됨(0이 아니라 null)
  const gem = r.surfaces.find((s) => s.name === 'Gemini');
  assert.equal(gem.measured, false);
  assert.equal(gem.mentions, null);
  // 네이버 AI 브리핑: 답 36개 중 0번, 최다 경쟁자 예시B치과 14번
  const nb = r.surfaces.find((s) => s.name === '네이버 AI 브리핑');
  assert.deepEqual([nb.trials, nb.mentions, nb.rival.name, nb.rival.mentions], [36, 0, '예시B치과', 14]);
  // 4주 동안 나온 q-best는 놓친 질문이 아니다
  assert.deepEqual(r.missed.map((q) => q.slug), ['q-price', 'q-night', 'q-kids']);
  assert.equal(r.missed[0].answers.named, 0);
  assert.equal(r.missed[0].answers.answers, 5);
  // 내가 인용된 blog.naver.com은 빈 출처에서 빠진다
  assert.ok(!r.gaps.some((g) => g.domain === 'blog.naver.com'));
  assert.equal(r.gaps[0].domain, 'modoodoc.example');
  assert.deepEqual(r.actions.map((a) => a.kind), ['question', 'source', 'surface']);
  assert.match(r.actions[2].title, /네이버 AI 브리핑/);
});

test('측정 안 된 업체는 unmeasured', async () => {
  const gr = async () => ({ entity: { id: 'x', slug: 'x', name: 'X' }, categories: [], runs: [] });
  const r = await buildReport(gr, 'x');
  assert.equal(r.unmeasured, true);
});
