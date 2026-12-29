// So sánh hai tài sản trên cùng biểu đồ: giá quy về 100 tại đầu kỳ, tính trong trình duyệt từ data/history.json.
// Thống kê mô tả giá đã qua, không phải dự báo và không đưa vào mô hình. Lợi suất trái phiếu không quy về 100 được.

const DAY = 864e5;
const dnum = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** Các kỳ so sánh: 3 tháng và 1 năm dùng giá ngày, 5 năm dùng giá cuối tháng. */
export const CMP_RANGES = {
  '3m': { label: '3 tháng', days: 91, daily: true },
  '1y': { label: '1 năm', days: 365, daily: true },
  '5y': { label: '5 năm', days: 1826, daily: false },
};

/** Tài sản quy về 100 được: có giá dương (không phải lợi suất trái phiếu). */
export const comparable = (a) => !!a && a.kind !== 'yield';

/** Điểm (số ngày, giá) hợp lệ, tăng dần. */
function points(hs, daily) {
  const d = daily ? hs?.d : hs?.md;
  const c = daily ? hs?.c : hs?.mc;
  const out = [];
  for (let i = 0; i < (d?.length || 0); i++) if (Number.isFinite(c[i]) && c[i] > 0) out.push([dnum(d[i]), c[i], d[i]]);
  return out;
}

/**
 * Quy hai chuỗi giá về 100 tại cùng một mốc đầu kỳ.
 * Mốc đầu = phiên cuối chung (phiên cuối sớm hơn của hai chuỗi) lùi `days` ngày; chuỗi nào bắt đầu muộn hơn thì
 * dời mốc tới ngày đầu của chuỗi đó (clipped = true); kỳ 5 năm dời mốc về cuối tháng gần nhất ≤ mốc. Mỗi chuỗi lấy giá gốc là phiên cuối cùng ≤ mốc (không có thì phiên
 * đầu tiên ≥ mốc), nên lịch giao dịch khác nhau (tiền số 7 ngày, chứng khoán 5 ngày) vẫn cùng một mốc.
 * @returns {null | {start:string, end:string, clipped:boolean, a:Leg, b:Leg, diff:number}}
 *   Leg = {x:number[], y:number[], base:number, baseDate:string, last:number, lastDate:string, ret:number}
 */
export function normalizePair(ha, hb, range) {
  const R = CMP_RANGES[range];
  if (!R) return null;
  const pa = points(ha, R.daily);
  const pb = points(hb, R.daily);
  if (pa.length < 2 || pb.length < 2) return null;
  const end = Math.min(pa[pa.length - 1][0], pb[pb.length - 1][0]);
  const want = end - R.days;
  const first = Math.max(pa[0][0], pb[0][0]);
  let start = Math.max(want, first);
  // Giá cuối tháng: mốc đầu là cuối tháng gần nhất ≤ mốc (muộn hơn trong hai chuỗi), để ngày ghi trùng ngày lấy giá gốc
  if (!R.daily) start = Math.max(first, ...[pa, pb].map((pts) => pts.filter((p) => p[0] <= start).reduce((m, p) => Math.max(m, p[0]), -Infinity)));
  if (start >= end) return null;
  const leg = (pts) => {
    let k = -1;
    for (let i = 0; i < pts.length && pts[i][0] <= start; i++) k = i;
    if (k < 0) k = 0;
    const base = pts[k][1];
    const seg = pts.slice(k).filter((p) => p[0] <= end);
    const x = seg.map((p) => Math.max(p[0], start));
    const y = seg.map((p) => (p[1] / base) * 100);
    const last = seg[seg.length - 1];
    return { x, y, base, baseDate: pts[k][2], last: last[1], lastDate: last[2], ret: last[1] / base - 1 };
  };
  const a = leg(pa);
  const b = leg(pb);
  if (a.x.length < 2 || b.x.length < 2) return null;
  const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end), clipped: start > want, a, b, diff: a.ret - b.ret };
}

/** Tài sản mặc định để so: vàng cho tiền số, S&P 500 cho phần còn lại; trùng thì lấy tài sản đầu tiên khác. */
export function defaultPeer(id, group, ids) {
  const pref = group === 'crypto' ? ['gold', 'spx'] : id === 'spx' ? ['ndq', 'gold'] : ['spx', 'gold'];
  return pref.find((p) => p !== id && ids.includes(p)) || ids.find((p) => p !== id) || null;
}
