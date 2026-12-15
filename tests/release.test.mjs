import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAll, validateRelease, buildChangelog, ROUTE_IDS, latestVersion, releaseBrief } from '../tools/changelog.mjs';
import { add, nextVersion, pick, diffItems } from '../tools/release.mjs';
import { releaseLine, runningVersion, INITIAL_VERSION } from '../tools/mrc.mjs';

const w = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v, null, 1)); };

const NOTE = {
  kind: 'insight', title: 'So với hôm qua trên Tổng quan', summary: 'Thẻ mới nêu thay đổi xác suất lớn nhất so với hôm trước.',
  story: 'Giờ anh có thể thấy ngay tài sản nào đổi xác suất nhiều nhất so với hôm qua.', changes: ['Thẻ So với hôm qua'],
  why: 'Biết nhanh điều gì đã đổi để không phải tự so từng dòng.', where: [{ label: 'Tổng quan', route: 'tong-quan' }],
  forecastImpact: 'none', forecastNote: 'Không đổi dự báo: so A/B 28/28 mục giống hệt.', backlog: 'B-001', by: 'Kiểm thử',
};

/** Repo giả tối thiểu: package.json, backlog, changelog, trạng thái, danh sách tài sản. */
function fakeRoot({ releases = [], modelVersions = [], status = { version: '2.0.0' }, items } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-rel-'));
  w(path.join(root, 'package.json'), { name: 'x', version: '2.0.0' });
  w(path.join(root, 'package-lock.json'), { name: 'x', version: '2.0.0', packages: { '': { name: 'x', version: '2.0.0' } } });
  w(path.join(root, 'data', 'prices', 'btc.json'), {});
  w(path.join(root, 'state', 'meta', 'status.json'), status);
  for (const v of modelVersions) w(path.join(root, 'state', 'versions', `${v.version}.json`), v);
  for (const r of releases) w(path.join(root, 'changelog', `${r.version}.json`), r);
  w(path.join(root, 'improve', 'backlog.json'), { schemaVersion: 1, items: items || [
    { id: 'B-001', title: 'So với hôm qua trên Tổng quan', kind: 'insight', priority: 1, status: 'todo', size: 'M', story: 'Anh thấy thay đổi xác suất so với hôm qua.', accept: ['thẻ hiện'], deps: [] },
    { id: 'B-002', title: 'Bớt cảnh báo giả về số liệu', kind: 'reliability', priority: 2, status: 'todo', size: 'S', story: 'Tin nhắn chỉ nêu sự cố thật về số liệu.', accept: ['ít cảnh báo hơn'], deps: [] },
    { id: 'B-003', title: 'Tóm tắt tuần ngày Chủ nhật', kind: 'insight', priority: 1, status: 'todo', size: 'S', story: 'Chủ nhật anh có bản tóm tắt tuần.', accept: ['có tóm tắt'], deps: ['B-001'] },
  ] });
  return root;
}

test('changelog/ và improve/ của repo đạt kiểm tra; ROUTE_IDS khớp trang', () => {
  const r = checkAll();
  assert.deepEqual(r.errors, []);
  assert.ok(r.releases >= 1 && r.backlog >= 10);
  const main = fs.readFileSync('src/ui/main.js', 'utf8');
  const ids = [...main.matchAll(/\['([a-z-]+)', '[^']+', [a-z]+\]/g)].map((m) => m[1]);
  assert.deepEqual(ids, ROUTE_IDS);
});

test('kiểm ghi chú bản cập nhật: thiếu story, route lạ, kind lạ', () => {
  const ok = { ...NOTE, version: '2.1.0', date: '2026-12-16' };
  assert.deepEqual(validateRelease(ok), []);
  assert.ok(validateRelease({ ...ok, story: '' }).some((e) => e.startsWith('story')));
  assert.ok(validateRelease({ ...ok, where: [{ label: 'X', route: 'khong-co' }] }).some((e) => e.includes('không phải trang')));
  assert.ok(validateRelease({ ...ok, where: [] }).some((e) => e.includes('ít nhất một mục where')));
  assert.ok(validateRelease({ ...ok, kind: 'cosmetic' }).some((e) => e.startsWith('kind')));
  assert.ok(validateRelease({ ...ok, forecastImpact: 'experiment' }).some((e) => e.includes('experiment')));
  assert.deepEqual(validateRelease({ ...ok, where: [{ label: 'BTC', route: 'tai-san-btc' }] }, { assetIds: new Set(['btc']) }), []);
  assert.ok(validateRelease({ ...ok, where: [{ label: 'X', route: 'tai-san-xyz' }] }, { assetIds: new Set(['btc']) }).length);
});

test('version kế tiếp tăng từ số lớn nhất của bản mã, thay đổi mô hình và trạng thái', () => {
  const root = fakeRoot({ modelVersions: [{ version: '2.3.0', date: '2026-12-01', events: [{ kind: 'minor', type: 'promotion', text: 'Lên ngôi M5' }] }],
    releases: [{ ...NOTE, version: '2.2.0', date: '2026-11-30' }] });
  assert.equal(latestVersion({ root }), '2.3.0');
  assert.equal(nextVersion('insight', { root }), '2.4.0');
  assert.equal(nextVersion('fix', { root }), '2.3.1');
  assert.throws(() => nextVersion('cosmetic', { root }));
});

test('add: ghi changelog, đổi package.json, đánh dấu việc, ghi nhật ký ngày; từ chối ghi chú thiếu', () => {
  const root = fakeRoot();
  const notes = path.join(root, 'notes.json');
  w(notes, NOTE);
  const r = add({ notes, today: '2026-12-16', root });
  assert.equal(r.version, '2.1.0');
  const rel = JSON.parse(fs.readFileSync(path.join(root, 'changelog', '2.1.0.json'), 'utf8'));
  assert.equal(rel.date, '2026-12-16');
  assert.ok(rel.createdAt);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, '2.1.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages[''].version, '2.1.0');
  const b1 = JSON.parse(fs.readFileSync(path.join(root, 'improve', 'backlog.json'), 'utf8')).items[0];
  assert.deepEqual([b1.status, b1.done.version], ['done', '2.1.0']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'improve', 'log', '2026-12-16.json'), 'utf8')).status, 'released');
  assert.deepEqual(checkAll(root).errors, []);
  // việc lớn mới xong một phần: giữ "doing"
  w(notes, { ...NOTE, backlog: 'B-002', kind: 'fix' });
  const r2 = add({ notes, today: '2026-12-17', root, partial: 'phần trang' });
  assert.equal(r2.version, '2.1.1');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'improve', 'backlog.json'), 'utf8')).items[1].status, 'doing');
  // thiếu story, hoặc version không lớn hơn bản đã có: không ghi gì
  w(notes, { ...NOTE, story: '' });
  assert.throws(() => add({ notes, today: '2026-12-18', root }), /story/);
  w(notes, { ...NOTE, version: '2.1.0' });
  assert.throws(() => add({ notes, today: '2026-12-18', root }), /lớn hơn/);
});

test('gộp nhật ký: bản mã và thay đổi mô hình chung một danh sách; việc kế tiếp bỏ việc còn chờ', () => {
  const root = fakeRoot({
    releases: [{ ...NOTE, version: '2.0.0', date: '2026-11-25', kind: 'feature' }, { ...NOTE, version: '2.1.0', date: '2026-12-15', createdAt: '2026-12-15T11:00:00Z' }],
    modelVersions: [{ version: '2.0.0', date: '2026-11-22', events: [{ type: 'init', text: 'Khởi tạo' }] }, { version: '2.2.0', date: '2026-12-16', events: [{ type: 'promotion', text: 'Lên ngôi M5 ở Việt Nam 1m' }] }],
  });
  const cl = buildChangelog({ root, stateDir: path.join(root, 'state'), status: { version: '2.2.0' }, today: '2026-12-16' });
  assert.deepEqual(cl.releases.map((r) => `${r.version}:${r.source}`), ['2.2.0:runner', '2.1.0:release', '2.0.0:release']);
  assert.deepEqual(cl.releases[2].modelEvents, ['Khởi tạo'], 'cùng version thì gộp sự kiện mô hình vào bản mã');
  assert.equal(cl.current, '2.2.0');
  assert.deepEqual(cl.next.map((x) => x.id), ['B-001', 'B-002'], 'B-003 còn chờ B-001');
  assert.equal(cl.stats.releases, 2);
  assert.deepEqual(releaseBrief(cl).map((r) => r.version), ['2.1.0', '2.0.0']);
  // dòng tin nhắn: bản ra hôm qua sau 08:00 vẫn được nêu sáng nay
  assert.match(releaseLine(cl, '2026-12-16'), /^Mới: v2\.1\.0 /);
  assert.match(releaseLine(cl, '2026-12-20'), /chưa có bản cập nhật mới \(bản gần nhất v2\.1\.0/);
  const withFail = { ...cl, attempts: [{ date: '2026-12-20', status: 'no-release', reason: 'CI đỏ, đã hoàn tác' }] };
  assert.match(releaseLine(withFail, '2026-12-20'), /chưa ra bản mới: CI đỏ/);
  assert.equal(releaseLine(null, '2026-12-20'), null);
});

test('chọn việc: tránh lặp loại việc của các bản gần nhất, sửa lỗi không bị trừ', () => {
  const root = fakeRoot({ releases: [{ ...NOTE, version: '2.1.0', date: '2026-12-15' }, { ...NOTE, version: '2.2.0', date: '2026-12-16' }] });
  const p = pick({ root, today: '2026-12-17' });
  assert.equal(p.candidates[0].id, 'B-002', 'hai bản gần nhất đều là góc nhìn mới nên sửa lỗi lên trước');
  assert.ok(!p.candidates.some((c) => c.id === 'B-003'), 'việc còn chờ không được gợi ý');
  assert.equal(pick({ root, today: '2026-12-30' }).candidates[0].id, 'B-001', 'bản cũ hơn 7 ngày không còn tính là vừa làm');
});

test('so A/B: phát hiện khác biệt từng mô hình và mục mất', () => {
  const a = [{ a: 'btc', h: '1m', m: { M1: 0.5, M5: 0.52 }, q: [-1, 0, 1] }, { a: 'gold', h: '1m', m: { M1: 0.6 }, q: [0, 0, 0] }];
  assert.equal(diffItems(a, structuredClone(a)).identical, true);
  const b = structuredClone(a);
  b[0].m.M5 = 0.55;
  b.pop();
  const d = diffItems(a, b);
  assert.equal(d.identical, false);
  assert.ok(d.diffs.some((x) => x.field === 'm.M5' && x.to === 0.55));
  assert.ok(d.diffs.some((x) => x.key === 'gold|1m' && x.field === 'mất mục'));
  assert.equal(d.maxDp, 0.03);
});

test('version đang chạy: lớn nhất giữa trạng thái và bản mã mới nhất', () => {
  const root = fakeRoot({ releases: [{ ...NOTE, version: '2.4.0', date: '2026-12-16' }] });
  assert.equal(runningVersion('2.0.0', root), '2.4.0');
  assert.equal(runningVersion('2.5.0', root), '2.5.0');
  assert.equal(runningVersion(null, fs.mkdtempSync(path.join(os.tmpdir(), 'mr-empty-'))), INITIAL_VERSION);
});
