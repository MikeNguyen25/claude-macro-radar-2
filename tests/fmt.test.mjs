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
