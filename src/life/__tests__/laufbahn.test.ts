import { describe, expect, it } from 'vitest';
import type { GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import {
  activeBahn, ausbauOptions, autoScene, BAHN_SCENES, BAHNEN, bahnHistory, bahnOffers, bahnOptions, buyAusbau, closeScene, currentScene, doSpur, life, lifeAgeUp,
  peekBahn, PATH_ENDS, quitBahn, runOffer, startBahn, startLife,
} from '..';
import { citiesOf } from '../../world';

function at(age: number, seed = 3): GameState {
  const s = startLife(content, { seed, countryId: 'DE', cityId: citiesOf('DE')[0].id });
  s.character.age = age;
  s.character.money = 50_000;
  return s;
}
const play = (s: GameState): GameState => {
  for (let i = 0; i < 20 && currentScene(s); i++) s = currentScene(s)!.result ? closeScene(s) : autoScene(s, content);
  return s;
};

describe('Kriminelle Laufbahnen', () => {
  it('jede Laufbahn ist vollständig', () => {
    expect(BAHNEN.length).toBe(10);
    expect(new Set(BAHNEN.map((b) => b.n)).size).toBe(10);
    for (const b of BAHNEN) {
      expect(b.stufen.length, b.id).toBe(6);
      expect(b.jobs.length, b.id).toBeGreaterThanOrEqual(12);
      expect(content.crimes.some((c) => c.id === b.crime), b.crime).toBe(true);
      expect(catalog.byId.has(`lauf_start_${b.id}`), b.id).toBe(true);
      expect(catalog.byId.has(`lauf_seite_${b.id}`), b.id).toBe(true);
      expect(PATH_ENDS.some((e) => e.id === `weg_seite_${b.id}`), b.id).toBe(true);
      for (let st = 0; st < 6; st++) expect(b.jobs.filter((j) => j.stufe <= st && j.stufe >= st - 2).length, `${b.id} ${st}`).toBeGreaterThanOrEqual(2);
    }
    expect(BAHN_SCENES.length).toBeGreaterThan(0);
  });

  it('Einstieg erst ab dem Mindestalter und nur eine Laufbahn zugleich', () => {
    expect(bahnOptions(at(10)).every((o) => !o.eligible)).toBe(true);
    const s = startBahn(at(20), content, 'hacker').state;
    expect(activeBahn(s)?.def.id).toBe('hacker');
    expect(bahnOptions(s).every((o) => !o.eligible)).toBe(true);
  });

  it('jede Laufbahn lässt sich spielen, Aufträge bringen Können', () => {
    for (const def of BAHNEN) {
      let s = startBahn(at(25), content, def.id).state;
      const offers = bahnOffers(s, content);
      expect(offers.length, def.id).toBeGreaterThanOrEqual(2);
      s = runOffer(s, content, offers[0].job.id).state;
      expect(currentScene(s), def.id).toBeTruthy();
      s = play(s);
      expect(currentScene(s), def.id).toBeFalsy();
      expect(peekBahn(s)!.xp[def.id], def.id).toBeGreaterThan(0);
      expect(peekBahn(s)!.total).toBe(1);
    }
  });

  it('Ausbau, Fährte, Jahreswechsel und Ausstieg', () => {
    let s = startBahn(at(30), content, 'dealer').state;
    const b = life(s).bahn!;
    b.stufe = 5;
    b.xp.dealer = 95;
    b.spur = 60;
    s.character.money = 5_000_000;
    const up = ausbauOptions(s)[0];
    s = buyAusbau(s, up.def.id).state;
    expect(peekBahn(s)!.ausbau).toContain(up.def.id);
    expect(bahnOffers(s, content).some((o) => o.finale)).toBe(true);
    s = doSpur(s, content, 'ruhe').state;
    expect(peekBahn(s)!.spur).toBeLessThan(60);
    expect(bahnOffers(s, content)).toEqual([]);
    s = lifeAgeUp(s, catalog, content).state;
    if (activeBahn(s)) expect(bahnOffers(s, content).length).toBeGreaterThan(0);
    s = quitBahn(s).state;
    expect(activeBahn(s)).toBeNull();
    expect(bahnHistory(s).length).toBe(1);
  });
});
