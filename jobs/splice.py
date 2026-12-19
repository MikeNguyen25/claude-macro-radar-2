"""Nối đuôi chuỗi giá bằng nguồn phụ (không cần thư viện ngoài, để kiểm thử được ở mọi máy).

Dùng khi nguồn chính lỗi (FRED chặn máy GitHub từ 19/12/2026) hoặc trễ một phiên (FRED NASDAQCOM,
DGS10): lấy các phiên mới hơn điểm cuối đang có từ nguồn phụ cùng công cụ, chỉ khi hai nguồn khớp
nhau trên các ngày chung gần nhất. Không bao giờ sửa điểm đã có, nên chuỗi không có bước nhảy nguồn.
"""
from __future__ import annotations

SAME_TOL_PCT = 0.5     # lệch giá tối đa (%) giữa hai nguồn cùng công cụ
YIELD_TOL_PP = 0.05    # lệch lợi suất tối đa (điểm %)
MIN_COMMON = 5         # số ngày chung tối thiểu để tin nguồn phụ
WINDOW = 20            # số ngày chung gần nhất đem so
MAX_ADD = 10           # số phiên tối đa được nối mỗi lần (tránh nối cả đoạn dài từ nguồn phụ)


def extend_tail(dates: list, values: list, ext_pairs: list, kind: str) -> tuple[list, dict]:
    """Trả (các điểm mới để nối, thông tin). Điểm mới chỉ gồm ngày sau dates[-1].

    ext_pairs: [(ngày ISO, giá)] của nguồn phụ, đã sạch và đã bỏ phiên đang chạy.
    kind: "yield" so lệch theo điểm %, còn lại so theo %.
    """
    info = {"added": 0}
    if not dates or not ext_pairs:
        info["status"] = "không có số"
        return [], info
    have = dict(zip(dates, values))
    ext = sorted((d, v) for d, v in ext_pairs if d and v is not None)
    common = [(d, have[d], v) for d, v in ext if d in have][-WINDOW:]
    info["n_common"] = len(common)
    if len(common) < MIN_COMMON:
        info["status"] = "ít ngày chung"
        return [], info
    if kind == "yield":
        worst, limit = max(abs(a - b) for _, a, b in common), YIELD_TOL_PP
    else:
        worst, limit = max(abs(a / b - 1) * 100 for _, a, b in common if b), SAME_TOL_PCT
    info["max_diff"] = round(worst, 4)
    if worst > limit:
        info["status"] = "lệch"
        return [], info
    new = [(d, v) for d, v in ext if d > dates[-1]][:MAX_ADD]
    info["status"] = "đã nối" if new else "không có phiên mới"
    if new:
        info.update(added=len(new), **{"from": new[0][0], "to": new[-1][0]})
    return new, info
