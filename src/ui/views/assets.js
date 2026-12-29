// Tài sản: biểu đồ giá kèm quạt dự báo, xác suất theo từng mô hình, yếu tố vĩ mô, giảm sâu,
// đỉnh 52 tuần và mức sụt sâu nhất, so sánh với tài sản khác (quy về 100), thành tích kiểm định và nguồn số liệu.

import { h, raw, $, delegate } from '../lib/dom.js';
import { S, byId, liveOf, histOf, loadHistory } from '../lib/store.js';
import * as F from '../lib/fmt.js';
import { lineChart } from '../lib/charts.js';
import { high52, maxDrawdown } from '../lib/peak.js';
import { CMP_RANGES, normalizePair, comparable, defaultPeer } from '../lib/compare.js';
import { GROUP_ORDER, groupName, modelName, pbar, hbar, sourceLink, loadingBox, AI_LABEL } from './common.js';

const yfmt = (a) => (v) => (a.kind === 'yield' ? `${F.num(v, 1)}%` : Math.abs(v) >= 100 ? F.num(v, 0) : Math.abs(v) >= 1 ? F.num(v, 1) : F.num(v, 3));

function selector(current) {
  const groups = GROUP_ORDER.map((g) => h`<optgroup label="${groupName(g)}">${S.core.assets.filter((a) => a.group === g && a.forecast)
    .map((a) => h`<option value="${a.id}" ${a.id === current ? raw('selected') : ''}>${a.name}</option>`)}</optgroup>`);
  return h`<label for="asset-sel">Tài sản<select id="asset-sel" data-action="pick">${groups}</select></label>`;
}

function forecastText(a, it) {
  if (!it) return h`<p class="muted">Chưa đủ cơ sở: thiếu số liệu cho kỳ này.</p>`;
  const end = F.dayIso(F.dayNum(it.pd) + F.HZ_DAYS[it.h]);
  return h`<p>Tới ${F.date(end)}: 80% khả năng ${a.kind === 'yield' ? 'lợi suất' : 'giá'} nằm trong <b>${F.price(it.lo, a)} – ${F.price(it.hi, a)}</b>, trung vị ${F.price(it.mid, a)}. Xác suất tăng <b>${F.pct(it.pc)}</b>; tần suất lịch sử ${F.pct(it.base)}.</p>`;
}

function modelTable(a, hz) {
  const it = liveOf(a.id, hz);
  if (!it) return '';
  const sc = S.core.eval[hz]?.groups?.[a.group];
  const live = S.core.liveStats?.[hz]?.[a.group]?.models || {};
  const ai = hz === '1m' ? S.core.ai?.assets?.find((x) => x.id === a.id) : null;
  const rows = Object.entries(it.p).filter(([M]) => M !== 'M0').map(([M, p]) => ({ M, p }));
  if (ai) rows.push({ M: 'M6', p: ai.prob_up });
  const maxAbs = Math.max(0.02, ...rows.map((r) => Math.abs(sc?.models?.[r.M]?.skill ?? 0)));
  return h`<div class="table-wrap"><table>
    <caption class="sr-only">Xác suất tăng sau ${F.HZ[hz]} theo từng mô hình</caption>
    <thead><tr><th>Mô hình</th><th class="num">Xác suất tăng</th><th class="num">So với M1</th><th>Kiểm định: BSS</th><th class="num">p_better</th><th class="num">Trực tiếp</th></tr></thead>
    <tbody>${rows.map(({ M, p }) => {
      const m = sc?.models?.[M];
      const lv = live[M];
      const isChamp = M === it.champ;
      return h`<tr>
        <th scope="row">${M} · ${modelName(M)}${isChamp ? h` <span class="tag">đang dẫn</span>` : ''}${M === 'M6' ? h` <span class="tag">${AI_LABEL}</span>` : ''}</th>
        <td class="num"><b>${F.pct(p, 1)}</b></td>
        <td class="num">${M === 'M1' ? '–' : F.pp(p - it.base)}</td>
        <td>${m ? h`<div class="row nowrap">${hbar(m.skill, maxAbs)}<span class="${m.skill > 0 ? 'up' : m.skill < 0 ? 'down' : ''}">${F.signed(m.skill * 100, 1)}%</span> <span class="muted small">(${F.signed(m.skillLo * 100, 1)}…${F.signed(m.skillHi * 100, 1)})</span></div>` : h`<span class="muted">${M === 'M6' ? 'chấm khi tới hạn' : '–'}</span>`}</td>
        <td class="num">${m && M !== 'M1' ? F.num(m.pBetter, 2) : '–'}</td>
        <td class="num">${lv?.intervals ? h`${F.signed((lv.skill ?? 0) * 100, 1)}% <span class="muted">(${lv.intervals} khoảng)</span>` : h`<span class="muted">chưa tới hạn</span>`}</td>
      </tr>`;
    })}</tbody></table></div>
    <p class="note">BSS là mức giảm sai số Brier so với M1 trên ${sc?.n ?? '–'} dự báo kiểm định của cả nhóm ${groupName(a.group)} (dương là tốt hơn M1; trong ngoặc là khoảng tin cậy 95%). p_better là xác suất bootstrap mô hình tốt hơn M1. "Trực tiếp" chỉ tính dự báo đã ghi sổ và đã tới hạn.</p>`;
}

function contribBlock(it) {
  if (!it?.contrib?.length) return '';
  const maxAbs = Math.max(0.05, ...it.contrib.map((c) => Math.abs(c.value)));
  return h`<div class="stack"><h3>Yếu tố vĩ mô (mô hình M3)</h3>
    <div class="table-wrap"><table><tbody>${[...it.contrib].sort((x, y) => Math.abs(y.value) - Math.abs(x.value)).map((c) => h`<tr>
      <th scope="row">${F.featLabel(c.name)}</th><td style="width:45%">${hbar(c.value, maxAbs)}</td><td class="num ${c.value > 0 ? 'up' : c.value < 0 ? 'down' : ''}">${c.value > 0 ? 'đẩy lên' : c.value < 0 ? 'kéo xuống' : 'trung tính'}</td></tr>`)}</tbody></table></div>
    <p class="note">Đóng góp vào xác suất tăng của M3 (đơn vị log-odds). M3 chỉ là một ứng viên; nó chỉ được dùng khi đã thắng M1 qua các cửa kiểm định.</p></div>`;
}

function tailBlock(a, it) {
  if (!it || !F.ok(it.pt)) return '';
  const thr = a.kind === 'yield' ? `${F.num(it.k * 100, 0)} điểm cơ bản` : F.pct(1 - Math.exp(-it.k), 1);
  return h`<p>Xác suất ${a.kind === 'yield' ? 'lợi suất' : 'giá'} giảm quá <b>${thr}</b> trong ${F.HZ[it.h]}: <b>${F.pct(it.pt)}</b> <span class="muted">(tần suất lịch sử ${F.pct(it.ptBase)}).</span> Ngưỡng chọn để giảm sâu xảy ra khoảng 1/8 số tháng của nhóm.</p>`;
}

function provenance(a) {
  return h`<section class="card" aria-labelledby="t-src"><header><h2 id="t-src">Nguồn số liệu</h2></header>
    <dl class="kv">
      <dt>Nguồn chính</dt><dd>${sourceLink(a.source)}</dd>
      <dt>Đối chiếu</dt><dd>${a.check ? h`${a.check.source || '–'}: <span class="chip ${a.check.status === 'khớp' ? 'strong' : a.check.status === 'lệch' ? 'bad' : 'none'}">${a.check.status}</span> lệch tối đa ${F.num(a.check.max_diff, 2)}${a.kind === 'yield' ? ' điểm %' : '%'}` : 'chưa có nguồn đối chiếu (1 nguồn)'}</dd>
      <dt>Lịch sử</dt><dd>${F.date(a.first)} – ${F.date(a.last)} (${F.num(a.nDaily, 0)} phiên gần nhất gửi kèm trang)</dd>
      <dt>Đoạn nguồn</dt><dd>${(a.segments || []).map((s, i) => h`${i ? '; ' : ''}${s.name} (${F.date(s.from)} – ${F.date(s.to)})`)}</dd>
      <dt>Điểm bị cách ly</dt><dd>${a.quarantine?.length ? a.quarantine.slice(-5).map((q, i) => h`${i ? '; ' : ''}${F.date(q.date)}: ${F.price(q.value, a)} (z ${F.num(q.z, 1)})`) : 'không có'}</dd>
    </dl>
    <p class="note">Điểm nhảy bất thường (|z| ≥ 6) bị cách ly khỏi mô hình trừ khi nguồn đối chiếu xác nhận.</p>
  </section>`;
}

function trackRecord(a) {
  if (!S.history) return loadingBox('Đang tải dự báo kiểm định…');
  const rows = (S.history.oos['1m'] || []).filter((r) => r.a === a.id).slice(-12).reverse();
  if (!rows.length) return h`<p class="muted">Chưa có dự báo kiểm định cho tài sản này.</p>`;
  const all = (S.history.oos['1m'] || []).filter((r) => r.a === a.id);
  const brier = (k) => all.reduce((s, r) => s + (r[k] - r.y) ** 2, 0) / all.length;
  const hit = all.filter((r) => (r.p > 0.5) === (r.y === 1)).length;
  return h`<p class="small">36 tháng gần nhất: đúng hướng ${hit}/${all.length}; Brier ${F.num(brier('p'), 3)} so với M1 ${F.num(brier('m1'), 3)} (thấp hơn là tốt hơn).</p>
    <div class="table-wrap"><table><thead><tr><th>Cuối tháng</th><th class="num">Xác suất tăng</th><th class="num">M1</th><th>Kết quả</th><th class="num">Biến động</th><th>Trong vùng 80%</th></tr></thead>
    <tbody>${rows.map((r) => h`<tr><td>${F.month(r.d)}</td><td class="num">${F.pct(r.p)}</td><td class="num muted">${F.pct(r.m1)}</td>
      <td class="${r.y ? 'up' : 'down'}">${r.y ? 'Tăng' : 'Giảm'}</td><td class="num">${a.kind === 'yield' ? `${F.signed(r.ret * 100, 0)} điểm cơ bản` : `${F.signed((Math.exp(r.ret) - 1) * 100, 1)}%`}</td>
      <td>${r.ret >= r.q[0] && r.ret <= r.q[2] ? 'có' : h`<b>không</b>`}</td></tr>`)}</tbody></table></div>`;
}

function chartHtml(a, range, width) {
  const hs = histOf(a.id);
  if (!hs) return S.historyError ? h`<p class="err">Không tải được lịch sử giá: ${S.historyError}</p>` : loadingBox('Đang tải lịch sử giá…');
  const i1 = liveOf(a.id, '1m');
  const i3 = liveOf(a.id, '3m');
  const daily = range !== 'all';
  const d = daily ? hs.d : hs.md;
  const v = daily ? hs.c : hs.mc;
  const x = d.map(F.dayNum);
  const it = i1 || i3;
  const fan = it ? { x0: F.dayNum(it.pd), y0: it.px, h1: i1 && { x: F.dayNum(i1.pd) + 30, lo: i1.lo, mid: i1.mid, hi: i1.hi }, h3: i3 && { x: F.dayNum(i3.pd) + 91, lo: i3.lo, mid: i3.mid, hi: i3.hi } } : null;
  const title = `${a.name}: ${daily ? 'giá theo ngày khoảng 400 phiên gần nhất' : 'giá cuối tháng toàn bộ lịch sử'}, kèm vùng 80% dự báo 1 và 3 tháng`;
  return raw(lineChart({ w: width, h: width < 500 ? 220 : 280, title, series: [{ x, y: v }], fan, yfmt: yfmt(a) }));
}

/** Khoảng cách dạng chữ: giá "−12,3%", lợi suất "−35 điểm cơ bản". */
const gapText = (x, a) => (a.kind === 'yield' ? `${F.signed(x, 0)} điểm cơ bản` : `${F.signed(x * 100, 1)}%`);

/** Thẻ "Đỉnh 52 tuần và mức sụt sâu nhất": tính từ data/history.json; chưa tải xong thì báo đang tải. */
function peakBlock(a) {
  const hs = histOf(a.id);
  const head = h`<header><h2 id="t-peak">Đỉnh 52 tuần và mức sụt sâu nhất</h2><span class="note">Từ giá đóng cửa${a.kind === 'yield' ? ', tính theo điểm cơ bản' : ''}</span></header>`;
  if (!hs) return h`<section class="card" id="peak" aria-labelledby="t-peak">${head}${S.historyError ? h`<p class="err">Không tải được lịch sử giá: ${S.historyError}</p>` : loadingBox('Đang tải lịch sử giá…')}</section>`;
  const k = high52(hs, a.kind);
  const m = maxDrawdown(hs, a.kind, 5);
  if (!k) return h`<section class="card" id="peak" aria-labelledby="t-peak">${head}<p class="muted">Chưa đủ lịch sử giá.</p></section>`;
  const unit = a.kind === 'yield' ? 'lợi suất' : 'giá';
  return h`<section class="card" id="peak" aria-labelledby="t-peak">${head}
    <dl class="kv">
      <dt>Cách đỉnh 52 tuần</dt><dd><b class="${k.fromHigh < 0 ? 'down' : ''}">${gapText(k.fromHigh, a)}</b> <span class="muted">· đỉnh ${F.price(k.high, a)} ngày ${F.date(k.highDate)}${k.daysSince ? `, cách đây ${k.daysSince} ngày` : ', chính là phiên gần nhất'}</span></dd>
      <dt>Cách đáy 52 tuần</dt><dd><b class="${k.fromLow > 0 ? 'up' : ''}">${gapText(k.fromLow, a)}</b> <span class="muted">· đáy ${F.price(k.low, a)} ngày ${F.date(k.lowDate)}</span></dd>
      ${m ? h`<dt>Sụt sâu nhất 5 năm</dt><dd>${m.dd < 0 ? h`<b class="down">${gapText(m.dd, a)}</b> <span class="muted">· từ ${F.price(m.peak, a)} ngày ${F.date(m.peakDate)} xuống ${F.price(m.trough, a)} ngày ${F.date(m.troughDate)}; ${m.recoveredDate ? `hồi lại mức đỉnh ngày ${F.date(m.recoveredDate)}` : 'chưa hồi lại mức đỉnh'}</span>` : h`<span class="muted">không có lần sụt nào</span>`}</dd>
      <dt>Đang thấp hơn đỉnh 5 năm</dt><dd>${m.cur < 0 ? h`<b>${gapText(m.cur, a)}</b> <span class="muted">· đỉnh ${F.date(m.curPeakDate)}</span>` : h`<b>đang ở đỉnh 5 năm</b>`}</dd>` : ''}
    </dl>
    <p class="note">Thống kê mô tả ${unit} đã qua, không phải dự báo. 52 tuần là 365 ngày tính tới phiên ${F.date(k.lastDate)}${k.full ? '' : ' (lịch sử ngày gửi kèm chưa đủ 52 tuần)'}.${m ? ` Mức sụt 5 năm tính từ ${F.date(m.from)}${m.dailyFrom && m.dailyFrom > m.from ? `; trước ${F.date(m.dailyFrom)} chỉ có giá cuối tháng nên lần sụt trong đoạn đó có thể sâu hơn con số ghi` : ''}${m.full ? '' : '; lịch sử chưa đủ 5 năm'}.` : ''}</p>
  </section>`;
}

/** Tài sản so được: có lịch sử giá trong history.json và không phải lợi suất trái phiếu. */
function peerIds(id) {
  return (S.history?.assets || []).map((x) => byId(x.id)).filter((x) => x && x.id !== id && comparable(x)).map((x) => x.id);
}

/** Phần thay đổi theo lựa chọn của thẻ so sánh: biểu đồ, chú thích và câu tóm tắt. */
function compareBody(a, peerId, range, width) {
  const b = byId(peerId);
  const r = b ? normalizePair(histOf(a.id), histOf(b.id), range) : null;
  if (!r) return h`<p class="muted">Chưa đủ lịch sử giá chung để so ${CMP_RANGES[range].label}.</p>`;
  const title = `${a.name} và ${b.name}: giá quy về 100 ngày ${F.date(r.start)}, ${CMP_RANGES[range].label} tới ${F.date(r.end)}`;
  const chart = lineChart({ w: width, h: width < 500 ? 220 : 260, title, series: [{ x: r.a.x, y: r.a.y }, { x: r.b.x, y: r.b.y, cls: 'p3' }], refY: 100, yInclude: [100], yfmt: (v) => F.num(v, 0) });
  const ret = (leg) => h`<b class="${leg.ret > 0 ? 'up' : leg.ret < 0 ? 'down' : ''}">${F.signed(leg.ret * 100, 1)}%</b>`;
  const lead = Math.abs(r.diff) < 0.0005 ? h`hai bên ngang nhau` : h`<b>${r.diff > 0 ? a.name : b.name}</b> hơn ${F.num(Math.abs(r.diff) * 100, 1)} điểm %`;
  return h`<div class="chart">${raw(chart)}</div>
    <ul class="legend"><li><i></i>${a.name}</li><li><i class="p3"></i>${b.name}</li><li><i class="half"></i>Mốc 100</li></ul>
    <p class="small">Từ ${F.date(r.start)} tới ${F.date(r.end)}: ${a.name} ${ret(r.a)} (${F.price(r.a.base, a)} → ${F.price(r.a.last, a)}), ${b.name} ${ret(r.b)} (${F.price(r.b.base, b)} → ${F.price(r.b.last, b)}); ${lead}.</p>
    <p class="note">Giá ${CMP_RANGES[range].daily ? 'đóng cửa ngày' : 'cuối tháng'} của mỗi tài sản chia cho giá ở phiên tại hoặc ngay trước mốc đầu, nhân 100; tính theo đơn vị gốc của từng tài sản (không đổi tiền tệ).${r.clipped ? ` Lịch sử của một bên chỉ bắt đầu từ ${F.date(r.start)}, nên kỳ ngắn hơn ${CMP_RANGES[range].label}.` : ''} Phiên cuối chung là ${F.date(r.end)}. Thống kê giá đã qua, không phải dự báo. Tương quan giữa hai tài sản xem ở <a href="#kich-ban">Kịch bản</a>.</p>`;
}

/** Thẻ "So với tài sản khác": chọn tài sản thứ hai và kỳ 3 tháng, 1 năm, 5 năm. Lợi suất trái phiếu không quy về 100 được. */
function compareBlock(a, width) {
  const head = h`<header><h2 id="t-cmp">So với tài sản khác</h2><span class="note">Giá quy về 100 ở đầu kỳ</span></header>`;
  if (!comparable(a)) return '';
  if (!S.history) return h`<section class="card" id="compare" aria-labelledby="t-cmp">${head}${S.historyError ? h`<p class="err">Không tải được lịch sử giá: ${S.historyError}</p>` : loadingBox('Đang tải lịch sử giá…')}</section>`;
  const ids = peerIds(a.id);
  if (!ids.length) return '';
  const peer = ids.includes(S.ui.cmpPeer) ? S.ui.cmpPeer : defaultPeer(a.id, a.group, ids);
  const range = CMP_RANGES[S.ui.cmpRange] ? S.ui.cmpRange : '1y';
  const opts = GROUP_ORDER.concat(['other']).map((g) => {
    const xs = ids.map(byId).filter((x) => (GROUP_ORDER.includes(x.group) ? x.group === g : g === 'other'));
    return xs.length ? h`<optgroup label="${g === 'other' ? 'Chỉ báo' : groupName(g)}">${xs.map((x) => h`<option value="${x.id}" ${x.id === peer ? raw('selected') : ''}>${x.name}</option>`)}</optgroup>` : '';
  });
  return h`<section class="card" id="compare" aria-labelledby="t-cmp">${head}
    <div class="row between">
      <label for="cmp-sel">So ${a.name} với<select id="cmp-sel" data-action="cmp-peer">${opts}</select></label>
      <div class="seg" role="group" aria-label="Kỳ so sánh">${Object.entries(CMP_RANGES).map(([k, R]) => h`<button type="button" data-action="cmp-range" data-range="${k}" aria-pressed="${k === range}">${R.label}</button>`)}</div>
    </div>
    <div id="cmp-body">${compareBody(a, peer, range, width)}</div>
  </section>`;
}

/** Chuỗi xác suất tăng theo ngày của tài sản (từ sổ dự báo); null khi bundle cũ chưa có. */
function probSeries(id) {
  const ph = S.core.probHist;
  if (!ph?.d?.length || !ph.p?.[id]) return null;
  const v = (hz) => (ph.p[id][hz] || []).map((x) => (x === null || x === undefined ? null : x / 1000));
  const p1 = v('1m');
  const p3 = v('3m');
  const n = ph.d.filter((_, i) => F.ok(p1[i]) || F.ok(p3[i])).length;
  return { d: ph.d, p1, p3, n };
}

/** Thẻ "Xác suất tăng theo ngày": biểu đồ khi có từ 5 ngày, ít hơn thì bảng. */
function probBlock(a, width) {
  const ps = probSeries(a.id);
  if (!ps || !ps.n) return '';
  const base = liveOf(a.id, '1m')?.base;
  const first = ps.d.findIndex((_, i) => F.ok(ps.p1[i]) || F.ok(ps.p3[i]));
  const last = ps.d.length - 1;
  const delta = (arr) => (F.ok(arr[first]) && F.ok(arr[last]) ? h` (${F.pp(arr[last] - arr[first])})` : '');
  const head = h`<header><h2 id="t-ph">Xác suất tăng theo ngày</h2><span class="note">${ps.n} ngày trong sổ dự báo, ${F.date(ps.d[first])} – ${F.date(ps.d[last])}</span></header>`;
  const sum = h`<p class="small">1 tháng: ${F.pct(ps.p1[first], 1)} → <b>${F.pct(ps.p1[last], 1)}</b>${delta(ps.p1)}. 3 tháng: ${F.pct(ps.p3[first], 1)} → <b>${F.pct(ps.p3[last], 1)}</b>${delta(ps.p3)}.</p>`;
  if (ps.n < 5) {
    return h`<section class="card" id="prob-hist" aria-labelledby="t-ph">${head}${sum}<div class="table-wrap"><table>
      <thead><tr><th>Ngày</th><th class="num">Sau 1 tháng</th><th class="num">Sau 3 tháng</th></tr></thead>
      <tbody>${ps.d.map((d, i) => h`<tr><td>${F.date(d)}</td><td class="num">${F.pct(ps.p1[i], 1)}</td><td class="num">${F.pct(ps.p3[i], 1)}</td></tr>`).reverse()}</tbody></table></div>
      <p class="note">Từ 5 ngày trở lên sẽ hiện biểu đồ.</p></section>`;
  }
  const x = ps.d.map(F.dayNum);
  const series = [{ x, y: ps.p1 }, { x, y: ps.p3, cls: 'p3' }];
  if (F.ok(base)) series.push({ x: [x[0], x[last]], y: [base, base], cls: 'base' });
  const title = `${a.name}: xác suất tăng sau 1 tháng và 3 tháng theo từng ngày dự báo, kèm vạch 50% và tần suất lịch sử`;
  const chart = lineChart({ w: width, h: width < 500 ? 200 : 240, title, series, refY: 0.5, yInclude: [0.5], yfmt: (v) => F.pct(v) });
  return h`<section class="card" id="prob-hist" aria-labelledby="t-ph">${head}
    <div class="chart">${raw(chart)}</div>
    <ul class="legend"><li><i></i>Sau 1 tháng</li><li><i class="p3"></i>Sau 3 tháng</li>${F.ok(base) ? h`<li><i class="base"></i>Tần suất lịch sử 1 tháng (M1) ${F.pct(base, 1)}</li>` : ''}<li><i class="half"></i>50%</li></ul>
    ${sum}<p class="note">Mỗi điểm là xác suất của mô hình đang dẫn đúng như trang đã hiện ngày hôm đó (đã ghi sổ, không vẽ lại). Đặt cạnh biểu đồ giá ở trên để xem xác suất đổi theo giá hay theo số liệu vĩ mô.</p></section>`;
}

export function render(ctx) {
  const c = S.core;
  const want = ctx.arg && byId(ctx.arg)?.forecast ? ctx.arg : S.ui.asset || 'btc';
  S.ui.asset = want;
  const a = byId(want);
  if (!a) return h`<p>Không tìm thấy tài sản.</p>`;
  const i1 = liveOf(a.id, '1m');
  const i3 = liveOf(a.id, '3m');
  const it = i1 || i3;
  const range = S.ui.assetRange || '1y';
  return h`<section class="card" aria-labelledby="t-asset">
      <div class="row between">${selector(a.id)}
        <div class="seg" role="group" aria-label="Khoảng thời gian">
          <button type="button" data-action="range" data-range="1y" aria-pressed="${range !== 'all'}">400 phiên</button>
          <button type="button" data-action="range" data-range="all" aria-pressed="${range === 'all'}">Toàn bộ</button></div></div>
      <header><h2 id="t-asset">${a.name}</h2><span class="note">${groupName(a.group)} · ${a.unit}</span></header>
      <p><span class="pbar-val">${F.price(it?.px, a)}</span> <span class="muted">đóng cửa ${F.date(it?.pd)}</span></p>
      <div class="chart" id="price-chart">${chartHtml(a, range, ctx.width - 34)}</div>
      <p class="note">Đường liền: lịch sử. Vùng đậm: 80% khả năng sau 30 ngày; vùng nhạt: sau 91 ngày; nét đứt: trung vị.</p>
    </section>
    ${peakBlock(a)}
    ${compareBlock(a, ctx.width - 34)}
    ${probBlock(a, ctx.width - 34)}
    <div class="grid-2">
      ${['1m', '3m'].map((hz) => {
        const x = liveOf(a.id, hz);
        const b = c.badges[a.group]?.[hz];
        return h`<section class="card" aria-labelledby="t-h-${hz}"><header><h2 id="t-h-${hz}">Sau ${F.HZ[hz]}</h2>${F.badgeChip(b?.key)}</header>
          ${pbar(x?.pc, x?.base, `Xác suất tăng sau ${F.HZ[hz]}`)}
          ${forecastText(a, x)}${tailBlock(a, x)}
          ${modelTable(a, hz)}</section>`;
      })}
    </div>
    <div class="grid-2">
      <section class="card" aria-labelledby="t-why"><header><h2 id="t-why">Vì sao</h2></header>${contribBlock(i1)}
        ${c.ai?.assets?.find((x) => x.id === a.id) ? (() => {
          const x = c.ai.assets.find((y) => y.id === a.id);
          return h`<div class="callout"><span class="tag">${AI_LABEL}</span> <b>${F.VIEW[x.view]}</b>, ${F.CONF[x.confidence].toLowerCase()}: ${x.why} <a href="#ai">Chi tiết</a></div>`;
        })() : ''}
      </section>
      <section class="card" aria-labelledby="t-track"><header><h2 id="t-track">Thành tích kiểm định 1 tháng</h2></header><div id="track">${trackRecord(a)}</div></section>
    </div>
    ${provenance(a)}`;
}

export function mount(root, ctx) {
  if (!S.history) loadHistory();
  const cmpRedraw = () => {
    const a = byId(S.ui.asset);
    const body = $('#cmp-body', root);
    const peer = $('#cmp-sel', root)?.value;
    if (a && body && peer) body.innerHTML = String(compareBody(a, peer, S.ui.cmpRange || '1y', ctx.width - 34));
  };
  delegate(root, 'change', {
    pick: (el) => { location.hash = `tai-san-${el.value}`; },
    'cmp-peer': (el) => { S.ui.cmpPeer = el.value; cmpRedraw(); },
  });
  delegate(root, 'click', {
    range: (el) => {
      S.ui.assetRange = el.dataset.range;
      for (const b of root.querySelectorAll('[data-action="range"]')) b.setAttribute('aria-pressed', String(b === el));
      const a = byId(S.ui.asset);
      $('#price-chart', root).innerHTML = String(chartHtml(a, S.ui.assetRange, ctx.width - 34));
    },
    'cmp-range': (el) => {
      S.ui.cmpRange = el.dataset.range;
      for (const b of root.querySelectorAll('[data-action="cmp-range"]')) b.setAttribute('aria-pressed', String(b === el));
      cmpRedraw();
    },
  });
}
