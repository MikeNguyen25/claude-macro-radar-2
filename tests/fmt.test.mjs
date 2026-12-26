// Kiểm thử định dạng dòng sự cố số liệu (src/ui/lib/fmt.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueText } from '../src/ui/lib/fmt.js';

test('issueText bỏ trang HTML lỗi của máy chủ nguồn', () => {
  const s = "ndq: giữ số cũ ('fred', 'NASDAQCOM'): RuntimeError: HTTP 403: <HTML><HEAD> <TITLE>Access Denied</TITLE> </HEAD><BODY> You don't have permission to access \"http&#58;&#47;&#47;fred&#46;stloui";
  assert.equal(issueText(s), "ndq: giữ số cũ ('fred', 'NASDAQCOM'): RuntimeError: HTTP 403");
  assert.equal(issueText('ust10y: nối 1 phiên từ CNBC .IXIC (2026-12-18 → 2026-12-18)'), 'ust10y: nối 1 phiên từ CNBC .IXIC (2026-12-18 → 2026-12-18)');
  assert.equal(issueText('x: HTTP 500: <!DOCTYPE html><html>…'), 'x: HTTP 500');
  assert.equal(issueText(null), '');
});

test('issueText bỏ CSS của trang lỗi 503 bị cắt (không có thẻ <html>), số liệu thật 24/12/2026', () => {
  const css = ': body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; line-height: 1.66666667; font-size: 16px; color: #333; background-color: #fff; mar';
  assert.equal(issueText(`cn_policy: giữ số cũ RuntimeError: HTTP 503${css}`), 'cn_policy: giữ số cũ RuntimeError: HTTP 503');
  assert.equal(issueText(`w_boj: giữ số cũ RuntimeError: HTTP 503${css}`), 'w_boj: giữ số cũ RuntimeError: HTTP 503');
  assert.equal(issueText('x: HTTP 502: <head><title>502 Bad Gateway</title>'), 'x: HTTP 502');
  assert.equal(issueText('x: HTTP 403: Access&#32;Denied'), 'x: HTTP 403');
  // Lời giải thích bằng chữ và dòng không có mã HTTP thì giữ nguyên.
  assert.equal(issueText('x: HTTP 404: Not Found'), 'x: HTTP 404: Not Found');
  assert.equal(issueText('vn_ip: số cũ 665 ngày'), 'vn_ip: số cũ 665 ngày');
});

test('tin nhắn sáng dùng cùng hàm làm gọn sự cố', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../tools/mrc.mjs', import.meta.url), 'utf8');
  assert.match(src, /Sự cố số liệu: \$\{qaIssues\.slice\(0, 3\)\.map\(issueText\)/);
});
