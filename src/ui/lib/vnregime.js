// Góc phần tư Việt Nam tạm tính: khi mô hình thiếu lạm phát Việt Nam, xếp góc từ số nhập tay
// (CPI, lạm phát cơ bản, PMI). Chỉ để hiển thị, không vào mô hình.

export const VN_QUADRANTS = {
  goldilocks: 'Tăng trưởng tốt, lạm phát hạ',
  overheat: 'Tăng trưởng nóng, lạm phát lên',
  stagflation: 'Tăng trưởng yếu, lạm phát lên',
  slowdown: 'Tăng trưởng yếu, lạm phát hạ',
};

export const PROVISIONAL_TAG = 'tạm tính, chưa vào mô hình';

/** Ngưỡng coi là đổi hướng (điểm %): nhỏ hơn thì là đi ngang. */
export const FLAT_PP = 0.05;

const ok = (x) => typeof x === 'number' && Number.isFinite(x);

/**
 * Hướng của một chuỗi nhập tay: so kỳ mới nhất với kỳ cách 3 tháng (thiếu thì kỳ sớm nhất có).
 * @param {{hist?: {d: string[], v: number[]}, d?: string[], v?: number[]}} m bản trong bundle (hist) hoặc doc DB (d, v)
 * @returns {null|{dir: 'up'|'down'|'flat', from: {date: string, value: number}, to: {date: string, value: number}}}
 */
export function manualTrend(m) {
  const d = m?.hist?.d || m?.d || [];
  const v = m?.hist?.v || m?.v || [];
  const pts = d.map((x, k) => ({ date: x, value: v[k] })).filter((p) => ok(p.value));
  if (pts.length < 2) return null;
  const to = pts[pts.length - 1];
  const back = pts.length >= 4 ? pts[pts.length - 4] : pts[0];
  const diff = to.value - back.value;
  return { dir: diff > FLAT_PP ? 'up' : diff < -FLAT_PP ? 'down' : 'flat', from: back, to };
}

/** Kỳ mới nhất của chuỗi nhập tay (bundle có last; doc DB chỉ có d, v). */
function lastOf(m) {
  if (!m) return null;
  if (m.last && ok(m.last.value)) return m.last;
  const k = (m.d || []).length - 1;
  return k >= 0 && ok(m.v?.[k]) ? { date: m.d[k], value: m.v[k] } : null;
}

/**
 * Góc phần tư Việt Nam tạm tính. Null khi mô hình đã xếp được (không cần) hoặc khi số nhập tay chưa đủ.
 * Tăng trưởng: z của mô hình nếu có, không thì PMI so với 50. Lạm phát: hướng của CPI và lạm phát cơ bản;
 * hai chuỗi trái chiều hoặc cùng đi ngang thì chưa xếp.
 * @param {{quadrant?: string|null, growth?: number|null}} region regime.regions.vn
 * @param {object[]} manual core.manual
 */
export function vnProvisional(region, manual) {
  if (!region || region.quadrant || !Array.isArray(manual) || !manual.length) return null;
  const by = Object.fromEntries(manual.map((m) => [m.id, m]));
  const trends = ['vn_cpi', 'vn_core_cpi'].map((id) => (by[id] ? { id, name: by[id].name, ...manualTrend(by[id]) } : null)).filter((t) => t && t.dir);
  const dirs = trends.map((t) => t.dir).filter((x) => x !== 'flat');
  const inflDir = !dirs.length ? null : dirs.every((x) => x === dirs[0]) ? dirs[0] : null;
  const pmi = lastOf(by.vn_pmi);
  let growthSign = null;
  let growthFrom = null;
  if (ok(region.growth)) { growthSign = region.growth >= 0 ? 1 : -1; growthFrom = 'model'; }
  else if (pmi && pmi.value !== 50) { growthSign = pmi.value > 50 ? 1 : -1; growthFrom = 'pmi'; }
  if (!inflDir || growthSign === null) return null;
  const q = growthSign > 0 ? (inflDir === 'down' ? 'goldilocks' : 'overheat') : inflDir === 'up' ? 'stagflation' : 'slowdown';
  return { quadrant: q, label: VN_QUADRANTS[q], tag: PROVISIONAL_TAG, inflation: inflDir, growthFrom, trends,
    pmi: pmi ? { date: pmi.date, value: pmi.value, agrees: pmi.value === 50 ? null : (pmi.value > 50) === (growthSign > 0) } : null };
}

/** Câu giải thích ngắn, số theo kiểu Việt Nam (dấu phẩy thập phân). */
export function vnProvisionalNote(p) {
  if (!p) return '';
  const n = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
  const mo = (d) => `${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
  const tr = p.trends.map((t) => `${t.id === 'vn_cpi' ? 'CPI' : 'lạm phát cơ bản'} ${n(t.from.value)}% (${mo(t.from.date)}) → ${n(t.to.value)}% (${mo(t.to.date)})`).join(', ');
  const g = p.growthFrom === 'model' ? 'tăng trưởng theo điểm z của mô hình (xuất khẩu)' : 'tăng trưởng theo PMI so với 50';
  const pm = p.pmi ? `; PMI ${n(p.pmi.value)} điểm (${mo(p.pmi.date)})${p.growthFrom === 'model' ? (p.pmi.agrees ? ' cùng chiều' : ' ngược chiều') : ''}` : '';
  return `Việt Nam ${p.tag}: lạm phát xét theo hướng số nhập tay (${tr}), không theo z như các vùng khác; ${g}${pm}.`;
}
