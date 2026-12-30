// Nhật ký: version và quay lại, phép thử, postmortem, đánh giá tháng, chất lượng số liệu, sổ dự báo
// (kiểm hash ngay trong trình duyệt) và tải CSV.

import { h, delegate } from '../lib/dom.js';
import { S, byId, fetchJson, saveFile, loadHistory } from '../lib/store.js';
import * as F from '../lib/fmt.js';
import { sha256, canonical } from '../../engine/util.mjs';
import { GROUP_ORDER, groupName, modelName } from './common.js';
import { releases, currentVersion, kindChip } from './news.js';

const REPO = 'https://github.com/MikeNguyen25/claude-macro-radar-2';
const statusChip = (s) => h`<span class="chip ${s === 'promoted' ? 'strong' : s === 'shadow' ? 'weak' : s === 'rejected' ? 'bad' : 'none'}">${F.EXP_STATUS[s] || s}</span>`;

function versionsCard(c) {
  const vs = releases().slice(0, 12);
  const model = (c.versions || []).map((v) => v.version);
  return h`<section class="card" aria-labelledby="t-ver"><header><h2 id="t-ver">Version</h2><span class="note">Đang chạy v${currentVersion() || c.version}</span></header>
    ${vs.length ? h`<ul class="ver-list">${vs.map((v) => h`<li><div class="rel-meta"><span class="rel-ver">v${v.version}</span><span>${F.date(v.date)}</span>${kindChip(v.kind)}${v.source === 'runner' ? h`<span class="tag">tự động</span>` : ''}</div><div>${v.title}</div></li>`)}</ul>` : h`<p class="muted">Chưa có version nào.</p>`}
    <div class="row"><button class="btn secondary" type="button" data-action="open-news">Xem chi tiết từng bản</button></div>
    <p class="note">Bản cập nhật mã (tính năng, số liệu, sửa lỗi) và thay đổi mô hình dùng chung một dãy số. Thay đổi cấu hình hay nhà vô địch có ảnh chụp cấu hình; muốn quay lại: mở <a href="${REPO}/actions/workflows/rollback.yml" rel="noopener" target="_blank">workflow rollback</a> trên GitHub, bấm Run workflow và nhập version mô hình (ví dụ ${model[1] || model[0] || '2.0.0'}). Lần dự báo kế tiếp dùng cấu hình đã quay lại.</p>
  </section>`;
}

function experimentsCard(c) {
  const ex = c.experiments || [];
  return h`<section class="card" aria-labelledby="t-exp"><header><h2 id="t-exp">Phép thử</h2><span class="note">${ex.filter((e) => e.status !== 'proposed').length} đã kiểm định</span></header>
    ${ex.map((e) => h`<details><summary>${e.id} · ${e.title} ${statusChip(e.status)}</summary>
      <p>${e.hypothesis}</p>
      <p class="small">Thay đổi: <span class="mono">${JSON.stringify(e.override)}</span></p>
      ${e.reason ? h`<p class="small">Kết quả${e.testedAt ? ` (${F.date(e.testedAt)})` : ''}: ${e.reason}${F.ok(e.threshold) ? ` · ngưỡng p_better ${F.num(e.threshold, 2)}` : ''}</p>` : h`<p class="small muted">Chờ lần kiểm định Chủ nhật kế tiếp.</p>`}
      ${e.details ? h`<div class="table-wrap"><table><thead><tr><th>Nhóm</th><th>Kỳ</th><th>Mô hình</th><th class="num">BSS</th><th class="num">p_better</th><th>Cải thiện so với hiện hành</th></tr></thead>
        <tbody>${GROUP_ORDER.flatMap((g) => ['1m', '3m'].map((hz) => {
          const d = e.details[g]?.[hz];
          return d ? h`<tr><td>${groupName(g)}</td><td>${F.HZ[hz]}</td><td>${d.model}</td><td class="num">${F.signed(d.skill * 100, 2)}%</td><td class="num">${F.num(d.pBetter, 3)}</td><td>${d.improvesOverBase ? 'có' : 'không'}${d.ok ? h` <b class="up">qua cửa</b>` : ''}</td></tr>` : '';
        }))}</tbody></table></div>` : ''}
    </details>`)}
  </section>`;
}

function postmortemCard(c) {
  const pm = c.postmortems || [];
  return h`<section class="card" aria-labelledby="t-pm"><header><h2 id="t-pm">Dự báo trượt</h2><span class="note">Ra ngoài vùng 80% hoặc sai khi tự tin ≥ 70%</span></header>
    ${pm.length ? h`<div class="table-wrap"><table><thead><tr><th>Dự báo ngày</th><th>Kỳ</th><th>Nguyên nhân</th><th>Tài sản</th></tr></thead>
      <tbody>${pm.slice(0, 20).map((p) => h`<tr><td>${F.date(p.fd)}</td><td>${F.HZ[p.h]}</td><td>${p.causeLabel}</td><td>${(p.assets || []).map((a) => byId(a)?.name || a).join(', ')}</td></tr>`)}</tbody></table></div>`
      : h`<p class="muted">Chưa có dự báo trực tiếp nào trượt (hoặc chưa tới hạn).</p>`}
    <p class="note">Nguyên nhân gắn tự động: lỗi số liệu (QA), chế độ rủi ro đổi giữa kỳ, hoặc mô hình thiếu biến. Hai sự kiện cùng loại trong tháng sinh giả thuyết mới.</p>
  </section>`;
}

function reviewsCard(c) {
  const rv = c.reviews || [];
  if (!rv.length) return '';
  return h`<section class="card" aria-labelledby="t-rv"><header><h2 id="t-rv">Đánh giá tháng</h2></header>
    ${rv.map((r) => h`<details><summary>Tháng ${F.month(`${r.month}-01`)} · v${r.version}</summary>
      <p class="small">Tối ưu tham số: ${r.optimize ? (r.optimize.accepted ? `đổi ${r.optimize.changes.map((x) => `${x.key} ${x.from}→${x.to}`).join(', ')}` : `giữ nguyên (${r.optimize.reason})`) : 'không chạy'}.</p>
      <p class="small">Phép thử: ${(r.experiments || []).map((e) => `${e.id} ${F.EXP_STATUS[e.status] || e.status}`).join('; ') || 'không có'}.</p>
      ${r.next?.length ? h`<p class="small">Giả thuyết tháng tới: ${r.next.join('; ')}.</p>` : ''}
      ${r.qaIssues?.length ? h`<p class="small">Sự cố số liệu: ${r.qaIssues.join('; ')}.</p>` : ''}
    </details>`)}</section>`;
}

/** Chuỗi chưa tới hạn công bố hoặc nguồn đã ngừng: không tính là sự cố (bundle cũ không có thì ẩn). */
function quietNote(qa) {
  const q = qa.quieted || [], st = qa.stopped || [];
  if (!q.length && !st.length) return '';
  return h`${q.length ? h`<p class="note">Không tính là sự cố, chưa tới kỳ công bố mới: ${q.map((x) => `${x.name} (số ngày ${F.date(x.last)}, ${x.ageDays} ngày; nhịp khoảng ${x.gapDays} ngày, chỉ báo khi quá ${x.limitDays} ngày)`).join('; ')}.</p>` : ''}
    ${st.length ? h`<p class="note">Nguồn đã ngừng cập nhật (không nêu lại mỗi ngày, xem <a href="#phuong-phap">Phương pháp</a>): ${st.map((x) => `${x.name}, số cuối ${F.date(x.last)}`).join('; ')}.</p>` : ''}`;
}

/** Chuỗi đang nối kỳ mới từ nguồn gốc vì nguồn chính lỗi hoặc trễ (bundle cũ không có thì ẩn). */
function backupNote(c) {
  const b = c.qa?.backup || [];
  if (!b.length) return '';
  const name = (id) => byId(id)?.name || (c.series || []).find((s) => s.id === id)?.name || id;
  return h`<p class="note backup-note">Đang nối kỳ mới từ nguồn phụ vì nguồn chính lỗi hoặc trễ (${b.length} chuỗi, chỉ nối khi hai nguồn khớp trên các ngày chung): ${b.map((x) => `${name(x.id)} (${x.source}, kỳ sau ${F.date(x.from)})`).join('; ')}.</p>`;
}

/** Nhãn "trễ N phiên" khi tài sản có giá cũ hơn tài sản cùng lịch giao dịch (qa.lagging; bundle cũ không có thì ẩn). */
function lagChip(qa, id) {
  const x = (qa.lagging || []).find((l) => l.id === id);
  return x ? h` <b class="down lag-chip" title="${x.peerName} đã có giá ${F.date(x.peerLast)}">trễ ${x.sessions} phiên</b>` : '';
}

/**
 * Sức khỏe nguồn theo nhà cung cấp (qa.health, tính từ nhật ký QA từng ngày): nguồn đang hỏng từ bao giờ,
 * mấy ngày liền, chuỗi nào giữ số cũ; nguồn đã hỏng rồi hồi phục trong cửa sổ gần đây. Bundle cũ không có thì ẩn.
 */
function healthBlock(qa) {
  const hl = qa.health;
  if (!hl) return '';
  const down = hl.down || [], rec = hl.recovered || [];
  return h`<div class="health" data-health>
    <h3>Sức khỏe nguồn <span class="note">${hl.days} ngày gần nhất, tới ${F.date(hl.asOf)}</span></h3>
    ${down.length ? h`<ul class="health-down">${down.map((g) => h`<li><b class="down">${g.source}</b> hỏng từ ${F.date(g.since)}, ${g.days} ngày liền${g.error ? ` (${g.error})` : ''}: ${g.names.join(', ')} đang giữ số cũ.</li>`)}</ul>`
      : h`<p>Mọi nguồn chạy được trong lần cập nhật gần nhất.</p>`}
    ${rec.length ? h`<p class="note">Đã hỏng rồi chạy lại: ${rec.map((r) => `${r.source} (${r.days} ngày lỗi, gần nhất ${F.date(r.last)})`).join('; ')}.</p>` : ''}
  </div>`;
}

/** Lần gọi thử nguồn mới nhất (qa.probe, sáng thứ Hai): nguồn hệ thống đang dùng lỗi, lỗi 2 lần liền, vừa chạy lại. Bundle cũ: ẩn. */
function recoveredNote(rec) {
  if (!rec.length) return '';
  const used = rec.filter((r) => r.used);
  const n = rec.length - used.length;
  return h`<p class="note">Vừa chạy lại so với lần trước: ${used.length ? used.map((r) => `${r.series} (${r.source})`).join('; ') : ''}${used.length && n ? '; ' : ''}${n ? `${n} nguồn ứng viên hoặc thử nghiệm` : ''}.</p>`;
}

function probeBlock(qa) {
  const pr = qa.probe;
  if (!pr) return '';
  const used = (pr.failed || []).filter((f) => f.used);
  const other = (pr.failed || []).filter((f) => !f.used);
  const again = (f) => (f.again === true ? (f.used ? h` <b class="down">lỗi 2 lần liền</b>` : h` <span class="muted">lỗi 2 lần liền</span>`) : f.again === false ? h` <span class="muted">lỗi lần đầu</span>` : '');
  const item = (f) => h`<li><b>${f.source}</b>: ${f.series}${f.code ? ` (${f.code})` : ''}${again(f)}</li>`;
  return h`<div class="health" data-probe>
    <h3>Lần gọi thử nguồn <span class="note">${F.vnTime(pr.at)}${pr.prevAt ? `, so với lần trước ${F.date(pr.prevAt.slice(0, 10))}` : ''}</span></h3>
    <p>Chạy được ${pr.ok}/${pr.total} lần gọi${F.ok(pr.prevOk) ? ` (lần trước ${pr.prevOk}/${pr.prevTotal})` : ''}.
      ${used.length ? h`<b class="down">${used.length} nguồn hệ thống đang dùng bị lỗi:</b>` : 'Mọi nguồn hệ thống đang dùng đều chạy được.'}</p>
    ${used.length ? h`<ul class="probe-used">${used.map(item)}</ul>` : ''}
    ${recoveredNote(pr.recovered || [])}
    ${other.length ? h`<details><summary>${other.length} nguồn ứng viên hoặc thử nghiệm lỗi (chưa dùng cho dự báo)</summary><ul class="probe-other">${other.map(item)}</ul></details>` : ''}
    <p class="note">Mỗi sáng thứ Hai hệ thống gọi thử ${pr.total} nguồn, gồm cả nguồn đang dùng và nguồn dự phòng, để thấy nguồn hỏng trước khi nó làm thiếu số liệu.</p>
  </div>`;
}

function qaCard(c) {
  const qa = c.qa;
  if (!qa) return '';
  return h`<section class="card" aria-labelledby="t-qa"><header><h2 id="t-qa">Chất lượng số liệu</h2><span class="note">Lần cập nhật ${F.vnTime(qa.generated_at)}</span></header>
    ${qa.issues?.length ? h`<ul>${qa.issues.map((x) => h`<li>${F.issueText(x)}</li>`)}</ul>` : h`<p>Không có sự cố.</p>`}
    ${healthBlock(qa)}
    ${probeBlock(qa)}
    ${quietNote(qa)}
    ${backupNote(c)}
    <div class="table-wrap"><table><thead><tr><th>Chuỗi giá</th><th>Phiên mới nhất</th><th>Đối chiếu</th><th class="num">Lệch tối đa</th></tr></thead>
    <tbody>${(qa.assets || []).map((a) => h`<tr><th scope="row">${byId(a.id)?.name || a.id}</th><td>${F.date(a.last)}${a.stale ? h` <b class="down">cũ</b>` : ''}${lagChip(qa, a.id)}</td>
      <td><span class="chip ${a.check?.status === 'khớp' ? 'strong' : a.check?.status === 'lệch' ? 'bad' : 'none'}">${a.check?.status || '1 nguồn'}</span></td>
      <td class="num">${F.ok(a.check?.max_diff) ? F.num(a.check.max_diff, 2) : '–'}</td></tr>`)}</tbody></table></div></section>`;
}

function ledgerCard(c) {
  const ledger = [...(c.status?.ledger || [])].reverse().slice(0, 60);
  const chk = S.ui.ledgerCheck || {};
  return h`<section class="card" aria-labelledby="t-led"><header><h2 id="t-led">Sổ dự báo</h2><span class="note">${(c.status?.ledger || []).length} ngày</span></header>
    <p class="note">Mỗi ngày một bản ghi bất biến; hash SHA-256 tính trên nội dung. Bấm "Kiểm" để tải bản ghi và tính lại hash ngay trên máy bạn. Bản gốc nằm trong <a href="${REPO}/tree/main/state/forecasts" rel="noopener" target="_blank">repo</a>, lịch sử commit cho biết thời điểm ghi.</p>
    <div class="table-wrap"><table><thead><tr><th>Ngày</th><th>Version</th><th>Hash</th><th>Kiểm</th></tr></thead>
    <tbody>${ledger.map((x) => h`<tr><td>${F.date(x.date)}</td><td>${x.version}</td><td class="mono">${x.hash.slice(0, 16)}…</td>
      <td>${chk[x.date] ? h`<span class="ledger-result ${chk[x.date].ok ? 'up' : 'down'}">${chk[x.date].text}</span>` : h`<button class="btn secondary" type="button" data-action="verify" data-date="${x.date}">Kiểm</button>`}</td></tr>`)}</tbody></table></div>
  </section>`;
}

function downloadsCard() {
  return h`<section class="card" aria-labelledby="t-dl"><header><h2 id="t-dl">Tải số liệu</h2></header>
    <div class="row">
      <button class="btn secondary" type="button" data-action="csv" data-kind="forecast">Dự báo hôm nay (CSV)</button>
      <button class="btn secondary" type="button" data-action="csv" data-kind="oos">Dự báo kiểm định 36 tháng (CSV)</button>
      <button class="btn secondary" type="button" data-action="csv" data-kind="ledger">Danh sách sổ dự báo (CSV)</button>
    </div>
    <p class="small muted" aria-live="polite">${S.ui.dlStatus || ''}</p></section>`;
}

const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

async function makeCsv(kind) {
  const c = S.core;
  if (kind === 'forecast') {
    const models = [...new Set(c.live.flatMap((i) => Object.keys(i.p)))];
    return [`macro-radar-du-bao-${c.date}.csv`, toCsv([
      ['ngay', 'tai_san', 'ky_han', 'gia', 'ngay_gia', 'xac_suat_tang', 'mo_hinh_dan', 'm1', 'vung80_thap', 'trung_vi', 'vung80_cao', 'xac_suat_giam_sau', 'nguong_giam_sau', 'huy_hieu', ...models],
      ...c.live.map((i) => [c.date, i.a, i.h, i.px, i.pd, i.pc, i.champ, i.base, i.lo, i.mid, i.hi, i.pt, i.k, i.badge, ...models.map((M) => i.p[M] ?? '')])])];
  }
  if (kind === 'oos') {
    const hist = S.history || await loadHistory();
    if (!hist) throw new Error('chưa tải được lịch sử');
    return [`macro-radar-kiem-dinh-${c.date}.csv`, toCsv([['ky_han', 'cuoi_thang', 'tai_san', 'xac_suat_tang', 'm1', 'tang', 'log_loi_suat', 'q10', 'q50', 'q90'],
      ...['1m', '3m'].flatMap((hz) => (hist.oos[hz] || []).map((r) => [hz, r.d, r.a, r.p, r.m1, r.y, r.ret, ...r.q]))])];
  }
  return [`macro-radar-so-du-bao-${c.date}.csv`, toCsv([['ngay', 'version', 'config', 'hash'], ...(c.status?.ledger || []).map((x) => [x.date, x.version, x.configVersion, x.hash])])];
}

async function download(kind, rerender) {
  try {
    const [name, text] = await makeCsv(kind);
    const saved = await saveFile(name, `﻿${text}`).catch((e) => { throw new Error(e?.code === 'declined' ? 'bạn đã từ chối lưu' : e?.message || e?.code); });
    if (saved) S.ui.dlStatus = `Đã lưu ${name}.`;
    else {
      await navigator.clipboard.writeText(text);
      S.ui.dlStatus = 'Khung xem này không lưu file được; đã sao chép CSV vào bộ nhớ tạm.';
    }
  } catch (e) {
    S.ui.dlStatus = `Không tải được: ${e.message}`;
  }
  rerender();
}

async function verify(date, rerender) {
  S.ui.ledgerCheck = S.ui.ledgerCheck || {};
  try {
    const doc = await fetchJson(`ledger/${date}.json`);
    const { hash, createdAt, ...body } = doc;
    const ok = sha256(canonical(body)) === hash;
    const listed = (S.core.status?.ledger || []).find((x) => x.date === date)?.hash;
    S.ui.ledgerCheck[date] = ok && hash === listed ? { ok: true, text: `khớp (ghi lúc ${F.vnTime(createdAt)})` } : { ok: false, text: ok ? 'hash khác danh sách' : 'hash không khớp nội dung' };
  } catch (e) {
    S.ui.ledgerCheck[date] = { ok: false, text: `chưa có bản ghi trong artifact (${e.message.includes('404') ? 'chưa đăng' : 'lỗi tải'})` };
  }
  rerender();
}

/** Thẻ Tuần này: tóm tắt 7 ngày (c.week; bundle cũ không có thì ẩn). Bản cập nhật trong tuần lấy từ week.releases hoặc nhật ký. */
function weekCard(c) {
  const w = c.week;
  if (!w) return '';
  const start = F.dayIso(F.dayNum(w.from) + 1);
  const rel = w.releases || releases().filter((r) => r.source === 'release' && r.date > w.from && r.date <= w.to);
  const sc = Object.entries(w.scored || {}).filter(([, t]) => t.n);
  return h`<section class="card week-card" id="week" aria-labelledby="t-week"><header><h2 id="t-week">Tuần này</h2><span class="note">${F.dshort(start)}–${F.date(w.to)}</span></header>
    <div class="table-wrap"><table><tbody>
      <tr><th scope="row">Biến động mạnh nhất</th><td>${w.moves?.length ? w.moves.map((m, i) => h`${i ? ', ' : ''}<b>${byId(m.id)?.name || m.name}</b> ${F.change(m.ch, m)} <span class="muted">(${F.num(m.z, 1)} lần độ lệch chuẩn tuần)</span>`) : h`<span class="muted">Chưa đủ số liệu.</span>`}</td></tr>
      <tr><th scope="row">Xác suất đổi nhiều nhất</th><td>${w.probs?.length ? w.probs.map((x, i) => h`${i ? ', ' : ''}<b>${byId(x.a)?.name || x.a}</b> ${F.HZ[x.h]} ${F.pp(x.d)} <span class="muted">(còn ${F.pct(x.p, 1)})</span>`) : h`<span class="muted">${w.base ? 'Không mục nào đổi' : 'Chưa có dự báo trong tuần để so'}.</span>`}${w.probs?.length && Math.abs(w.probs[0].d) < 0.01 ? h` <span class="muted">· gần như đứng yên, chưa mục nào đổi tới 1 điểm %</span>` : ''}${w.base ? h` <span class="muted">(so với dự báo ${F.dshort(w.base)})</span>` : ''}</td></tr>
      <tr><th scope="row">Dự báo tới hạn</th><td>${sc.length ? sc.map(([hz, t], i) => h`${i ? '; ' : ''}${F.HZ[hz]}: đúng hướng <b>${t.hit}/${t.n}</b>`) : h`<span class="muted">Chưa dự báo thật nào tới hạn trong tuần.</span>`}</td></tr>
      <tr><th scope="row">Phép thử</th><td>${w.exps?.length ? w.exps.map((e, i) => h`${i ? '; ' : ''}${e.id} ${statusChip(e.status)}`) : h`<span class="muted">Không phép thử nào được kiểm định trong tuần.</span>`}</td></tr>
      <tr><th scope="row">Bản cập nhật</th><td>${rel.length ? rel.map((r) => h`<div><span class="mono">v${r.version}</span> ${r.title}</div>`) : h`<span class="muted">Không có.</span>`}</td></tr>
    </tbody></table></div>
    <p class="note">Tóm tắt 7 ngày gần nhất, chỉ để xem lại; sáng Chủ nhật tin nhắn có hai dòng tóm tắt này. Không khuyến nghị mua bán.</p>
  </section>`;
}

export function render() {
  const c = S.core;
  return h`${weekCard(c)}<div class="grid-2">${versionsCard(c)}${experimentsCard(c)}</div><div class="grid-2">${postmortemCard(c)}${reviewsCard(c) || qaCard(c)}</div>${reviewsCard(c) ? qaCard(c) : ''}${ledgerCard(c)}${downloadsCard()}
    <p class="note">Mô hình: ${['M1', 'M2', 'M3', 'M4', 'M5'].map((M) => `${M} ${modelName(M)}`).join(', ')}.</p>`;
}

export function mount(root, ctx, rerender) {
  delegate(root, 'click', {
    verify: (el) => verify(el.dataset.date, rerender),
    csv: (el) => download(el.dataset.kind, rerender),
  });
}
