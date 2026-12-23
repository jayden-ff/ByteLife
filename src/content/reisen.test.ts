import { describe, expect, it } from 'vitest';
import { choose } from '../core';
import { goalHint, goalViews, life, MAX_GOALS, startLife, startWeltlage, takeTrip, toggleGoal, tripBlocker, tripOptions } from '../life';
import { Rng } from '../core';
import { catalog, lifeContent } from './index';
import reisen from './de/reisen.json';

const adult = (countryId = 'DE') => {
  const s = startLife(lifeContent, { seed: 5, countryId });
  s.character.age = 30;
  s.character.money = 100_000;
  return s;
};

describe('Reisen und Lebensziele', () => {
  it('jedes Land hat ein Erlebnis, das eine Reise direkt öffnet', () => {
    for (const [country, ids] of Object.entries(reisen.events)) {
      for (const id of ids) expect(catalog.byId.get(id)?.choices?.length, id).toBeGreaterThanOrEqual(2);
      const s = takeTrip(adult(country === 'DE' ? 'AT' : 'DE'), catalog, country);
      expect(life(s).reisen).toEqual([country]);
      expect(ids).toContain(s.pendingEvent!.eventId);
      expect(choose(s, catalog, s.pendingEvent!.choiceIndexes[0]).state.pendingEvent).toBeNull();
      expect(tripBlocker(s)).toBeTruthy();
    }
  });

  it('in der Pandemie bleibt man zu Hause, das eigene Land ist kein Reiseziel', () => {
    const s = adult('JP');
    expect(tripOptions(s).some((t) => t.countryId === 'JP')).toBe(false);
    startWeltlage(s, new Rng(1), 'pandemie', 30);
    expect(tripBlocker(s)).toBeTruthy();
  });

  it('höchstens drei Ziele, der Hinweis passt in eine Zeile', () => {
    let s = adult();
    s.character.age = 18;
    expect(goalHint(s, lifeContent)?.choose).toBe(true);
    const all = goalViews(s, lifeContent);
    for (const g of all) {
      expect(g.step.text.length, g.step.text).toBeLessThanOrEqual(31);
      s = toggleGoal(s, g.id);
    }
    expect(life(s).ziele!.active).toHaveLength(MAX_GOALS);
    expect(goalHint(s, lifeContent)?.choose).toBe(false);
  });
});
