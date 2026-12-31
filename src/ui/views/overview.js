// Tổng quan: bức tranh hôm nay, xác suất tăng của 14 tài sản, biến động phiên gần nhất, chất lượng số liệu.

import { h } from '../lib/dom.js';
import { S, byId, liveOf, histOf, loadHistory, loadManualDocs, manualSeries } from '../lib/store.js';
import { high52 } from '../lib/peak.js';
import * as F from '../lib/fmt.js';
import { GROUP_ORDER, groupName, pbar, AI_LABEL } from './common.js';
import { newsStrip } from './news.js';
import { tailAlerts, tailThreshold, TAIL_RATIO } from '../lib/tail.js';
import { vnProvisional, vnProvisionalNote } from '../lib/vnregime.js';

function freshness(c) {
  const today = F.vnToday();
  const vnHour = new Date(Date.now() + 7 * 3600e3).getUTCHours();
  if (c.date === today) return '';
  const late = c.date < today && (vnHour >= 9 || F.dayNum(today) - F.dayNum(c.date) > 1);
  if (!late) return '';
  return h`<div class="callout warn" role="status">Đây là dự báo ngày ${F.date(c.date)}. Bản của hôm nay chưa đăng; xem Nhật ký để biết lần chạy gần nhất.</div>`;
}

function regimeCard(c) {
  const vp = vnProvisional(c.regime.regions.vn, manualSeries());
  const rows = ['us', 'cn', 'world', 'vn'].map((r) => {
    const x = c.regime.regions[r];
    if (!x) return '';
    const arrow = (d) => (F.ok(d) ? (d > 0.05 ? '↑' : d < -0.05 ? '↓' : '→') : '');
    const p = r === 'vn' ? vp : null;
    return h`<tr><th scope="row">${x.name}</th><td>${p ? h`${p.label} <span class="tag" title="${p.tag}">tạm tính</span>` : x.label}</td>
      <td class="num">${F.signed(x.growth, 2)} <span class="muted">${arrow(x.dGrowth)}</span></td>
      <td class="num">${p && !F.ok(x.inflation) ? h`<span class="muted" title="Hướng của CPI và lạm phát cơ bản nhập tay">${p.inflation === 'down' ? 'hạ ↓' : 'lên ↑'}</span>` : h`${F.signed(x.inflation, 2)} <span class="muted">${arrow(x.dInflation)}</span>`}</td></tr>`;
  });
  const risk = c.regime.risk;
  const calls = c.live.filter((i) => i.call !== 0);
  return h`<section class="card" aria-labelledby="t-regime">
    <header><h2 id="t-regime">Bức tranh hôm nay</h2><span class="note">Kịch bản tính từ số liệu đã công bố tới ${F.date(c.regime.asOf)}</span></header>
    <div class="table-wrap"><table>
      <thead><tr><th>Vùng</th><th>Góc phần tư</th><th class="num">Tăng trưởng (z)</th><th class="num">Lạm phát (z)</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${vp ? h`<p class="note vn-provisional-note">${vnProvisionalNote(vp)}</p>` : ''}
    <p>Tâm lý thị trường: <b>${risk.label}</b> <span class="muted">(điểm rủi ro ${F.num(risk.score, 2)}; trên 0,5 là né rủi ro, dưới −0,25 là ưa rủi ro)</span></p>
    ${calls.length
      ? h`<p>Nghiêng có cơ sở: ${calls.map((i, k) => h`${k ? '; ' : ''}<a href="#tai-san-${i.a}">${byId(i.a)?.name}</a> ${F.HZ[i.h]} ${F.pct(i.pc)} tăng <span class="muted">(thường lệ ${F.pct(i.base)})</span>`)}.</p>`
      : h`<p class="muted">Chưa tài sản nào có xác suất vừa đủ cơ sở vừa cách 50% từ 5 điểm trở lên.</p>`}
    ${c.ai?.headline ? h`<div class="callout"><span class="tag">${AI_LABEL}</span> ${c.ai.headline} <a href="#ai">Xem nhận định</a></div>` : ''}
  </section>`;
}

/** Dòng nhỏ dưới giá: cách đỉnh 52 tuần bao nhiêu (khi lịch sử giá đã tải; chưa tải thì không hiện). */
function peakSub(a) {
  const hs = histOf(a.id);
  const k = hs && high52(hs, a.kind);
  if (!k) return '';
  const t = k.daysSince === 0 ? 'đang ở đỉnh 52 tuần' : a.kind === 'yield' ? `${F.signed(k.fromHigh, 0)} điểm cơ bản so đỉnh 52 tuần` : `${F.signed(k.fromHigh * 100, 1)}% so đỉnh 52 tuần`;
  return h`<span class="asset-sub peak-sub" title="Đỉnh ${F.price(k.high, a)} ngày ${F.date(k.highDate)}">${t}</span>`;
}

function probList(c) {
  const out = [];
  for (const g of GROUP_ORDER) {
    const assets = c.assets.filter((a) => a.group === g && a.forecast);
    if (!assets.length) continue;
    const b1 = c.badges[g]?.['1m'];
    const b3 = c.badges[g]?.['3m'];
    out.push(h`<div class="prob-group"><h3>${groupName(g)}</h3>
      <span class="small muted">1 tháng</span>${F.badgeChip(b1?.key)}<span class="small muted">3 tháng</span>${F.badgeChip(b3?.key)}</div>`);
    for (const a of assets) {
      const i1 = liveOf(a.id, '1m');
      const i3 = liveOf(a.id, '3m');
      if (!i1 && !i3) {
        out.push(h`<div class="prob-row"><div class="c-name"><span class="asset-name">${a.name}</span></div><div class="muted">Chưa đủ cơ sở: thiếu số liệu</div></div>`);
        continue;
      }
      const it = i1 || i3;
      out.push(h`<a class="prob-row" href="#tai-san-${a.id}">
        <div class="c-name"><span class="asset-name">${a.name}</span><span class="asset-sub">${F.dshort(it.pd)}</span></div>
        <div><span class="cell-label">Giá</span>${F.price(it.px, a)}${peakSub(a)}</div>
        <div><span class="cell-label">Tăng sau 1 tháng</span>${pbar(i1?.pc, i1?.base, `${a.name}: xác suất tăng sau 1 tháng`)}</div>
        <div><span class="cell-label">Tăng sau 3 tháng</span><b class="${i3?.pc >= 0.5 ? 'up' : 'down'}">${F.pct(i3?.pc)}</b></div>
        <div><span class="cell-label">Vùng 80% sau 1 tháng</span>${F.price(i1?.lo, a)} – ${F.price(i1?.hi, a)}</div>
        <div><span class="cell-label">Giảm sâu 1 tháng</span>${F.pct(i1?.pt)}</div>
      </a>`);
    }
  }
  return h`<section class="card" aria-labelledby="t-prob">
    <header><h2 id="t-prob">Xác suất tăng</h2><span class="note">Dự báo ngày ${F.date(c.date)} · v${c.version}</span></header>
    <div class="prob-list">
      <div class="prob-head"><span>Tài sản</span><span>Giá</span><span>Tăng sau 1 tháng</span><span>3 tháng</span><span>Vùng giá 80% sau 1 tháng</span><span>Giảm sâu</span></div>
      ${out}
    </div>
    <p class="note">Xác suất đã hiệu chỉnh của mô hình đang dẫn từng nhóm. Vạch đậm trên thanh là tần suất tăng lịch sử (M1). Dòng nhỏ dưới giá là khoảng cách tới đỉnh 52 tuần (chi tiết và mức sụt sâu nhất 5 năm ở trang Tài sản). "Chưa có cơ sở" nghĩa là chưa mô hình nào thắng M1 một cách đáng tin, nên con số chính là tần suất lịch sử. "Giảm sâu" là xác suất giảm quá ngưỡng của nhóm trong 30 ngày (ngưỡng ở trang Tài sản).</p>
  </section>`;
}

function movesCard(c) {
  if (!c.moves?.length) return '';
  return h`<section class="card" aria-labelledby="t-moves">
    <header><h2 id="t-moves">Biến động phiên gần nhất</h2><span class="note">Ba biến động lớn nhất so với độ dao động thường ngày của chính tài sản</span></header>
    <div class="table-wrap"><table><tbody>${c.moves.map((m) => {
      const a = byId(m.id);
      return h`<tr><th scope="row"><a href="#tai-san-${m.id}">${m.name}</a></th><td class="num ${m.ch >= 0 ? 'up' : 'down'}">${F.change(m.ch, a)}</td><td class="num muted">${F.num(m.z, 1)} lần độ lệch chuẩn</td><td class="num muted">${F.dshort(m.date)}</td></tr>`;
    })}</tbody></table></div>
  </section>`;
}

const WHY = { champ: 'đổi mô hình dẫn nhóm', price: 'có giá mới', macro: 'giá đứng yên, đổi do số liệu khác' };

/** Thẻ So với hôm qua: tối đa 6 thay đổi xác suất lớn nhất (≥ 1 điểm %) so với dự báo liền trước trong sổ. Bundle cũ không có trường này thì ẩn. */
function changesCard(c) {
  const ch = c.changes;
  if (!ch) return '';
  const head = h`<header><h2 id="t-changes">So với hôm qua</h2><span class="note">${ch.prevDate ? `Xác suất tăng hôm nay so với dự báo ngày ${F.date(ch.prevDate)}` : 'Chưa có dự báo trước'}</span></header>`;
  if (!ch.prevDate) return h`<section class="card" id="changes" aria-labelledby="t-changes">${head}<p class="muted">Sổ dự báo chưa có ngày nào trước hôm nay để so.</p></section>`;
  const big = ch.items.filter((x) => Math.abs(x.d) >= 0.01).slice(0, 6);
  const body = big.length
    ? h`<div class="table-wrap"><table>
      <thead><tr><th>Tài sản · vì sao đổi</th><th class="num">Đổi · trước → nay</th></tr></thead>
      <tbody>${big.map((x) => {
        const a = byId(x.a);
        const why = x.why === 'champ' ? `${WHY.champ} (${x.champ0} → ${x.champ})` : x.why === 'price' ? `${WHY.price} (${F.change(x.px, a)})` : WHY.macro;
        return h`<tr class="chg-row"><th scope="row"><a href="#tai-san-${x.a}">${a?.name || x.a}</a> <span class="muted small">${F.HZ[x.h]}</span><br><span class="small muted">${why}</span></th>
          <td class="num"><b class="${x.d >= 0 ? 'up' : 'down'}"><span aria-hidden="true">${x.d >= 0 ? '▲' : '▼'}</span> ${F.pp(x.d)}</b><br><span class="small muted">${F.pct(x.p0, 1)} → ${F.pct(x.p, 1)}</span></td></tr>`;
      })}</tbody></table></div>`
    : h`<p>Không xác suất nào đổi từ 1 điểm % trở lên (${ch.items.length} mục đã so).</p>`;
  return h`<section class="card" id="changes" aria-labelledby="t-changes">${head}${body}
    <p class="note">Xác suất của mô hình đang dẫn từng nhóm, đúng con số trang hiện mỗi ngày. Chỉ nêu thay đổi từ 1 điểm % trở lên, lớn nhất trước.</p></section>`;
}

/** Ngưỡng giảm sâu dạng chữ, cùng cách tính với trang Tài sản: giá "9,1%", lợi suất "30 điểm cơ bản". */
function thrText(a, k) {
  const t = tailThreshold(a?.kind, k);
  if (!t) return '–';
  return t.bp !== undefined ? `${F.num(t.bp, 0)} điểm cơ bản` : F.pct(t.drop, 1);
}

/** Thẻ Rủi ro giảm sâu: tài sản có xác suất giảm quá ngưỡng trong 1 tháng ≥ 1,3 lần tần suất lịch sử. Bundle thiếu pt thì ẩn. */
function tailCard(c) {
  if (!c.live?.some((i) => i.h === '1m' && F.ok(i.pt))) return '';
  const list = tailAlerts(c.live, { hz: '1m' });
  const head = h`<header><h2 id="t-tail">Rủi ro giảm sâu cao bất thường</h2><span class="note">1 tháng · xác suất giảm quá ngưỡng từ ${F.num(TAIL_RATIO, 1)} lần thường lệ trở lên</span></header>`;
  const body = list.length
    ? h`<div class="table-wrap"><table>
      <thead><tr><th>Tài sản · ngưỡng giảm</th><th class="num">Xác suất · thường lệ</th></tr></thead>
      <tbody>${list.map((x) => {
        const a = byId(x.a);
        return h`<tr class="tail-row"><th scope="row"><a href="#tai-san-${x.a}">${a?.name || x.a}</a><br><span class="small muted">${a?.kind === 'yield' ? 'lợi suất' : 'giá'} giảm quá ${thrText(a, x.k)}</span></th>
          <td class="num"><b class="down">${F.pct(x.pt)}</b> <span class="muted">so với ${F.pct(x.ptBase)}</span><br><span class="small muted">gấp ${F.num(x.ratio, 1)} lần</span></td></tr>`;
      })}</tbody></table></div>`
    : h`<p>Không tài sản nào có rủi ro giảm sâu cao bất thường.</p>`;
  return h`<section class="card" id="tail-risk" aria-labelledby="t-tail">${head}${body}
    <p class="note">"Thường lệ" là tần suất giảm quá ngưỡng trong lịch sử của chính tài sản; ngưỡng mỗi nhóm chọn để giảm sâu xảy ra khoảng 1/8 số tháng. Đây là chỉ báo rủi ro, không phải khuyến nghị mua bán.</p></section>`;
}

/** Thẻ Sổ dự báo: dự báo thật đã chấm (cộng dồn), đúng hướng, Brier so với M1, trong vùng 80%. Bundle cũ thiếu ledgerTally thì ẩn. */
function ledgerCard(c) {
  const lt = c.ledgerTally;
  if (!lt) return '';
  const iv = c.summaryInfo?.intervals?.['1m']?.length || 0;
  const rows = ['1m', '3m'].map((hz) => {
    const x = lt[hz];
    if (!x) return '';
    if (!x.n) {
      return h`<tr class="ledger-row"><th scope="row"><span class="nowrap">${F.HZ[hz]}</span></th><td colspan="3" class="muted">${!x.nextDue ? 'Chưa có dự báo tới hạn' : x.nextDue <= c.date ? `Đã tới hạn, đang chờ giá ngày ${F.date(x.nextDue)} để chấm lần đầu` : `Chưa tới hạn: dự báo đầu tiên chấm khi có giá ngày ${F.date(x.nextDue)}`}</td></tr>`;
    }
    return h`<tr class="ledger-row"><th scope="row"><span class="nowrap">${F.HZ[hz]}</span><br><span class="small muted">${x.n} dự báo</span></th>
      <td class="num"><b>${x.hit}/${x.n}</b><br><span class="small muted">${F.pct(x.hit / x.n)}</span></td>
      <td class="num"><b class="${x.brier <= x.brierM1 ? 'up' : 'down'}">${F.num(x.brier, 3)}</b><br><span class="small muted">M1 ${F.num(x.brierM1, 3)}</span></td>
      <td class="num">${x.inBand}/${x.n}<br><span class="small muted">${F.pct(x.inBand / x.n)}</span></td></tr>`;
  });
  const any = ['1m', '3m'].some((hz) => lt[hz]?.n);
  const span = lt['1m']?.n ? `Dự báo ngày ${F.date(lt['1m'].firstFd)}${lt['1m'].lastFd !== lt['1m'].firstFd ? ` – ${F.date(lt['1m'].lastFd)}` : ''}, chấm tới ${F.date(lt['1m'].lastScored)}` : 'Dự báo thật ghi mỗi ngày, chấm khi tới hạn';
  return h`<section class="card" id="ledger" aria-labelledby="t-ledger">
    <header><h2 id="t-ledger">Sổ dự báo: thành tích thật</h2><span class="note">${span}</span></header>
    <div class="table-wrap"><table>
      <thead><tr><th>Kỳ hạn</th><th class="num">Đúng hướng</th><th class="num">Brier</th><th class="num">Vùng 80%</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${any ? h`<p class="note">${iv < 6 ? h`<b>Chỉ ghi nhận, chưa kết luận:</b> mới ${iv} khoảng 1 tháng không trùng nhau (cần từ 6). ` : ''}Dự báo các ngày liền nhau dùng chung thông tin nên đúng hướng nhiều lần liền chưa phải bằng chứng. Brier là sai số bình phương của xác suất, thấp là tốt; màu xanh là mô hình dẫn tốt hơn tần suất lịch sử (M1). Vùng 80% đúng chuẩn thì khoảng 8/10 lần giá nằm trong vùng. <a href="#do-tin-cay">Xem Độ tin cậy</a>.</p>`
      : h`<p class="note">Mỗi ngày ghi một dự báo bất biến (có hash); khi tới hạn, thẻ này đếm số lần đúng hướng và so với tần suất lịch sử (M1). <a href="#do-tin-cay">Xem Độ tin cậy</a>.</p>`}
  </section>`;
}

/** Số báo động "số cũ" đã lọc vì chưa tới kỳ công bố hoặc nguồn đã ngừng (bundle cũ: ẩn). */
function quietLine(qa) {
  const q = qa?.quieted?.length || 0, st = qa?.stopped?.length || 0;
  if (!q && !st) return '';
  const parts = [q ? `${q} chuỗi chưa tới kỳ công bố mới` : '', st ? `${st} chuỗi có nguồn đã ngừng` : ''].filter(Boolean);
  return h`<p class="note">Không tính là sự cố: ${parts.join(', ')}. <a href="#nhat-ky">Xem chi tiết</a>.</p>`;
}

/** Nguồn đang hỏng từ 2 ngày liền trở lên, kèm ngày bắt đầu (qa.health; bundle cũ: ẩn). */
function healthLine(qa) {
  const long = (qa?.health?.down || []).filter((g) => g.runs >= 2);
  if (!long.length) return '';
  return h`<p class="note health-line"><b class="down">Nguồn hỏng kéo dài:</b> ${long.map((g) => `${g.source} từ ${F.date(g.since)} (${g.days} ngày, ${g.ids.length} chuỗi giữ số cũ)`).join('; ')}. <a href="#nhat-ky">Xem sức khỏe nguồn</a>.</p>`;
}

function dataCard(c) {
  const issues = [...(c.qa?.issues || []), ...(c.runNotes?.errors || [])];
  const stale = c.series.filter((s) => s.stale).map((s) => s.name);
  return h`<section class="card" aria-labelledby="t-data">
    <header><h2 id="t-data">Chất lượng số liệu</h2><a class="small" href="#nhat-ky">Nhật ký đầy đủ</a></header>
    ${issues.length ? h`<ul>${issues.map((x) => h`<li>${F.issueText(x)}</li>`)}</ul>` : h`<p>Không có sự cố trong lần cập nhật gần nhất.</p>`}
    ${healthLine(c.qa)}
    ${quietLine(c.qa)}
    ${stale.length ? h`<p class="note">Chuỗi vĩ mô quá cũ nên không vào mô hình: ${stale.join(', ')}.</p>` : ''}
    <p class="note">Số liệu chạy lúc ${F.vnTime(c.status?.lastRun?.at || c.generatedAt)}${c.publishedAt ? h`, đăng lúc ${F.vnTime(c.publishedAt)}` : ''}.</p>
  </section>`;
}

export function render() {
  const c = S.core;
  return h`${freshness(c)}${newsStrip()}${regimeCard(c)}${changesCard(c)}${tailCard(c)}${ledgerCard(c)}${probList(c)}<div class="grid-2">${movesCard(c)}${dataCard(c)}</div>`;
}

/** Nạp lịch sử giá sau khi trang đã hiện, để thêm dòng "so đỉnh 52 tuần" dưới giá. */
export function mount() {
  if (!S.history) loadHistory();
  loadManualDocs();
}
