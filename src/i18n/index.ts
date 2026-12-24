import de from './locales/de.json';
import en from './locales/en.json';
import { ID_FIELDS, isIdValue, looksLikeText } from './text';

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

/** Hängt Text an, ohne Punkt hinter Punkt: „Hofmann & Co.“ am Satzende bekommt keinen zweiten. */
export const joinText = (left: string, right: string): string =>
  left + (left.endsWith('.') && right.startsWith('.') && !right.startsWith('..') ? right.slice(1) : right);

/** Dasselbe für fertige Texte, in die schon Namen eingesetzt sind. */
export const oneDot = (text: string): string => text.replace(/([^.])\.\.(?!\.)/g, '$1.');

/**
 * Übersetzt einen deutschen Text (Tagged Template oder String). Werte werden als {0}, {1} … in den Schlüssel
 * eingesetzt, die Übersetzung darf sie umstellen. Ohne Übersetzung bleibt der deutsche Text.
 */
export function tr(strings: TemplateStringsArray | string, ...values: unknown[]): string {
  if (typeof strings === 'string') return current === 'de' ? strings : (EN_TEXTS.get(strings) ?? strings);
  if (current === 'de' || strings.length === 1) {
    if (strings.length === 1) return current === 'de' ? strings[0] : (EN_TEXTS.get(strings[0]) ?? strings[0]);
    let out = strings[0];
    for (let i = 1; i < strings.length; i++) out = joinText(out + String(values[i - 1]), strings[i]);
    return out;
  }
  let key = strings[0];
  for (let i = 1; i < strings.length; i++) key += `{${i - 1}}` + strings[i];
  const template = EN_TEXTS.get(key);
  if (template === undefined) {
    let out = strings[0];
    for (let i = 1; i < strings.length; i++) out = joinText(out + String(values[i - 1]), strings[i]);
    return out;
  }
  return template.replace(/\{(\d+)\}(\.(?!\.))?/g, (m, n: string, dot = '') => (Number(n) < values.length ? joinText(String(values[Number(n)]), dot) : m));
}

let sources: Map<string, string> | undefined;
/** Deutsche Quelle eines angezeigten Inhaltstextes. Für Regeln, die am Wortlaut hängen und in beiden Sprachen gleich greifen sollen. */
export function german(text: string): string {
  if (current === 'de') return text;
  sources ??= new Map([...EN_TEXTS].map(([de, en]) => [en, de]));
  return sources.get(text) ?? text;
}

/** Übersetzt alle Texte einer Inhaltsdatei in die aktuelle Sprache (Deutsch: unverändert). keepFields: Eigennamen. */
export function localize<T>(data: T, keepFields: string[] = []): T {
  if (current === 'de') return data;
  return localizeValue(data, true, new Set([...ID_FIELDS, ...keepFields])) as T;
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
