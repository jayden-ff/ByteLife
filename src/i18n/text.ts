/** Sieht nach Text für Menschen aus (nicht nach Id, Code oder Zahl). */
export function looksLikeText(s: string): boolean {
  const t = s.trim();
  if (!/[A-Za-zÄÖÜäöüß]{2}/.test(t)) return false;
  if (/^[a-zäöüß0-9_.:\/-]+$/.test(t)) return false;
  if (/^[a-z][A-Za-z0-9]*$/.test(t)) return false;
  if (/^[A-Z0-9_-]+$/.test(t) && t.length <= 6) return false;
  return true;
}
