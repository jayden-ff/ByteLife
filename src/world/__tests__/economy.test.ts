import { describe, expect, it } from 'vitest';
import { createCharacter } from '../../life';
import { WORLD, carPrice, citiesOf, formatLocalMoney, localPrice, localWage, medianWage, minimumWageYearly, netIncome, place, yearlySavings } from '..';
import type { GameState } from '../../core';

function adultIn(cityId: string): GameState {
  const city = WORLD.cities.find((c) => c.id === cityId)!;
  const s = createCharacter({ seed: 1, countryId: city.country, cityId });
  s.character.age = 30;
  return s;
}

describe('Löhne und Preise', () => {
  it('rechnen Land und Stadt ein', () => {
    expect(localWage(adultIn('muenchen'), 50_000)).toBeGreaterThan(localWage(adultIn('leipzig'), 50_000));
    expect(localPrice(adultIn('muenchen'), 1000, 'rent')).toBeGreaterThan(localPrice(adultIn('leipzig'), 1000, 'rent') * 1.5);
    // Zürich: höhere Löhne und Preise in Franken
    const zh = adultIn('zuerich');
    expect(place(zh).country.currency).toBe('CHF');
    expect(localWage(zh, 50_000)).toBeGreaterThan(80_000);
    // Istanbul: Lira, Beträge um ein Vielfaches größer als in Euro
    expect(localWage(adultIn('istanbul'), 50_000)).toBeGreaterThan(300_000);
  });

  it('Netto sinkt anteilig mit steigendem Brutto (progressiv)', () => {
    for (const c of WORLD.countries) {
      const s = adultIn(citiesOf(c.id)[0].id);
      const m = medianWage(s);
      const shares = [0.5, 1, 2, 4].map((x) => netIncome(s, m * x) / (m * x));
      for (let i = 1; i < shares.length; i++) expect(shares[i], c.id).toBeLessThanOrEqual(shares[i - 1]);
      expect(shares[0], c.id).toBeGreaterThan(0.6);
      expect(shares[3], c.id).toBeGreaterThan(0.45);
    }
  });

  it('Medianverdiener sparen überall etwas, Mindestlohn in teuren Städten kaum', () => {
    for (const c of WORLD.countries) {
      for (const city of citiesOf(c.id)) {
        const s = adultIn(city.id);
        const median = localWage(s, 50_000);
        const savings = yearlySavings(s, median);
        expect(savings, city.id).toBeGreaterThan(0);
        expect(savings / median, city.id).toBeLessThan(0.4);
      }
    }
    const munich = adultIn('muenchen');
    expect(yearlySavings(munich, minimumWageYearly(munich)!)).toBeLessThan(yearlySavings(adultIn('zwiesel'), minimumWageYearly(munich)!));
  });

  it('Kinder haben keine Lebenshaltungskosten', () => {
    const s = createCharacter({ seed: 1, countryId: 'DE', cityId: 'berlin' });
    expect(yearlySavings(s, 0)).toBe(0);
  });

  it('Autos kosten in der Türkei deutlich mehr, in den USA weniger (in Euro)', () => {
    const eur = (s: GameState, id: string) => carPrice(s, id) / place(s).country.eurRate;
    const de = adultIn('berlin');
    expect(eur(adultIn('istanbul'), 'vw-golf')).toBeGreaterThan(eur(de, 'vw-golf') * 1.4);
    expect(eur(adultIn('houston'), 'tesla-model3')).toBeLessThan(eur(de, 'tesla-model3'));
    expect(carPrice(de, 'vw-golf', 5)).toBeLessThan(carPrice(de, 'vw-golf') * 0.5);
  });

  it('formatiert in Landeswährung', () => {
    expect(formatLocalMoney(adultIn('berlin'), 1234)).toMatch(/€/);
    expect(formatLocalMoney(adultIn('boston'), 1234)).toMatch(/\$/);
    expect(formatLocalMoney(adultIn('london'), 1234)).toMatch(/£/);
  });
});
