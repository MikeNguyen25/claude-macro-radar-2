// Tương quan lợi suất ngày giữa hai tài sản: thống kê mô tả tính trong trình duyệt từ data/history.json.
// Chỉ dùng ngày cả hai cùng có giá; lợi suất tính giữa hai ngày chung liền nhau. Không đưa vào mô hình.

/** Pearson của hai mảng cùng độ dài; thiếu biến động thì null. */
export function pearson(x, y) {
  const n = x.length;
  if (n < 3 || y.length !== n) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
  const mx = sx / n, my = sy / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx, b = y[i] - my;
    sxy += a * b; sxx += a * a; syy += b * b;
  }
  if (!(sxx > 0) || !(syy > 0)) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/** Biến đổi giữa hai giá: lợi suất trái phiếu dùng chênh lệch, còn lại dùng log lợi suất. */
const step = (p0, p1, kind) => (kind === 'yield' ? p1 - p0 : p0 > 0 && p1 > 0 ? Math.log(p1 / p0) : NaN);

/** Ngày chung (tăng dần) và giá của hai tài sản tại các ngày đó. */
export function commonCloses(A, B) {
  const mb = new Map();
  for (let i = 0; i < B.d.length; i++) if (Number.isFinite(B.c[i])) mb.set(B.d[i], B.c[i]);
  const d = [], a = [], b = [];
  for (let i = 0; i < A.d.length; i++) {
    const v = mb.get(A.d[i]);
    if (v !== undefined && Number.isFinite(A.c[i])) { d.push(A.d[i]); a.push(A.c[i]); b.push(v); }
  }
  return { d, a, b };
}

const shiftYear = (iso, k) => `${Number(iso.slice(0, 4)) + k}${iso.slice(4)}`;

/**
 * Tương quan của một cặp trên cửa sổ n lợi suất ngày.
 * window: 'now' (n lợi suất gần nhất), 'prev' (n lợi suất liền trước cửa sổ now), 'year' (kết thúc cùng ngày năm trước).
 * Cần ít nhất minN lợi suất, không thì trả { r: null } kèm số lợi suất có được.
 */
export function pairCorr(A, B, { n = 90, minN = 60, window = 'now', kindA, kindB } = {}) {
  const cc = commonCloses(A, B);
  const L = cc.d.length;
  if (!L) return { r: null, n: 0 };
  let endIdx = L - 1;
  if (window === 'prev') endIdx = L - 1 - n;
  else if (window === 'year') {
    const cut = shiftYear(cc.d[L - 1], -1);
    endIdx = -1;
    for (let i = L - 1; i >= 0; i--) if (cc.d[i] <= cut) { endIdx = i; break; }
  }
  if (endIdx < 1) return { r: null, n: 0 };
  const startIdx = Math.max(0, endIdx - n);
  const x = [], y = [];
  for (let i = startIdx + 1; i <= endIdx; i++) {
    const ra = step(cc.a[i - 1], cc.a[i], kindA), rb = step(cc.b[i - 1], cc.b[i], kindB);
    if (Number.isFinite(ra) && Number.isFinite(rb)) { x.push(ra); y.push(rb); }
  }
  if (x.length < minN) return { r: null, n: x.length, from: cc.d[startIdx], to: cc.d[endIdx] };
  return { r: pearson(x, y), n: x.length, from: cc.d[startIdx], to: cc.d[endIdx] };
}

/**
 * Ma trận tương quan cho danh sách tài sản [{id, kind, d, c}].
 * Trả { ids, cell(i, j) → { now, prev, year } } với mỗi cặp tính một lần.
 */
export function corrMatrix(list, opts = {}) {
  const ids = list.map((x) => x.id);
  const m = new Map();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      const o = { ...opts, kindA: A.kind, kindB: B.kind };
      m.set(`${A.id}|${B.id}`, { now: pairCorr(A, B, o), prev: pairCorr(A, B, { ...o, window: 'prev' }), year: pairCorr(A, B, { ...o, window: 'year' }) });
    }
  }
  const get = (a, b) => m.get(`${a}|${b}`) || m.get(`${b}|${a}`) || null;
  return { ids, get, pairs: [...m.entries()].map(([k, v]) => ({ a: k.split('|')[0], b: k.split('|')[1], ...v })) };
}
