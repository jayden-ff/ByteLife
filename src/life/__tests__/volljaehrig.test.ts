import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import raw from '../../content/de/events-nacht.json';
import {
  adultOk, answerWish, autoScene, checkAdultEvents, closeScene, coupOptions, currentScene, interact, interactionsFor, justice, life, lifeAgeUp, nightBlocker,
  openSamtly, partnerOf, people, personAge, samtly, samtlyView, setAdultContent, shoot, startCoup, startLife, startNight, UNFUG_STORIES,
} from '..';
import { citiesOf } from '../../world';
import { sceneEffect } from '../scenes';
import { Rng } from '../../core';

const START = { countryId: 'DE', cityId: citiesOf('DE')[0].id };
function at(age: number, seed = 5): GameState {
  const s = startLife(content, { seed, ...START });
  s.character.age = age;
  s.character.stats = { happiness: 70, smarts: 60, looks: 65, health: 90, fitness: 60 };
  s.character.money = 80_000;
  return s;
}
const ADULT_ACTIONS = ['naehe', 'spiel', 'rueckfall', 'flirten'];
const actions = (s: GameState) => people(s).list.flatMap((p) => interactionsFor(s, p).map((a) => ({ p, a })));

describe('Altersgrenze ab 18', () => {
  it('ohne Volljährigkeit gibt es weder Samtly noch wilde Nacht, Coup oder intime Aktionen', () => {
    const s = at(17);
    expect(adultOk(s)).toBe(false);
    expect(openSamtly(s, true).success).toBe(false);
    expect(startNight(s, content).success).toBe(false);
    expect(coupOptions(s).some((o) => o.eligible)).toBe(false);
    expect(actions(s).some(({ a }) => ADULT_ACTIONS.includes(a.id))).toBe(false);
  });

  it('eine minderjährige Person in der Beziehung sperrt alles, auch bei volljähriger Figur', () => {
    const s = at(18);
    const p = people(s).list.find((x) => x.role === 'mutter')!;
    people(s).list.push({ ...p, id: 'jung', role: 'partner', bond: 90, ageOffset: -1 });
    expect(personAge(s, partnerOf(s)!)).toBe(17);
    expect(adultOk(s)).toBe(false);
    expect(openSamtly(s, false).success).toBe(false);
    expect(nightBlocker(s)).toBeTruthy();
    expect(interactionsFor(s, partnerOf(s)!).some((a) => ADULT_ACTIONS.includes(a.id))).toBe(false);
  });

  it('Gewalt, Erpressung und Intimes treffen nie Kinder', () => {
    const s = at(40);
    const p = people(s).list.find((x) => x.role === 'mutter')!;
    people(s).list.push({ ...p, id: 'kind', role: 'kind', ageOffset: -30 }, { ...p, id: 'teen', role: 'bekannt', ageOffset: -24 });
    for (const { p: x, a } of actions(s).filter(({ p: x }) => ['kind', 'teen'].includes(x.id))) {
      expect([...ADULT_ACTIONS, 'pruegeln', 'erpressen'].includes(a.id) || a.id.startsWith('tat_'), `${x.id} ${a.id}`).toBe(false);
    }
  });

  it('alle Ereignisse der Nacht tragen die Altersgrenze, fehlt sie, lädt das Spiel nicht', () => {
    for (const e of raw.events as unknown as GameEvent[]) expect(e.conditions, e.id).toMatchObject({ adult: true });
    expect(() => checkAdultEvents(raw.events)).not.toThrow();
    expect(() => checkAdultEvents([{ id: 'x', conditions: { adult: true, minAge: 16 } }])).toThrow(/x/);
    expect(() => checkAdultEvents([{ id: 'y', conditions: { adult: true, minAge: 18 }, subject: { role: 'freund' } }])).toThrow(/y/);
  });

  it('der Schalter in den Einstellungen schaltet alles ab', () => {
    const s = at(30);
    setAdultContent(false);
    expect(adultOk(s)).toBe(false);
    setAdultContent(true);
  });

  it('wer mit 18 ausgeht, trifft nur Erwachsene', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = at(18, seed);
      const known = new Set(people(s).list.map((p) => p.id));
      const r = startNight(s, content);
      expect(r.success).toBe(true);
      for (const p of people(r.state).list.filter((x) => !known.has(x.id))) expect(personAge(r.state, p)).toBeGreaterThanOrEqual(18);
      const done = closeScene(autoScene(r.state, content, 'random', (n) => seed % n), content);
      expect(currentScene(done)).toBeUndefined();
    }
  });
});

describe('Neue Wege', () => {
  it('Samtly wächst über Drehs und bringt Geld', () => {
    let s = openSamtly(at(25), false).state;
    for (let y = 0; y < 5; y++) {
      for (const v of samtlyView(s)!.shoots.filter((x) => !x.reason).sort((a, b) => b.quality - a.quality).slice(0, 4)) s = shoot(s, v.def.id).state;
      for (const w of samtlyView(s)!.wishes) s = answerWish(s, w.def.id, true).state;
      s = lifeAgeUp(s, catalog, content).state;
      s.pendingEvent = null;
      delete life(s).scene;
      life(s).decision = null;
      if (process.env.ZAHLEN) console.log(s.character.age, samtly(s)?.fans, samtly(s)?.lastIncome);
    }
    expect(samtly(s)!.fans).toBeGreaterThan(20);
    expect(samtly(s)!.earned).toBeGreaterThan(0);
  });

  it('Coup und alle verrückten Geschichten laufen bis zum Ende', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = at(35, seed);
      justice(s).rep = 80;
      const target = coupOptions(s)[seed % 4].target.id;
      const r = startCoup(s, content, target);
      expect(r.success, r.text).toBe(true);
      expect(currentScene(closeScene(autoScene(r.state, content, seed % 2 ? 'best' : 'random', (n) => seed % n), content))?.kind).not.toBe('coup');
    }
    for (const st of UNFUG_STORIES) {
      const s = at(30);
      sceneEffect(content)(s, { kind: 'unfug', story: st.n }, new Rng(3));
      expect(currentScene(s)?.kind, st.id).toBe('unfug');
      const done = autoScene(s, content, 'best');
      expect(currentScene(closeScene(done, content)), st.id).toBeUndefined();
    }
  });

  it('jede fiese Tat gegen eine erwachsene Person lässt sich ausführen', () => {
    const s = at(35);
    const p = people(s).list.find((x) => x.role === 'mutter')!;
    people(s).list.push({ ...p, id: 'ziel', role: 'kollege', bond: 40, ageOffset: 2 });
    justice(s).rep = 60;
    const dark = interactionsFor(s, people(s).list.find((x) => x.id === 'ziel')!).filter((a) => a.dark);
    expect(dark.length).toBeGreaterThan(4);
    for (const a of dark) expect(interact(s, content, 'ziel', a.id).text, a.id).not.toBe('');
  });
});
