import { describe, expect, it } from 'vitest';
import { conditionContext, drawEvent, isEligible, Rng } from '../core';
import { epoche, jahr, lifeAgeUp, migrateState, startLife, weltlage } from '../life';
import { allEvents, catalog, lifeContent } from './index';

/* Kalender: echte Geschehnisse im echten Jahr, Technik erst in ihrer Zeit. */
const born = (jahrgang: number | undefined, age: number, countryId = 'DE') => {
  const s = startLife(lifeContent, { seed: 11, countryId, jahrgang });
  s.character.age = age;
  return s;
};
const kann = (id: string, s: ReturnType<typeof born>) => isEligible(catalog.byId.get(id)!, s.character, [], conditionContext(catalog, s));

describe('Kalender', () => {
  it('echte Geschehnisse kommen nur in ihrem Jahr', () => {
    expect(kann('zeit_mond', born(1960, 9))).toBe(true);
    expect(kann('zeit_mond', born(1960, 10))).toBe(false);
    expect(kann('zeit_elfter', born(1990, 11))).toBe(true);
    expect(kann('zeit_elfter', born(undefined, 11))).toBe(false);
    expect(kann('zeit_wahl', born(2000, 32))).toBe(true);
    expect(kann('zeit_wahl', born(2000, 33))).toBe(false);
  });

  it('vor 1983 kommt kein Ereignis mit Handy, Internet oder Streaming', () => {
    const s = born(1955, 20);
    for (let i = 0; i < 200; i++) {
      const e = drawEvent(catalog, s.character, [], new Rng(i), s)!;
      expect(epoche(`${e.title} ${e.text}`) ?? 0, e.id).toBeLessThanOrEqual(1975);
    }
  });

  it('2020 beginnt die Pandemie', () => {
    let s = born(1990, 29);
    s.character.flags = s.character.flags.filter((f) => f !== 'inSchool');
    s = lifeAgeUp(s, catalog, lifeContent).state;
    expect(jahr(s)).toBe(2020);
    expect(weltlage(s)?.id).toBe('pandemie');
  });

  it('alte Spielstände bekommen einen Jahrgang, der heute auf 2026 führt', () => {
    expect(jahr(migrateState(born(undefined, 40)))).toBe(2026);
  });

  it('Promis kommen nie in 18+ Inhalten oder mit Straftaten vor', () => {
    for (const e of allEvents as { id: string }[]) if (e.id.startsWith('promi_')) expect(JSON.stringify(e)).not.toMatch(/"adult"|samtly|"arrest"|"heat"|"evidence"|legalCase/);
  });
});
