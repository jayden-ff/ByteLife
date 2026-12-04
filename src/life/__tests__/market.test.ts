import { describe, expect, it } from 'vitest';
import { Rng } from '../../core';
import { lifeContent } from '../../content';
import { assetOdds, MARKET_MEAN, MARKET_SD, STATIONARY, yearMarket, market, PHASES } from '../market';
import { startLife } from '../life';
import { choiceOdds } from '../odds';

describe('Marktmodell', () => {
  it('liefert langfristig realistische Aktienrenditen', () => {
    expect(MARKET_MEAN).toBeGreaterThan(0.035);
    expect(MARKET_MEAN).toBeLessThan(0.065);
    expect(MARKET_SD).toBeGreaterThan(0.12);
    expect(MARKET_SD).toBeLessThan(0.22);
    // Crash in etwa jedem 10. bis 25. Jahr
    expect(STATIONARY.crash).toBeGreaterThan(0.04);
    expect(STATIONARY.crash).toBeLessThan(0.1);
  });

  it('simulierter Index wächst im Mittel und hat Einbrüche', () => {
    const s = startLife(lifeContent, { seed: 3 });
    const rng = new Rng(42);
    let crashes = 0;
    const years = 2000;
    for (let i = 0; i < years; i++) {
      yearMarket(s, lifeContent.assets.investments, rng, 18 + (i % 80));
      if (market(s).phase === 'crash' && market(s).phaseYears === 0) crashes++;
    }
    const growth = Math.pow(market(s).index / 100, 1 / years) - 1;
    expect(growth).toBeGreaterThan(0.02);
    expect(growth).toBeLessThan(0.07);
    expect(crashes / years).toBeGreaterThan(0.03);
    expect(crashes / years).toBeLessThan(0.12);
  });

  it('Chancen sind plausibel geordnet', () => {
    const inv = (id: string) => lifeContent.assets.investments.find((i) => i.id === id)!;
    const etf = assetOdds(inv('etf'));
    const coin = assetOdds(inv('memecoin'));
    expect(etf.gain10).toBeGreaterThan(etf.gain1);
    expect(etf.gain10).toBeGreaterThan(70);
    expect(coin.gain10).toBeLessThan(40);
    expect(assetOdds(inv('tagesgeld')).risk).toBe(1);
    expect(coin.risk).toBe(5);
    // In einer Erholung stehen die Chancen fürs nächste Jahr besser als im Abschwung
    expect(assetOdds(inv('etf'), 'erholung').gain1).toBeGreaterThan(assetOdds(inv('etf'), 'abschwung').gain1);
    expect(Object.keys(PHASES)).toHaveLength(5);
  });

  it('choiceOdds zählt gute Ausgänge nach Gewicht', () => {
    const o = choiceOdds([
      { chance: 3, effects: { stats: { happiness: 5 } } },
      { chance: 1, effects: { stats: { health: -10 } } },
    ]);
    expect(o).toEqual({ good: 75, uncertain: true });
    expect(choiceOdds([{ effects: { money: 500 } }]).uncertain).toBe(false);
  });
});
