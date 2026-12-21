import de from './locales/de.json';
import en from './locales/en.json';
import { looksLikeText } from './text';

/*
 * Mehrsprachigkeit. Deutsch ist die Referenzsprache, Englisch die zweite Sprache.
 *
 * Zwei Wege, beide mit Fallback auf Deutsch:
 * - Schlüssel: t('action.ageUp') liest aus locales/<sprache>.json (ältere UI-Texte).
 * - Deutscher Text als Schlüssel: tr`Du bist ${age} Jahre alt.` sucht "Du bist {0} Jahre alt." in den englischen
 *   Wörterbüchern (src/i18n/en/*.json für Code-Texte, src/content/en/*.json für Spielinhalte) und setzt die Werte ein.
 *   Inhalte aus JSON laufen beim Laden durch localize(), das alle Textfelder übersetzt. Ids bleiben unverändert.
 *
 * Die Sprache wird beim Start aus localStorage gelesen und gilt für die ganze Sitzung. Ein Wechsel speichert die
 * Wahl und lädt die Seite neu, damit Inhalte, Kataloge und Konstanten in der neuen Sprache aufgebaut werden.
 * Spielstände speichern nur Ids und bereits geschriebene Texte; sie bleiben in beiden Sprachen gültig.
 */

export type Locale = 'de' | 'en';
type Dictionary = Record<string, string>;

export const LOCALES: { id: Locale; label: string; emoji: string }[] = [
  { id: 'de', label: 'Deutsch', emoji: '🇩🇪' },
  { id: 'en', label: 'English', emoji: '🇬🇧' },
];

const dictionaries: Record<Locale, Dictionary> = { de, en };

/** Deutsch ist die Referenzsprache. Fehlt ein Text in einer anderen Sprache, wird Deutsch angezeigt. */
export const FALLBACK_LOCALE: Locale = 'de';
export const LOCALE_KEY = 'bytelife.locale';

function storedLocale(): Locale {
  try {
    const v = globalThis.localStorage?.getItem(LOCALE_KEY);
    return v === 'en' || v === 'de' ? v : FALLBACK_LOCALE;
  } catch {
    return FALLBACK_LOCALE;
  }
}

let current: Locale = storedLocale();

export function getLocale(): Locale {
  return current;
}

/** Setzt die Sprache für diese Sitzung (Tests, Start). Für einen Wechsel im Spiel: changeLocale. */
export function setLocale(locale: Locale): void {
  current = locale;
}

/** Speichert die Sprache und lädt neu, damit alle Inhalte in der neuen Sprache aufgebaut werden. */
export function changeLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_KEY, locale);
  } catch {
    // ohne Speicher gilt die Wahl nur bis zum Neuladen
  }
  current = locale;
  if (typeof location !== 'undefined') location.reload();
}

/** Zahlenformat der aktuellen Sprache (Intl). */
export function numberLocale(): string {
  return current === 'en' ? 'en-GB' : 'de-DE';
}

export function hasKey(key: string, locale: Locale = FALLBACK_LOCALE): boolean {
  return key in dictionaries[locale];
}

export function translate(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const template = dictionaries[locale][key] ?? dictionaries[FALLBACK_LOCALE][key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function createTranslator(locale: Locale = current) {
  return (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
}

export type Translate = ReturnType<typeof createTranslator>;

// ---------------------------------------------------------------------------
// Deutscher Text als Schlüssel

/** Englische Übersetzung eines deutschen Textes oder undefined. */
// Englische Wörterbücher werden nur bei englischer Sprache nachgeladen (eigener Chunk),
// damit die deutsche Version sie nicht mit herunterladen muss.
const EN_TEXTS = new Map<string, string>();
let englishLoaded: Promise<void> | null = null;

export function loadEnglish(): Promise<void> {
  englishLoaded ??= import('./en').then((m) => {
    for (const [k, v] of m.EN_TEXTS) EN_TEXTS.set(k, v);
  });
  return englishLoaded;
}

export function english(german: string): string | undefined {
  return EN_TEXTS.get(german);
}

/**
 * Übersetzt einen deutschen Text (Tagged Template oder String). Werte werden als {0}, {1} … in den Schlüssel
 * eingesetzt, die Übersetzung darf sie umstellen. Ohne Übersetzung bleibt der deutsche Text.
 */
export function tr(strings: TemplateStringsArray | string, ...values: unknown[]): string {
  if (typeof strings === 'string') return current === 'de' ? strings : (EN_TEXTS.get(strings) ?? strings);
  if (current === 'de' || strings.length === 1) {
    if (strings.length === 1) return current === 'de' ? strings[0] : (EN_TEXTS.get(strings[0]) ?? strings[0]);
    let out = strings[0];
    for (let i = 1; i < strings.length; i++) out += String(values[i - 1]) + strings[i];
    return out;
  }
  let key = strings[0];
  for (let i = 1; i < strings.length; i++) key += `{${i - 1}}` + strings[i];
  const template = EN_TEXTS.get(key);
  if (template === undefined) {
    let out = strings[0];
    for (let i = 1; i < strings.length; i++) out += String(values[i - 1]) + strings[i];
    return out;
  }
  return template.replace(/\{(\d+)\}/g, (m, n: string) => (Number(n) < values.length ? String(values[Number(n)]) : m));
}

/** Gespeicherten oder fertigen Text nachträglich übersetzen, falls er genau so im Wörterbuch steht. */
export function trText(text: string): string {
  return current === 'de' ? text : (EN_TEXTS.get(text) ?? text);
}

/**
 * Felder in Inhaltsdaten, die Ids oder Codes enthalten und nie übersetzt werden. Alle anderen Texte werden ersetzt,
 * wenn sie genau so im englischen Wörterbuch stehen (Namen von Personen und Städten stehen dort nicht).
 */
const ID_FIELDS = new Set([
  'id', 'ids', 'kind', 'event', 'country', 'countries', 'region', 'regions', 'origin', 'markets', 'freeMovement',
  'flags', 'setFlags', 'clearFlags', 'flagsAll', 'flagsAny', 'flagsNone', 'requiresFlag', 'job', 'jobs', 'role', 'roles',
  'stat', 'field', 'fields', 'qualificationsAny', 'male', 'female', 'last', 'lastNames', 'names', 'cities', 'currency',
  'note', '_doc', 'locale', 'who', 'symbol', 'familyWealth',
]);

/** Übersetzt alle Texte einer Inhaltsdatei in die aktuelle Sprache (Deutsch: unverändert). keepFields: Eigennamen. */
export function localize<T>(data: T, keepFields: string[] = []): T {
  if (current === 'de') return data;
  return localizeValue(data, true, new Set([...ID_FIELDS, ...keepFields])) as T;
}

/** Ids sind Strings oder Listen von Strings; Objekte unter gleichem Feldnamen (z. B. "jobs": [{…}]) enthalten Texte. */
function isIdValue(x: unknown): boolean {
  return typeof x === 'string' || (Array.isArray(x) && x.every((y) => typeof y === 'string')) || (!!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((y) => typeof y === 'string'));
}

function localizeValue(v: unknown, textField: boolean, skip: Set<string>): unknown {
  // Nur Texte für Menschen übersetzen, nie etwas, das wie eine Id aussieht (z. B. "mittel" in familyWealth).
  if (typeof v === 'string') return textField && looksLikeText(v) ? (EN_TEXTS.get(v) ?? v) : v;
  if (Array.isArray(v)) return v.map((x) => localizeValue(x, textField, skip));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = localizeValue(x, textField && !(skip.has(k) && isIdValue(x)), skip);
    return out;
  }
  return v;
}

/** Dezimaltrennzeichen der aktuellen Sprache. */
export function decimalSep(): string {
  return current === 'en' ? '.' : ',';
}
