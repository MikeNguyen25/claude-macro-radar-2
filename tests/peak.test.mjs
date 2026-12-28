// Kiểm thử đỉnh 52 tuần và mức sụt sâu nhất (src/ui/lib/peak.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { high52, maxDrawdown, mergedPoints, gap } from '../src/ui/lib/peak.js';

const days = (n, start) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10));
const near = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('gap: giá theo tỷ lệ, lợi suất theo điểm cơ bản', () => {
  near(gap(90, 100, 'price'), -0.1);
  near(gap(4.1, 4.5, 'yield'), -40, 1e-9);
});

test('high52: chỉ xét 365 ngày gần nhất, đỉnh cũ hơn bị bỏ', () => {
  const d = days(400, '2025-01-01');
  const c = d.map((_, i) => 100 + i * 0.1);
  c[10] = 500;                       // đỉnh ngoài cửa sổ 52 tuần
  c[200] = 200;                      // đỉnh trong cửa sổ
  c[399] = 150;
  const k = high52({ d, c }, 'price');
  assert.equal(k.high, 200);
  assert.equal(k.highDate, d[200]);
  assert.equal(k.daysSince, 199);
  near(k.fromHigh, 150 / 200 - 1);
  assert.equal(k.full, true);
  assert.equal(k.n, 365);
  assert.equal(k.low, c[35]);       // ngày đầu của cửa sổ (giá tăng dần)
});

test('high52: bỏ giá thiếu; lịch sử ngắn thì full = false; phiên cuối là đỉnh thì daysSince 0', () => {
  const d = days(30, '2026-01-01');
  const c = d.map((_, i) => 10 + i);
  c[5] = null;
  const k = high52({ d, c }, 'price');
  assert.equal(k.full, false);
  assert.equal(k.daysSince, 0);
  assert.equal(k.fromHigh, 0);
  assert.equal(k.n, 29);
  assert.equal(high52({ d: ['2026-01-01'], c: [1] }, 'price'), null);
});

test('mergedPoints: giá cuối tháng chỉ lấy trước ngày đầu của chuỗi ngày', () => {
  const hs = { d: ['2026-02-02', '2026-02-03'], c: [5, 6], md: ['2025-12-31', '2026-01-31', '2026-02-28'], mc: [3, 4, 6] };
  const { pts, dailyFrom } = mergedPoints(hs);
  assert.deepEqual(pts, [['2025-12-31', 3], ['2026-01-31', 4], ['2026-02-02', 5], ['2026-02-03', 6]]);
  assert.equal(dailyFrom, '2026-02-02');
});

test('maxDrawdown: tìm đúng đỉnh, đáy, ngày hồi lại và mức đang sụt', () => {
  const md = ['2019-12-31', '2021-06-30', '2022-06-30', '2023-06-30', '2024-06-30'];
  const mc = [1000, 100, 40, 120, 90];     // đỉnh 2019 nằm ngoài 5 năm
  const d = days(10, '2025-01-01');
  const c = [90, 95, 130, 110, 100, 104, 108, 112, 117, 117];
  const m = maxDrawdown({ d, c, md, mc }, 'price', 5);
  assert.equal(m.from, '2021-06-30');
  assert.equal(m.peakDate, '2021-06-30');
  assert.equal(m.troughDate, '2022-06-30');
  near(m.dd, -0.6);
  assert.equal(m.recoveredDate, '2023-06-30');
  assert.equal(m.curPeakDate, d[2]);
  near(m.cur, 117 / 130 - 1);
  assert.equal(m.dailyFrom, d[0]);
  assert.equal(m.full, true);
});

test('maxDrawdown: lợi suất tính theo điểm cơ bản; chưa hồi lại thì recoveredDate null', () => {
  const d = days(5, '2026-03-01');
  const c = [4.0, 4.6, 4.1, 3.9, 4.2];
  const m = maxDrawdown({ d, c, md: [], mc: [] }, 'yield', 5);
  near(m.dd, -70, 1e-9);
  assert.equal(m.peakDate, d[1]);
  assert.equal(m.troughDate, d[3]);
  assert.equal(m.recoveredDate, null);
  near(m.cur, -40, 1e-9);
  assert.equal(m.full, false);
});

test('maxDrawdown: chuỗi chỉ tăng thì không có lần sụt, đang ở đỉnh', () => {
  const d = days(20, '2026-01-01');
  const m = maxDrawdown({ d, c: d.map((_, i) => 1 + i), md: [], mc: [] }, 'price');
  assert.equal(m.dd, 0);
  assert.equal(m.cur, 0);
  assert.equal(m.recoveredDate, null);
});
