// Kiểm thử góc phần tư Việt Nam tạm tính từ số nhập tay (src/ui/lib/vnregime.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manualTrend, vnProvisional, vnProvisionalNote } from '../src/ui/lib/vnregime.js';

const m = (id, d, v) => ({ id, name: id, hist: { d, v }, last: d.length ? { date: d[d.length - 1], value: v[v.length - 1] } : null });
const cpi = (v) => m('vn_cpi', ['2026-10-01', '2026-11-01'], v);
const core = (v) => m('vn_core_cpi', ['2026-10-01', '2026-11-01'], v);
const pmi = (x) => m('vn_pmi', ['2026-11-01'], [x]);

test('manualTrend: so với kỳ cách 3 tháng khi đủ, không thì kỳ sớm nhất', () => {
  const t = manualTrend(m('x', ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01'], [9, 1, 2, 3, 4]));
  assert.equal(t.from.date, '2026-02-01');
  assert.equal(t.dir, 'up');
  assert.equal(manualTrend(cpi([5.09, 3.14])).dir, 'down');
  assert.equal(manualTrend(cpi([3.1, 3.12])).dir, 'flat');
  assert.equal(manualTrend(m('x', ['2026-11-01'], [3])), null);
});

test('vnProvisional: tăng trưởng z dương, CPI và lạm phát cơ bản cùng hạ → tốt, lạm phát hạ', () => {
  const p = vnProvisional({ quadrant: null, growth: 0.964 }, [cpi([5.09, 3.14]), core([4.04, 3.68]), pmi(52.1)]);
  assert.equal(p.quadrant, 'goldilocks');
  assert.equal(p.growthFrom, 'model');
  assert.equal(p.pmi.agrees, true);
  const note = vnProvisionalNote(p);
  assert.match(note, /tạm tính, chưa vào mô hình/);
  assert.match(note, /CPI 5,09% \(10\/2026\) → 3,14% \(11\/2026\)/);
  assert.match(note, /PMI 52,1 điểm \(11\/2026\) cùng chiều/);
});

test('vnProvisional: thiếu z tăng trưởng thì dùng PMI so với 50', () => {
  const p = vnProvisional({ quadrant: null, growth: null }, [cpi([3, 4]), core([3, 3.5]), pmi(48)]);
  assert.equal(p.quadrant, 'stagflation');
  assert.equal(p.growthFrom, 'pmi');
});

test('vnProvisional: trái chiều, thiếu số hoặc mô hình đã xếp thì không tạm tính', () => {
  assert.equal(vnProvisional({ quadrant: null, growth: 1 }, [cpi([3, 4]), core([4, 3])]), null);
  assert.equal(vnProvisional({ quadrant: null, growth: 1 }, []), null);
  assert.equal(vnProvisional({ quadrant: null, growth: 1 }, undefined), null);
  assert.equal(vnProvisional({ quadrant: 'overheat', growth: 1 }, [cpi([3, 4])]), null);
  assert.equal(vnProvisional({ quadrant: null, growth: null }, [cpi([3, 4]), pmi(50)]), null);
  // Một chuỗi đi ngang, chuỗi kia có hướng: theo chuỗi có hướng.
  assert.equal(vnProvisional({ quadrant: null, growth: -0.2 }, [cpi([3, 3.01]), core([3, 2.5])]).quadrant, 'slowdown');
});

test('vnProvisional: đọc được cả doc DB (d, v) lẫn bản trong bundle (hist, last)', () => {
  const doc = (id, d, v) => ({ id, name: id, d, v });
  const p = vnProvisional({ quadrant: null, growth: 0.5 }, [doc('vn_cpi', ['2026-10-01', '2026-11-01'], [5.09, 3.14]), doc('vn_pmi', ['2026-11-01'], [52.1])]);
  assert.equal(p.quadrant, 'goldilocks');
  assert.equal(p.pmi.value, 52.1);
});
