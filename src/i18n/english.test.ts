import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * Englisch als zweite Sprache: Das Spiel muss in beiden Sprachen gleich ablaufen (gleicher Seed, gleiches Leben),
 * und im englischen Spiel dürfen kaum deutsche Texte übrig bleiben.
 */

async function loadIn(locale: 'de' | 'en') {
  vi.resetModules();
  vi.stubGlobal('localStorage', { getItem: () => locale, setItem: () => {}, removeItem: () => {} });
  const i18n = await import('./index');
  if (locale === 'en') await i18n.loadEnglish();
  const content = await import('../content');
  const sim = await import('../sim/simulate');
  return { ...content, ...sim, i18n };
}

// Häufige deutsche Wörter, die in englischen Texten nicht vorkommen.
const GERMAN = /\b(und|der|die|das|ist|nicht|mit|dein|deine|du|Du|ein|eine|wird|für|auf|sich|noch|schon|jetzt)\b/;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Englisch', () => {
  it('liest die Sprache aus dem Speicher', async () => {
    const { i18n } = await loadIn('en');
    expect(i18n.getLocale()).toBe('en');
    expect(i18n.tr`Du bist in Rente.`).toBe("You're retired.");
  });

  it('spielt mit gleichem Seed dasselbe Leben wie auf Deutsch', async () => {
    const de = await loadIn('de');
    const runsDe = [11, 12, 13].map((seed) => de.playLife(seed, de.catalog, de.lifeContent).state.character);
    const en = await loadIn('en');
    const runsEn = [11, 12, 13].map((seed) => en.playLife(seed, en.catalog, en.lifeContent).state.character);
    for (let i = 0; i < runsDe.length; i++) {
      expect(runsEn[i].age).toBe(runsDe[i].age);
      expect(runsEn[i].money).toBe(runsDe[i].money);
      expect(runsEn[i].stats).toEqual(runsDe[i].stats);
      expect(runsEn[i].log.length).toBe(runsDe[i].log.length);
    }
  }, 120_000);

  it('schreibt den Lebenslauf auf Englisch', async () => {
    const en = await loadIn('en');
    // Arbeitgeber sind Eigennamen (z. B. „Kanzlei für Steuern Weber“) und bleiben deutsch. Sie gehen vor den Personennamen
    // heraus, sonst bliebe von „Kanzlei für Steuern Weber“ der Rest stehen, sobald jemand Weber heißt.
    const employers = en.lifeContent.employers.map((e) => e.name).sort((a, b) => b.length - a.length);
    const texts: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = en.playLife(seed, en.catalog, en.lifeContent);
      // Personennamen (z. B. „Lina Schröder“, „Mr. Schröder“) sind Eigennamen und bleiben, wie sie sind.
      const names = [...((state.extra.life as { people?: { list: { firstName: string; lastName: string }[] } }).people?.list ?? []).flatMap((p) => [p.firstName, p.lastName]), state.character.lastName];
      for (const e of state.character.log) texts.push([...employers, ...names].reduce((x, n) => x.split(n).join(''), e.text).replace(/\b(Mr|Ms)\. \p{Lu}[\p{L}-]+/gu, ''));
    }
    const german = texts.filter((t) => GERMAN.test(t));
    // Einzelne Treffer sind erlaubt (Eigennamen wie „Die Linke“ oder Ortsnamen), aber kein deutscher Lebenslauf.
    expect(german.slice(0, 20)).toEqual([]);
  }, 120_000);
});
