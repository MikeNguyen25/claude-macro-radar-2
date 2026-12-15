// So sánh version dạng a.b.c (khớp tools/changelog.mjs) và ghi nhớ bản người xem đã xem.

export function cmpVersion(a, b) {
  const pa = String(a).split(/[.-]/).map(Number);
  const pb = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

const SEMVER = /^\d+\.\d+\.\d+$/;
export const maxVersion = (...vs) => vs.flat().filter((v) => typeof v === 'string' && SEMVER.test(v)).sort(cmpVersion).pop() || null;

const KEY = 'mr2-seen-version';
export function seenVersion() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export function markSeen(v) {
  try { if (v) localStorage.setItem(KEY, v); } catch { /* khung xem không cho lưu thì thôi */ }
}
