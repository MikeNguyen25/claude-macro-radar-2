// Kiểm thử jobs/update.py: chuỗi vĩ mô nối kỳ mới từ nguồn gốc (Treasury, NY Fed, BLS, Chicago Fed) khi FRED lỗi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const JOBS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'jobs');

// Chạy process_series trên thư mục tạm: FRED ném 403, nguồn phụ trả `ext` (null = nguồn phụ lỗi).
const CODE = `
import json, sys, tempfile, os
a = json.load(sys.stdin)
try:
    import update as u
except ImportError:
    print("null"); sys.exit(0)
def fred(_): raise RuntimeError("HTTP 403: Access Denied")
def ext(_):
    if a["ext"] is None: raise RuntimeError("HTTP 500")
    return [tuple(x) for x in a["ext"]], u.src("treasury", "US Treasury", "https://x")
u.FETCHERS["fred"] = fred
u.FETCHERS["treasury"] = ext
out = tempfile.mkdtemp()
os.makedirs(os.path.join(out, "series"))
old = {"id": "us_2y", "source": u.src("fred", "FRED DGS2", "https://y"), "d": a["d"], "v": a["v"],
       "segments": [{"code": "fred", "name": "FRED DGS2", "url": "https://y", "from": a["d"][0], "to": a["d"][-1]}]}
json.dump(old, open(os.path.join(out, "series", "us_2y.json"), "w"))
spec = next(s for s in u.SERIES if s["id"] == "us_2y")
rev = []
qa = u.process_series(spec, out, rev)
doc = json.load(open(os.path.join(out, "series", "us_2y.json")))
print(json.dumps({"qa": qa, "d": doc["d"][-3:], "v": doc["v"][-3:], "segments": doc["segments"], "rev": rev}))
`;

function run(d, v, ext) {
  const r = spawnSync('python3', ['-c', CODE], { cwd: JOBS, input: JSON.stringify({ d, v, ext }), encoding: 'utf8' });
  if (r.error) return null;
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const days = Array.from({ length: 8 }, (_, i) => `2026-12-${String(i + 10).padStart(2, '0')}`);
const vals = days.map((_, i) => 3.5 + i / 100);

test('FRED 403: lợi suất 2 năm nối phiên mới từ Treasury khi khớp các ngày chung', (t) => {
  const r = run(days, vals, [...days.map((d, i) => [d, vals[i]]), ['2026-12-18', 3.61]]);
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.deepEqual(r.d.at(-1), '2026-12-18');
  assert.equal(r.v.at(-1), 3.61);
  assert.equal(r.qa.status, 'nối nguồn phụ');
  assert.equal(r.qa.extend.added, 1);
  assert.deepEqual(r.qa.backup, { source: 'US Treasury', from: '2026-12-17' });
  assert.equal(r.segments.at(-1).code, 'treasury');
  assert.deepEqual(r.rev, []);
});

test('nguồn phụ lệch thì giữ số cũ, không có backup', (t) => {
  const r = run(days, vals, [...days.map((d, i) => [d, vals[i] + 0.2]), ['2026-12-18', 3.81]]);
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.equal(r.d.at(-1), '2026-12-17');
  assert.equal(r.qa.status, 'giữ số cũ');
  assert.equal(r.qa.extend.status, 'lệch');
  assert.equal(r.qa.backup, undefined);
});

test('nguồn phụ lỗi không làm hỏng chuỗi', (t) => {
  const r = run(days, vals, null);
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.equal(r.d.at(-1), '2026-12-17');
  assert.equal(r.qa.extend.status, 'lỗi nguồn phụ');
});

// FRED trả 403 thì thử ALFRED (cùng số bản mới nhất) trước khi bỏ cuộc.
const FRED_CODE = `
import json, sys
try:
    import update as u
except ImportError:
    print("null"); sys.exit(0)
mode = sys.stdin.read().strip()
calls = []
class R: pass
def fake_get(url, params=None, headers=None, cap=90):
    calls.append(url.split("/")[2])
    if mode == "all403" or "alfred" not in url:
        raise RuntimeError("HTTP 403: Access Denied")
    r = R(); r.text = "observation_date,UNRATE\\n2026-10-01,4.1\\n2026-11-01,4.2\\n"; return r
u.get = fake_get
u.time.sleep = lambda s: None
try:
    pairs, s = u.f_fred("UNRATE")
    print(json.dumps({"pairs": pairs, "code": s["code"], "calls": calls}))
except Exception as e:
    print(json.dumps({"error": str(e), "calls": calls}))
`;

function fred(mode) {
  const r = spawnSync('python3', ['-c', FRED_CODE], { cwd: JOBS, input: mode, encoding: 'utf8' });
  if (r.error) return null;
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('FRED 403 thì lấy cùng chuỗi qua ALFRED', (t) => {
  const r = fred('alfred');
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.deepEqual(r.pairs, [['2026-10-01', 4.1], ['2026-11-01', 4.2]]);
  assert.equal(r.code, 'fred');
  assert.deepEqual(r.calls, ['fred.stlouisfed.org', 'alfred.stlouisfed.org']);
});

test('mọi máy chủ FRED đều 403 thì báo lỗi đầu tiên, thử đúng 3 lần', (t) => {
  const r = fred('all403');
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.match(r.error, /403/);
  assert.equal(r.calls.length, 3);
});

// Đầu năm Treasury chưa có tệp năm mới (404): nguồn phụ vẫn dùng số năm trước; năm cũ 404 vẫn báo lỗi.
const TSY_CODE = `
import json, sys, datetime as dt
try:
    import update as u
except ImportError:
    print("null"); sys.exit(0)
mode = sys.stdin.read().strip()
u.TODAY = dt.date(2027, 1, 2)
class R:
    def __init__(self, text): self.text = text
def fake_get(url, params=None, **k):
    y = params["field_tdr_date_value"]
    if y == 2027 or (mode == "old404" and y == 2026):
        raise RuntimeError("HTTP 404: 404 Page not found")
    real = "real" in params["type"]
    hdr = "Date,5 YR" if real else "Date,3 Mo,2 Yr,5 Yr,10 Yr"
    row = "12/31/2026,1.50" if real else "12/31/2026,3.60,3.48,3.70,4.17"
    return R(hdr + "\\n" + row + "\\n")
u.get = fake_get
out = {}
for name, fn in (("t10", lambda: u.f_treasury_10y()), ("t2", lambda: u.f_treasury(("2 Yr", None))),
                 ("be5", lambda: u.f_treasury(("5 Yr", "real:5 YR")))):
    try:
        out[name] = fn()[0]
    except Exception as e:
        out[name] = "lỗi: " + str(e)
print(json.dumps(out))
`;

function tsy(mode) {
  const r = spawnSync('python3', ['-c', TSY_CODE], { cwd: JOBS, input: mode, encoding: 'utf8' });
  if (r.error) return null;
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('2/1: tệp Treasury năm mới chưa có (404) thì vẫn nối được phiên 31/12 của năm trước', (t) => {
  const r = tsy('new404');
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.deepEqual(r.t10, [['2026-12-31', 4.17]]);
  assert.deepEqual(r.t2, [['2026-12-31', 3.48]]);
  assert.deepEqual(r.be5, [['2026-12-31', 2.2]]);
});

test('tệp Treasury năm trước 404 thì vẫn báo lỗi nguồn phụ', (t) => {
  const r = tsy('old404');
  if (!r) return t.skip('không có python3 hoặc requests');
  assert.match(r.t10, /^lỗi: HTTP 404/);
  assert.match(r.t2, /^lỗi: HTTP 404/);
});
