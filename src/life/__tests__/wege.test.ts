import { describe, expect, it } from 'vitest';
import { availableChoiceIndexes, choose, conditionContext, type GameEvent, type GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import { closeScene, autoScene, currentScene, ideaBlocker, life, PATH_ENDS, startIdea, startLife, traitsOf } from '..';
import { citiesOf } from '../../world';

const START = { countryId: 'DE', cityId: citiesOf('DE')[0].id };
function at(age: number, seed = 5): GameState {
  const s = startLife(content, { seed, ...START });
  s.character.age = age;
  s.character.money = 80_000;
  return s;
}
const outcomes = (e: GameEvent) => (e.choices ?? []).flatMap((c) => c.outcomes ?? []);
const isAdultOnly = (c?: Record<string, unknown>) => c?.adult === true;

describe('Lebenswege, Wesen und Schnapsideen', () => {
  it('Wesenszüge sind je Leben fest und zwischen Leben verschieden', () => {
    const ids = (seed: number) => traitsOf(at(20, seed)).map((t) => t.id).join();
    expect(ids(7)).toBe(ids(7));
    expect(new Set(Array.from({ length: 40 }, (_, i) => ids(i + 1))).size).toBeGreaterThan(20);
  });

  it('jedes Ende steht im Album, jede Folge gibt es', () => {
    const known = new Set(PATH_ENDS.map((e) => e.id));
    const reached = new Set<string>();
    for (const e of catalog.list) {
      for (const o of outcomes(e)) {
        const fx = (o.effects ?? {}) as { setFlags?: string[]; followUp?: { event: string } };
        for (const f of fx.setFlags ?? []) if (f.startsWith('weg_')) reached.add(f);
        if (fx.followUp) expect(catalog.byId.has(fx.followUp.event), `${e.id}: ${fx.followUp.event}`).toBe(true);
      }
    }
    expect([...reached].filter((f) => !known.has(f))).toEqual([]);
    expect([...known].filter((f) => !reached.has(f))).toEqual([]);
  });

  it('neue Bekannte aus 18+ Antworten sind volljährig', () => {
    for (const e of catalog.list) {
      for (const c of e.choices ?? []) {
        if (!isAdultOnly(e.conditions as never) && !isAdultOnly(c.conditions as never)) continue;
        for (const o of c.outcomes ?? []) {
          const p = (o.effects as { addPerson?: { role: string; ageRange?: [number, number] } } | undefined)?.addPerson;
          if (p && p.role !== 'kind') expect((e.conditions?.minAge ?? 18) + (p.ageRange?.[0] ?? -3), e.id).toBeGreaterThanOrEqual(18);
        }
      }
    }
  });

  it('18+ Antworten und Ideen erreichen keine Minderjährigen', () => {
    for (const age of [8, 13, 17]) {
      for (let seed = 1; seed <= 25; seed++) {
        const s = at(age, seed);
        for (const e of catalog.list) {
          if (!e.choices?.some((c) => isAdultOnly(c.conditions as never))) continue;
          for (const i of availableChoiceIndexes(e, s.character, conditionContext(catalog, s))) expect(isAdultOnly(e.choices[i].conditions as never), e.id).toBe(false);
        }
        const r = startIdea(s, catalog);
        const e = r.state.pendingEvent && catalog.byId.get(r.state.pendingEvent.eventId);
        if (e) expect(isAdultOnly(e.conditions as never), e.id).toBe(false);
      }
    }
  });

  it('drei Schnapsideen im Jahr lassen sich durchspielen, dann ist Schluss', () => {
    let played = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = at(18 + seed, seed);
      life(s).decision = null;
      for (let n = 0; n < 3; n++) {
        const r = startIdea(s, catalog);
        expect(r.success, r.text).toBe(true);
        const idx = r.state.pendingEvent!.choiceIndexes!;
        s = choose(r.state, catalog, idx[(seed + n) % idx.length]).state;
        if (currentScene(s)) s = closeScene(autoScene(s, content, 'random', () => 0), content);
        if (s.character.alive === false || s.character.flags.includes('inHaft')) break;
        played++;
      }
      if (!s.character.flags.includes('inHaft') && s.character.alive !== false) expect(ideaBlocker(s)).toBeTruthy();
    }
    expect(played).toBeGreaterThan(60);
  });
});
