import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import { historyOf, life, people, START_AGES, startLifeAt } from '..';

const fxOf = (e: GameEvent) => (e.choices ?? []).flatMap((c) => c.outcomes.map((o) => (o.effects ?? {}) as { setFlags?: string[]; clearFlags?: string[]; followUp?: { event: string; inYears: number | [number, number]; keepSubject?: boolean } }));
const EARLY = /^(klein|jung)_/;
const LATER = /^(spaet|erpr)_/;

describe('Späterer Start', () => {
  it('jedes Startalter ergibt ein spielbares Leben mit Vorgeschichte', () => {
    for (const age of START_AGES) {
      for (let seed = 1; seed <= 15; seed++) {
        const s = startLifeAt(content, catalog, { seed, countryId: ['DE', 'US', 'JP'][seed % 3] }, age);
        expect(s.character.age).toBe(age);
        expect(s.character.alive).toBe(true);
        expect(s.character.flags).not.toContain('inHaft');
        expect(s.character.money).toBeGreaterThanOrEqual(0);
        if (age >= 6) {
          expect(s.character.log.length).toBeGreaterThan(age);
          expect(historyOf(s).length).toBeGreaterThanOrEqual(age - 1);
          expect(people(s).list.length).toBeGreaterThan(0);
          expect(life(s).actionsThisYear).toEqual([]);
        }
      }
    }
  });

  it('gleicher Seed, gleiche Kindheit', () => {
    const start = () => JSON.stringify(startLifeAt(content, catalog, { seed: 11, countryId: 'DE' }, 14));
    expect(start()).toBe(start());
  });
});

describe('Kindheit, die zurückkommt', () => {
  const early = catalog.list.filter((e) => EARLY.test(e.id));

  it('jede Folge ist beim Eintreffen erlaubt, jedes spätere Ereignis erreichbar', () => {
    const planned = new Set<string>();
    for (const e of catalog.list) {
      for (const { followUp: f } of fxOf(e)) {
        if (!f || !LATER.test(f.event)) continue;
        planned.add(f.event);
        const next = catalog.byId.get(f.event)!;
        expect(next, `${e.id}: ${f.event}`).toBeTruthy();
        const soonest = (e.conditions?.minAge ?? 0) + (Array.isArray(f.inYears) ? f.inYears[0] : f.inYears);
        expect(soonest, `${e.id}: ${f.event}`).toBeGreaterThanOrEqual(next.conditions?.minAge ?? 0);
        // Ohne mitgeführte Person muss das Folgeereignis selbst eine finden, wenn sein Text sie nennt.
        if (JSON.stringify(next).includes('{name}')) expect(!!f.keepSubject || next.subject !== undefined, f.event).toBe(true);
      }
    }
    for (const e of catalog.list) if (LATER.test(e.id) && e.weight === 0) expect(planned.has(e.id), e.id).toBe(true);
  });

  it('was später kommt, trifft nur Erwachsene, jede Frage hat drei freie Antworten', () => {
    for (const e of catalog.list) {
      if (LATER.test(e.id)) expect(e.conditions?.minAge ?? 0, e.id).toBeGreaterThanOrEqual(18);
      if (LATER.test(e.id) || EARLY.test(e.id)) expect((e.choices ?? []).filter((c) => !c.conditions).length, e.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('jede Aufnahme führt zu ihrer Erpressung, und jedes Ende räumt alle Aufnahmen weg', () => {
    const tapes = new Set(early.flatMap(fxOf).flatMap((fx) => fx.setFlags ?? []).filter((f) => f.startsWith('aufnahme_')));
    expect(tapes.size).toBeGreaterThanOrEqual(4);
    for (const t of tapes) expect(catalog.byId.get(t.replace('aufnahme_', 'erpr_'))?.conditions?.flagsAll, t).toContain(t);
    for (const id of ['erpr_nachschlag', 'erpr_uebergabe', 'erpr_leak', 'erpr_taeter']) {
      for (const fx of fxOf(catalog.byId.get(id)!)) if (!fx.followUp) expect([...tapes].every((t) => fx.clearFlags?.includes(t)), id).toBe(true);
    }
  });
});
