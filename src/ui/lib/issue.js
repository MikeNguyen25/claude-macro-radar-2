// Làm gọn dòng sự cố số liệu: dùng chung cho trang (fmt.js) và tin nhắn sáng (tools/mrc.mjs). Không phụ thuộc DOM.

// Dấu hiệu phần thân trang lỗi máy chủ nguồn trả kèm: thẻ HTML, khối CSS, thực thể HTML.
const JUNK = /<[a-z!\/]|[{}]|&#?\w+;/i;

/**
 * Bỏ trang lỗi mà máy chủ nguồn trả kèm mã HTTP, chỉ giữ phần đọc được.
 * - "…: HTTP 403: <HTML>…" → "…: HTTP 403"
 * - "…: HTTP 503: body { font-family: … }" (trang lỗi bị cắt, không còn thẻ <html>) → "…: HTTP 503"
 * Lời giải thích ngắn bằng chữ sau mã HTTP (vd. "HTTP 404: Not Found") được giữ.
 */
export function issueText(s) {
  let t = String(s ?? '').replace(/:?\s*<(?:!doctype|html)\b[\s\S]*$/i, '');
  t = t.replace(/(HTTP \d{3})\s*:\s*([\s\S]*)$/, (m, code, rest) => (JUNK.test(rest) ? code : m));
  return t.trim();
}
