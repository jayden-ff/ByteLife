import { describe, expect, it } from 'vitest';
import { applyEffects, conditionContext, isEligible, Rng, type GameEvent, type Outcome } from '../core';
import { formatLifeText, startLife } from '../life';
import { WORLD, world } from '../world';
import { allEvents, catalog, lifeContent } from './index';
import worldRaw from './de/events-world.json';

/* Alltag in den 22 Ländern außer Deutschland (events-world.json). Deutschland: chains.test.ts. */
const events = worldRaw.events as unknown as GameEvent[];
const countries = WORLD.countries.map((c) => c.id).filter((id) => id !== 'DE');
const outcomesOf = (e: GameEvent): Outcome[] => [...(e.outcomes ?? []), ...(e.choices ?? []).flatMap((c) => c.outcomes)];

describe('Länder-Ereignisse', () => {
  it('jedes Land außer Deutschland hat vier eigene Ereignisse, auch für Kinder oder Jugendliche oder die ganze Familie', () => {
    for (const id of countries) {
      const own = events.filter((e) => (e.conditions?.country as string[]).includes(id));
      expect(own.length, id).toBe(4);
      expect(own.every((e) => e.id.startsWith(`${id.toLowerCase()}_`)), id).toBe(true);
      expect(own.some((e) => (e.conditions?.minAge ?? 0) <= 16), id).toBe(true);
    }
    expect(events.length).toBe(countries.length * 4);
  });

  it('jedes Ereignis hat mindestens drei Antworten und kommt nicht jedes Jahr', () => {
    for (const e of events) {
      expect(e.choices?.length, e.id).toBeGreaterThanOrEqual(3);
      expect(e.once || (e.cooldown ?? 0) >= 5, e.id).toBe(true);
      expect(e.conditions?.country, e.id).toHaveLength(1);
    }
  });

  it('kommt nur im passenden Land', () => {
    const s = startLife(lifeContent, { seed: 2, countryId: 'JP' });
    s.character.age = 30;
    const muell = catalog.byId.get('jp_muell')!;
    expect(isEligible(muell, s.character, [], conditionContext(catalog, s))).toBe(true);
    world(s).countryId = 'KR';
    expect(isEligible(muell, s.character, [], conditionContext(catalog, s))).toBe(false);
  });

  it('kein Ereignis nennt oder zahlt feste Euro-Beträge', () => {
    for (const e of allEvents as GameEvent[]) {
      expect(JSON.stringify(e), e.id).not.toMatch(/\d Euro\b/);
      for (const o of outcomesOf(e)) expect(o.effects?.money, e.id).toBeUndefined();
    }
  });

  it('das Erbe der Großtante kommt in Japan in Yen an', () => {
    const s = startLife(lifeContent, { seed: 4, countryId: 'JP' });
    const before = s.character.money;
    const o = outcomesOf(catalog.byId.get('erwachsen_erbe')!)[0];
    applyEffects(s, o.effects, new Rng(1), catalog.effectHandlers);
    expect(s.character.money - before).toBeGreaterThan(100_000);
    expect(formatLifeText(s, o.text!)).not.toContain('€');
  });
});
