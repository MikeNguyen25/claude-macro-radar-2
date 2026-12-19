// Kiểm thử jobs/splice.py: nối đuôi chuỗi giá bằng nguồn phụ khi nguồn chính lỗi hoặc trễ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const JOBS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'jobs');

/** Gọi extend_tail trong Python, trả [điểm mới, thông tin]; null khi máy không có python3. */
function extend(dates, values, ext, kind = 'price') {
  const code = 'import json,sys; from splice import extend_tail; a=json.load(sys.stdin); print(json.dumps(extend_tail(*a)))';
  const r = spawnSync('python3', ['-c', code], { cwd: JOBS, input: JSON.stringify([dates, values, ext, kind]), encoding: 'utf8' });
  if (r.error) return null;
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const days = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const vals = days.map((_, i) => 100 + i);

test('nối phiên mới khi nguồn phụ khớp nguồn chính', (t) => {
  const r = extend(days, vals, [...days.map((d, i) => [d, vals[i]]), ['2026-12-11', 111]]);
  if (!r) return t.skip('không có python3');
  assert.deepEqual(r[0], [['2026-12-11', 111]]);
  assert.equal(r[1].status, 'đã nối');
  assert.equal(r[1].added, 1);
});

test('không nối khi hai nguồn lệch quá 0,5%', (t) => {
  const r = extend(days, vals, [...days.map((d, i) => [d, vals[i] * 1.01]), ['2026-12-11', 111]]);
  if (!r) return t.skip('không có python3');
  assert.deepEqual(r[0], []);
  assert.equal(r[1].status, 'lệch');
});

test('lợi suất so theo điểm %; không sửa điểm đã có', (t) => {
  const y = days.map((_, i) => 4 + i / 100);
  const ext = [...days.map((d, i) => [d, y[i] + 0.02]), ['2026-12-11', 4.2]];
  const r = extend(days, y, ext, 'yield');
  if (!r) return t.skip('không có python3');
  assert.deepEqual(r[0], [['2026-12-11', 4.2]]);
  assert.ok(r[1].max_diff <= 0.05);
});

test('ít ngày chung thì không tin nguồn phụ', (t) => {
  const r = extend(days, vals, [['2026-12-09', 108], ['2026-12-10', 109], ['2026-12-11', 111]]);
  if (!r) return t.skip('không có python3');
  assert.deepEqual(r[0], []);
  assert.equal(r[1].status, 'ít ngày chung');
});
