import de from './locales/de.json';
import en from './locales/en.json';

export type Locale = 'de' | 'en';
type Dictionary = Record<string, string>;

const dictionaries: Record<Locale, Dictionary> = { de, en };

/** Deutsch ist die Referenzsprache. Fehlt ein Text in einer anderen Sprache, wird Deutsch angezeigt. */
export const FALLBACK_LOCALE: Locale = 'de';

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

export function createTranslator(locale: Locale) {
  return (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
}

export type Translate = ReturnType<typeof createTranslator>;
