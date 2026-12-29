// Kiểm thử so sánh hai tài sản quy về 100 (src/ui/lib/compare.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePair, defaultPeer, comparable, CMP_RANGES } from '../src/ui/lib/compare.js';

const days = (n, start, step = 1) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * step * 864e5).toISOString().slice(0, 10));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('normalizePair 3 tháng: cả hai bắt đầu ở 100, lợi suất kỳ và chênh lệch đúng', () => {
  const d = days(200, '2026-01-01');
  const a = { d, c: d.map((_, i) => 100 + i) };            // tăng đều
  const b = { d, c: d.map((_, i) => 50 + i * 0.1) };
  const r = normalizePair(a, b, '3m');
  assert.equal(r.end, d[199]);
  assert.equal(r.start, d[199 - 91]);
  assert.equal(r.clipped, false);
  near(r.a.y[0], 100);
  near(r.b.y[0], 100);
  near(r.a.ret, (100 + 199) / (100 + 108) - 1);
  near(r.b.ret, (50 + 19.9) / (50 + 10.8) - 1);
  near(r.diff, r.a.ret - r.b.ret);
  assert.equal(r.a.x.length, 92);
});

test('normalizePair: lịch khác nhau thì lấy phiên cuối ≤ mốc đầu; phiên cuối chung là phiên sớm hơn', () => {
  const da = days(400, '2025-12-01');                       // 7 ngày một tuần, tới 2027-01-04
  const db = days(150, '2026-08-03', 2);                    // cách ngày, tới 2027-05-…
  const a = { d: da, c: da.map((_, i) => 10 + i) };
  const b = { d: db, c: db.map((_, i) => 200 + i) };
  const r = normalizePair(a, b, '3m');
  assert.equal(r.end, da[399]);
  const start = Date.parse(`${r.start}T00:00:00Z`);
  assert.ok(Date.parse(`${r.b.baseDate}T00:00:00Z`) <= start);
  assert.ok(Date.parse(`${r.b.lastDate}T00:00:00Z`) <= Date.parse(`${r.end}T00:00:00Z`));
  near(r.b.y[0], 100);
  assert.ok(r.b.x[0] >= Math.round(start / 864e5));         // điểm gốc vẽ tại mốc đầu, không lùi xa hơn
});

test('normalizePair 5 năm: dùng giá cuối tháng; chuỗi ngắn thì dời mốc và báo clipped', () => {
  const md = days(30, '2024-07-31', 30);
  const a = { d: [], c: [], md, mc: md.map((_, i) => 1 + i) };
  const lm = days(120, '2018-01-31', 30);
  const b = { d: [], c: [], md: lm, mc: lm.map(() => 7) };
  const r = normalizePair(a, b, '5y');
  assert.equal(r.clipped, true);
  assert.equal(r.start, md[0]);
  near(r.a.ret, 30 - 1);
  near(r.b.ret, 0);
});

test('normalizePair: bỏ giá thiếu hoặc không dương; thiếu số liệu thì null', () => {
  const d = days(120, '2026-01-01');
  const c = d.map((_, i) => (i === 50 ? null : i === 60 ? 0 : 10 + i));
  const r = normalizePair({ d, c }, { d, c: d.map(() => 5) }, '3m');
  assert.ok(r.a.y.every(Number.isFinite));
  assert.equal(normalizePair({ d: [d[0]], c: [1] }, { d, c }, '1y'), null);
  assert.equal(normalizePair({ d, c }, { d, c }, 'xx'), null);
});

test('defaultPeer và comparable', () => {
  const ids = ['btc', 'gold', 'spx', 'ndq', 'vni'];
  assert.equal(defaultPeer('btc', 'crypto', ids), 'gold');
  assert.equal(defaultPeer('spx', 'us_eq', ids), 'ndq');
  assert.equal(defaultPeer('vni', 'vn', ids), 'spx');
  assert.equal(defaultPeer('gold', 'cmd_fx', ['gold']), null);
  assert.equal(comparable({ kind: 'yield' }), false);
  assert.equal(comparable({ kind: 'price' }), true);
  assert.deepEqual(Object.keys(CMP_RANGES), ['3m', '1y', '5y']);
});
