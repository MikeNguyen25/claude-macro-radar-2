// Nhật ký phiên bản của macro-radar 2: đọc, kiểm và gộp các bản cập nhật để trang và tin nhắn sáng dùng.
//
// Hai nguồn, cùng một dãy số version:
//   changelog/<version>.json   bản cập nhật mã (tính năng, số liệu, sửa lỗi...), do tác vụ cải tiến hằng ngày
//                              hoặc phiên làm việc với Mike ghi bằng tools/release.mjs
//   state/versions/<v>.json    thay đổi mô hình do GitHub Actions ghi (lên ngôi, hạ ngôi, tối ưu, quay lại)
// Kèm theo: improve/backlog.json (việc sắp làm) và improve/log/<ngày>.json (kết quả từng lần cải tiến).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = 'MikeNguyen25/claude-macro-radar-2';
export const SCHEMA = 1;

/** Loại bản cập nhật và nhãn tiếng Việt. */
export const KINDS = {
  feature: 'Tính năng',
  insight: 'Góc nhìn mới',
  data: 'Số liệu',
  model: 'Mô hình',
  reliability: 'Ổn định',
  fix: 'Sửa lỗi',
};
/** Bản nào tăng số giữa (minor), bản nào tăng số cuối (patch). */
export const KIND_BUMP = { feature: 'minor', insight: 'minor', data: 'minor', model: 'minor', reliability: 'patch', fix: 'patch' };
/** Trang của app (khớp ROUTES trong src/ui/main.js; kiểm thử so hai danh sách). */
export const ROUTE_IDS = ['tong-quan', 'tai-san', 'vi-mo', 'kich-ban', 'do-tin-cay', 'ai', 'phuong-phap', 'nhat-ky'];
export const IMPACTS = ['none', 'experiment', 'changed'];
export const BACKLOG_STATUS = ['todo', 'doing', 'done', 'blocked', 'dropped'];
/** Số bản tối đa trong data/changelog.json (bản cũ hơn vẫn nằm trong repo). */
export const MAX_RELEASES = 200;

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** So sánh hai version a.b.c; số âm nếu a < b. Bỏ qua hậu tố rc. */
export function cmpVersion(a, b) {
  const pa = String(a).split(/[.-]/).map(Number);
  const pb = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
export const maxVersion = (...vs) => vs.flat().filter((v) => typeof v === 'string' && SEMVER.test(v)).sort(cmpVersion).pop() || null;

function readDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    try { return { file: f, doc: readJson(path.join(dir, f)) }; } catch (e) { return { file: f, error: e.message }; }
  });
}

/** Bản cập nhật mã trong changelog/, mới nhất trước. */
export function loadReleases(root = ROOT) {
  return readDir(path.join(root, 'changelog')).filter((x) => x.doc).map((x) => x.doc).sort((a, b) => cmpVersion(b.version, a.version));
}

/** Thay đổi mô hình do runner ghi trong state/versions/. */
export function loadModelVersions(stateDir) {
  return readDir(path.join(stateDir, 'versions')).filter((x) => x.doc?.version).map((x) => x.doc);
}

export function loadBacklog(root = ROOT) {
  const f = path.join(root, 'improve', 'backlog.json');
  return fs.existsSync(f) ? readJson(f) : { schemaVersion: SCHEMA, items: [] };
}

/** Nhật ký các lần cải tiến (mỗi ngày một file), mới nhất trước. */
export function loadAttempts(root = ROOT) {
  return readDir(path.join(root, 'improve', 'log')).filter((x) => x.doc?.date).map((x) => x.doc).sort((a, b) => b.date.localeCompare(a.date));
}

/** Version mới nhất mà repo biết: bản cập nhật mã, thay đổi mô hình và version đang chạy. */
export function latestVersion({ root = ROOT, stateDir = path.join(root, 'state'), status = null } = {}) {
  return maxVersion(loadReleases(root).map((r) => r.version), loadModelVersions(stateDir).map((v) => v.version), status?.version || []);
}

// ------------------------------------------------------------------ kiểm tra

const str = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.length <= max;

/**
 * Kiểm một bản cập nhật. Trả danh sách lỗi (rỗng là đạt).
 * @param {object} r @param {{backlogIds?:Set<string>, assetIds?:Set<string>}} [ctx]
 */
export function validateRelease(r, ctx = {}) {
  const e = [];
  if (!r || typeof r !== 'object') return ['không phải object'];
  if (!SEMVER.test(r.version || '')) e.push('version phải dạng a.b.c');
  if (!isDate(r.date)) e.push('date phải dạng YYYY-MM-DD');
  if (!KINDS[r.kind]) e.push(`kind phải là một trong ${Object.keys(KINDS).join(', ')}`);
  if (!str(r.title, 8, 90)) e.push('title 8–90 ký tự');
  if (!str(r.summary, 20, 400)) e.push('summary 20–400 ký tự');
  if (!str(r.story, 20, 300)) e.push('story 20–300 ký tự: một câu "Giờ anh có thể..." nói việc Mike làm được mà trước đó chưa làm được');
  if (!str(r.why, 20, 400)) e.push('why 20–400 ký tự');
  if (!Array.isArray(r.changes) || r.changes.length < 1 || r.changes.length > 8 || !r.changes.every((c) => str(c, 5, 240))) e.push('changes: 1–8 dòng, mỗi dòng 5–240 ký tự');
  const where = r.where || [];
  if (!Array.isArray(where) || where.length > 6) e.push('where: tối đa 6 mục');
  else {
    for (const w of where) {
      if (!str(w?.label, 2, 80)) e.push('where[].label 2–80 ký tự');
      const rt = w?.route ?? '';
      const ok = rt === '' || rt === 'co-gi-moi' || ROUTE_IDS.includes(rt) || (/^tai-san-[a-z0-9_]+$/.test(rt) && (!ctx.assetIds || ctx.assetIds.has(rt.slice(8))));
      if (!ok) e.push(`where[].route "${rt}" không phải trang của app`);
    }
    if (['feature', 'insight', 'data'].includes(r.kind) && !where.some((w) => w.route)) e.push('bản tính năng, góc nhìn, số liệu cần ít nhất một mục where có route để Mike bấm tới');
  }
  if (r.metrics !== undefined && (!Array.isArray(r.metrics) || r.metrics.length > 8 || !r.metrics.every((m) => str(m?.label, 2, 80) && typeof m.before === 'string' && typeof m.after === 'string' && m.before.length <= 60 && m.after.length <= 60))) {
    e.push('metrics: tối đa 8 mục {label, before, after}, before/after là chuỗi ≤ 60 ký tự');
  }
  if (!IMPACTS.includes(r.forecastImpact)) e.push(`forecastImpact phải là ${IMPACTS.join(', ')}`);
  if (!str(r.forecastNote, 10, 240)) e.push('forecastNote 10–240 ký tự: nói rõ dự báo có đổi không và vì sao');
  if (r.forecastImpact === 'experiment' && !/^exp-[a-z0-9-]+$/.test(r.experiment || '')) e.push('forecastImpact experiment cần experiment: "exp-..."');
  if (r.backlog !== undefined && r.backlog !== null && ctx.backlogIds && !ctx.backlogIds.has(r.backlog)) e.push(`backlog ${r.backlog} không có trong improve/backlog.json`);
  if (r.ideas !== undefined && (!Array.isArray(r.ideas) || !r.ideas.every((x) => typeof x === 'string' && x.length <= 80))) e.push('ideas: mảng id đề xuất');
  if (!str(r.by, 3, 80)) e.push('by: ai làm bản này (ví dụ "Claude · tác vụ cải tiến 05:13")');
  return e;
}

export function validateBacklog(b) {
  const e = [];
  if (!b || !Array.isArray(b.items)) return ['backlog thiếu items'];
  const ids = new Set();
  for (const it of b.items) {
    const tag = it?.id || '?';
    if (!/^B-\d{3,}$/.test(it?.id || '')) e.push(`${tag}: id phải dạng B-001`);
    if (ids.has(it.id)) e.push(`${tag}: trùng id`);
    ids.add(it.id);
    if (!str(it.title, 8, 100)) e.push(`${tag}: title 8–100 ký tự`);
    if (!KINDS[it.kind]) e.push(`${tag}: kind lạ`);
    if (!(Number.isInteger(it.priority) && it.priority >= 1 && it.priority <= 5)) e.push(`${tag}: priority 1–5`);
    if (!BACKLOG_STATUS.includes(it.status)) e.push(`${tag}: status lạ`);
    if (!['S', 'M', 'L'].includes(it.size)) e.push(`${tag}: size S, M hoặc L`);
    if (!str(it.story, 20, 300)) e.push(`${tag}: story 20–300 ký tự`);
    if (!Array.isArray(it.accept) || !it.accept.length) e.push(`${tag}: cần tiêu chí nghiệm thu (accept)`);
    if (it.status === 'done' && !(it.done?.version && isDate(it.done?.date))) e.push(`${tag}: việc xong cần done.version và done.date`);
    for (const d of it.deps || []) if (!b.items.some((x) => x.id === d)) e.push(`${tag}: phụ thuộc ${d} không có`);
  }
  return e;
}

/** Kiểm toàn bộ changelog/ và improve/. Trả { ok, errors }. */
export function checkAll(root = ROOT) {
  const errors = [];
  const backlog = loadBacklog(root);
  for (const x of validateBacklog(backlog)) errors.push(`improve/backlog.json: ${x}`);
  const backlogIds = new Set(backlog.items.map((i) => i.id));
  const seen = new Set();
  for (const x of readDir(path.join(root, 'changelog'))) {
    if (x.error) { errors.push(`changelog/${x.file}: JSON lỗi (${x.error})`); continue; }
    if (x.file !== `${x.doc.version}.json`) errors.push(`changelog/${x.file}: tên file phải là <version>.json`);
    if (seen.has(x.doc.version)) errors.push(`changelog/${x.file}: trùng version`);
    seen.add(x.doc.version);
    for (const m of validateRelease(x.doc, { backlogIds })) errors.push(`changelog/${x.file}: ${m}`);
  }
  for (const x of readDir(path.join(root, 'improve', 'log'))) {
    if (x.error) { errors.push(`improve/log/${x.file}: JSON lỗi`); continue; }
    if (!isDate(x.doc.date) || x.file !== `${x.doc.date}.json`) errors.push(`improve/log/${x.file}: tên file phải là <date>.json`);
    if (!['released', 'no-release', 'reverted'].includes(x.doc.status)) errors.push(`improve/log/${x.file}: status lạ`);
  }
  return { ok: errors.length === 0, errors, releases: seen.size, backlog: backlog.items.length };
}

// ------------------------------------------------------------------ gộp cho trang

/** Thay đổi mô hình của runner, đổi sang dạng một bản cập nhật. */
function modelEntry(v) {
  const evs = v.events || [];
  const init = evs.some((e) => e.type === 'init');
  return {
    version: v.version, date: v.date, kind: 'model', source: 'runner',
    title: init ? 'Khởi tạo mô hình' : evs.map((e) => e.text).join('; ').slice(0, 90) || 'Thay đổi mô hình',
    summary: init ? 'Chọn nhà vô địch ban đầu cho từng nhóm tài sản bằng kiểm định quá khứ.' : 'Quyết định tự động của GitHub Actions sau khi đủ cửa kiểm định.',
    changes: evs.map((e) => e.text),
    forecastImpact: init ? 'none' : 'changed',
    forecastNote: init ? 'Bản đầu tiên của sổ dự báo.' : 'Dự báo từ lần chạy này dùng cấu hình mới; muốn quay lại thì chạy workflow rollback.',
  };
}

/**
 * Gói nhật ký cho trang (data/changelog.json): bản cập nhật mã và thay đổi mô hình trong một danh sách,
 * việc sắp làm, kết quả các lần cải tiến gần đây.
 */
export function buildChangelog({ root = ROOT, stateDir = path.join(root, 'state'), status = null, today = null, generatedAt = null } = {}) {
  const byVersion = new Map();
  for (const r of loadReleases(root)) byVersion.set(r.version, { ...r, source: 'release' });
  for (const v of loadModelVersions(stateDir)) {
    const m = modelEntry(v);
    const cur = byVersion.get(v.version);
    if (cur) cur.modelEvents = m.changes;
    else byVersion.set(v.version, m);
  }
  const releases = [...byVersion.values()].sort((a, b) => cmpVersion(b.version, a.version));
  const backlog = loadBacklog(root);
  const done = new Set(backlog.items.filter((i) => i.status === 'done').map((i) => i.id));
  const next = backlog.items
    .filter((i) => (i.status === 'todo' || i.status === 'doing') && (i.deps || []).every((d) => done.has(d)))
    .sort((a, b) => (a.status === 'doing' ? -1 : 0) - (b.status === 'doing' ? -1 : 0) || a.priority - b.priority || a.id.localeCompare(b.id))
    .slice(0, 5).map((i) => ({ id: i.id, title: i.title, kind: i.kind, story: i.story, status: i.status }));
  const attempts = loadAttempts(root).slice(0, 14).map((a) => ({ date: a.date, status: a.status, version: a.version || null, backlog: a.backlog || null, reason: a.reason || null }));
  const code = releases.filter((r) => r.source === 'release');
  const since = today ? new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 864e5).toISOString().slice(0, 10) : null;
  const byKind = {};
  for (const r of code) byKind[r.kind] = (byKind[r.kind] || 0) + 1;
  return {
    schemaVersion: SCHEMA, generatedAt, repo: REPO,
    current: maxVersion(releases.map((r) => r.version), status?.version || []),
    releases: releases.slice(0, MAX_RELEASES),
    next, attempts,
    stats: { releases: code.length, last30: since ? code.filter((r) => r.date >= since).length : null, byKind, backlogOpen: backlog.items.filter((i) => i.status === 'todo' || i.status === 'doing').length },
  };
}

/** Bản gọn của vài bản cập nhật mới nhất (đặt trong bundle cho tin nhắn sáng và dự phòng của trang). */
export function releaseBrief(cl, n = 5) {
  return (cl?.releases || []).filter((r) => r.source === 'release').slice(0, n).map((r) => ({ version: r.version, date: r.date, kind: r.kind, title: r.title }));
}
