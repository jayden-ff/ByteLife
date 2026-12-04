import { describe, expect, it } from 'vitest';
import { lifeContent as content } from '../../content';
import {
  answerMarketPrompt,
  assets,
  businessAction,
  businessOffers,
  currentBusiness,
  forcePrompt,
  foundBusiness,
  invest,
  life,
  marketPrompt,
  netWorth,
  PROMPT_KINDS,
  saleQuote,
  setSavingsPlan,
  startLife,
  withdraw,
  lifeAgeUp,
  historyOf,
  world,
} from '..';
import { catalog } from '../../content';
import type { GameState } from '../../core';

function adult(money = 100_000): GameState {
  const s = startLife(content, { seed: 11 });
  s.character.age = 30;
  s.character.money = money;
  s.character.stats.smarts = 70;
  return s;
}

describe('Anlegen', () => {
  it('Kauf kostet Gebühr, Verkauf mit Gewinn kostet Steuer über dem Freibetrag', () => {
    let s = invest(adult(), content, 'nordwind', 10_000).state;
    const h = assets(s).investments[0];
    expect(h.value).toBe(9_900);
    expect(h.invested).toBe(10_000);
    h.value = 20_000;
    const q = saleQuote(s, h);
    expect(q.gain).toBe(10_000);
    expect(q.tax).toBe(Math.round((10_000 - world.localPrice(s, 1_000)) * 0.25));
    const before = s.character.money;
    s = withdraw(s, content, 'nordwind').state;
    expect(s.character.money - before).toBe(q.payout);
    expect(assets(s).investments).toHaveLength(0);
  });

  it('Sparplan zahlt jedes Jahr ein', () => {
    let s = setSavingsPlan(adult(), content, 'etf', 3_000).state;
    for (let i = 0; i < 3; i++) {
      s = lifeAgeUp(s, catalog, content).state;
      s.pendingEvent = null;
      life(s).market!.prompt = null;
    }
    expect(assets(s).investments.find((h) => h.id === 'etf')?.invested).toBe(9_000);
  });

  it('jede Geld-Entscheidung lässt sich mit jeder Antwort auflösen', () => {
    for (const kind of PROMPT_KINDS) {
      let base = adult();
      base = invest(base, content, 'etf', 20_000).state;
      base = foundBusiness(base, content, 'onlineshop').state;
      const b = currentBusiness(base)!;
      b.traction = 70;
      base.character.money = 100_000;
      life(base).assets!.homes.push({ uid: 'h1', id: 'haus', name: 'Haus', value: 300_000, debt: 0, payment: 0, rentSaved: 0, rentIncome: 9_000, upkeep: 1_000, boughtAge: 30 });
      const s = forcePrompt(base, content, kind);
      const p = marketPrompt(s)!;
      expect(p.options.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < p.options.length; i++) {
        const r = answerMarketPrompt(s, content, i);
        expect(marketPrompt(r.state)).toBeNull();
        expect(Number.isFinite(r.state.character.money)).toBe(true);
        expect(Number.isFinite(netWorth(r.state))).toBe(true);
      }
    }
  });
});

describe('Firma', () => {
  it('gründen, Gewinne buchen, verkaufen', () => {
    let s = adult();
    const offer = businessOffers(s, content).find((o) => o.def.id === 'onlineshop')!;
    expect(offer.eligible).toBe(true);
    expect(offer.survival).toBeGreaterThan(5);
    expect(offer.survival).toBeLessThan(100);
    s = foundBusiness(s, content, 'onlineshop').state;
    expect(currentBusiness(s)).not.toBeNull();
    s = businessAction(s, content, 'einsatz').state;
    for (let i = 0; i < 4 && currentBusiness(s); i++) {
      s = lifeAgeUp(s, catalog, content).state;
      s.pendingEvent = null;
      life(s).market!.prompt = null;
    }
    expect(historyOf(s).length).toBeGreaterThan(0);
    if (currentBusiness(s)) {
      expect(currentBusiness(s)!.profits.length).toBe(4);
      s = businessAction(s, content, 'schliessen').state;
      expect(currentBusiness(s)).toBeNull();
    }
  });

  it('Startup braucht Köpfchen', () => {
    const s = adult();
    s.character.stats.smarts = 30;
    expect(businessOffers(s, content).find((o) => o.def.id === 'startup')!.eligible).toBe(false);
  });
});
