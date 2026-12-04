import { describe, expect, it } from 'vitest';
import { checkConditions } from '../conditions';
import { applyEffects } from '../effects';
import { newLife } from '../game';
import { Rng } from '../rng';
import type { GameState } from '../types';

function stateWith(patch: Partial<GameState['character']> = {}): GameState {
  const s = newLife({ seed: 1 });
  s.character = { ...s.character, ...patch, stats: { happiness: 50, smarts: 50, looks: 50, health: 50, fitness: 50 } };
  return s;
}

describe('checkConditions', () => {
  const ch = stateWith({ age: 20, money: 100, flags: ['inSchool', 'single'] }).character;

  it('ohne Bedingungen immer wahr', () => {
    expect(checkConditions(undefined, ch)).toBe(true);
    expect(checkConditions({}, ch)).toBe(true);
  });

  it('prüft Altersgrenzen inklusiv', () => {
    expect(checkConditions({ minAge: 20, maxAge: 20 }, ch)).toBe(true);
    expect(checkConditions({ minAge: 21 }, ch)).toBe(false);
    expect(checkConditions({ maxAge: 19 }, ch)).toBe(false);
  });

  it('prüft Stat- und Geldbereiche', () => {
    expect(checkConditions({ stats: { smarts: { min: 50, max: 50 } } }, ch)).toBe(true);
    expect(checkConditions({ stats: { smarts: { min: 51 } } }, ch)).toBe(false);
    expect(checkConditions({ money: { max: 99 } }, ch)).toBe(false);
  });

  it('prüft Flags, inSchool und hasJob', () => {
    expect(checkConditions({ flagsAll: ['single'], flagsNone: ['married'] }, ch)).toBe(true);
    expect(checkConditions({ flagsAll: ['married'] }, ch)).toBe(false);
    expect(checkConditions({ flagsNone: ['single'] }, ch)).toBe(false);
    expect(checkConditions({ inSchool: true, hasJob: false }, ch)).toBe(true);
    expect(checkConditions({ hasJob: true }, ch)).toBe(false);
  });
});

describe('applyEffects', () => {
  it('ändert Stats und klemmt auf 0 bis 100', () => {
    const s = stateWith();
    applyEffects(s, { stats: { happiness: 80, health: -80, smarts: 5 } }, new Rng(1));
    expect(s.character.stats).toMatchObject({ happiness: 100, health: 0, smarts: 55 });
  });

  it('würfelt Bereiche innerhalb der Grenzen', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = stateWith();
      applyEffects(s, { stats: { looks: [-3, 3] }, money: [10, 20] }, new Rng(seed));
      expect(s.character.stats.looks).toBeGreaterThanOrEqual(47);
      expect(s.character.stats.looks).toBeLessThanOrEqual(53);
      expect(s.character.money).toBeGreaterThanOrEqual(10);
      expect(s.character.money).toBeLessThanOrEqual(20);
    }
  });

  it('Geld wird nicht geklemmt, Schulden sind möglich', () => {
    const s = stateWith({ money: 10 });
    applyEffects(s, { money: -500 }, new Rng(1));
    expect(s.character.money).toBe(-490);
  });

  it('setzt und entfernt Flags ohne Duplikate', () => {
    const s = stateWith({ flags: ['inSchool'] });
    applyEffects(s, { setFlags: ['hasJob', 'hasJob'], clearFlags: ['inSchool'] }, new Rng(1));
    expect(s.character.flags).toEqual(['hasJob']);
  });

  it('death beendet das Leben mit Ursache', () => {
    const s = stateWith();
    applyEffects(s, { death: 'Blitzschlag' }, new Rng(1));
    expect(s.character.alive).toBe(false);
    expect(s.character.causeOfDeath).toBe('Blitzschlag');
  });

  it('ruft registrierte Zusatzeffekte auf und lehnt unbekannte ab', () => {
    const s = stateWith();
    applyEffects(s, { grades: 7 }, new Rng(1), {
      grades: (state, value) => {
        state.extra.grades = ((state.extra.grades as number) ?? 50) + (value as number);
      },
    });
    expect(s.extra.grades).toBe(57);
    expect(() => applyEffects(s, { unbekannt: 1 }, new Rng(1))).toThrow(/EffectHandler/);
  });
});
