import { describe, expect, it } from 'vitest';
import { conditionContext, isEligible, Rng, type GameEvent } from '../core';
import { applicationChance, startLife, startWeltlage, weltlage, WELTLAGEN } from '../life';
import { householdCostLines, travelBlock } from '../life/hooks';
import { playLife } from '../sim/simulate';
import { WORLD } from '../world';
import { catalog, lifeContent } from './index';
import raw from './de/events-weltlage.json';

/* Weltlage: acht große Ereignisse, die für ein bis drei Jahre Preise, Jobs und Ereignisse verändern. */
const events = raw.events as unknown as GameEvent[];
type Cond = { weltlage: string | { id: string; first: boolean }; country?: string[] };
const cond = (e: GameEvent) => e.conditions as unknown as Cond;
const starts = events.filter((e) => (cond(e).weltlage as { first?: boolean }).first === true);

function adult(countryId = 'DE', age = 30) {
  const s = startLife(lifeContent, { seed: 7, countryId });
  s.character.age = age;
  return s;
}

describe('Weltlage', () => {
  it('jede Lage hat in jedem Land, in dem sie vorkommt, genau ein Startereignis und danach weitere', () => {
    for (const w of WELTLAGEN) {
      const own = starts.filter((e) => (cond(e).weltlage as { id: string }).id === w.id);
      for (const c of WORLD.countries.filter((x) => !w.notIn?.includes(x.id))) {
        expect(own.filter((e) => !cond(e).country || cond(e).country!.includes(c.id)).length, `${w.id} ${c.id}`).toBe(1);
      }
      expect(events.filter((e) => cond(e).weltlage === w.id || (!starts.includes(e) && (cond(e).weltlage as { id?: string }).id === w.id)).length, w.id).toBeGreaterThanOrEqual(2);
    }
  });

  it('Startereignisse lassen Kindern und Erwachsenen mindestens zwei Antworten', () => {
    for (const e of starts) {
      const s = adult(cond(e).country?.[0] ?? 'DE');
      startWeltlage(s, new Rng(1), (cond(e).weltlage as { id: string }).id, 30);
      for (const age of [8, 30]) {
        s.character.age = age;
        const ctx = conditionContext(catalog, s);
        const open = e.choices!.filter((c) => isEligible({ ...e, conditions: c.conditions, choices: undefined, outcomes: c.outcomes } as GameEvent, s.character, [], ctx));
        expect(open.length, `${e.id} mit ${age}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('kommt etwa alle zehn Jahre, nie zwei zugleich und mit Pause dazwischen', () => {
    let count = 0;
    let years = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let end = -99;
      let since = -1;
      playLife(seed, catalog, lifeContent, 'aktiv', undefined, (s) => {
        years++;
        const w = weltlage(s);
        if (w && w.since !== since) {
          expect(w.since - end).toBeGreaterThan(3);
          since = w.since;
          end = w.until;
          count++;
        }
        if (w) expect(s.character.age).toBeLessThanOrEqual(w.until);
        return s;
      });
    }
    expect(years / count).toBeGreaterThan(7);
    expect(years / count).toBeLessThan(14);
  });

  it('verändert Preise, Bewerbungen und Reisen nur, solange sie läuft', () => {
    const calm = adult();
    const waiter = lifeContent.jobs.find((j) => j.sector === 'gastro')!;
    const crisis = adult();
    startWeltlage(crisis, new Rng(1), 'pandemie', 30);
    expect(travelBlock(calm)).toBeUndefined();
    expect(travelBlock(crisis)).toContain('Pandemie');
    expect(applicationChance(crisis, lifeContent, waiter)).toBeLessThan(applicationChance(calm, lifeContent, waiter));
    const dear = adult();
    startWeltlage(dear, new Rng(1), 'teuerung', 30);
    expect(householdCostLines(dear, 30).weltlage).toBeGreaterThan(0);
    expect(householdCostLines(calm, 30).weltlage ?? 0).toBe(0);
  });
});
