import { describe, expect, it } from 'vitest';
import type { GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import { citiesOf } from '../../world';
import { autoScene, beautyView, clinicViews, closeScene, currentScene, justice, lawCases, life, lifeAgeUp, OPS, showResult, startLife, startOp, wantedLevel } from '..';

function at(age: number, seed = 5): GameState {
  const s = startLife(content, { seed, countryId: 'DE', cityId: citiesOf('DE')[0].id });
  s.character.age = age;
  s.character.stats = { happiness: 70, smarts: 60, looks: 50, health: 90, fitness: 60 };
  s.character.money = 500_000;
  return s;
}
const run = (s: GameState, op: string, clinic: string) => closeScene(autoScene(startOp(s, content, op, clinic).state, content, 'random'), content);

describe('Schönheitsklinik', () => {
  it('ist erst ab 18 offen, kostet Geld und geht je Art einmal im Jahr', () => {
    expect(startOp(at(17), content, 'nase', 'praxis').success).toBe(false);
    const s = at(30);
    const { price } = clinicViews(s, 'nase').find((c) => c.def.id === 'praxis')!;
    const next = startOp(s, content, 'nase', 'praxis').state;
    expect(currentScene(next)?.kind).toBe('klinik');
    expect(next.character.money).toBe(500_000 - price);
    expect(startOp(run(s, 'nase', 'praxis'), content, 'ohren', 'praxis').success).toBe(false);
    expect(startOp(run(s, 'nase', 'praxis'), content, 'bleaching', 'praxis').state.character.money).toBeLessThan(s.character.money - price);
  });

  it('jeder Eingriff läuft in jeder Klinik durch', () => {
    for (const o of OPS) for (const [i, c] of clinicViews(at(45), o.id).entries()) {
      const s = at(45, 20 + i);
      s.character.flags.push('peinlich_tattoo');
      justice(s).heat = 80;
      life(s).schoenheit = { liste: [], maske: 0, pfusch: { id: 'nase', age: 44, minus: 8 } };
      const start = startOp(s, content, o.id, c.def.id);
      expect(start.text, `${o.id} ${c.def.id}`).not.toMatch(/[{}]/);
      const end = autoScene(start.state, content, 'random');
      expect(currentScene(end)?.result?.text ?? '', o.id).not.toMatch(/[{}]/);
      expect(life(end).schoenheit!.liste).toHaveLength(1);
    }
  });

  it('der Hinterhof pfuscht öfter: Fall in der Akte, Aussehen sinkt, Korrektur hilft', () => {
    const results = Array.from({ length: 40 }, (_, i) => run(at(30, 100 + i), 'nase', 'hinterhof'));
    const bad = results.filter((s) => life(s).schoenheit!.pfusch);
    const good = Array.from({ length: 40 }, (_, i) => run(at(30, 100 + i), 'nase', 'promi')).filter((s) => life(s).schoenheit!.pfusch);
    expect(bad.length).toBeGreaterThan(good.length);
    const s = bad[0];
    expect(s.character.stats.looks).toBeLessThan(50);
    expect(lawCases(s).length).toBe(1);
    expect(s.scheduled?.some((e) => e.eventId === 'schoen_entzuendung')).toBe(true);
    expect(beautyView(s).ops.some((o) => o.def.id === 'korrektur')).toBe(true);
  });

  it('Botox lässt nach, ein neues Gesicht senkt die Fahndung', () => {
    let s = at(30);
    s = startOp(s, content, 'botox', 'promi').state;
    const e = life(s).schoenheit!.liste[0];
    if (e.bis) {
      for (let i = 0; i < 3 && s.character.alive; i++) s = lifeAgeUp({ ...s, pendingEvent: null }, catalog, content).state;
      expect(life(s).schoenheit!.liste[0].weg).toBe(true);
    }
    const w = at(35, 9);
    justice(w).heat = 90;
    const done = Array.from({ length: 12 }, (_, i) => { const x = structuredClone(w); x.rngState += i * 7919; return run(x, 'gesicht', 'promi'); }).find((x) => x.character.flags.includes('neues_gesicht'))!;
    expect(wantedLevel(done)).toBeLessThan(wantedLevel(w));
  });

  it('ohne Account gibt es kein Vorher-nachher-Bild', () => {
    const s = run(at(30), 'nase', 'praxis');
    expect(beautyView(s).canShow).toBe(false);
    expect(showResult(s).success).toBe(false);
  });
});
