import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extract, placeholders } from './extract';
import { EN_TEXTS } from './en';

/*
 * Jeder deutsche Text (im Code mit tr`…` markiert oder in den Inhalts-JSONs) braucht eine englische Übersetzung,
 * und die Platzhalter ({name}, {0}, {€5} …) müssen in beiden Sprachen dieselben sein.
 * Fehlt etwas: `npm run i18n` ausführen und die leeren Einträge in src/i18n/en/ bzw. src/content/en/ füllen.
 */
const PRONOUNS = new Set(['sie', 'Sie', 'ihr', 'ihre']);
const vars = (s: string) => placeholders(s).filter((p) => !PRONOUNS.has(p));

describe('Übersetzungsabdeckung', () => {
  const { files } = extract(path.resolve(__dirname, '../..'));
  const keys = [...new Set([...files.values()].flatMap((k) => [...k]))];

  it('hat für jeden Text eine englische Übersetzung', () => {
    const missing = keys.filter((k) => !EN_TEXTS.get(k));
    expect(missing.slice(0, 20)).toEqual([]);
  });

  it('behält die Platzhalter bei', () => {
    const broken = keys.filter((k) => {
      const en = EN_TEXTS.get(k);
      return en && vars(en).join() !== vars(k).join();
    });
    expect(broken.slice(0, 20)).toEqual([]);
  });

  it('behält Leerzeichen am Rand bei („A und B“)', () => {
    const edge = (s: string) => `${/^\s/.test(s)}/${/\s$/.test(s)}`;
    const broken = keys.filter((k) => {
      const en = EN_TEXTS.get(k);
      return en && edge(en) !== edge(k);
    });
    expect(broken.slice(0, 20)).toEqual([]);
  });
});
