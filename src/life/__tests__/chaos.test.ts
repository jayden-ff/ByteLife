import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../../content';
import { openEvent, pendingChoices, Rng, type GameState } from '../../core';
import { autoAfterSchool } from '../dynasty';
import { autoScene, blockedChoices, CHAOS_RULES, chaosOf, chaosSeen, isLie, life, lifeAgeUp, lifeChoose, previewChoice, randomRule, startLife } from '..';

/** Lebt mit zufälligen Antworten bis zum Tod oder bis stop. */
function live(id: string, seed: number, stop = 200): GameState {
  const bot = new Rng(seed);
  let s = startLife(lifeContent, { seed, chaos: { id } });
  while (s.character.alive && s.character.age < stop) {
    if (life(s).decision) s = autoAfterSchool(s);
    for (let o = pendingChoices(s, catalog); o; o = pendingChoices(s, catalog)) {
      const blocked = blockedChoices(s, catalog);
      s = lifeChoose(s, catalog, bot.pick(o.choices.filter((c) => !blocked.includes(c.index))).index).state;
    }
    while (s.character.alive && life(s).scene) s = autoScene(s, lifeContent, 'random', (n) => bot.int(0, n - 1));
    if (s.character.alive && !pendingChoices(s, catalog) && !life(s).decision) s = lifeAgeUp(s, catalog, lifeContent).state;
  }
  return s;
}

describe('Chaos-Modus', () => {
  it('ohne Wahl gibt es keine Regel, mit Überraschung zuerst eine unbekannte', () => {
    expect(chaosOf(startLife(lifeContent, { seed: 1 }))).toBeUndefined();
    const known = CHAOS_RULES.map((r) => r.id).filter((x) => x !== 'pech');
    expect(randomRule(known)).toBe('pech');
    const s = startLife(lifeContent, { seed: 1, chaos: { id: 'huhn', zufall: true } });
    expect(chaosOf(s)?.neu).toBe('zufall');
    expect(chaosOf(chaosSeen(s))?.neu).toBeUndefined();
  });

  it('erkennt gelogene Antworten, aber keine ehrlichen', () => {
    for (const x of ['Lügen', 'Alles abstreiten', 'So tun, als wärst du krank']) expect(isLie(x), x).toBe(true);
    for (const x of ['Alles zugeben', 'Ohne Ausreden zahlen', 'Ihm die Idee ausreden']) expect(isLie(x), x).toBe(false);
  });

  it('termin: stirbt genau am angekündigten Tag', () => {
    const s = live('termin', 5);
    expect(s.character.age).toBe(chaosOf(s)!.ziel);
  });

  it('doppelt: das erste Sterben zählt nicht', () => {
    expect(chaosOf(live('doppelt', 3))!.n).toBe(1);
  });

  it('orakel: die Vorhersage trifft genau ein', () => {
    const s = live('orakel', 4, 25);
    openEvent(s, catalog, catalog.byId.get('chaos_orakel_lotto')!);
    for (const { index } of pendingChoices(s, catalog)!.choices) {
      const { text } = previewChoice(s, catalog, index);
      expect(lifeChoose(s, catalog, index).state.character.log.some((e) => e.text.includes(text))).toBe(true);
    }
  });
});
