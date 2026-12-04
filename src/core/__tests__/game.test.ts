import { describe, expect, it } from 'vitest';
import { createCatalog } from '../events';
import { MAX_AGE, ageUp, choose, deathChance, newLife, pendingChoices } from '../game';
import { STAT_KEYS, type GameState } from '../types';
import { testEvents } from './fixtures';

const catalog = createCatalog(testEvents);

/** Spielt ein ganzes Leben, wählt bei Entscheidungen immer die erste erlaubte Option. */
function playLife(seed: number): GameState {
  let state = newLife({ seed });
  while (state.character.alive) {
    state = ageUp(state, catalog).state;
    const pending = pendingChoices(state, catalog);
    if (pending) state = choose(state, catalog, pending.choices[0].index).state;
  }
  return state;
}

describe('newLife', () => {
  it('setzt Startwerte reproduzierbar über den Seed', () => {
    expect(newLife({ seed: 5 })).toEqual(newLife({ seed: 5 }));
    expect(newLife({ seed: 5 }).character.stats).not.toEqual(newLife({ seed: 6 }).character.stats);
  });

  it('startet mit Alter 0, lebendig, Stats im gültigen Bereich', () => {
    const s = newLife({ seed: 3, firstName: 'Mia', lastName: 'Berg' });
    expect(s.character).toMatchObject({ age: 0, alive: true, money: 0, firstName: 'Mia', lastName: 'Berg' });
    for (const k of STAT_KEYS) {
      expect(s.character.stats[k]).toBeGreaterThanOrEqual(0);
      expect(s.character.stats[k]).toBeLessThanOrEqual(100);
    }
  });
});

describe('ageUp', () => {
  it('erhöht das Alter um eins und verändert den Eingabezustand nicht', () => {
    const before = newLife({ seed: 1 });
    const snapshot = structuredClone(before);
    const { state } = ageUp(before, catalog);
    expect(state.character.age).toBe(1);
    expect(before).toEqual(snapshot);
  });

  it('wendet informative Ereignisse sofort an', () => {
    let state = newLife({ seed: 1 });
    state.character.age = 2;
    state.character.stats.health = 100; // Tod ausschließen
    const { state: next, event, outcome } = ageUp(state, catalog);
    expect(event?.id).toBe('kita-freund');
    expect(outcome?.text).toBe('Ihr spielt den ganzen Tag.');
    expect(next.seenEvents).toContain('kita-freund');
    expect(next.character.log.at(-1)?.eventId).toBe('kita-freund');
  });

  it('wartet bei Entscheidungen und verlangt eine Antwort', () => {
    const state = newLife({ seed: 1 });
    state.character.age = 30;
    state.character.money = 20;
    state.character.stats.health = 100;
    const { state: next } = ageUp(state, catalog);
    expect(next.pendingEvent?.eventId).toBe('lotto');
    // "mehrere" braucht 50 Geld und ist deshalb nicht dabei.
    expect(pendingChoices(next, catalog)?.choices.map((c) => c.id)).toEqual(['kaufen', 'lassen']);
    expect(() => ageUp(next, catalog)).toThrow(/Entscheidung/);
    expect(() => choose(next, catalog, 'mehrere')).toThrow(/nicht möglich/);

    const after = choose(next, catalog, 'lassen').state;
    expect(after.pendingEvent).toBeNull();
    expect(after.character.log.at(-1)?.text).toBe('Lottoschein: Du gehst weiter.');
  });

  it('Gesundheit 0 ist tödlich, und Tote altern nicht weiter', () => {
    const state = newLife({ seed: 1 });
    state.character.stats.health = 0;
    const { state: dead } = ageUp(state, catalog);
    expect(dead.character.alive).toBe(false);
    expect(dead.character.causeOfDeath).toBe('gesundheitliche Gründe');
    expect(() => ageUp(dead, catalog)).toThrow(/tot/);
  });

  it('stirbt spätestens mit dem Höchstalter', () => {
    const state = newLife({ seed: 1 });
    state.character.age = MAX_AGE - 1;
    state.character.stats.health = 100;
    expect(ageUp(state, catalog).state.character.alive).toBe(false);
  });
});

describe('ganzes Leben', () => {
  it('ist mit gleichem Seed exakt reproduzierbar', () => {
    expect(playLife(1234)).toEqual(playLife(1234));
  });

  it('läuft auch über Speichern und Laden (JSON) identisch weiter', () => {
    let a = newLife({ seed: 77 });
    for (let i = 0; i < 20 && a.character.alive && !a.pendingEvent; i++) a = ageUp(a, catalog).state;
    const loaded: GameState = JSON.parse(JSON.stringify(a));
    if (!a.pendingEvent && a.character.alive) expect(ageUp(loaded, catalog)).toEqual(ageUp(a, catalog));
    expect(loaded).toEqual(a);
  });

  it('endet bei vielen Seeds in plausiblem Alter', () => {
    const ages = Array.from({ length: 300 }, (_, i) => playLife(i).character.age);
    const avg = ages.reduce((a, b) => a + b, 0) / ages.length;
    expect(Math.max(...ages)).toBeLessThanOrEqual(MAX_AGE);
    expect(avg).toBeGreaterThan(55);
    expect(avg).toBeLessThan(95);
  });
});

describe('deathChance', () => {
  it('steigt mit dem Alter und sinkt mit der Gesundheit', () => {
    expect(deathChance(80, 50)).toBeGreaterThan(deathChance(40, 50));
    expect(deathChance(60, 90)).toBeLessThan(deathChance(60, 20));
  });
});
