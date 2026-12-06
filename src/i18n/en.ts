/*
 * Englische Wörterbücher: deutscher Text → englischer Text.
 * src/i18n/en/*.json für Texte aus dem Code (tr`…`), src/content/en/*.json für Spielinhalte (gleiche Dateinamen wie de/).
 */
const files = {
  ...import.meta.glob<Record<string, string>>('./en/*.json', { eager: true, import: 'default' }),
  ...import.meta.glob<Record<string, string>>('../content/en/*.json', { eager: true, import: 'default' }),
};

export const EN_FILES: Record<string, Record<string, string>> = files;

export const EN_TEXTS: Map<string, string> = new Map(
  Object.values(files).flatMap((dict) => Object.entries(dict).filter(([, v]) => typeof v === 'string' && v !== '')),
);
