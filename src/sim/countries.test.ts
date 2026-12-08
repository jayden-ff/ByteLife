import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { startLife } from '../life';
import { getCountry, WORLD } from '../world';
import { playLife } from './simulate';

/*
 * Alle Länder spielbar: je Land ein ganzes Leben mit dem aktiven Bot.
 * Mit CSIM=<Leben je Land> druckt der Test zusätzlich einen Vergleich in Euro:
 * CSIM=40 npx vitest run src/sim/countries.test.ts --silent=false
 */

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};

function playCountry(countryId: string, n: number, firstSeed = 1) {
  const eur = getCountry(countryId).eurRate;
  const lives = Array.from({ length: n }, (_, i) => playLife(firstSeed + i, catalog, lifeContent, 'aktiv', startLife(lifeContent, { seed: firstSeed + i, countryId })).stats);
  return {
    country: countryId,
    age: quantile(lives.map((l) => l.age), 0.5),
    netWorthEur: Math.round(quantile(lives.map((l) => l.netWorth / eur), 0.5)),
    p90Eur: Math.round(quantile(lives.map((l) => l.netWorth / eur), 0.9)),
    topSalaryEur: Math.round(quantile(lives.map((l) => l.topSalary / eur), 0.5)),
    uni: Math.round((lives.filter((l) => l.education === 'hochschule' || l.education === 'doktor').length / n) * 100),
    unemployed: quantile(lives.map((l) => l.unemployedYears), 0.5),
    broke: Math.round((lives.filter((l) => l.netWorth < 0).length / n) * 100),
  };
}

describe('Länder', () => {
  it('in jedem Land läuft ein ganzes Leben durch', () => {
    for (const c of WORLD.countries) {
      const r = playCountry(c.id, 1, 7);
      expect(r.age, c.id).toBeGreaterThan(0);
    }
  }, 300_000);

  it.runIf(process.env.CSIM)('Vergleich je Land', () => {
    const n = Number(process.env.CSIM);
    for (const c of WORLD.countries) console.log(JSON.stringify(playCountry(c.id, n)));
  }, 3_600_000);
});
