#!/usr/bin/env node
// Công cụ của tác vụ cải tiến hằng ngày (các bước ở tools/runbook-improve.md).
//
//   node tools/release.mjs check                              kiểm changelog/, improve/backlog.json, improve/log/
//   node tools/release.mjs pick [--today D]                   gợi ý việc kế tiếp trong backlog (ưu tiên, xoay vòng loại việc)
//   node tools/release.mjs next --kind feature                version kế tiếp cho loại bản này
//   node tools/release.mjs ab [--base origin/main] [--today D]
//                                                             chạy dự báo của mã gốc và mã đang sửa trên cùng số liệu,
//                                                             so từng mục; khác nhau thì thoát mã 2
//   node tools/release.mjs add --notes notes.json [--engine] [--partial "phần còn lại"] [--today D]
//                                                             ghi changelog/<v>.json, đổi version trong package.json
//                                                             (--engine: cả ENGINE_VERSION), đánh dấu việc xong (--partial:
//                                                             việc lớn mới xong một phần, giữ "doing"), ghi nhật ký ngày
//   node tools/release.mjs log --status no-release --reason "..." [--backlog B-001] [--today D]
//   node tools/release.mjs changelog --out file.json [--state state]
//                                                             gói nhật ký cho trang (data/changelog.json)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  ROOT, KINDS, KIND_BUMP, SCHEMA, checkAll, validateRelease, loadBacklog, loadReleases, loadAttempts, latestVersion, buildChangelog, cmpVersion,
} from './changelog.mjs';
import { bumpVersion, parseArgs, vnToday } from './mrc.mjs';

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`); };
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

/** Version kế tiếp: tăng từ version lớn nhất repo biết (bản mã, thay đổi mô hình, version đang chạy). */
export function nextVersion(kind, { root = ROOT } = {}) {
  if (!KIND_BUMP[kind]) throw new Error(`kind phải là một trong ${Object.keys(KINDS).join(', ')}`);
  const status = fs.existsSync(path.join(root, 'state', 'meta', 'status.json')) ? readJson(path.join(root, 'state', 'meta', 'status.json')) : null;
  return bumpVersion(latestVersion({ root, status }) || '2.0.0', KIND_BUMP[kind]);
}

/**
 * Gợi ý việc kế tiếp: việc đang làm dở trước; rồi theo ưu tiên; trừ điểm loại việc vừa làm hai bản gần nhất
 * để ngày nào cũng có cái mới (sửa lỗi và ổn định không bị trừ).
 */
export function pick({ root = ROOT, today = vnToday() } = {}) {
  const bl = loadBacklog(root);
  const done = new Set(bl.items.filter((i) => i.status === 'done').map((i) => i.id));
  // hai bản gần nhất trong 7 ngày qua (bản cũ hơn không còn là "vừa làm")
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10);
  const recent = loadReleases(root).filter((r) => r.date >= since).slice(0, 2).map((r) => r.kind);
  const fam = (k) => (k === 'insight' ? 'feature' : k === 'reliability' ? 'fix' : k);
  const scored = bl.items.filter((i) => i.status === 'todo' || i.status === 'doing').map((i) => {
    const blockedBy = (i.deps || []).filter((d) => !done.has(d));
    const same = recent.filter((k) => fam(k) === fam(i.kind)).length;
    const penalty = fam(i.kind) === 'fix' ? 0 : [0, 0.5, 1.5][same];
    const score = (i.status === 'doing' ? -2 : 0) + i.priority + penalty + (i.size === 'L' ? 0.5 : 0);
    const why = [`ưu tiên ${i.priority}`];
    if (i.status === 'doing') why.push('đang làm dở');
    if (penalty) why.push(`cùng nhóm loại việc với ${same}/2 bản gần nhất`);
    if (i.size === 'L') why.push('việc lớn: chỉ làm một phần giao được trong ngày');
    return { id: i.id, title: i.title, kind: i.kind, size: i.size, score, blockedBy, why: why.join('; ') };
  }).filter((x) => !x.blockedBy.length).sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));
  return { recentKinds: recent, candidates: scored.slice(0, 5), open: scored.length };
}

// ------------------------------------------------------------------ A/B: mã mới có làm đổi dự báo không

const sh = (cmd, args, opt = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20, ...opt });

function runDaily(codeRoot, { data, state, site, today }) {
  const out = sh(process.execPath, [path.join(codeRoot, 'tools', 'mrc.mjs'), 'daily', '--data', data, '--state', state, '--site', site, '--today', today, '--weekly', 'no', '--monthly', 'no'], { cwd: codeRoot });
  return JSON.parse(out);
}

/** So hai danh sách mục dự báo theo tài sản và kỳ hạn. */
export function diffItems(a, b) {
  const key = (it) => `${it.a}|${it.h}`;
  const A = new Map(a.map((it) => [key(it), it]));
  const B = new Map(b.map((it) => [key(it), it]));
  const diffs = [];
  let maxDp = 0;
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const x = A.get(k);
    const y = B.get(k);
    if (!x || !y) { diffs.push({ key: k, field: x ? 'mất mục' : 'mục mới' }); continue; }
    for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (JSON.stringify(x[f]) === JSON.stringify(y[f])) continue;
      if (f === 'm') {
        for (const M of new Set([...Object.keys(x.m || {}), ...Object.keys(y.m || {})])) {
          if (x.m?.[M] === y.m?.[M]) continue;
          const dp = Number.isFinite(x.m?.[M]) && Number.isFinite(y.m?.[M]) ? Math.abs(x.m[M] - y.m[M]) : 1;
          maxDp = Math.max(maxDp, dp);
          diffs.push({ key: k, field: `m.${M}`, from: x.m?.[M] ?? null, to: y.m?.[M] ?? null });
        }
      } else diffs.push({ key: k, field: f, from: x[f] ?? null, to: y[f] ?? null });
    }
  }
  return { identical: diffs.length === 0, items: B.size, diffs, maxDp: Math.round(maxDp * 1e4) / 1e4 };
}

export function ab({ base = 'origin/main', today = vnToday(), root = ROOT } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-ab-'));
  const baseDir = path.join(tmp, 'base');
  sh('git', ['-C', root, 'worktree', 'add', '--detach', baseDir, base]);
  try {
    const baseSha = sh('git', ['-C', baseDir, 'rev-parse', '--short', 'HEAD']).trim();
    const prep = (name) => {
      const st = path.join(tmp, name, 'state');
      fs.cpSync(path.join(root, 'state'), st, { recursive: true });
      fs.rmSync(path.join(st, 'forecasts', `${today}.json`), { force: true });
      return { state: st, site: path.join(tmp, name, 'site') };
    };
    const A = prep('A');
    const B = prep('B');
    const data = path.join(root, 'data');
    const ra = runDaily(baseDir, { data, today, ...A });
    const rb = runDaily(root, { data, today, ...B });
    const fa = readJson(path.join(A.state, 'forecasts', `${today}.json`));
    const fb = readJson(path.join(B.state, 'forecasts', `${today}.json`));
    const d = diffItems(fa.items, fb.items);
    const shadowSame = JSON.stringify(fa.shadow || []) === JSON.stringify(fb.shadow || []);
    return {
      ok: d.identical && shadowSame, today, base: `${base} (${baseSha})`, identical: d.identical && shadowSame, items: d.items, maxDp: d.maxDp,
      diffs: d.diffs.slice(0, 30), moreDiffs: Math.max(0, d.diffs.length - 30), shadowSame,
      errors: { base: ra.errors || [], new: rb.errors || [] }, versions: { base: ra.version, new: rb.version },
      note: d.identical && shadowSame ? `Không đổi dự báo: ${d.items}/${d.items} mục giống hệt trên số liệu ngày ${today}.` : 'Mã mới làm đổi dự báo: không đẩy lên main (xem runbook-improve, mục Rào chắn).',
    };
  } finally {
    try { sh('git', ['-C', root, 'worktree', 'remove', '--force', baseDir]); } catch { /* thư mục tạm, bỏ qua */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ ghi bản cập nhật

/** Đổi version trong package.json và package-lock.json mà giữ nguyên cách trình bày của file (diff chỉ một hai dòng). */
function setPackageVersion(root, version) {
  const swap = (file, n) => {
    if (!fs.existsSync(file)) return;
    let k = 0;
    const out = fs.readFileSync(file, 'utf8').replace(/("version":\s*")[^"]*(")/g, (m, a, b) => (k++ < n ? `${a}${version}${b}` : m));
    const j = JSON.parse(out);
    if (j.version !== version || (n === 2 && j.packages?.['']?.version !== version)) throw new Error(`không đổi được version trong ${path.basename(file)}`);
    fs.writeFileSync(file, out);
  };
  swap(path.join(root, 'package.json'), 1);
  swap(path.join(root, 'package-lock.json'), 2); // lockfile v3: version gốc, rồi packages[""].version
}

function setEngineVersion(root, version) {
  const f = path.join(root, 'src', 'engine', 'config.mjs');
  const src = fs.readFileSync(f, 'utf8');
  const out = src.replace(/export const ENGINE_VERSION = '[^']+';/, `export const ENGINE_VERSION = '${version}';`);
  if (out === src && !src.includes(`ENGINE_VERSION = '${version}'`)) throw new Error('không tìm thấy ENGINE_VERSION trong src/engine/config.mjs');
  fs.writeFileSync(f, out);
}

function assetIds(root) {
  const d = path.join(root, 'data', 'prices');
  return new Set(fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []);
}

/** Đổi trạng thái một việc trong backlog (giữ nguyên thứ tự và các trường khác). */
export function markBacklog(root, id, patch) {
  const f = path.join(root, 'improve', 'backlog.json');
  const bl = loadBacklog(root);
  const it = bl.items.find((x) => x.id === id);
  if (!it) throw new Error(`không có ${id} trong improve/backlog.json`);
  Object.assign(it, patch);
  bl.updated = patch.done?.date || bl.updated;
  writeJson(f, bl);
  return it;
}

export function writeLog(root, entry) {
  const f = path.join(root, 'improve', 'log', `${entry.date}.json`);
  const prev = fs.existsSync(f) ? readJson(f) : null;
  const doc = { schemaVersion: SCHEMA, ...(prev || {}), ...entry, updatedAt: nowIso(), history: [...(prev?.history || []), { at: nowIso(), status: entry.status, ...(entry.version ? { version: entry.version } : {}), ...(entry.reason ? { reason: entry.reason } : {}) }] };
  writeJson(f, doc);
  return path.relative(root, f);
}

export function add({ notes, today = vnToday(), engine = false, partial = null, root = ROOT }) {
  if (!notes || !fs.existsSync(notes)) throw new Error('cần --notes <file JSON>');
  const n = readJson(notes);
  const kind = n.kind;
  const latest = latestVersion({ root, status: fs.existsSync(path.join(root, 'state', 'meta', 'status.json')) ? readJson(path.join(root, 'state', 'meta', 'status.json')) : null });
  const version = n.version || nextVersion(kind, { root });
  if (latest && cmpVersion(version, latest) <= 0) throw new Error(`version ${version} phải lớn hơn version hiện có ${latest}`);
  const rel = {
    schemaVersion: SCHEMA, version, date: n.date || today, createdAt: nowIso(), kind,
    title: n.title, summary: n.summary, story: n.story, changes: n.changes, why: n.why, where: n.where || [],
    ...(n.metrics ? { metrics: n.metrics } : {}),
    forecastImpact: n.forecastImpact, forecastNote: n.forecastNote,
    ...(n.experiment ? { experiment: n.experiment } : {}),
    ...(n.backlog ? { backlog: n.backlog } : {}),
    ...(n.ideas?.length ? { ideas: n.ideas } : {}),
    by: n.by || 'Claude · tác vụ cải tiến hằng ngày',
  };
  const backlogIds = new Set(loadBacklog(root).items.map((i) => i.id));
  const errs = validateRelease(rel, { backlogIds, assetIds: assetIds(root) });
  if (errs.length) throw new Error(`ghi chú chưa đạt:\n- ${errs.join('\n- ')}`);
  const file = path.join(root, 'changelog', `${version}.json`);
  if (fs.existsSync(file)) throw new Error(`đã có changelog/${version}.json`);
  writeJson(file, rel);
  setPackageVersion(root, version);
  if (engine) setEngineVersion(root, version);
  const changed = [path.relative(root, file), 'package.json', 'package-lock.json', ...(engine ? ['src/engine/config.mjs'] : [])];
  if (rel.backlog) {
    const cur = loadBacklog(root).items.find((i) => i.id === rel.backlog);
    markBacklog(root, rel.backlog, partial
      ? { status: 'doing', notes: [cur?.notes, `${rel.date} v${version}: đã làm phần đầu; còn lại: ${partial}`].filter(Boolean).join(' | ') }
      : { status: 'done', done: { version, date: rel.date } });
    changed.push('improve/backlog.json');
  }
  changed.push(writeLog(root, { date: rel.date, status: 'released', version, backlog: rel.backlog || null, title: rel.title, reason: null }));
  return { ok: true, version, changed, next: 'npm run web && npm test, rồi commit "v<version>: <title>" và push main (không dùng tag: proxy của phiên không cho đẩy tag)' };
}

// ------------------------------------------------------------------ main

const COMMANDS = {
  check: () => checkAll(ROOT),
  pick: (o) => pick({ today: o.today || vnToday() }),
  next: (o) => ({ version: nextVersion(o.kind) }),
  ab: (o) => ab({ base: o.base && o.base !== true ? o.base : 'origin/main', today: o.today || vnToday() }),
  add: (o) => add({ notes: o.notes, today: o.today || vnToday(), engine: o.engine === true, partial: o.partial && o.partial !== true ? o.partial : null }),
  log: (o) => {
    if (!['released', 'no-release', 'reverted'].includes(o.status)) throw new Error('--status released | no-release | reverted');
    if (o.status !== 'released' && (!o.reason || o.reason === true)) throw new Error('cần --reason ngắn gọn cho Mike');
    return { ok: true, file: writeLog(ROOT, { date: o.today || vnToday(), status: o.status, reason: o.reason === true ? null : o.reason || null, backlog: o.backlog || null, version: o.version || null }) };
  },
  changelog: (o) => {
    const stateDir = o.state && o.state !== true ? path.resolve(o.state) : path.join(ROOT, 'state');
    const sf = path.join(stateDir, 'meta', 'status.json');
    const cl = buildChangelog({ root: ROOT, stateDir, status: fs.existsSync(sf) ? readJson(sf) : null, today: o.today || vnToday(), generatedAt: nowIso() });
    const out = o.out && o.out !== true ? o.out : path.join(ROOT, 'site', 'changelog.json');
    writeJson(out, cl);
    return { ok: true, out, current: cl.current, releases: cl.releases.length, next: cl.next.map((x) => x.id), attempts: cl.attempts.length, bytes: fs.statSync(out).size };
  },
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const o = parseArgs(process.argv.slice(2));
  const fn = COMMANDS[o._[0]];
  if (!fn) {
    console.log(`Dùng: node tools/release.mjs ${Object.keys(COMMANDS).join('|')} ... (xem đầu file)`);
    process.exitCode = o._[0] ? 1 : 0;
  } else {
    try {
      const r = fn(o);
      console.log(JSON.stringify(r, null, 1));
      if (r && r.ok === false) process.exitCode = o._[0] === 'ab' ? 2 : 1;
    } catch (e) {
      console.error(JSON.stringify({ ok: false, error: e.message }));
      process.exitCode = 1;
    }
  }
}

export { loadAttempts };
