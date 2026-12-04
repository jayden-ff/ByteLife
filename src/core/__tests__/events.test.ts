import { describe, expect, it } from 'vitest';
import { createCatalog, drawEvent, isEligible, validateEvents } from '../events';
import { newLife } from '../game';
import { Rng } from '../rng';
import { testEvents } from './fixtures';

describe('validateEvents', () => {
  it('akzeptiert gültige Daten', () => {
    expect(validateEvents(testEvents)).toEqual([]);
  });

  it('meldet typische Fehler verständlich', () => {
    const errors = validateEvents([
      { id: 'a', title: 'A', text: 'x', outcomes: [{ effects: { stats: { charm: 5 } } }] },
      { id: 'a', title: 'B', text: 'y', choices: [], outcomes: [] },
      { id: 'c', text: 'z', conditions: { minAge: 10, maxAge: 5 }, outcomes: [{ effects: { money: [5, 1] } }] },
      { id: 'd', title: 'D', text: 'w', outcomes: [{ effects: { grades: 3 } }] },
    ]);
    const all = errors.join('\n');
    expect(all).toMatch(/"a".*unbekannter Schlüssel "charm"/);
    expect(all).toMatch(/"a": id doppelt/);
    expect(all).toMatch(/entweder choices oder outcomes/);
    expect(all).toMatch(/"c": title fehlt/);
    expect(all).toMatch(/minAge ist größer als maxAge/);
    expect(all).toMatch(/money: erwartet Zahl oder \[min, max\]/);
    expect(all).toMatch(/"d".*unbekannter Schlüssel "grades"/);
  });

  it('erlaubt registrierte Zusatzeffekte', () => {
    const data = [{ id: 'd', title: 'D', text: 'w', outcomes: [{ effects: { grades: 3 } }] }];
    expect(validateEvents(data, { extraEffectKeys: ['grades'] })).toEqual([]);
    expect(() => createCatalog(data)).toThrow(/grades/);
    expect(() => createCatalog(data, { effectHandlers: { grades: () => {} } })).not.toThrow();
  });

  it('lehnt Nicht-Arrays ab', () => {
    expect(validateEvents({})).toEqual(['Ereignisdaten: erwartet ein Array']);
  });
});

describe('Ereignisauswahl', () => {
  const catalog = createCatalog(testEvents);

  it('berücksichtigt Bedingungen und once', () => {
    const ch = newLife({ seed: 1 }).character;
    const kita = catalog.byId.get('kita-freund')!;
    ch.age = 3;
    expect(isEligible(kita, ch, [])).toBe(true);
    expect(isEligible(kita, ch, ['kita-freund'])).toBe(false);
    ch.age = 6;
    expect(isEligible(kita, ch, [])).toBe(false);
  });

  it('zieht nichts, wenn nichts passt', () => {
    const ch = newLife({ seed: 1 }).character;
    ch.age = 10;
    expect(drawEvent(catalog, ch, [], new Rng(1))).toBeNull();
  });

  it('zieht ein passendes Ereignis', () => {
    const ch = newLife({ seed: 1 }).character;
    ch.age = 30;
    ch.money = 10;
    expect(drawEvent(catalog, ch, [], new Rng(1))?.id).toBe('lotto');
  });
});
