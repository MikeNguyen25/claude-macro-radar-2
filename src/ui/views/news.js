// Có gì mới: nút ở góc trên bên phải mở bảng các bản cập nhật (mã và mô hình, mới nhất trước), việc sắp làm và
// ô gửi đề xuất cải tiến (chỉ chủ sở hữu). Số liệu: data/changelog.json; thiếu file thì dùng bản gọn trong bundle.

import { h, raw, $, delegate } from '../lib/dom.js';
import { S, emit, dbList, dbSet, loadChangelog } from '../lib/store.js';
import * as F from '../lib/fmt.js';
import { cmpVersion, maxVersion, seenVersion, markSeen } from '../lib/version.js';

const REPO = 'https://github.com/MikeNguyen25/claude-macro-radar-2';
export const KIND = { feature: 'Tính năng', insight: 'Góc nhìn mới', data: 'Số liệu', model: 'Mô hình', reliability: 'Ổn định', fix: 'Sửa lỗi' };
const KIND_CHIP = { feature: 'strong', insight: 'strong', data: 'info', model: 'weak', reliability: 'none', fix: 'none' };
const FILTERS = [['all', 'Tất cả'], ['feature', 'Tính năng'], ['model', 'Mô hình'], ['data', 'Số liệu'], ['fix', 'Ổn định, sửa lỗi']];
const fam = (k) => (k === 'insight' ? 'feature' : k === 'reliability' ? 'fix' : k);
const IMPACT = { none: 'không đổi.', experiment: 'chỉ đổi khi phép thử qua cửa kiểm định.', changed: 'đổi từ lần chạy kế tiếp.' };
const IDEA_STATUS = { new: 'Mới gửi', planned: 'Đã đưa vào kế hoạch', doing: 'Đang làm', done: 'Đã làm', declined: 'Chưa làm' };
const PAGE = 30;

export const kindChip = (k) => h`<span class="chip ${KIND_CHIP[k] || 'none'}">${KIND[k] || k}</span>`;

/** Các bản cập nhật, mới nhất trước: data/changelog.json; thiếu file thì dựng từ bundle (bản gọn và version mô hình). */
export function releases() {
  if (S.changelog?.releases) return S.changelog.releases;
  const c = S.core;
  if (!c) return [];
  const map = new Map();
  for (const r of c.releases || []) map.set(r.version, { ...r, source: 'release' });
  for (const v of c.versions || []) {
    if (map.has(v.version)) continue;
    const evs = (v.events || []).map((e) => e.text);
    map.set(v.version, { version: v.version, date: v.date, kind: 'model', source: 'runner', title: evs.join('; ').slice(0, 90) || 'Thay đổi mô hình', changes: evs });
  }
  return [...map.values()].sort((a, b) => cmpVersion(b.version, a.version));
}

export const currentVersion = () => maxVersion(S.core?.version || [], S.core?.appVersion || [], S.changelog?.current || [], releases().map((r) => r.version));
const latestCode = () => releases().find((r) => r.source === 'release') || null;

export function hasUnseen() {
  const v = currentVersion();
  if (!v || !S.core) return false;
  if (S.ui.newsSeen && cmpVersion(S.ui.newsSeen, v) >= 0) return false;
  const seen = seenVersion();
  return !seen || cmpVersion(v, seen) > 0;
}

function markAllSeen() {
  const v = currentVersion();
  if (!v) return;
  S.ui.newsSeen = v;
  markSeen(v);
}

/** Nút góc phải: version đang chạy và chấm báo bản chưa xem. Gọi mỗi lần vẽ đầu trang. */
export function updateNewsButton() {
  const b = $('#news-btn');
  if (!b) return;
  const v = currentVersion();
  const unseen = hasUnseen();
  $('#news-ver').textContent = v ? `v${v}` : '';
  $('#news-dot').hidden = !unseen;
  b.setAttribute('aria-label', `Có gì mới${v ? `, đang chạy phiên bản ${v}` : ''}${unseen ? ', có bản cập nhật chưa xem' : ''}`);
}

/** Dải báo bản mới trên trang Tổng quan (bản ra trong 2 ngày và người xem chưa mở). */
export function newsStrip() {
  const r = latestCode();
  if (!r || !hasUnseen()) return '';
  if (F.dayNum(F.vnToday()) - F.dayNum(r.date) > 2) return '';
  return h`<div class="callout news-strip" role="status"><span><b>Mới v${r.version}:</b> ${r.title}</span>
    <button class="btn secondary sm" type="button" data-action="open-news">Xem có gì mới</button></div>`;
}

function relCard(r, open, all) {
  const isCode = r.source === 'release';
  const prev = all.slice(all.indexOf(r) + 1).find((x) => x.source === 'release');
  const codeLink = prev ? `${REPO}/compare/v${prev.version}...v${r.version}` : `${REPO}/tree/v${r.version}`;
  const list = (xs) => (xs?.length ? h`<ul>${xs.map((x) => h`<li>${x}</li>`)}</ul>` : '');
  const details = isCode
    ? h`${r.story ? h`<p class="rel-story">${r.story}</p>` : ''}${list(r.changes)}
      ${r.why ? h`<p><b>Vì sao hữu ích:</b> ${r.why}</p>` : ''}
      ${r.where?.length ? h`<p><b>Xem ở:</b> ${r.where.map((w, k) => h`${k ? ' · ' : ''}${w.route && w.route !== 'co-gi-moi' ? h`<a href="#${w.route}" data-action="news-go">${w.label}</a>` : w.label}`)}</p>` : ''}
      ${r.metrics?.length ? h`<div class="table-wrap"><table><thead><tr><th>Chỉ số</th><th>Trước</th><th>Sau</th></tr></thead>
        <tbody>${r.metrics.map((m) => h`<tr><th scope="row">${m.label}</th><td>${m.before}</td><td>${m.after}</td></tr>`)}</tbody></table></div>` : ''}
      ${r.modelEvents?.length ? h`<p class="small"><b>Mô hình:</b> ${r.modelEvents.join('; ')}</p>` : ''}
      <p class="note">Dự báo: ${r.forecastNote || IMPACT[r.forecastImpact] || '–'}${r.experiment ? ` (${r.experiment})` : ''}</p>
      <p class="note">${r.by ? `${r.by} · ` : ''}<a href="${codeLink}" target="_blank" rel="noopener">Xem mã đã đổi</a></p>`
    : h`${list(r.changes)}<p class="note">${r.forecastNote || 'Quyết định tự động của GitHub Actions khi đủ cửa kiểm định; quay lại bằng workflow rollback.'}</p>`;
  return h`<article class="rel" aria-label="Phiên bản ${r.version}">
    <div class="rel-meta"><span class="rel-ver">v${r.version}</span><span>${F.date(r.date)}</span>${kindChip(r.kind)}${isCode ? '' : h`<span class="tag">tự động</span>`}</div>
    <h3>${r.title}</h3>
    ${r.summary ? h`<p>${r.summary}</p>` : ''}
    <details ${open ? raw('open') : ''}><summary>Chi tiết</summary><div class="rel-body">${details}</div></details>
  </article>`;
}

function todayLine() {
  const today = F.vnToday();
  const code = latestCode();
  const att = (S.changelog?.attempts || []).find((a) => a.date === today);
  const how = 'Mỗi sáng tác vụ cải tiến làm một việc trong danh sách "Sắp làm", kiểm thử, rồi đăng cùng dự báo.';
  if (code?.date === today) return h`<div class="callout"><b>Hôm nay có bản v${code.version}.</b> ${how}</div>`;
  if (att && att.status !== 'released') return h`<div class="callout warn">Hôm nay chưa có bản mới: ${att.reason || att.status}.</div>`;
  return h`<p class="note">${code ? `Bản gần nhất: v${code.version}, ngày ${F.date(code.date)}. ` : ''}${how}</p>`;
}

function listHtml() {
  const k = S.ui.newsFilter || 'all';
  const all = releases();
  if (!all.length) return h`<p class="muted">${S.changelogP && !S.changelog && !S.changelogError ? 'Đang tải nhật ký…' : 'Chưa có bản cập nhật nào.'}</p>`;
  const shown = all.filter((r) => k === 'all' || fam(r.kind) === k);
  const n = (kk) => all.filter((r) => kk === 'all' || fam(r.kind) === kk).length;
  const limit = S.ui.newsMore ? shown.length : PAGE;
  return h`<div class="pills" role="group" aria-label="Lọc theo loại">${FILTERS.map(([id, label]) => h`<button type="button" data-action="news-filter" data-k="${id}" aria-pressed="${k === id}">${label} <span class="muted">${n(id)}</span></button>`)}</div>
    ${shown.length ? shown.slice(0, limit).map((r, i) => relCard(r, i === 0, all)) : h`<p class="muted">Chưa có bản nào thuộc loại này.</p>`}
    ${shown.length > limit ? h`<button class="btn secondary" type="button" data-action="news-more">Xem thêm ${shown.length - limit} bản cũ hơn</button>` : ''}`;
}

function nextHtml() {
  const next = S.changelog?.next || [];
  if (!next.length) return '';
  return h`<section class="news-sec" aria-labelledby="news-next"><h3 id="news-next">Sắp làm</h3>
    <ol class="next-list">${next.map((i) => h`<li><div class="row"><b>${i.title}</b>${kindChip(i.kind)}${i.status === 'doing' ? h`<span class="tag">đang làm</span>` : ''}</div><div class="small muted">${i.story}</div></li>`)}</ol>
    <p class="note">Thứ tự có thể đổi khi có sự cố số liệu hoặc đề xuất mới của anh.</p></section>`;
}

const ideaItem = (x) => h`<li class="idea ${x.status === 'done' ? 'done' : ''}"><div class="small muted">${F.vnTime(x.createdAt)} · ${IDEA_STATUS[x.status] || x.status || 'Mới gửi'}${x.backlog ? ` (${x.backlog})` : ''}${x.version ? ` ở v${x.version}` : ''}</div>
  <div>${x.text}</div>${x.reply ? h`<div class="small"><b>Claude:</b> ${x.reply}</div>` : ''}</li>`;

function ideasHtml() {
  if (!S.owner || !S.caps.db) return '';
  const st = S.ui.ideas || {};
  return h`<section class="news-sec" aria-labelledby="news-ideas"><h3 id="news-ideas">Đề xuất cải tiến</h3>
    <p class="note">Anh muốn radar làm được gì? Gửi ở đây; sáng hôm sau tác vụ cải tiến đọc, đưa vào kế hoạch và trả lời ngay dưới đề xuất.</p>
    <label for="idea-text">Nội dung đề xuất</label>
    <textarea id="idea-text" rows="3" maxlength="600" placeholder="Ví dụ: thêm Nikkei 225 vào trang Tài sản">${S.ui.ideaDraft || ''}</textarea>
    <div class="row"><button class="btn" type="button" data-action="idea-send" ${st.busy ? raw('disabled') : ''}>${st.busy ? 'Đang gửi…' : 'Gửi đề xuất'}</button><span class="small" role="status">${st.msg || ''}</span></div>
    ${st.list === undefined ? h`<p class="small muted">Đang tải các đề xuất đã gửi…</p>` : st.list.length ? h`<ul class="idea-list">${st.list.map(ideaItem)}</ul>` : ''}
  </section>`;
}

/** Vẽ lại phần thân bảng (giữ vị trí cuộn; không vẽ khi đang gõ đề xuất để khỏi mất chữ). */
export function renderNews(force = false) {
  const d = $('#news');
  if (!d?.open) return;
  const body = $('#news-body');
  if (!force && document.activeElement?.id === 'idea-text') return;
  const y = body.scrollTop;
  const v = currentVersion();
  const st = S.changelog?.stats;
  $('#news-sub').textContent = `Đang chạy v${v || '–'}${st ? ` · ${st.releases} bản cập nhật mã${F.ok(st.last30) ? `, ${st.last30} bản trong 30 ngày qua` : ''}` : ''}`;
  body.innerHTML = String(h`${todayLine()}${listHtml()}${nextHtml()}${ideasHtml()}`);
  body.scrollTop = y;
}

function loadIdeas() {
  if (!S.owner || !S.caps.db || S.ui.ideasLoading || S.ui.ideas?.list) return;
  S.ui.ideasLoading = true;
  const st = (S.ui.ideas ||= {});
  dbList('ideas', { orderBy: 'createdAt', dir: 'desc', limit: 20 })
    .then((d) => { st.list = d || []; })
    .catch(() => { st.list = []; })
    .finally(() => { S.ui.ideasLoading = false; renderNews(); });
}

async function sendIdea() {
  const text = ($('#idea-text')?.value || '').trim();
  const st = (S.ui.ideas ||= {});
  S.ui.ideaDraft = text;
  if (text.length < 5) { st.msg = 'Viết ít nhất vài chữ.'; renderNews(true); return; }
  st.busy = true;
  st.msg = '';
  renderNews(true);
  const now = new Date();
  const id = new Date(now.getTime() + 7 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const doc = { schemaVersion: 1, id, text: text.slice(0, 600), createdAt: now.toISOString(), status: 'new', source: 'trang' };
  try {
    await dbSet(`ideas/${id}`, doc);
    st.msg = 'Đã gửi. Sáng mai tác vụ cải tiến sẽ đọc.';
    S.ui.ideaDraft = '';
    st.list = [doc, ...(st.list || [])];
  } catch (e) {
    st.msg = `Chưa gửi được: ${e.message}`;
  }
  st.busy = false;
  renderNews(true);
}

export function openNews() {
  const d = $('#news');
  if (!d) return;
  if (!d.open) {
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }
  markAllSeen();
  renderNews(true);
  updateNewsButton();
  $('#news-close')?.focus();
  loadChangelog();
  loadIdeas();
  emit();
}

function closeNews() {
  const d = $('#news');
  if (!d?.open) return;
  if (typeof d.close === 'function') d.close();
  else d.removeAttribute('open');
}

/** Gắn sự kiện một lần, sau khi khung trang đã có nút và hộp thoại. */
export function initNews() {
  const d = $('#news');
  $('#news-btn').addEventListener('click', openNews);
  delegate(d, 'click', {
    'news-close': closeNews,
    'news-filter': (el) => { S.ui.newsFilter = el.dataset.k; S.ui.newsMore = false; renderNews(true); },
    'news-more': () => { S.ui.newsMore = true; renderNews(true); },
    'news-go': () => closeNews(),
    'idea-send': () => sendIdea(),
  });
  // bấm ra ngoài khung (nền mờ) thì đóng
  d.addEventListener('click', (ev) => {
    if (ev.target !== d) return;
    const r = d.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) closeNews();
  });
  d.addEventListener('input', (ev) => { if (ev.target.id === 'idea-text') S.ui.ideaDraft = ev.target.value; });
  d.addEventListener('close', () => $('#news-btn')?.focus({ preventScroll: true }));
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest?.('[data-action="open-news"]')) return;
    ev.preventDefault();
    openNews();
  });
}

/** Gọi khi dữ liệu đổi: bảng đang mở thì vẽ lại và coi như đã xem bản mới nhất. */
export function onDataChange() {
  const d = $('#news');
  if (d?.open) { markAllSeen(); loadIdeas(); renderNews(); }
  updateNewsButton();
}
