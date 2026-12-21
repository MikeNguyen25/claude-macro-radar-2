// Kiểm thử tương quan lợi suất ngày (src/ui/lib/corr.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pearson, commonCloses, pairCorr, corrMatrix } from '../src/ui/lib/corr.js';

const days = (n, start = '2025-01-01') => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10));

test('pearson: cùng chiều 1, ngược chiều −1, không biến động null', () => {
  assert.equal(pearson([1, 2, 3, 4], [2, 4, 6, 8]), 1);
  assert.equal(pearson([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
  assert.equal(pearson([1, 2], [1, 2]), null);
});

test('commonCloses chỉ giữ ngày cả hai cùng có giá', () => {
  const A = { d: ['2025-01-01', '2025-01-02', '2025-01-03'], c: [1, 2, 3] };
  const B = { d: ['2025-01-02', '2025-01-03', '2025-01-04'], c: [5, null, 7] };
  assert.deepEqual(commonCloses(A, B), { d: ['2025-01-02'], a: [2], b: [5] });
});

test('pairCorr: lợi suất giống nhau cho 1, chuỗi lợi suất dùng chênh lệch', () => {
  const d = days(200);
  const rets = d.map((_, i) => Math.sin(i * 1.7) * 0.02);
  let p = 100; const c = rets.map((r) => (p *= Math.exp(r)));
  const A = { d, c };
  const B = { d, c: c.map((x) => x * 3) };
  const r = pairCorr(A, B, { n: 90 });
  assert.ok(Math.abs(r.r - 1) < 1e-12);
  assert.equal(r.n, 90);
  assert.equal(r.to, d[199]);
  assert.equal(r.from, d[109]);
  // lợi suất trái phiếu: mức = 4 + 10 × lợi suất tích lũy → chênh lệch tỉ lệ với log lợi suất
  let y = 4; const Y = { d, c: rets.map((x) => (y += x * 10)) };
  assert.ok(Math.abs(pairCorr(A, Y, { kindB: 'yield' }).r - 1) < 1e-9);
  // cửa sổ trước đó kết thúc đúng ngày đầu của cửa sổ hiện tại
  const prev = pairCorr(A, B, { window: 'prev' });
  assert.equal(prev.to, d[109]);
  assert.equal(prev.n, 90);
});

test('pairCorr: cùng kỳ năm trước thiếu số liệu thì r null kèm số phiên', () => {
  const d = days(200, '2025-10-01');
  const c = d.map((_, i) => 100 + Math.sin(i));
  const r = pairCorr({ d, c }, { d, c: c.map((x) => x + 1) }, { window: 'year' });
  assert.equal(r.r, null);
  assert.equal(r.n, 0);
  const d2 = days(500, '2024-06-01');
  const c2 = d2.map((_, i) => 100 + Math.sin(i) + i * 0.01);
  const y = pairCorr({ d: d2, c: c2 }, { d: d2, c: c2 }, { window: 'year' });
  assert.equal(y.to, '2024-10-13');
  assert.ok(Math.abs(y.r - 1) < 1e-12);
});

test('corrMatrix: mỗi cặp tính một lần, tra được hai chiều', () => {
  const d = days(150);
  const mk = (id, f) => ({ id, d, c: d.map((_, i) => 100 + f(i)) });
  const m = corrMatrix([mk('a', (i) => Math.sin(i)), mk('b', (i) => Math.sin(i) * 2), mk('c', (i) => -Math.sin(i))]);
  assert.equal(m.pairs.length, 3);
  assert.equal(m.get('a', 'b'), m.get('b', 'a'));
  assert.ok(m.get('a', 'b').now.r > 0.99);
  assert.ok(m.get('a', 'c').now.r < -0.99);
});
