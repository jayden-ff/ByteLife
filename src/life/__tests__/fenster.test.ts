import { describe, expect, it } from 'vitest';
import { lifeContent as content } from '../../content';
import { answerBusinessPrompt, answerMarketPrompt, businessPrompt, buyerPrompt, currentBusiness, forcePrompt, foundBusiness, invest, life, marketPrompt, startLife, visibleIndex, WINDOWS } from '..';
import type { GameState } from '../../core';

/** Namen der festen Antworten in Fenstern, die sie per data.ids oder data.names benennen. */
const NAMES: Record<string, string[]> = {
  sport_vertrag: ['angebot0', 'angebot1', 'angebot2', 'ende'],
  recht_frist: ['klagen', 'vergleich', 'anzeigen', 'ablegen'],
  musterung: ['dienen', 'nein', 'ignorieren', 'zivil', 'freikauf', 'zurueck'],
  dienstzeitende: ['verlaengern', 'gehen', 'beruf'],
  ermittlung: ['abstreiten', 'kanzlei', 'gestehen'],
  ernennung: ['ja', 'nein', 'm0', 'm1', 'm2'],
  koalition: ['c0', 'c1', 'minderheit', 'opposition'],
};
const MARKET = ['crash', 'hype', 'tipp', 'startup_freund', 'berater', 'kaufangebot_haus', 'mieter', 'sanierung', 'steuerpruefung', 'klage'];

function rich(): GameState {
  let s = startLife(content, { seed: 3, countryId: 'DE' });
  s.character.age = 35;
  s.character.money = 200_000;
  s = invest(s, content, 'etf', 20_000).state;
  s = foundBusiness(s, content, 'onlineshop').state;
  s.character.money = 100_000;
  life(s).assets!.homes.push({ uid: 'h1', id: 'haus', name: 'Haus', value: 300_000, debt: 0, payment: 0, rentSaved: 0, rentIncome: 9_000, upkeep: 1_000, boughtAge: 30 });
  return s;
}

describe('Antwort-Pools für feste Fenster', () => {
  it('Angaben passen zusammen', () => {
    for (const w of WINDOWS) {
      expect(new Set(w.options.map((o) => o.label)).size, w.id).toBe(w.options.length);
      expect(w.options.length, w.id).toBeLessThanOrEqual(24);
      for (const o of w.options) {
        expect(o.reply, `${w.id}: ${o.label}`).toBeTruthy();
        // Wer schiefgehen kann, braucht einen eigenen Ausgang dafür.
        expect(!!(o.chance ?? o.check), `${w.id}: ${o.label}`).toBe(!!(o.fail && o.replyFail));
        for (const x of [o.ok, o.fail]) {
          if (x?.pay !== undefined) expect(w.base, `${w.id}: ${o.label}`).toBeTruthy();
          if (typeof x?.as === 'string') expect(NAMES[w.id], `${w.id}: ${o.label}`).toContain(x.as);
          else if (x?.as !== undefined) expect(x.as, `${w.id}: ${o.label}`).toBeLessThan(4);
        }
      }
    }
  });

  it('zeigt vier Antworten: die Standardantwort, feste Entscheidungen und Neues', () => {
    for (const kind of MARKET) {
      const p = marketPrompt(forcePrompt(rich(), content, kind, true))!;
      expect(p.options.length, kind).toBe(4);
      expect(visibleIndex(p, marketPrompt(forcePrompt(rich(), content, kind))!.defaultIndex), kind).toBe(p.defaultIndex);
      const w = WINDOWS.find((x) => x.id === kind)!;
      const shown = String(p.data.idx).split(',').map(Number);
      expect(shown.filter((i) => i >= 6).length, kind).toBeGreaterThanOrEqual(w.frei ?? 0);
      const branches = shown.map((i) => (i < 6 ? i : w.options[i - 6].ok.as));
      if ((w.frei ?? 0) < 2) for (let i = 0; i < Number(p.data.base); i++) expect(branches, `${kind} ${i}`).toContain(i);
    }
  });

  it('jede Zusatzantwort lässt sich auflösen', () => {
    for (const kind of MARKET) {
      const base = forcePrompt(rich(), content, kind);
      const w = WINDOWS.find((x) => x.id === kind)!;
      w.options.forEach((o, j) => {
        const s = structuredClone(base);
        const p = marketPrompt(s)!;
        p.data = { ...p.data, base: p.options.length, idx: `${6 + j}` };
        p.options = [{ label: o.label }];
        const r = answerMarketPrompt(s, content, 0);
        expect(marketPrompt(r.state), o.label).toBeNull();
        expect(Number.isFinite(r.state.character.money), o.label).toBe(true);
        expect(r.text, o.label).toMatch(/^\p{Extended_Pictographic}[^{}]+$/u);
      });
    }
  });

  it('Kaufangebot für die Firma: Verkaufen und Ablehnen bleiben möglich, alles lässt sich auflösen', () => {
    const base = rich();
    const b = currentBusiness(base)!;
    b.prompt = buyerPrompt(base, b, 500_000, 'Ein Konzern');
    const w = WINDOWS.find((x) => x.id === 'kaufangebot')!;
    const branches = String(b.prompt.data.idx).split(',').map(Number).map((i) => (i < 6 ? i : w.options[i - 6].ok.as));
    expect(b.prompt.options.length).toBe(4);
    expect(branches).toEqual(expect.arrayContaining([0, 1]));
    w.options.forEach((o, j) => {
      const s = structuredClone(base);
      const p = businessPrompt(s)!;
      p.data = { ...p.data, idx: `${6 + j}` };
      p.options = [{ label: o.label }];
      const r = answerBusinessPrompt(s, content, 0);
      expect(r.text, o.label).toMatch(/^\p{Extended_Pictographic}[^{}]+$/u);
      expect(Number.isFinite(r.state.character.money), o.label).toBe(true);
      expect(r.text.includes('ist verkauft'), o.label).toBe(!currentBusiness(r.state));
    });
  });
});
