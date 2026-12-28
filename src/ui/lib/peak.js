// Đỉnh 52 tuần và mức sụt sâu nhất: thống kê mô tả tính trong trình duyệt từ data/history.json.
// Giá tính theo %, lợi suất trái phiếu tính theo điểm cơ bản (chênh lệch mức). Không đưa vào mô hình.

const DAY = 864e5;
const dnum = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
const shiftYear = (iso, k) => `${Number(iso.slice(0, 4)) + k}${iso.slice(4)}`;

/** Khoảng cách từ a tới mốc b: giá là tỷ lệ a/b − 1, lợi suất là chênh lệch tính bằng điểm cơ bản. */
export const gap = (a, b, kind) => (kind === 'yield' ? (a - b) * 100 : a / b - 1);

/** Các điểm (ngày, giá) hợp lệ của chuỗi ngày, tăng dần. */
function dailyPoints(hs) {
  const out = [];
  for (let i = 0; i < (hs?.d?.length || 0); i++) if (Number.isFinite(hs.c[i]) && (hs.c[i] > 0 || hs.kind === 'yield')) out.push([hs.d[i], hs.c[i]]);
  return out;
}

/**
 * Đỉnh và đáy 52 tuần (365 ngày lịch tính tới phiên cuối) từ giá đóng cửa ngày.
 * full = false khi lịch sử ngày gửi kèm chưa phủ đủ 52 tuần.
 * @param {{d:string[], c:number[]}} hs @param {'price'|'yield'} kind
 */
export function high52(hs, kind) {
  const pts = dailyPoints({ ...hs, kind });
  if (pts.length < 2) return null;
  const [lastDate, last] = pts[pts.length - 1];
  const cut = dnum(lastDate) - 365;
  const win = pts.filter(([d]) => dnum(d) > cut);
  let hi = win[0], lo = win[0];
  for (const p of win) {
    if (p[1] >= hi[1]) hi = p;            // đỉnh bằng nhau thì lấy ngày gần nhất
    if (p[1] <= lo[1]) lo = p;
  }
  return {
    last, lastDate, high: hi[1], highDate: hi[0], low: lo[1], lowDate: lo[0],
    daysSince: dnum(lastDate) - dnum(hi[0]),
    fromHigh: gap(last, hi[1], kind), fromLow: gap(last, lo[1], kind),
    full: dnum(pts[0][0]) <= cut + 1, n: win.length,
  };
}

/**
 * Chuỗi ghép để tính mức sụt nhiều năm: giá cuối tháng trước ngày đầu của chuỗi ngày, giá ngày từ đó.
 * @returns {{pts: [string, number][], dailyFrom: string|null}}
 */
export function mergedPoints(hs) {
  const daily = dailyPoints(hs);
  const first = daily.length ? daily[0][0] : null;
  const monthly = [];
  for (let i = 0; i < (hs?.md?.length || 0); i++) {
    const v = hs.mc[i];
    if (Number.isFinite(v) && (!first || hs.md[i] < first)) monthly.push([hs.md[i], v]);
  }
  return { pts: [...monthly, ...daily], dailyFrom: first };
}

/**
 * Mức sụt sâu nhất từ đỉnh tới đáy trong `years` năm gần nhất, kèm ngày đỉnh, ngày đáy, ngày hồi lại đỉnh (null nếu chưa)
 * và mức đang sụt so với đỉnh cao nhất trong khoảng đó.
 * @param {{d:string[], c:number[], md:string[], mc:number[]}} hs @param {'price'|'yield'} kind
 */
export function maxDrawdown(hs, kind, years = 5) {
  const { pts: all, dailyFrom } = mergedPoints({ ...hs, kind });
  if (all.length < 2) return null;
  const lastDate = all[all.length - 1][0];
  const from = shiftYear(lastDate, -years);
  const pts = all.filter(([d]) => d >= from);
  if (pts.length < 2) return null;
  let peak = pts[0], best = { dd: 0, peak: pts[0], trough: pts[0] };
  for (const p of pts) {
    if (p[1] > peak[1]) peak = p;
    const dd = gap(p[1], peak[1], kind);
    if (dd < best.dd) best = { dd, peak, trough: p };
  }
  let recovered = null;
  if (best.dd < 0) {
    const ti = pts.indexOf(best.trough);
    for (let i = ti + 1; i < pts.length; i++) if (pts[i][1] >= best.peak[1]) { recovered = pts[i][0]; break; }
  }
  return {
    dd: best.dd, peak: best.peak[1], peakDate: best.peak[0], trough: best.trough[1], troughDate: best.trough[0],
    recoveredDate: recovered, cur: gap(pts[pts.length - 1][1], peak[1], kind), curPeakDate: peak[0],
    from: pts[0][0], to: lastDate, dailyFrom, full: all[0][0] <= from,
  };
}
