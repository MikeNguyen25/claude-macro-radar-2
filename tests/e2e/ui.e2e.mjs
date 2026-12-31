// Kiểm thử đầu-cuối: phục vụ dist/ bằng máy chủ tĩnh, mở bằng Chrome ở 360 px và 1280 px, đi qua 8 trang,
// bắt lỗi console, kiểm CSS đã áp dụng, biểu đồ, hash sổ dự báo, và trang không cuộn ngang.
// Chạy hai dạng trang: nguyên bản, và dạng bị công cụ đăng của phiên tự động bọc trong khung riêng.
//   node tests/e2e/ui.e2e.mjs [--shots test-results]

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DIST = path.resolve('dist');
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };

// Khung mà công cụ Artifact của phiên tự động thêm quanh trang khi đăng (chép từ trang đã đăng ngày 22/11/2026).
const WRAP_HEAD = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><style>:root{color-scheme:light}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>\n';
const WRAP_TAIL = '\n</body></html>';

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const url = decodeURIComponent(u.pathname);
  const f = path.join(DIST, url === '/' ? 'index.html' : url);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  if (url === '/' && u.searchParams.has('wrap')) { res.end(WRAP_HEAD + fs.readFileSync(f, 'utf8') + WRAP_TAIL); return; }
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const ROUTES = ['tong-quan', 'tai-san', 'vi-mo', 'kich-ban', 'do-tin-cay', 'ai', 'phuong-phap', 'nhat-ky'];
const failures = [];
const fail = (msg) => { failures.push(msg); console.error(`✗ ${msg}`); };

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
try {
  for (const vp of [{ width: 360, height: 780, wrap: false }, { width: 1280, height: 900, wrap: false }, { width: 360, height: 780, wrap: true }]) {
    const tag = `${vp.width}px${vp.wrap ? ' (trang bị bọc)' : ''}`;
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'vi-VN' });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const t0 = Date.now();
    await page.goto(`${base}${vp.wrap ? '?wrap=1' : ''}#tong-quan`);
    await page.waitForSelector('.prob-row', { timeout: 15000 });
    const loadMs = Date.now() - t0;
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() !== '', null, { timeout: 5000 })
      .catch(() => fail(`${tag}: CSS của trang không được áp dụng`));
    // So với hôm qua: bundle có trường changes thì thẻ phải hiện
    const hasChanges = await page.evaluate(async () => { try { return !!(await (await fetch('data/bundle.json')).json()).changes; } catch { return null; } });
    if (hasChanges && !(await page.locator('#changes h2').count())) fail(`${tag}: thiếu thẻ So với hôm qua`);
    // Rủi ro giảm sâu: bundle có pt kỳ 1 tháng thì thẻ phải hiện, đúng số dòng pt ≥ 1,3 × ptBase, hoặc dòng "Không tài sản nào"
    const nTail = await page.evaluate(async () => { try { const l = (await (await fetch('data/bundle.json')).json()).live.filter((i) => i.h === '1m' && Number.isFinite(i.pt)); return l.length ? l.filter((i) => i.ptBase > 0 && i.pt >= 1.3 * i.ptBase - 1e-12).length : null; } catch { return null; } });
    if (nTail !== null) {
      if (!(await page.locator('#tail-risk h2').count())) fail(`${tag}: thiếu thẻ Rủi ro giảm sâu`);
      else if ((await page.locator('#tail-risk .tail-row').count()) !== nTail) fail(`${tag}: thẻ Rủi ro giảm sâu không đủ ${nTail} dòng`);
      else if (!nTail && !/Không tài sản nào/.test(await page.locator('#tail-risk').innerText())) fail(`${tag}: thẻ Rủi ro giảm sâu thiếu dòng trống`);
    }
    // Sổ dự báo: bundle có ledgerTally thì thẻ phải hiện, 2 dòng kỳ hạn, con số đúng hướng khớp bundle
    const lt = await page.evaluate(async () => { try { return (await (await fetch('data/bundle.json')).json()).ledgerTally || null; } catch { return null; } });
    if (lt) {
      if (!(await page.locator('#ledger h2').count())) fail(`${tag}: thiếu thẻ Sổ dự báo`);
      else {
        const txt = await page.locator('#ledger').innerText();
        if ((await page.locator('#ledger .ledger-row').count()) !== 2) fail(`${tag}: thẻ Sổ dự báo không đủ 2 dòng kỳ hạn`);
        if (lt['1m'].n && !txt.includes(`${lt['1m'].hit}/${lt['1m'].n}`)) fail(`${tag}: thẻ Sổ dự báo sai số đúng hướng`);
        if (!lt['1m'].n && lt['1m'].nextDue && !/tới hạn/.test(txt)) fail(`${tag}: thẻ Sổ dự báo thiếu ngày tới hạn`);
      }
    }
    // Việt Nam tạm tính: mô hình chưa xếp được mà bundle có CPI nhập tay thì dòng Việt Nam có nhãn tạm tính, kèm ghi chú
    const vnNeed = await page.evaluate(async () => { try { const b = await (await fetch('data/bundle.json')).json(); return !b.regime?.regions?.vn?.quadrant && (b.manual || []).some((m) => m.id === 'vn_cpi' && m.hist?.d?.length >= 2); } catch { return false; } });
    if (vnNeed) {
      const rg = await page.locator('section[aria-labelledby="t-regime"]').innerText().catch(() => '');
      if (!/tạm tính, chưa vào mô hình/.test(rg) || /Thiếu số liệu để xếp góc phần tư/.test(rg) || /undefined|NaN/.test(rg)) fail(`${tag}: dòng Việt Nam chưa có góc phần tư tạm tính`);
    }
    const rows = await page.locator('.prob-row').count();
    // Dòng "so đỉnh 52 tuần" dưới giá: hiện ở mọi dòng có giá sau khi lịch sử giá tải xong
    await page.waitForSelector('.prob-row .peak-sub', { timeout: 15000 }).catch(() => fail(`${tag}: Tổng quan thiếu dòng so đỉnh 52 tuần`));
    const nPeak = await page.locator('.prob-row .peak-sub').count();
    const nPriced = await page.locator('a.prob-row').count();
    if (nPeak !== nPriced) fail(`${tag}: ${nPriced} dòng có giá nhưng ${nPeak} dòng so đỉnh 52 tuần`);
    if (/undefined|NaN/.test((await page.locator('.prob-row .peak-sub').allInnerTexts()).join(' '))) fail(`${tag}: dòng so đỉnh 52 tuần có undefined/NaN`);
    if (rows < 14) fail(`${tag}: tổng quan chỉ có ${rows} dòng tài sản`);
    if (loadMs > 2000) fail(`${tag}: tổng quan hiện sau ${loadMs} ms (mục tiêu < 2000)`);
    for (const r of ROUTES) {
      await page.evaluate((h) => { location.hash = h; }, r);
      await page.waitForFunction((h) => document.querySelector(`nav a[data-route="${h}"]`)?.getAttribute('aria-current') === 'page', r);
      await page.waitForSelector('main h2', { timeout: 10000 });
      if (r === 'tai-san') {
        await page.waitForSelector('#price-chart svg path.ln', { timeout: 15000 }).catch(() => fail(`${tag}: biểu đồ giá không hiện`));
        // Đỉnh 52 tuần và mức sụt sâu nhất: thẻ hiện sau khi lịch sử giá tải xong, không có undefined/NaN
        await page.waitForSelector('#peak dl.kv', { timeout: 15000 }).catch(() => fail(`${tag}: thiếu thẻ Đỉnh 52 tuần`));
        const pk = await page.locator('#peak').innerText().catch(() => '');
        if (!/Cách đỉnh 52 tuần/.test(pk) || !/Sụt sâu nhất 5 năm/.test(pk) || /undefined|NaN/.test(pk)) fail(`${tag}: thẻ Đỉnh 52 tuần thiếu số hoặc có undefined/NaN`);
        // So với tài sản khác: 2 đường quy về 100; đổi tài sản so và kỳ thì câu tóm tắt đổi theo, không undefined/NaN
        await page.waitForSelector('#compare #cmp-body svg path.ln', { timeout: 15000 }).catch(() => fail(`${tag}: thiếu biểu đồ So với tài sản khác`));
        if ((await page.locator('#compare svg path.ln').count()) < 2) fail(`${tag}: biểu đồ so sánh thiếu đường`);
        const cmp0 = await page.locator('#cmp-body p.small').innerText().catch(() => '');
        const peers = await page.locator('#cmp-sel option').evaluateAll((os) => os.map((o) => o.value));
        if (peers.includes('ust10y')) fail(`${tag}: lợi suất 10 năm không được có trong danh sách so`);
        const pick = peers.find((v) => v !== 'gold') || peers[0];
        await page.selectOption('#cmp-sel', pick);
        await page.locator('#compare button[data-range="5y"]').click();
        const cmp1 = await page.locator('#cmp-body p.small').innerText().catch(() => '');
        if (cmp1 === cmp0 || !/Từ \d/.test(cmp1) || /undefined|NaN/.test(cmp0 + cmp1)) fail(`${tag}: thẻ so sánh không đổi theo lựa chọn hoặc có undefined/NaN`);
        if ((await page.locator('#compare button[data-range="5y"]').getAttribute('aria-pressed')) !== 'true') fail(`${tag}: nút kỳ 5 năm không được đánh dấu`);
        // Xác suất theo ngày: bundle có probHist thì phải có thẻ; từ 5 ngày là biểu đồ có đường 1 và 3 tháng, ít hơn là bảng
        const nDays = await page.evaluate(async () => { try { return (await (await fetch('data/bundle.json')).json()).probHist?.d?.length ?? null; } catch { return null; } });
        if (nDays) {
          if (!(await page.locator('#prob-hist h2').count())) fail(`${tag}: thiếu thẻ Xác suất tăng theo ngày`);
          else if (nDays >= 5 && (await page.locator('#prob-hist svg path.ln').count()) < 2) fail(`${tag}: biểu đồ xác suất theo ngày thiếu đường`);
          else if (nDays < 5 && !(await page.locator('#prob-hist table').count())) fail(`${tag}: ít ngày mà không có bảng xác suất`);
        }
      }
      if (r === 'kich-ban') {
        // Tương quan 90 phiên: bảng n × n tài sản (n·(n−1) ô bấm được), bấm một ô thì chi tiết đổi theo cặp đó
        await page.waitForSelector('#corr table.corr-table button.corr-cell', { timeout: 15000 }).catch(() => fail(`${tag}: bảng tương quan không hiện`));
        const nCol = await page.locator('#corr thead th.corr-col').count();
        const nCell = await page.locator('#corr button.corr-cell').count();
        if (nCol < 14 || nCell !== nCol * (nCol - 1)) fail(`${tag}: bảng tương quan ${nCol} cột, ${nCell} ô`);
        const cell = page.locator('#corr button.corr-cell[data-a="spx"][data-b="vix"]');
        if (await cell.count()) {
          await cell.click();
          const txt = await page.locator('#corr-detail').innerText();
          if (!/S&P 500 và VIX/.test(txt) || !/90 phiên trước đó/.test(txt) || !/Cùng kỳ năm trước/.test(txt)) fail(`${tag}: chi tiết tương quan không đổi theo ô bấm`);
          if ((await cell.getAttribute('aria-pressed')) !== 'true') fail(`${tag}: ô tương quan đã bấm không được đánh dấu`);
        }
        if (!/không phải dự báo/.test(await page.locator('#corr').innerText())) fail(`${tag}: thẻ tương quan thiếu ghi chú thống kê mô tả`);
      }
      const bad = await page.locator('main .callout.bad').count();
      if (bad) fail(`${tag}: trang ${r} có hộp lỗi`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 2) fail(`${tag}: trang ${r} cuộn ngang ${overflow}px`);
      if (shotsDir) { fs.mkdirSync(shotsDir, { recursive: true }); await page.screenshot({ path: path.join(shotsDir, `${vp.width}${vp.wrap ? "-boc" : ""}-${r}.png`), fullPage: true }); }
    }
    await page.evaluate(() => { location.hash = 'nhat-ky'; });
    const btn = page.locator('button[data-action="verify"]').first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForSelector('.ledger-result', { timeout: 10000 });
      const txt = await page.locator('.ledger-result').first().textContent();
      if (!/khớp/.test(txt) || /không/.test(txt)) fail(`${tag}: kiểm hash sổ dự báo: ${txt}`);
    } else fail(`${tag}: không có nút kiểm sổ dự báo`);
    // Thẻ Tuần này: có khi bundle có week, đủ 5 dòng, không mục nào để trống
    const week = await page.evaluate(() => fetch('data/bundle.json').then((r) => r.json()).then((b) => b.week || null).catch(() => null));
    if (week) {
      const rows = await page.locator('#week tbody tr').count();
      if (rows !== 5) fail(`${tag}: thẻ Tuần này có ${rows} dòng, cần 5`);
      const wt = await page.locator('#week').innerText();
      if (week.moves?.length && !wt.includes(week.moves[0].name.split(' ')[0])) fail(`${tag}: thẻ Tuần này thiếu tài sản biến động mạnh nhất`);
      if (/undefined|NaN/.test(wt)) fail(`${tag}: thẻ Tuần này có undefined/NaN`);
    }
    // Tài sản trễ phiên so với tài sản cùng lịch: nhãn "trễ N phiên" trong bảng Chất lượng số liệu
    const qaLag = await page.evaluate(() => fetch('data/bundle.json').then((r) => r.json()).then((b) => b.qa?.lagging || []).catch(() => []));
    if (qaLag.length) {
      const n = await page.locator('section[aria-labelledby="t-qa"] .lag-chip').count();
      if (n !== qaLag.length) fail(`${tag}: ${qaLag.length} tài sản trễ phiên nhưng bảng có ${n} nhãn "trễ"`);
    }
    // Sự cố số liệu chỉ còn câu đọc được: không lẫn HTML hay CSS của trang lỗi máy chủ nguồn
    const qaTxt = await page.locator('section[aria-labelledby="t-qa"] ul').first().textContent().catch(() => '');
    if (/[{}<>]|font-family/.test(qaTxt)) fail(`${tag}: danh sách sự cố còn lẫn mã HTML/CSS của trang lỗi`);
    // Sức khỏe nguồn: mỗi nguồn đang hỏng một dòng, có ngày bắt đầu; không có undefined/NaN
    const health = await page.evaluate(() => fetch('data/bundle.json').then((r) => r.json()).then((b) => b.qa?.health || null).catch(() => null));
    if (health) {
      const hb = page.locator('section[aria-labelledby="t-qa"] [data-health]');
      if (!(await hb.count())) fail(`${tag}: thẻ Chất lượng số liệu thiếu phần Sức khỏe nguồn`);
      else {
        const n = await hb.locator('.health-down li').count();
        if (n !== (health.down || []).length) fail(`${tag}: ${(health.down || []).length} nguồn đang hỏng nhưng Sức khỏe nguồn có ${n} dòng`);
        const ht = await hb.innerText();
        if (/undefined|NaN/.test(ht)) fail(`${tag}: Sức khỏe nguồn có undefined/NaN`);
        for (const g of health.down || []) if (!ht.includes(`${g.since.slice(8, 10)}/${g.since.slice(5, 7)}/${g.since.slice(0, 4)}`)) fail(`${tag}: Sức khỏe nguồn thiếu ngày bắt đầu hỏng của ${g.source}`);
      }
    }
    // Lần gọi thử nguồn: số lần gọi chạy được, mỗi nguồn hệ thống đang dùng bị lỗi một dòng; không có undefined/NaN
    const probe = await page.evaluate(() => fetch('data/bundle.json').then((r) => r.json()).then((b) => b.qa?.probe || null).catch(() => null));
    if (probe) {
      const pb = page.locator('section[aria-labelledby="t-qa"] [data-probe]');
      if (!(await pb.count())) fail(`${tag}: thẻ Chất lượng số liệu thiếu phần Lần gọi thử nguồn`);
      else {
        const pt = await pb.innerText();
        if (/undefined|NaN/.test(pt)) fail(`${tag}: Lần gọi thử nguồn có undefined/NaN`);
        if (!pt.includes(`${probe.ok}/${probe.total}`)) fail(`${tag}: Lần gọi thử nguồn thiếu số lần gọi chạy được ${probe.ok}/${probe.total}`);
        const nu = await pb.locator('.probe-used li').count();
        const want = (probe.failed || []).filter((f) => f.used).length;
        if (nu !== want) fail(`${tag}: ${want} nguồn đang dùng bị lỗi nhưng phần gọi thử có ${nu} dòng`);
      }
    }
    // Bớt báo động giả: nguồn đã ngừng không nằm trong danh sách sự cố, được gắn nhãn ở Phương pháp
    const qaStopped = await page.evaluate(() => fetch('data/bundle.json').then((r) => r.json()).then((b) => b.qa?.stopped || []).catch(() => []));
    if (qaStopped.length) {
      const issuesTxt = await page.locator('section[aria-labelledby="t-qa"] ul').first().textContent().catch(() => '');
      if (qaStopped.some((x) => issuesTxt.includes(`${x.id}: số cũ`))) fail(`${tag}: nguồn đã ngừng vẫn nằm trong danh sách sự cố`);
      await page.evaluate(() => { location.hash = 'phuong-phap'; });
      await page.waitForTimeout(300);
      if (!(await page.locator('.chip', { hasText: 'nguồn đã ngừng' }).count())) fail(`${tag}: Phương pháp thiếu nhãn "nguồn đã ngừng"`);
    }
    await page.evaluate(() => { location.hash = 'tai-san-ust10y'; });
    await page.waitForSelector('#price-chart svg path.ln', { timeout: 10000 }).catch(() => fail(`${tag}: biểu đồ lợi suất không hiện`));
    await page.click('#theme-btn');
    const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (theme !== 'light') fail(`${tag}: nút giao diện không đổi sang sáng (${theme})`);
    // Có gì mới: nút góc phải có version và chấm báo; mở ra thấy danh sách bản cập nhật; Esc đóng, chấm tắt
    await page.evaluate(() => { location.hash = 'tong-quan'; });
    await page.waitForSelector('.prob-row', { timeout: 10000 });
    const ver = (await page.locator('#news-ver').textContent()) || '';
    if (!/^v\d+\.\d+\.\d+$/.test(ver)) fail(`${tag}: nút Có gì mới không có version (${ver})`);
    if (await page.locator('#news-dot').isHidden()) fail(`${tag}: lần đầu mở trang mà không có chấm báo bản mới`);
    const btnBox = await page.locator('#news-btn').boundingBox();
    if (!btnBox || btnBox.x + btnBox.width < vp.width * 0.6) fail(`${tag}: nút Có gì mới không nằm bên phải đầu trang`);
    const strip = page.locator('.news-strip button[data-action="open-news"]');
    if (await strip.count()) await strip.click(); else await page.click('#news-btn');
    await page.waitForSelector('dialog#news[open] .rel h3', { timeout: 10000 }).catch(() => fail(`${tag}: bảng Có gì mới không hiện bản cập nhật`));
    const rels = await page.locator('dialog#news .rel').count();
    const newsOverflow = await page.evaluate(() => { const b = document.querySelector('#news-body'); return b ? b.scrollWidth - b.clientWidth : 0; });
    if (newsOverflow > 2) fail(`${tag}: bảng Có gì mới cuộn ngang ${newsOverflow}px`);
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('dialog#news')).backgroundColor);
    if (!/^rgb\(/.test(bg)) fail(`${tag}: nền bảng Có gì mới không đặc (${bg})`);
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${vp.width}${vp.wrap ? '-boc' : ''}-co-gi-moi.png`), animations: 'disabled' });
    await page.locator('dialog#news button[data-action="news-filter"][data-k="model"]').click();
    await page.waitForFunction(() => document.querySelector('dialog#news button[data-k="model"]')?.getAttribute('aria-pressed') === 'true');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog#news')?.open, null, { timeout: 5000 }).catch(() => fail(`${tag}: Esc không đóng bảng Có gì mới`));
    if (!(await page.locator('#news-dot').isHidden())) fail(`${tag}: đã xem mà chấm báo vẫn còn`);
    if (await page.locator('.news-strip').count()) fail(`${tag}: đã xem mà dải báo bản mới vẫn còn`);
    console.log(`  Có gì mới: ${ver}, ${rels} bản`);
    if (errors.length) fail(`${tag}: lỗi console: ${errors.slice(0, 3).join(' | ')}`);
    console.log(`✓ ${tag}: ${rows} tài sản, tải ${loadMs} ms, ${ROUTES.length} trang`);
    await ctx.close();
  }
  // Chủ sở hữu (giả lập capability user và db của nền tảng): gửi đề xuất cải tiến từ bảng Có gì mới
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'vi-VN' });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await ctx.addInitScript(() => {
      const store = {};
      window.__db = store;
      const snap = (p) => ({ exists: p in store, data: () => store[p] });
      const query = (col) => {
        const q = { orderBy: () => q, limit: () => q,
          get: async () => ({ docs: Object.keys(store).filter((k) => k.startsWith(`${col}/`)).map((k) => ({ id: k.slice(col.length + 1), data: () => store[k] })) }) };
        return q;
      };
      const caps = {
        user: { isOwner: async () => true, can: async () => true },
        db: { doc: (p) => ({ get: async () => snap(p), set: async (data) => { store[p] = data; } }), collection: query },
      };
      window.claude = { use: async (name) => caps[name] || null };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}#tong-quan`);
    await page.waitForSelector('.prob-row', { timeout: 15000 });
    await page.waitForFunction(() => /chủ sở hữu/.test(document.querySelector('#run-line')?.textContent || ''), null, { timeout: 5000 }).catch(() => fail('chủ sở hữu: không nhận capability user'));
    await page.click('#news-btn');
    await page.waitForSelector('#idea-text', { timeout: 5000 }).catch(() => fail('chủ sở hữu: không có ô đề xuất'));
    await page.fill('#idea-text', 'Thêm Nikkei 225 vào trang Tài sản');
    await page.click('button[data-action="idea-send"]');
    await page.waitForSelector('.idea-list .idea', { timeout: 5000 }).catch(() => fail('chủ sở hữu: đề xuất vừa gửi không hiện'));
    const saved = await page.evaluate(() => Object.entries(window.__db).filter(([k]) => k.startsWith('ideas/')).map(([k, v]) => [k, v.text, v.status]));
    if (saved.length !== 1 || saved[0][1] !== 'Thêm Nikkei 225 vào trang Tài sản' || saved[0][2] !== 'new') fail(`chủ sở hữu: doc ideas/ ghi sai ${JSON.stringify(saved)}`);
    if (shotsDir) {
      await page.locator('#news-ideas').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shotsDir, '1280-co-gi-moi-de-xuat.png'), animations: 'disabled' });
    }
    if (errors.length) fail(`chủ sở hữu: lỗi trang: ${errors.slice(0, 3).join(' | ')}`);
    console.log(`✓ chủ sở hữu: gửi đề xuất, lưu ${saved[0]?.[0]}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`${failures.length} lỗi`); process.exit(1); }
console.log('E2E: đạt');
