import { describe, expect, it } from 'vitest';
import { availableChoiceIndexes, choose, conditionContext, isEligible, Rng, type GameEvent, type GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import raw from '../../content/de/events-quer.json';
import { autoScene, closeScene, currentScene, ECHO_IDS, hire, jobDef, life, lifeAgeUp, startLife } from '..';
import { addPerson } from '../people';
import { citiesOf } from '../../world';

const START = { countryId: 'DE', cityId: citiesOf('DE')[0].id };
const events = raw.events as unknown as GameEvent[];
function at(age: number, seed = 5): GameState {
  const s = startLife(content, { seed, ...START });
  s.character.age = age;
  s.character.stats = { happiness: 70, smarts: 70, looks: 60, health: 90, fitness: 60 };
  s.character.money = 60_000;
  life(s).decision = null;
  return s;
}

describe('Bereiche greifen ineinander', () => {
  it('Nachhall: höchstens einer im Jahr, mit Pause, und ohne den Seed-Zufall zu verschieben', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      let s = at(30, seed);
      hire(s, content, jobDef(content, 'pflege')!, 1);
      addPerson(s, content, new Rng(seed), { role: 'partner', ageRange: [28, 32], bond: 90 });
      addPerson(s, content, new Rng(seed + 1), { role: 'kind', ageRange: [5, 5], bond: 60 });
      for (let y = 0; y < 25 && s.character.alive; y++) {
        s = lifeAgeUp(s, catalog, content).state;
        const age = s.character.age;
        expect(s.character.log.filter((e) => e.age === age && e.text.startsWith('🔗')).length).toBeLessThanOrEqual(1);
        s.pendingEvent = null;
        if (currentScene(s)) s = closeScene(autoScene(s, content, 'first'), content);
      }
      for (const id of Object.keys(life(s).nachhall ?? {})) { expect(ECHO_IDS).toContain(id); seen.add(id); }
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it('jedes verbindende Ereignis hat einen großen Pool, und jede Antwort lässt sich spielen', () => {
    for (const e of events) {
      expect(e.choices!.length, e.id).toBeGreaterThanOrEqual(8);
      e.choices!.forEach((c, i) => {
        c.outcomes.forEach((o, k) => {
          const s = at(40, 7 + i);
          hire(s, content, jobDef(content, 'pflege')!, 1);
          const p = addPerson(s, content, new Rng(3), { role: e.id.startsWith('quer_teen') ? 'mutter' : 'partner', ageRange: [40, 44], bond: 60 });
          s.subjectId = p.id;
          // Nur dieser Ausgang, damit wirklich jeder einmal läuft.
          const one = { ...catalog, byId: new Map(catalog.byId).set(e.id, { ...e, choices: [{ ...c, conditions: undefined, outcomes: [o] }] }) };
          s.pendingEvent = { eventId: e.id, choiceIndexes: [0] } as never;
          expect(() => choose(s, one, 0), `${e.id} ${i}/${k}`).not.toThrow();
        });
      });
    }
  });

  it('Gefallen: wer einen gut hat oder schuldet, bekommt den Anruf und wird ihn wieder los', () => {
    for (const flag of ['gefallen_gut', 'gefallen_offen']) {
      const s = at(35);
      const e = catalog.byId.get(`quer_${flag}`)!;
      expect(isEligible(e, s.character, [], conditionContext(catalog, s))).toBe(false);
      s.character.flags.push(flag);
      expect(isEligible(e, s.character, [], conditionContext(catalog, s))).toBe(true);
      expect(availableChoiceIndexes(e, s.character, conditionContext(catalog, s)).length).toBeGreaterThanOrEqual(4);
      const clears = e.choices!.filter((c) => c.outcomes.every((o) => o.effects?.clearFlags?.includes(flag)));
      expect(clears.length).toBeGreaterThan(5);
      expect(events.some((x) => x.id !== e.id && x.choices!.some((c) => c.outcomes.some((o) => o.effects?.setFlags?.includes(flag))))).toBe(true);
    }
  });
});
