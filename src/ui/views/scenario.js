// Kịch bản: góc phần tư tăng trưởng × lạm phát, chế độ rủi ro, diễn biến 12 tháng và cách mô hình
// làm việc trong từng chế độ thị trường.

import { h, raw, $, $$, delegate } from '../lib/dom.js';
import { S, loadHistory, histOf, loadManualDocs, manualSeries } from '../lib/store.js';
import { corrMatrix } from '../lib/corr.js';
import * as F from '../lib/fmt.js';
import { quadrantChart } from '../lib/charts.js';
import { GROUP_ORDER, groupName } from './common.js';
import { vnProvisional, vnProvisionalNote } from '../lib/vnregime.js';

const Q_SHORT = { goldilocks: 'Lý tưởng', overheat: 'Nóng', stagflation: 'Đình lạm', slowdown: 'Chậm lại' };
const quad = (g, i) => (!F.ok(g) || !F.ok(i) ? null : g >= 0 ? (i < 0 ? 'goldilocks' : 'overheat') : i >= 0 ? 'stagflation' : 'slowdown');

function riskCard(c) {
  const r = c.regime.risk;
  const pos = F.ok(r.score) ? Math.max(0, Math.min(100, ((r.score + 2) / 4) * 100)) : null;
  const parts = Object.entries(r.parts || {});
  return h`<section class="card" aria-labelledby="t-risk"><header><h2 id="t-risk">Chế độ rủi ro</h2><span class="chip ${r.state === 'off' ? 'bad' : r.state === 'on' ? 'strong' : 'none'}">${r.label}</span></header>
    <p>Điểm rủi ro <b>${F.num(r.score, 2)}</b>: trung bình z của VIX, điều kiện tài chính Mỹ và chênh lệch tín dụng. Trên 0,5 là né rủi ro; dưới −0,25 là ưa rủi ro.</p>
    ${pos !== null ? raw(`<div class="pbar-track" role="img" aria-label="Điểm rủi ro ${F.num(r.score, 2)} trên thang từ −2 đến 2" style="background:linear-gradient(90deg,var(--up) 0 ${((1.75) / 4) * 100}%,var(--sunken) 0 ${(2.5 / 4) * 100}%,var(--down) 0)"><div class="pbar-base" style="left:calc(${pos.toFixed(1)}% - 1px)"></div></div>`) : ''}
    <div class="row between small muted"><span>−2 ưa rủi ro</span><span>0</span><span>+2 né rủi ro</span></div>
    <div class="table-wrap"><table><tbody>${parts.map(([k, v]) => h`<tr><th scope="row">${F.featLabel(k)}</th><td class="num">${F.signed(v, 2)}</td><td class="muted">${F.zWord(v)}</td></tr>`)}</tbody></table></div>
  </section>`;
}

function quadrantCard(c, width) {
  const pts = ['us', 'cn', 'world', 'vn'].map((r) => {
    const x = c.regime.regions[r];
    return { label: x.name, g: x.growth, i: x.inflation, g3: x.growth3m, i3: x.inflation3m };
  });
  const missing = pts.filter((p) => !F.ok(p.g) || !F.ok(p.i)).map((p) => p.label);
  const vp = vnProvisional(c.regime.regions.vn, manualSeries());
  return h`<section class="card" aria-labelledby="t-quad"><header><h2 id="t-quad">Tăng trưởng và lạm phát</h2><span class="note">Trục dọc: lạm phát (z). Điểm rỗng: 3 tháng trước</span></header>
    <div class="chart">${raw(quadrantChart(pts, Math.min(width - 34, 520), 'Góc phần tư tăng trưởng và lạm phát theo vùng, so với 3 tháng trước'))}</div>
    <ul class="stack" style="padding-left:18px;margin:0">${['us', 'cn', 'world', 'vn'].map((r) => {
      const x = c.regime.regions[r];
      const p = r === 'vn' ? vp : null;
      return h`<li><b>${x.name}:</b> ${p ? h`${p.label} <span class="tag">${p.tag}</span>` : x.label}${F.ok(x.dGrowth) ? h`; so với 3 tháng trước tăng trưởng ${F.signed(x.dGrowth, 2)}${F.ok(x.dInflation) ? h`, lạm phát ${F.signed(x.dInflation, 2)}` : ''}` : ''}${F.ok(x.policy) ? h`; lãi suất điều hành ${F.zWord(x.policy)} (z ${F.signed(x.policy, 2)})` : ''}.</li>`;
    })}</ul>
    ${missing.length ? h`<p class="note">Chưa vẽ được trên biểu đồ: ${missing.join(', ')} (Việt Nam chưa có chuỗi lạm phát tự động đủ dài).</p>` : ''}
    ${vp ? h`<p class="note vn-provisional-note">${vnProvisionalNote(vp)}</p>` : ''}
  </section>`;
}

function historyCard(c) {
  const hist = (c.regime.history || []).slice(-12);
  return h`<section class="card" aria-labelledby="t-rh"><header><h2 id="t-rh">12 tháng gần nhất</h2></header>
    <div class="table-wrap"><table><thead><tr><th>Cuối tháng</th>${['us', 'cn', 'world', 'vn'].map((r) => h`<th>${F.REGION[r]}</th>`)}</tr></thead>
    <tbody>${hist.map((x) => h`<tr><td>${F.month(x.date)}</td>${['us', 'cn', 'world', 'vn'].map((r) => {
      const q = quad(x[`${r}.g`], x[`${r}.i`]);
      return h`<td>${q ? Q_SHORT[q] : h`<span class="muted">–</span>`}</td>`;
    })}</tr>`)}</tbody></table></div>
    <p class="note">Nóng: tăng trưởng và lạm phát cùng trên mức thường. Lý tưởng: tăng trưởng trên, lạm phát dưới. Đình lạm: tăng trưởng dưới, lạm phát trên. Chậm lại: cả hai dưới.</p>
  </section>`;
}

function regimePerf(c) {
  const rows = [];
  for (const g of GROUP_ORDER) {
    const sc = c.eval['1m']?.groups?.[g];
    if (!sc?.regimes) continue;
    const champ = c.badges[g]?.['1m']?.champion || 'M1';
    const best = (reg) => {
      const r = sc.regimes[reg];
      if (!r) return null;
      return Object.entries(r).filter(([M]) => M !== 'M1').sort((a, b) => b[1].skill - a[1].skill)[0];
    };
    rows.push(h`<tr><th scope="row">${groupName(g)}</th>${['bull', 'bear', 'vixHigh'].map((reg) => {
      const b = best(reg);
      const n = sc.regimes[reg]?.M1?.n;
      return h`<td>${b ? h`${b[0]} <span class="${b[1].skill > 0 ? 'up' : 'down'}">${F.signed(b[1].skill * 100, 1)}%</span> <span class="muted small">(${n})</span>` : '–'}</td>`;
    })}<td>${champ}</td></tr>`);
  }
  return h`<section class="card" aria-labelledby="t-rp"><header><h2 id="t-rp">Mô hình nào tốt hơn M1 trong từng chế độ</h2><span class="note">Kỳ 1 tháng, kiểm định</span></header>
    <div class="table-wrap"><table><thead><tr><th>Nhóm</th><th>Thị trường lên</th><th>Thị trường xuống</th><th>VIX cao</th><th>Đang dẫn</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">Mỗi ô là mô hình có BSS cao nhất so với M1 trong chế độ đó (số trong ngoặc là số dự báo). Kết quả theo chế độ chỉ để tham khảo, không dùng để chọn nhà vô địch.</p>
  </section>`;
}

// Nhãn ngắn cho đầu cột bảng tương quan; thiếu thì dùng tên tài sản.
const SHORT = { spx: 'S&P 500', ndq: 'Nasdaq', ust10y: 'LS 10 năm', usdvnd: 'USD/VND', brent: 'Brent', gold: 'Vàng', vni: 'VN-Index',
  set: 'SET', sti: 'STI', dxy: 'DXY', vix: 'VIX', btc: 'BTC', eth: 'ETH', sol: 'SOL', doge: 'DOGE', trx: 'TRX' };
const shortName = (id) => SHORT[id] || S.core?.assets.find((a) => a.id === id)?.name || id;
const CORR_N = 90;

/** Tài sản theo thứ tự nhóm, kèm lịch sử giá ngày. */
function corrAssets() {
  const order = (g) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };
  return [...S.core.assets].sort((a, b) => order(a.group) - order(b.group))
    .map((a) => { const x = histOf(a.id); return x ? { id: a.id, kind: a.kind, d: x.d, c: x.c } : null; }).filter(Boolean);
}

let corrCache = null;
function getCorr() {
  if (!corrCache || corrCache.hist !== S.history || corrCache.core !== S.core) corrCache = { hist: S.history, core: S.core, m: corrMatrix(corrAssets(), { n: CORR_N, minN: 60 }) };
  return corrCache.m;
}

const corrWord = (r) => (!F.ok(r) ? 'chưa đủ số liệu' : Math.abs(r) < 0.2 ? 'gần như không liên quan' : r > 0 ? (r >= 0.6 ? 'đi cùng nhau mạnh' : 'hơi đi cùng nhau') : r <= -0.6 ? 'ngược chiều mạnh' : 'hơi ngược chiều');
const corrBg = (r) => (!F.ok(r) ? '' : `background:color-mix(in srgb, var(${r >= 0 ? '--accent' : '--warn'}) ${Math.round(Math.abs(r) * 70)}%, transparent)`);
// Số trong ô: một chữ số thập phân, không hiện "−0,0".
const cellNum = (r) => (!F.ok(r) ? '–' : F.num(Math.abs(r) < 0.05 ? 0 : r, 1));
const span = (x) => (x?.from ? `${F.date(x.from)}–${F.date(x.to)}, ${x.n} phiên` : `${x?.n || 0} phiên chung`);

/** Dòng chi tiết của một cặp: 90 phiên gần nhất, 90 phiên trước đó, cùng kỳ năm trước. */
function corrDetail(m, a, b) {
  const x = m.get(a, b);
  if (!x) return h`<p class="muted">Chọn một ô trong bảng để xem chi tiết.</p>`;
  const line = (label, v, base) => h`<li><span class="corr-v">${F.num(v.r, 2)}</span><div><b>${label}</b>: ${corrWord(v.r)}${base && F.ok(v.r) && F.ok(base.r) ? h` <span class="muted">(${F.signed(v.r - base.r, 2)} so với nay)</span>` : ''}<br><span class="muted small">${span(v)}</span></div></li>`;
  return h`<p><b>${shortName(a)} và ${shortName(b)}</b>: ${corrWord(x.now.r)} trong ${CORR_N} phiên gần nhất.</p>
    <ul class="corr-win">${line('90 phiên gần nhất', x.now)}${line('90 phiên trước đó', x.prev, x.now)}${line('Cùng kỳ năm trước', x.year, x.now)}</ul>`;
}

/** Tóm tắt: cặp đi cùng mạnh nhất, ngược chiều mạnh nhất, đổi nhiều nhất so với 90 phiên trước. */
function corrSummary(m) {
  const ok = m.pairs.filter((p) => F.ok(p.now.r));
  if (!ok.length) return '';
  const top = [...ok].sort((p, q) => q.now.r - p.now.r)[0];
  const neg = [...ok].sort((p, q) => p.now.r - q.now.r)[0];
  const ch = ok.filter((p) => F.ok(p.prev.r)).sort((p, q) => Math.abs(q.now.r - q.prev.r) - Math.abs(p.now.r - p.prev.r))[0];
  const nm = (p) => `${shortName(p.a)} – ${shortName(p.b)}`;
  return h`<ul class="stack corr-sum" style="padding-left:18px;margin:0">
    <li>Đi cùng nhau mạnh nhất: <b>${nm(top)}</b> ${F.num(top.now.r, 2)}.</li>
    ${neg.now.r < 0 ? h`<li>Ngược chiều mạnh nhất: <b>${nm(neg)}</b> ${F.num(neg.now.r, 2)}.</li>` : ''}
    ${ch ? h`<li>Đổi nhiều nhất so với 90 phiên trước đó: <b>${nm(ch)}</b> từ ${F.num(ch.prev.r, 2)} thành ${F.num(ch.now.r, 2)}.</li>` : ''}</ul>`;
}

function corrCard() {
  const head = h`<header><h2 id="t-corr">Tài sản nào đang đi cùng nhau</h2><span class="note">Tương quan lợi suất ngày, ${CORR_N} phiên</span></header>`;
  if (!S.history) {
    if (!S.historyError) loadHistory();
    return h`<section class="card" id="corr" aria-labelledby="t-corr">${head}<p class="muted" role="status">${S.historyError ? `Không tải được lịch sử giá (${S.historyError}).` : 'Đang tải lịch sử giá…'}</p></section>`;
  }
  const m = getCorr();
  if (m.ids.length < 2) return h`<section class="card" id="corr" aria-labelledby="t-corr">${head}<p class="muted">Chưa đủ lịch sử giá.</p></section>`;
  const sel = S.ui.corr && m.get(S.ui.corr[0], S.ui.corr[1]) ? S.ui.corr : m.get('btc', 'ndq') ? ['btc', 'ndq'] : [m.ids[0], m.ids[1]];
  S.ui.corr = sel;
  const isSel = (a, b) => (a === sel[0] && b === sel[1]) || (a === sel[1] && b === sel[0]);
  return h`<section class="card" id="corr" aria-labelledby="t-corr">${head}
    ${corrSummary(m)}
    <div class="table-wrap corr-wrap"><table class="corr-table"><thead><tr><th scope="col"><span class="sr-only">Tài sản</span></th>${m.ids.map((id) => h`<th scope="col" class="corr-col" title="${shortName(id)}"><span>${shortName(id)}</span></th>`)}</tr></thead>
    <tbody>${m.ids.map((a) => h`<tr><th scope="row">${shortName(a)}</th>${m.ids.map((b) => {
      if (a === b) return h`<td class="corr-diag" aria-hidden="true"></td>`;
      const r = m.get(a, b).now.r;
      return h`<td style="${corrBg(r)}"><button type="button" class="corr-cell" data-action="corr" data-a="${a}" data-b="${b}" aria-pressed="${isSel(a, b) ? 'true' : 'false'}" aria-label="${shortName(a)} và ${shortName(b)}: ${F.num(r, 2)}">${cellNum(r)}</button></td>`;
    })}</tr>`)}</tbody></table></div>
    <div id="corr-detail" aria-live="polite">${corrDetail(m, sel[0], sel[1])}</div>
    <p class="note">Thống kê mô tả, không phải dự báo. Tương quan Pearson của lợi suất ngày (lợi suất 10 năm: thay đổi theo ngày), chỉ tính ngày cả hai cùng có giá; cần ít nhất 60 phiên chung. 1 là luôn đi cùng nhau, −1 là luôn ngược chiều, gần 0 là không liên quan. Thị trường châu Á đóng cửa trước Mỹ nên tương quan Á–Mỹ cùng ngày thường thấp hơn thực tế. Bấm một ô để so với 90 phiên trước đó và cùng kỳ năm trước.</p>
  </section>`;
}

export function render(ctx) {
  const c = S.core;
  return h`<div class="grid-2">${quadrantCard(c, ctx.width >= 900 ? ctx.width / 2 : ctx.width)}${riskCard(c)}</div><div class="grid-2">${historyCard(c)}${regimePerf(c)}</div>${corrCard()}`;
}

export function mount(root) {
  loadManualDocs();
  delegate(root, 'click', {
    corr: (el) => {
      if (!S.history) return;
      const m = getCorr();
      S.ui.corr = [el.dataset.a, el.dataset.b];
      for (const b of $$('button.corr-cell', root)) {
        const on = (b.dataset.a === el.dataset.a && b.dataset.b === el.dataset.b) || (b.dataset.a === el.dataset.b && b.dataset.b === el.dataset.a);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const box = $('#corr-detail', root);
      if (box) box.innerHTML = String(corrDetail(m, el.dataset.a, el.dataset.b));
    },
  });
}
