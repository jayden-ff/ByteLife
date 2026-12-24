import { describe, expect, it } from 'vitest';
import { oneDot, tr } from '../../i18n';
import { lifeContent } from '../../content';
import { Rng, type GameState } from '../../core';
import { addPerson, businessOffers, businessTypes, datingAges, genderTitle, hasFlag, jahre, life, monate, newBusiness, people, personDies, startLife, survivalChance } from '..';
import { yearBusiness } from '../business-year';
import { setFlag } from '../util';

/* Fehler aus der großen Suche vom Dezember 2026 (Klick-Roboter und Zufallsleben), damit sie nicht zurückkommen. */

function adult(age = 30): GameState {
  const s = startLife(lifeContent, { seed: 7, countryId: 'DE', cityId: 'hannover', firstName: 'Greta' });
  s.character.age = age;
  life(s).stage = null;
  life(s).decision = null;
  return s;
}

describe('Menschen', () => {
  it('nach dem Tod der Ehe ist man verwitwet, nicht mehr verheiratet', () => {
    const s = adult();
    const p = addPerson(s, lifeContent, new Rng(1), { role: 'ehepartner', age: 31 });
    setFlag(s, 'verheiratet', true);
    setFlag(s, 'inBeziehung', true);
    personDies(s, p, 30, 'Test');
    expect(['verwitwet', 'verheiratet', 'inBeziehung'].map((f) => hasFlag(s, f))).toEqual([true, false, false]);
  });

  it('Erwachsene treffen nur Erwachsene, Jugendliche nur Jugendliche', () => {
    for (let age = 16; age <= 90; age++) {
      for (const spread of [4, 5]) {
        const [lo, hi] = datingAges(age, spread);
        expect(lo).toBeLessThanOrEqual(hi);
        if (age < 18) expect(hi).toBeLessThan(18);
        else expect(lo).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it('Berufe passen zum Alter: Kinder haben keinen, Junge fangen unten an', () => {
    const s = adult(18);
    const rng = new Rng(3);
    const entry = lifeContent.jobs.flatMap((j) => (['f', 'm'] as const).map((g) => genderTitle(j.levels[0].title, g)));
    expect(addPerson(s, lifeContent, rng, { role: 'freund', age: 17, work: true }).occupation).toBeUndefined();
    for (let i = 0; i < 40; i++) {
      const p = addPerson(s, lifeContent, rng, { role: 'freund', age: 19, work: true });
      expect(entry).toContain(p.occupation);
    }
    expect(people(s).list.length).toBeGreaterThan(40);
  });
});

describe('Firma', () => {
  it('ein Nachschuss aus dem Ersparten bleibt ein ganzer Betrag', () => {
    const s = adult();
    const def = businessTypes(lifeContent)[0];
    s.character.money = 500_000;
    const b = newBusiness(s, def, 0, 0, undefined, lifeContent);
    b.cash = -80_000.37;
    b.debt = 10_000_000;
    b.plan.backstop = true;
    life(s).business = b;
    yearBusiness(s, lifeContent, new Rng(5), 30);
    expect(Number.isInteger(s.character.money)).toBe(true);
    expect(s.character.money).toBeLessThan(500_000);
  });

  it('die Liste zeigt dieselbe Chance wie die Simulation', () => {
    const s = adult();
    s.character.money = 400_000;
    const o = businessOffers(s, lifeContent).find((x) => x.eligible)!;
    const first = o.options.find((x) => x.affordable && x.survival > 0) ?? o.options[0];
    expect(o.survival).toBe(survivalChance(s, o.def, 5, 120, first.own, first.loan, lifeContent));
  });
});

describe('Texte', () => {
  it('Einzahl und Mehrzahl', () => {
    expect([jahre(1), jahre(3), monate(1), monate(6)]).toEqual(['1 Jahr', '3 Jahre', '1 Monat', '6 Monate']);
  });

  it('kein doppelter Punkt nach Namen mit Punkt', () => {
    const [firma, stadt] = ['Hofmann & Co.', 'Berlin'];
    expect(tr`Klage gegen ${firma}.`).toBe('Klage gegen Hofmann & Co.');
    expect(tr`Umzug nach ${stadt}. Und ${firma} … Warte...`).toBe('Umzug nach Berlin. Und Hofmann & Co. … Warte...');
    expect(oneDot('Rede in Washington, D.C.. Warte...')).toBe('Rede in Washington, D.C. Warte...');
  });
});
