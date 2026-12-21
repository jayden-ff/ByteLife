/** Sieht nach Text für Menschen aus (nicht nach Id, Code oder Zahl). */
export function looksLikeText(s: string): boolean {
  const t = s.trim();
  if (!/[A-Za-zÄÖÜäöüß]{2}/.test(t)) return false;
  if (/^[a-zäöüß0-9_.:\/-]+$/.test(t)) return false;
  if (/^[a-z][A-Za-z0-9]*$/.test(t)) return false;
  if (/^[A-Z0-9_-]+$/.test(t) && t.length <= 6) return false;
  return true;
}

/** Felder in Inhaltsdaten mit Ids, Codes, Eigennamen oder Notizen. Sie werden nie übersetzt. */
export const ID_FIELDS = new Set([
  'id', 'ids', 'kind', 'event', 'country', 'countries', 'region', 'regions', 'origin', 'markets', 'freeMovement',
  'flags', 'setFlags', 'clearFlags', 'flagsAll', 'flagsAny', 'flagsNone', 'requiresFlag', 'job', 'jobs', 'role', 'roles',
  'stat', 'field', 'fields', 'qualificationsAny', 'male', 'female', 'last', 'lastNames', 'names', 'cities', 'currency',
  'note', '_doc', 'locale', 'who', 'symbol', 'familyWealth',
]);

/** Ids sind Strings, String-Listen oder flache String-Objekte. Objekte unter gleichem Feldnamen (z. B. "jobs": [{…}]) enthalten Texte. */
export function isIdValue(x: unknown): boolean {
  const strings = (l: unknown[]) => l.every((y) => typeof y === 'string');
  return typeof x === 'string' || (Array.isArray(x) ? strings(x) : !!x && typeof x === 'object' && strings(Object.values(x)));
}
