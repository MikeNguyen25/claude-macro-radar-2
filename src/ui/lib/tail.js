// Rủi ro giảm sâu cao bất thường: lọc các dự báo có xác suất giảm quá ngưỡng (pt) cao hơn hẳn tần suất lịch sử (ptBase).
// Hàm thuần, không phụ thuộc DOM, để kiểm thử bằng Node. Chỉ dùng số đã có trong bundle, không đổi engine.

/** Hệ số "cao bất thường": pt ≥ RATIO × ptBase. */
export const TAIL_RATIO = 1.3;

/**
 * Danh sách dự báo kỳ hz có pt ≥ ratio × ptBase, tỷ lệ lớn nhất trước.
 * Mỗi phần tử: { a, h, pt, ptBase, k, ratio }. Thiếu pt hay ptBase ≤ 0 thì bỏ qua.
 */
export function tailAlerts(live, { ratio = TAIL_RATIO, hz = '1m' } = {}) {
  const ok = (x) => typeof x === 'number' && Number.isFinite(x);
  return (live || [])
    .filter((i) => i && i.h === hz && ok(i.pt) && ok(i.ptBase) && i.ptBase > 0 && i.pt >= ratio * i.ptBase - 1e-12)
    .map((i) => ({ a: i.a, h: i.h, pt: i.pt, ptBase: i.ptBase, k: i.k, ratio: i.pt / i.ptBase }))
    .sort((x, y) => y.ratio - x.ratio || y.pt - x.pt);
}

/** Ngưỡng giảm sâu: lợi suất tính bằng điểm cơ bản (k × 100), giá tính bằng % giảm (1 − e^−k). */
export function tailThreshold(kind, k) {
  if (typeof k !== 'number' || !Number.isFinite(k)) return null;
  return kind === 'yield' ? { bp: k * 100 } : { drop: 1 - Math.exp(-k) };
}
