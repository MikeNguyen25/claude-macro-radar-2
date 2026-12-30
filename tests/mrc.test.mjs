import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateAi, bumpVersion, manualDue, saveState, daily, aiLayer, verifyAnalysisDoc, loadState, statusReport, runningVersion } from '../tools/mrc.mjs';

const live = [
  { a: 'btc', h: '1m', pc: 0.55, champ: 'M1', badge: 'none' },
  { a: 'gold', h: '1m', pc: 0.6, champ: 'M5', badge: 'strong' },
  { a: 'gold', h: '3m', pc: 0.62, champ: 'M5', badge: 'strong' },
];

test('luật AI: kẹp ±10 điểm, độ tự tin, đủ dữ kiện, đủ tài sản', () => {
  const { ai, issues } = validateAi({ headline: 'x', assets: [
    { id: 'btc', prob_up: 0.9, view: 'tang', confidence: 'cao', evidence: ['a 1', 'b 2'] },
    { id: 'gold', prob_up: 63, view: 'tang', confidence: 'cao', evidence: ['a'] },
    { id: 'xyz', prob_up: 0.5 },
  ] }, live);
  const btc = ai.assets.find((x) => x.id === 'btc');
  assert.equal(btc.prob_up, 0.65);
  assert.equal(btc.confidence, 'thap');
  const gold = ai.assets.find((x) => x.id === 'gold');
  assert.equal(gold.prob_up, 0.63, 'nhận cả dạng phần trăm');
  assert.equal(gold.confidence, 'cao', 'nhóm có cơ sở thì giữ độ tự tin');
  assert.ok(issues.some((s) => s.startsWith('gold: evidence')));
  assert.ok(issues.some((s) => s.startsWith('xyz:')));
  assert.equal(validateAi(null, live).ai, null);
});

test('version: patch, minor, rc', () => {
  assert.equal(bumpVersion('2.0.0', 'patch'), '2.0.1');
  assert.equal(bumpVersion('2.0.3', 'minor'), '2.1.0');
  assert.equal(bumpVersion('2.0.0-rc.1', 'minor'), '2.0.0-rc.2');
});

test('chuỗi nhập tay: đến hạn theo ngày công bố', () => {
  const due = manualDue([{ id: 'vn_cpi', d: ['2026-10-01'] }], '2026-11-22');
  assert.ok(!due.some((x) => x.id === 'vn_cpi'), 'CPI tháng 10 đã có');
  assert.ok(due.some((x) => x.id === 'vn_pmi' && x.period === '2026-10'));
  assert.equal(manualDue([], '2026-11-05').find((x) => x.id === 'vn_cpi').period, '2026-09');
});

test('sổ dự báo chỉ thêm: không ghi đè bản ghi đã có bằng nội dung khác', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-'));
  saveState(dir, { 'forecasts/2026-01-01': { hash: 'aaa' } });
  assert.deepEqual(saveState(dir, { 'forecasts/2026-01-01': { hash: 'aaa' } }), []);
  assert.throws(() => saveState(dir, { 'forecasts/2026-01-01': { hash: 'bbb' } }), /chỉ thêm/);
});

test('một ngày đầy đủ trên số liệu thật: dự báo, bỏ qua lần hai, lớp AI có hash', { timeout: 120000 }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-'));
  const st = path.join(tmp, 'state');
  const site = path.join(tmp, 'site');
  const r = daily({ data: 'data', state: st, site, today: '2026-11-20' });
  assert.equal(r.items, 28);
  assert.deepEqual(r.missing, []);
  assert.equal(r.version, runningVersion(null), 'version của sổ dự báo là version của mã (bản mới nhất trong changelog/)');
  assert.match(daily({ data: 'data', state: st, site, today: '2026-11-20' }).skipped, /đã có/);
  const S = loadState(st);
  assert.ok(S['forecasts/2026-11-20'] && S['config/current'] && S['models/registry'] && S[`versions/${r.version}`]);
  assert.equal(statusReport({ state: st, site, today: '2026-11-20' }).forecastReady, true);
  for (const f of ['bundle.json', 'history.json', 'latest.json', 'ai_context.json']) assert.ok(fs.existsSync(path.join(site, f)), f);
  assert.ok(fs.statSync(path.join(site, 'ai_context.json')).size < 30 * 1024, 'ngữ cảnh AI dưới 30 KB');
  const aiFile = path.join(tmp, 'ai.json');
  fs.writeFileSync(aiFile, JSON.stringify({ headline: 'Thử', assets: [{ id: 'btc', prob_up: 0.5, view: 'trung_lap', confidence: 'thap', evidence: ['a', 'b'] }] }));
  const out = path.join(tmp, 'out');
  const res = aiLayer({ data: 'data', state: st, site, out, ai: aiFile });
  const ops = JSON.parse(fs.readFileSync(path.join(out, 'db_ops.json'), 'utf8'));
  const an = ops.find((x) => x.path === 'analyses/2026-11-20');
  assert.ok(an && verifyAnalysisDoc(an.data));
  assert.ok(ops.every((x) => JSON.stringify(x.data).length < 256 * 1024));
  assert.ok(res.message.split('\n').length <= 12);
  assert.match(res.message.split('\n')[1], /bản cập nhật|^Mới:/, 'dòng 2 của tin nhắn nói về bản cập nhật');
  // nhật ký phiên bản đi kèm file đăng; bundle có bản gọn cho tin nhắn và trang
  const cl = JSON.parse(fs.readFileSync(res.files['data/changelog.json'], 'utf8'));
  assert.ok(cl.releases.length >= 1 && cl.current);
  const bundle = JSON.parse(fs.readFileSync(res.files['data/bundle.json'], 'utf8'));
  assert.ok(Array.isArray(bundle.releases) && bundle.appVersion);
  assert.ok(fs.existsSync(path.join(out, 'files', 'ledger', '2026-11-20.json')));
  assert.ok(fs.existsSync(path.join(out, 'files', 'analyses', '2026-11-20.json')));
  const writes = JSON.parse(fs.readFileSync(path.join(out, 'db_writes.json'), 'utf8'));
  assert.deepEqual(writes.map((w) => `${w.collection}/${w.doc_id}`), ['analyses/2026-11-20', 'scores/ai', 'public/latest', 'meta/status']);
  assert.ok(writes.every((w) => fs.existsSync(w.file_path)));
  // file đăng: đường dẫn tuyệt đối; có trang và mã giao diện khi repo có web/
  assert.ok(Object.values(res.files).every((f) => path.isAbsolute(f) && fs.existsSync(f)));
  if (res.page) assert.deepEqual(['app.js', 'app.css', 'sandbox-worker.js'].filter((f) => !res.files[f]), []);
  // 30 ngày sau: M6 chấm từ file đã đăng (--prev). Nhận định bị sửa thì không chấm; điểm cũ được nạp.
  const prev = path.join(tmp, 'prev');
  fs.mkdirSync(path.join(prev, 'analyses'), { recursive: true });
  fs.mkdirSync(path.join(prev, 'data'), { recursive: true });
  const bad = JSON.parse(fs.readFileSync(path.join(out, 'files', 'analyses', '2026-11-20.json'), 'utf8'));
  assert.ok(verifyAnalysisDoc(bad));
  bad.date = '2026-10-21';
  assert.equal(verifyAnalysisDoc(bad), false, 'sửa nhận định là lộ');
  fs.writeFileSync(path.join(prev, 'analyses', '2026-10-21.json'), JSON.stringify(bad));
  const prevScores = JSON.parse(fs.readFileSync(res.files['data/ai_scores.json'], 'utf8'));
  prevScores.done = { ...prevScores.done, '2026-10-01': 1 };
  fs.writeFileSync(path.join(prev, 'data', 'ai_scores.json'), JSON.stringify(prevScores));
  const res2 = aiLayer({ data: 'data', state: st, site, out: path.join(tmp, 'out2'), ai: aiFile, prev });
  assert.equal(res2.aiDue, '2026-10-21');
  assert.ok(res2.notes.some((n) => n.includes('analyses/2026-10-21') && n.includes('không khớp')), JSON.stringify(res2.notes));
  assert.equal(res2.aiScored, 0);
  assert.equal(JSON.parse(fs.readFileSync(res2.files['data/ai_scores.json'], 'utf8')).done['2026-10-01'], 1);
});

test('So với hôm qua: so với dự báo liền trước trong sổ, xếp theo độ lớn, lý do đổi', async () => {
  const { forecastChanges, changesLine } = await import('../tools/mrc.mjs');
  const items = [
    { a: 'gold', h: '1m', pc: 0.6, champ: 'M5', px: 2100, pd: '2026-12-15' },
    { a: 'btc', h: '1m', pc: 0.5, champ: 'M1', px: 100, pd: '2026-12-14' },
    { a: 'ust10y', h: '1m', pc: 0.45, champ: 'M1', px: 4.3, pd: '2026-12-15' },
    { a: 'new', h: '1m', pc: 0.5, champ: 'M1', px: 1, pd: '2026-12-15' },
  ];
  const S = {
    'forecasts/2026-12-13': { date: '2026-12-13', items: [{ a: 'gold', h: '1m', m: { M1: 0.1, M5: 0.1 }, champ: 'M1' }] },
    'forecasts/2026-12-14': { date: '2026-12-14', items: [
      { a: 'gold', h: '1m', m: { M1: 0.55, M5: 0.58 }, champ: 'M1', px: 2000, pd: '2026-12-14' },
      { a: 'btc', h: '1m', m: { M1: 0.495 }, champ: 'M1', px: 100, pd: '2026-12-14' },
      { a: 'ust10y', h: '1m', m: { M1: 0.48 }, champ: 'M1', px: 4.2, pd: '2026-12-14' },
    ] },
    'forecasts/2026-12-15': { date: '2026-12-15', items: [] },
  };
  const ch = forecastChanges(items, S, '2026-12-15', { ust10y: 'yield' });
  assert.equal(ch.prevDate, '2026-12-14', 'bỏ doc của chính hôm nay, lấy ngày liền trước');
  assert.deepEqual(ch.items.map((x) => x.a), ['gold', 'ust10y', 'btc'], 'tài sản mới chưa có trong doc trước thì bỏ qua');
  const gold = ch.items[0];
  assert.equal(gold.p0, 0.55, 'p0 là xác suất nhà vô địch hôm trước');
  assert.equal(gold.d, 0.05);
  assert.equal(gold.why, 'champ');
  assert.equal(gold.px, 0.05);
  const ust = ch.items[1];
  assert.equal(ust.why, 'price');
  assert.equal(ust.px, 0.1, 'lợi suất: chênh lệch tuyệt đối');
  assert.equal(ch.items[2].why, 'macro', 'giá đứng yên');
  const line = changesLine(ch, { gold: 'Vàng', ust10y: 'Lợi suất 10 năm' });
  assert.equal(line, 'So với dự báo 14/12: Vàng 1 tháng +5,0 điểm % (đổi mô hình dẫn); Lợi suất 10 năm 1 tháng −3,0 điểm % (giá mới).');
  const none = forecastChanges(items, { 'forecasts/2026-12-15': { date: '2026-12-15', items: [] } }, '2026-12-15');
  assert.deepEqual(none, { prevDate: null, items: [] });
  assert.match(changesLine(none, {}), /chưa có dự báo trước/);
  assert.equal(changesLine(undefined, {}), null, 'bundle cũ: không có dòng');
});

test('Xác suất theo ngày: lấy xác suất nhà vô địch từ sổ, thêm hôm nay, phần nghìn, cắt số ngày', async () => {
  const { probHistory } = await import('../tools/mrc.mjs');
  const items = [{ a: 'gold', h: '1m', pc: 0.6123 }, { a: 'gold', h: '3m', pc: 0.55 }, { a: 'new', h: '1m', pc: 0.5 }];
  const S = {
    'forecasts/2026-12-13': { date: '2026-12-13', items: [{ a: 'gold', h: '1m', m: { M1: 0.1, M5: 0.48 }, champ: 'M5' }] },
    'forecasts/2026-12-14': { date: '2026-12-14', items: [{ a: 'gold', h: '1m', m: { M1: 0.55 }, champ: 'M1' }, { a: 'gold', h: '3m', m: { M1: 0.52 }, champ: 'M1' }] },
    'forecasts/2026-12-15': { date: '2026-12-15', items: [{ a: 'gold', h: '1m', m: { M1: 0.9 }, champ: 'M1' }] },
    'meta/status': {},
  };
  const ph = probHistory(items, S, '2026-12-15');
  assert.deepEqual(ph.d, ['2026-12-13', '2026-12-14', '2026-12-15'], 'doc của chính hôm nay thay bằng dự báo đang chạy');
  assert.deepEqual(ph.p.gold['1m'], [480, 550, 612], 'xác suất của nhà vô địch ngày đó, phần nghìn');
  assert.deepEqual(ph.p.gold['3m'], [null, 520, 550], 'ngày thiếu mục là null');
  assert.deepEqual(ph.p.new['1m'], [null, null, 500]);
  const cut = probHistory(items, S, '2026-12-15', 2);
  assert.deepEqual(cut.d, ['2026-12-14', '2026-12-15']);
  assert.deepEqual(cut.p.gold['1m'], [550, 612]);
  assert.deepEqual(probHistory(items, {}, '2026-12-15'), { d: ['2026-12-15'], p: { gold: { '1m': [612], '3m': [550] }, new: { '1m': [500] } } });
});

test('Bớt báo động giả: "số cũ" theo nhịp công bố thực, nguồn đã ngừng tách riêng', async () => {
  const { qaNotice, typicalGap } = await import('../tools/mrc.mjs');
  const monthly20 = ['2026-06-22', '2026-07-20', '2026-08-20', '2026-09-20', '2026-10-20', '2026-11-20'];
  assert.equal(typicalGap(monthly20), 31);
  assert.equal(typicalGap(['2026-01-01']), null);
  const series = [
    { id: 'lpr', name: 'LPR', freq: 'D', pubLagDays: 1, d: monthly20, source: { name: 'X' } },
    { id: 'ip', name: 'IP', freq: 'M', pubLagDays: 60, d: ['2025-01-01', '2025-02-01', '2025-03-01'], source: { name: 'IMF' } },
    { id: 'us', name: 'US', freq: 'D', pubLagDays: 1, d: ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'] },
  ];
  const qa = { series: [{ id: 'lpr', last: '2026-11-20' }], issues: ['lpr: số cũ 26 ngày', 'ip: số cũ 655 ngày', 'us: số cũ 30 ngày', 'btc: số cũ 5 ngày', 'lpr: giữ số cũ lỗi'] };
  const n = qaNotice(qa, series);
  assert.deepEqual(n.issues, ['us: số cũ 30 ngày', 'btc: số cũ 5 ngày', 'lpr: giữ số cũ lỗi'], 'chuỗi ngày thật sự cũ, giá và lỗi nguồn vẫn báo');
  assert.deepEqual(n.issuesAll, qa.issues, 'giữ nguyên bản để đối chiếu');
  assert.deepEqual(n.quieted, [{ id: 'lpr', name: 'LPR', last: '2026-11-20', ageDays: 26, gapDays: 31, limitDays: 48 }]);
  assert.deepEqual(n.stopped, [{ id: 'ip', name: 'IP', last: '2025-03-01', ageDays: 655, source: 'IMF' }]);
  assert.deepEqual(qaNotice({ ...qa, issues: ['lpr: số cũ 49 ngày'] }, series).issues, ['lpr: số cũ 49 ngày'], 'quá ngưỡng nhịp công bố thì vẫn báo');
  assert.equal(qaNotice(null, series), null);
});

test('Sổ dự báo cộng dồn: đúng hướng, Brier so với M1, vùng 80%, không đếm trùng, ngày chấm kế tiếp', async () => {
  const { ledgerTally, ledgerIdleLine } = await import('../tools/mrc.mjs');
  const mk = (fd, a, h, pc, p1, y, inBand) => ({ fd, a, g: 'x', h, champ: 'M2', y, inBand, models: { M1: { p: p1 }, M2: { p: pc } } });
  const S = {
    'scores/summary': { updated: '2026-12-24', cum: {} },
    'scores/2026-12-23': { date: '2026-12-23', matured: [mk('2026-11-22', 'gold', '1m', 0.7, 0.5, 1, true), mk('2026-11-22', 'btc', '1m', 0.6, 0.5, 0, false)] },
    'scores/2026-12-24': { date: '2026-12-24', matured: [mk('2026-11-23', 'gold', '1m', 0.4, 0.5, 0, true), mk('2026-11-22', 'gold', '1m', 0.7, 0.5, 1, true)] },
  };
  const t = ledgerTally(S, { pending: { '1m': ['2026-11-25', '2026-11-24'], '3m': ['2026-11-22'] } });
  assert.equal(t['1m'].n, 3, 'gold 22/11 chấm hai lần chỉ đếm một');
  assert.equal(t['1m'].hit, 2, '0,6 mà giảm là sai hướng; 0,4 mà giảm là đúng');
  assert.equal(t['1m'].brier, 0.2033); // (0,09 + 0,36 + 0,16) / 3
  assert.equal(t['1m'].brierM1, 0.25);
  assert.equal(t['1m'].inBand, 2);
  assert.equal(t['1m'].firstFd, '2026-11-22');
  assert.equal(t['1m'].lastFd, '2026-11-23');
  assert.equal(t['1m'].lastScored, '2026-12-24');
  assert.equal(t['1m'].nextDue, '2026-12-24', 'ngày chờ sớm nhất 24/11 + 30 ngày');
  assert.equal(t['3m'].n, 0);
  assert.equal(t['3m'].nextDue, '2027-02-21');
  assert.match(ledgerIdleLine(t['1m']), /đúng hướng 2\/3, Brier 0,203 so với M1 0,250/);
  assert.match(ledgerIdleLine(t['3m']), /chấm khi có giá ngày 21\/02/);
  assert.match(ledgerIdleLine(undefined), /Chưa có dự báo trực tiếp nào tới hạn/, 'bundle cũ');
  assert.deepEqual(ledgerTally({}, null)['1m'], { n: 0, hit: 0, brier: null, brierM1: null, inBand: 0, firstFd: null, lastFd: null, lastScored: null, nextDue: null });
});

test('Tài sản trễ phiên so với tài sản cùng lịch giao dịch: báo trong qa.issues và qa.lagging', async () => {
  const { qaNotice, lagCheck, usBondOnlyHoliday } = await import('../tools/mrc.mjs');
  const A = (id, name, d) => ({ id, name, d });
  // 15/12/2026 (thứ Ba): S&P 500 có 14/12, Nasdaq còn 11/12; Brent 11/12, vàng có giá thứ Bảy 12/12 và thứ Hai 14/12
  const assets = [
    A('spx', 'S&P 500', ['2026-12-10', '2026-12-11', '2026-12-14']),
    A('ndq', 'Nasdaq Composite', ['2026-12-10', '2026-12-11']),
    A('vix', 'VIX', ['2026-12-11', '2026-12-14']),
    A('gold', 'Vàng', ['2026-12-11', '2026-12-12', '2026-12-14']),
    A('brent', 'Dầu Brent', ['2026-12-10', '2026-12-11']),
    A('dxy', 'DXY', ['2026-12-11', '2026-12-12']),
    A('btc', 'BTC', ['2026-12-13', '2026-12-14']),
    A('eth', 'ETH', ['2026-12-13', '2026-12-14']),
  ];
  const lag = lagCheck(assets);
  assert.deepEqual(lag.map((x) => [x.id, x.peer, x.sessions]), [['ndq', 'spx', 1], ['brent', 'gold', 1], ['dxy', 'gold', 1]]);
  assert.equal(lagCheck([A('gold', 'Vàng', ['2026-12-18', '2026-12-19', '2026-12-20']), A('brent', 'Dầu Brent', ['2026-12-18'])]).length, 0, 'giá cuối tuần không tính là phiên');
  // Veterans Day 11/11/2026 (thứ Tư): trái phiếu nghỉ, chứng khoán mở → lợi suất 10 năm không bị báo
  assert.equal(usBondOnlyHoliday('2026-11-11'), true);
  assert.equal(usBondOnlyHoliday('2026-10-12'), true);
  assert.equal(usBondOnlyHoliday('2026-12-14'), false);
  const bond = [A('spx', 'S&P 500', ['2026-11-10', '2026-11-11']), A('ust10y', 'Lợi suất 10 năm Mỹ', ['2026-11-10'])];
  assert.equal(lagCheck(bond).length, 0);
  assert.equal(lagCheck([A('spx', 'S&P 500', ['2026-11-10', '2026-11-11', '2026-11-12']), A('ust10y', 'Lợi suất 10 năm Mỹ', ['2026-11-10'])])[0].sessions, 1);
  const n = qaNotice({ issues: ['x: lỗi'], series: [] }, [], assets);
  assert.equal(n.issues[0], 'Nasdaq Composite: giá cũ hơn S&P 500 1 phiên (còn giá 11/12, S&P 500 đã có 14/12)');
  assert.equal(n.issues.at(-1), 'x: lỗi');
  assert.equal(n.lagging.length, 3);
  assert.equal(qaNotice({ issues: [] }, []).lagging, undefined, 'không truyền giá thì giữ hành vi cũ');
});

test('Tóm tắt tuần: biến động tuần, xác suất đổi so với dự báo đầu tuần, chấm, phép thử, dòng tin nhắn', async () => {
  const { weekSummary, weekLines, weekReleases } = await import('../tools/mrc.mjs');
  // 300 phiên ngày làm việc tới 2026-12-25; biến động ngày ±1% xen kẽ, tuần cuối tăng đều 1%/phiên.
  const dates = [];
  for (let t = Date.parse('2026-12-25T00:00:00Z'); dates.length < 300; t -= 864e5) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) dates.unshift(new Date(t).toISOString().slice(0, 10));
  }
  const mk = (id, kind, step) => {
    const vals = [100];
    for (let i = 1; i < dates.length; i++) vals.push(dates[i] > '2026-12-19' ? (kind === 'price' ? vals[i - 1] * (1 + step) : vals[i - 1] + step) : (kind === 'price' ? vals[i - 1] * (i % 2 ? 1.01 : 1 / 1.01) : vals[i - 1] + (i % 2 ? 0.01 : -0.01)));
    const ret = vals.map((v, i) => (i ? (kind === 'price' ? Math.log(v / vals[i - 1]) : v - vals[i - 1]) : NaN));
    return { id, name: id.toUpperCase(), kind, dates, vals, ret };
  };
  const run = { data: { forecastAssets: [mk('gold', 'price', 0.01), mk('btc', 'price', 0.001), mk('ust10y', 'yield', 0.05)] },
    live: { items: [{ a: 'gold', h: '1m', pc: 0.6 }, { a: 'btc', h: '1m', pc: 0.505 }, { a: 'ust10y', h: '3m', pc: 0.4 }] } };
  const S = {
    'forecasts/2026-12-18': { date: '2026-12-18', items: [{ a: 'gold', h: '1m', m: { M1: 0.1 }, champ: 'M1' }] },
    'forecasts/2026-12-19': { date: '2026-12-19', items: [{ a: 'gold', h: '1m', m: { M1: 0.5, M5: 0.52 }, champ: 'M5' }, { a: 'btc', h: '1m', m: { M1: 0.5 }, champ: 'M1' }, { a: 'ust10y', h: '3m', m: { M1: 0.45 }, champ: 'M1' }] },
    'forecasts/2026-12-26': { date: '2026-12-26', items: [] },
    'scores/2026-12-19': { date: '2026-12-19', matured: [{ h: '1m', champ: 'M1', y: 1, models: { M1: { p: 0.9 } } }] },
    'scores/2026-12-22': { date: '2026-12-22', matured: [{ fd: '2026-11-22', a: 'gold', h: '1m', champ: 'M5', y: 1, models: { M5: { p: 0.6 } } }, { fd: '2026-11-22', a: 'btc', h: '1m', champ: 'M1', y: 1, models: { M1: { p: 0.4 } } }] },
    'scores/2026-12-23': { date: '2026-12-23', matured: [{ fd: '2026-11-22', a: 'gold', h: '1m', champ: 'M5', y: 1, models: { M5: { p: 0.6 } } }] },
    'experiments/exp-007': { id: 'exp-007', title: 'Thử', status: 'shadow', testedAt: '2026-12-20' },
    'experiments/exp-001': { id: 'exp-001', title: 'Cũ', status: 'rejected', testedAt: '2026-11-22' },
  };
  const w = weekSummary(run, S, '2026-12-26');
  assert.equal(w.from, '2026-12-19');
  assert.equal(w.base, '2026-12-19', 'so với dự báo cũ nhất trong tuần, bỏ ngày trước tuần và chính hôm nay');
  assert.equal(w.moves[0].id, 'ust10y');
  assert.equal(w.moves[0].from, '2026-12-18', 'phiên cuối trước tuần (19/12 là thứ Bảy)');
  assert.equal(w.moves[0].ch, 0.25, 'lợi suất: hiệu số 5 phiên × 0,05');
  assert.equal(w.moves.find((m) => m.id === 'gold').ch, 0.051, 'giá: % thay đổi trong tuần');
  assert.deepEqual(w.probs.map((x) => [x.a, x.d]), [['gold', 0.08], ['ust10y', -0.05], ['btc', 0.005]], 'xác suất nhà vô địch, xếp theo độ lớn');
  assert.deepEqual(w.scored, { '1m': { n: 2, hit: 1 } }, 'chỉ doc chấm sau ngày bắt đầu tuần; chấm lại cùng dự báo không tính hai lần');
  assert.deepEqual(w.exps.map((e) => e.id), ['exp-007']);
  w.releases = weekReleases({ releases: [{ source: 'release', version: '2.11.0', date: '2026-12-26', title: 'a' }, { source: 'runner', version: '2.10.1', date: '2026-12-24' },
    { source: 'release', version: '2.10.0', date: '2026-12-25', title: 'b' }, { source: 'release', version: '2.5.0', date: '2026-12-19', title: 'c' }] }, w.from, '2026-12-26');
  assert.deepEqual(w.releases.map((r) => r.version), ['2.11.0', '2.10.0']);
  const L = weekLines(w, { gold: 'Vàng', ust10y: 'Lợi suất 10 năm' });
  assert.equal(L.length, 2);
  assert.match(L[0], /^Tuần qua \(20\/12–26\/12\): biến động mạnh nhất Lợi suất 10 năm \+25 điểm cơ bản/);
  assert.match(L[0], /xác suất đổi nhiều nhất Vàng 1 tháng \+8,0 điểm %, Lợi suất 10 năm 3 tháng −5,0 điểm %\.$/);
  assert.equal(L[1], 'Trong tuần: dự báo tới hạn 1 tháng đúng hướng 1/2; 1 phép thử (1 qua cửa); 2 bản cập nhật (v2.10.0–v2.11.0).');
  assert.deepEqual(weekLines(undefined, {}), [], 'bundle cũ: không có dòng');
  const calm = weekLines({ ...w, probs: [{ a: 'btc', h: '1m', d: -0.0012 }] }, { btc: 'Bitcoin' });
  assert.match(calm[0], /xác suất gần như đứng yên \(đổi lớn nhất Bitcoin 1 tháng −0,1 điểm %\)\.$/);
  const empty = weekSummary({ data: { forecastAssets: [] }, live: { items: [] } }, {}, '2026-12-26');
  assert.equal(empty.base, null);
  assert.match(weekLines(empty, {})[1], /chưa dự báo thật nào tới hạn/);
});

test('Sức khỏe nguồn: nguồn hỏng từ ngày nào, mấy ngày liền; nguồn đã hồi phục; dòng tin nhắn sáng', async () => {
  const { sourceHealth, healthLine, loadQaHistory, provider } = await import('../tools/mrc.mjs');
  assert.equal(provider('BIS lãi suất điều hành JP'), 'BIS');
  assert.equal(provider(null), 'khác');
  const ok = (id, source) => ({ id, status: 'ok', errors: [], source });
  const bad = (id, source, err = 'RuntimeError: HTTP 503: body { font-family: x }') => ({ id, status: 'giữ số cũ', errors: [err], source });
  const day = (date, series) => ({ date, series });
  const hist = [
    day('2026-12-18', [ok('a', 'BIS A'), ok('b', 'BIS B'), bad('f', 'FRED F', 'HTTP 403'), ok('e', 'ECB E')]),
    day('2026-12-19', [ok('a', 'BIS A'), ok('b', 'BIS B'), ok('f', 'FRED F'), bad('e', 'ECB E')]),
    day('2026-12-21', [bad('a', 'BIS A'), ok('b', 'BIS B'), ok('f', 'FRED F'), ok('e', 'ECB E')]),
    day('2026-12-22', [bad('a', 'BIS A'), bad('b', 'BIS B'), ok('f', 'FRED F'), ok('e', 'ECB E')]),
    day('2026-12-23', [bad('a', 'BIS A'), bad('b', 'BIS B'), { id: 'f', status: 'nối nguồn phụ', errors: ['HTTP 403'], source: 'FRED F' }, ok('e', 'ECB E')]),
  ];
  const H = sourceHealth(hist, { a: 'Chuỗi A' });
  assert.equal(H.asOf, '2026-12-23');
  assert.equal(H.down.length, 1, 'nối nguồn phụ không tính là hỏng');
  assert.deepEqual(H.down[0], { source: 'BIS', ids: ['a', 'b'], names: ['Chuỗi A', 'b'], since: '2026-12-21', runs: 3, error: 'HTTP 503', days: 3 });
  assert.deepEqual(H.recovered, [{ source: 'ECB', days: 1, last: '2026-12-19' }, { source: 'FRED', days: 1, last: '2026-12-18' }]);
  assert.equal(healthLine(H), 'Nguồn hỏng kéo dài: BIS từ 21/12 (3 ngày, 2 chuỗi giữ số cũ, HTTP 503).');
  const one = sourceHealth(hist.slice(0, 1));
  assert.equal(one.down[0].runs, 1);
  assert.equal(healthLine(one), null, 'hỏng 1 lần thì chưa nêu trong tin nhắn');
  assert.equal(sourceHealth([]), null);
  assert.equal(healthLine(null), null);
  assert.equal(sourceHealth(hist, {}, 3).recovered.length, 0, 'ngoài cửa sổ thì không nêu');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-'));
  fs.mkdirSync(path.join(dir, 'qa'));
  const qaDoc = (at, series) => ({ generated_at: at, series, issues: [] });
  fs.writeFileSync(path.join(dir, 'qa', '2026-12-21.json'), JSON.stringify(qaDoc('2026-12-21T17:00:00Z', [bad('a', 'BIS A')])));
  fs.writeFileSync(path.join(dir, 'qa', '2026-12-22.json'), JSON.stringify(qaDoc('2026-12-22T10:00:00Z', [ok('a', 'BIS A')])));
  fs.writeFileSync(path.join(dir, 'qa', 'latest.json'), '{}');
  const h2 = loadQaHistory(dir, qaDoc('2026-12-22T18:00:00Z', [bad('a', 'BIS A')]));
  assert.deepEqual(h2.map((x) => x.date), ['2026-12-21', '2026-12-22'], 'bản mới nhất thay bản cùng ngày, bỏ latest.json');
  assert.equal(h2[1].series[0].status, 'giữ số cũ');
  assert.equal(sourceHealth(h2).down[0].since, '2026-12-21');
  assert.deepEqual(loadQaHistory(path.join(dir, 'khong-co')), []);
});

test('Lần gọi thử nguồn: nguồn hệ thống đang dùng lỗi, lỗi 2 lần liền, vừa chạy lại; dòng tin nhắn sáng', async () => {
  const { probeHealth, probeLine, probeUsed, usedProviders, probeFailCode, loadProbe } = await import('../tools/mrc.mjs');
  const catalog = {
    assets: [{ id: 'spx', source: { name: 'CNBC .SPX', url: 'https://www.cnbc.com/quotes/.SPX' }, check: { source: { name: 'FRED SP500' } } }],
    series: [{ id: 'cn_policy', source: { name: 'BIS lãi suất điều hành CN', url: 'https://data.bis.org/topics/CBPOL' } },
      { id: 'vn_ip', source: { name: 'IMF PI VNM.IND.IX.M', url: 'https://data.imf.org/' } }],
  };
  const used = usedProviders(catalog);
  const r = (id, group, source, ok, extra = {}) => ({ id, group, series: `Chuỗi ${id}`, source, ok, ...extra });
  assert.equal(probeUsed(r('w.bis', 'world', 'BIS WS_CBPOL', false), used), true, 'mã bộ số liệu khớp đường dẫn catalog');
  assert.equal(probeUsed(r('vn.cpi', 'vn', 'IMF SDMX CPI', false), used), false, 'cùng IMF nhưng bộ số liệu chưa dùng');
  assert.equal(probeUsed(r('vn.ip', 'vn', 'IMF SDMX PI', true), used), true);
  assert.equal(probeUsed(r('m.fred', 'meta', 'FRED SP500', false), used), false, 'nhóm thử nghiệm không tính');
  assert.equal(probeUsed(r('px.y', 'px', 'Yahoo ^GSPC', false), used), false);
  assert.equal(probeFailCode({ status: 503, error: 'BIS không trả CSV' }), 'HTTP 503');
  assert.equal(probeFailCode({ error: 'ReadTimeout: HTTPSConnectionPool(...)' }), 'ReadTimeout');
  assert.equal(probeFailCode({ status: 200 }), null);

  const probe = {
    generated_at: '2027-01-04T22:30:00Z',
    results: [r('w.bis', 'world', 'BIS WS_CBPOL', false, { status: 503 }), r('vn.cpi', 'vn', 'IMF SDMX CPI', false, { error: 'ValueError: quá 40 MB' }),
      r('px.spx', 'px', 'FRED SP500', true), r('px.y', 'px', 'Yahoo ^GSPC', false, { status: 429 }), r('px.c', 'px', 'CNBC .SPX', false, { status: 500 })],
    previous: { generated_at: '2026-12-28T02:11:36Z', summary: { ok: 3, total: 5 }, failed: { 'w.bis': 'HTTP 503', 'px.spx': 'HTTP 403', 'px.y': 'HTTP 429' } },
  };
  const ph = probeHealth(probe, catalog);
  assert.equal(ph.total, 5); assert.equal(ph.ok, 1); assert.equal(ph.prevOk, 3); assert.equal(ph.prevAt, '2026-12-28T02:11:36Z');
  assert.deepEqual(ph.failed.map((f) => [f.id, f.used, f.again]), [['w.bis', true, true], ['px.c', true, false], ['px.y', false, true], ['vn.cpi', false, false]]);
  assert.deepEqual(ph.recovered, [{ id: 'px.spx', series: 'Chuỗi px.spx', source: 'FRED SP500', used: true }]);
  assert.equal(probeLine(ph), 'Gọi thử nguồn 05/01: lỗi 2 lần liền ở BIS WS_CBPOL (Chuỗi w.bis, HTTP 503).');
  assert.equal(probeLine(ph, new Set(['BIS'])), null, 'giờ Việt Nam: 22:30Z ngày 04/01 là sáng 05/01');
  assert.equal(probeLine(ph, new Set(['BIS'])), null, 'đã nêu ở dòng nguồn hỏng kéo dài thì không lặp');
  const first = probeHealth({ ...probe, previous: undefined }, catalog);
  assert.equal(first.failed[0].again, null, 'không có lần trước: chưa biết');
  assert.equal(probeLine(first), null);
  assert.deepEqual(first.recovered, []);
  assert.equal(probeHealth(null, catalog), null);
  assert.equal(probeHealth({ results: [] }, catalog), null);
  assert.equal(loadProbe(path.join(os.tmpdir(), 'khong-co-thu-muc-nay')), null);
});
