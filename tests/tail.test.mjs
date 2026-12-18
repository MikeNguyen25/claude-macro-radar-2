import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tailAlerts, tailThreshold, TAIL_RATIO } from '../src/ui/lib/tail.js';

const live = [
  { a: 'brent', h: '1m', pt: 0.1762, ptBase: 0.1273, k: 0.095 },
  { a: 'usdvnd', h: '1m', pt: 0.2045, ptBase: 0.087, k: 0.005 },
  { a: 'vni', h: '1m', pt: 0.1231, ptBase: 0.1199, k: 0.065 },
  { a: 'btc', h: '3m', pt: 0.3, ptBase: 0.1, k: 0.4 },
  { a: 'x', h: '1m', pt: null, ptBase: 0.1, k: 0.1 },
  { a: 'y', h: '1m', pt: 0.2, ptBase: 0, k: 0.1 },
  { a: 'edge', h: '1m', pt: 0.13, ptBase: 0.1, k: 0.1 },
];

test('tailAlerts chỉ giữ kỳ 1 tháng có pt ≥ 1,3 × ptBase, tỷ lệ lớn nhất trước', () => {
  assert.equal(TAIL_RATIO, 1.3);
  const r = tailAlerts(live);
  assert.deepEqual(r.map((x) => x.a), ['usdvnd', 'brent', 'edge']);
  assert.ok(Math.abs(r[0].ratio - 0.2045 / 0.087) < 1e-12);
  assert.deepEqual(tailAlerts(live, { hz: '3m' }).map((x) => x.a), ['btc']);
  assert.deepEqual(tailAlerts([]), []);
  assert.deepEqual(tailAlerts(undefined), []);
});

test('tailThreshold: giá theo % giảm, lợi suất theo điểm cơ bản', () => {
  assert.ok(Math.abs(tailThreshold('price', 0.095).drop - (1 - Math.exp(-0.095))) < 1e-12);
  assert.equal(tailThreshold('yield', 0.3).bp, 30);
  assert.equal(tailThreshold('price', null), null);
});
