import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, Rng, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import raw from '../../content/de/events-wiedersehen.json';
import fates from '../../content/de/schicksal.json';
import { addPerson, autoScene, debtTo, decideAfterSchool, fateView, finishYear, interact, interactionsFor, isLost, life, lifeAgeUp, living, lostPeople, people, peopleGroups, personById, startLife } from '..';

function adult(age = 30): GameState {
  const s = startLife(lifeContent, { seed: 7, countryId: 'DE', cityId: 'hannover', firstName: 'Greta' });
  s.character.age = age;
  life(s).stage = null;
  life(s).decision = null;
  s.character.money = 50_000;
  return s;
}

function year(s: GameState, bot: Rng): GameState {
  if (life(s).decision) s = decideAfterSchool(s, lifeContent, 'arbeiten');
  s = lifeAgeUp(s, catalog, lifeContent).state;
  const open = pendingChoices(s, catalog);
  if (open) { s = choose(s, catalog, bot.pick(open.choices).index).state; finishYear(s); }
  if (life(s).scene) s = autoScene(s, lifeContent, 'random', (n) => bot.int(0, n - 1));
  return s;
}

describe('Freunde und Ex leben weiter', () => {
  it('Inhalte: Lagen verweisen aufeinander, Ereignisse kommen nur über das Schicksal', () => {
    const ids = new Set(fates.lagen.map((x) => x.id));
    for (const l of fates.lagen) for (const id of Object.keys(l.nach)) expect(ids.has(id), `${l.id} → ${id}`).toBe(true);
    for (const e of raw.events) {
      const spec = (e.conditions as { schicksal?: { lage?: string[] } }).schicksal;
      expect(e.weight, e.id).toBe(0);
      expect(spec, e.id).toBeDefined();
      expect(e.choices.length, e.id).toBeGreaterThanOrEqual(8);
      for (const id of spec!.lage ?? []) expect(ids.has(id), `${e.id}: ${id}`).toBe(true);
      const fx = e.choices.flatMap((c) => c.outcomes.map((o) => (o as { effects?: { schicksal?: { lage?: string } } }).effects?.schicksal?.lage)).filter((x) => x !== undefined);
      for (const id of fx) expect(ids.has(id), `${e.id}: ${id}`).toBe(true);
    }
  });

  it('abgebrochener Kontakt ist nicht das Ende: Die Person bleibt „von früher“ und kann zurückkommen', () => {
    let s = adult();
    const p = addPerson(s, lifeContent, new Rng(1), { role: 'freund', age: 30, bond: 60 });
    s = interact(s, lifeContent, p.id, 'abbrechen').state;
    expect(living(s, 'freund').map((x) => x.id)).not.toContain(p.id);
    expect(lostPeople(s).map((x) => x.id)).toContain(p.id);
    expect(interactionsFor(s, personById(s, p.id)!).every((a) => a.id.startsWith('f_'))).toBe(true);
    for (let i = 0; i < 40 && isLost(s, personById(s, p.id)!); i++) {
      life(s).actionsThisYear = [];
      s = interact(s, lifeContent, p.id, 'f_melden').state;
    }
    expect(living(s, 'freund').map((x) => x.id)).toContain(p.id);
  });

  it('geliehenes Geld bleibt offen, wächst mit Zinsen und lässt sich zurückzahlen', () => {
    let s = adult();
    const p = addPerson(s, lifeContent, new Rng(1), { role: 'freund', age: 30, bond: 100 });
    for (let i = 0; i < 20 && !debtTo(s, personById(s, p.id)!); i++) {
      life(s).actionsThisYear = [];
      s = interact(s, lifeContent, p.id, 'leihen').state;
    }
    const first = debtTo(s, personById(s, p.id)!);
    s.character.age += 10;
    const later = debtTo(s, personById(s, p.id)!);
    expect(later).toBeGreaterThan(first * 1.3);
    life(s).actionsThisYear = [];
    const paid = interact(s, lifeContent, p.id, 'f_zahlen').state;
    expect(s.character.money - paid.character.money).toBe(later);
    expect(debtTo(paid, personById(paid, p.id)!)).toBe(0);
  });

  it('spielt ganze Leben: Menschen tauchen wieder auf, niemand doppelt, alte Stände ohne Schicksal laufen weiter', () => {
    const seen = new Set<string>();
    let years = 0;
    let news = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const bot = new Rng(seed);
      let s = startLife(lifeContent, { seed, countryId: 'DE' });
      while (s.character.alive && s.character.age < 90) {
        s = year(s, bot);
        if (s.character.age === 40) { for (const p of people(s).list) delete p.fate; delete life(s).frueher; delete life(s).wiedersehen; }
        if (s.character.age > 22) years++;
        const ids = [...people(s).list, ...(life(s).frueher ?? [])].map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
      }
      for (const id of Object.keys(s.eventCounts ?? {})) if (id.startsWith('wied_')) seen.add(id);
      for (const p of people(s).list) news += fateView(s, p)?.news.length ?? 0;
      const text = s.character.log.filter((e) => e.eventId?.startsWith('wied_')).map((e) => e.text).join(' ');
      expect(text).not.toMatch(/\{\w+\}|undefined|NaN/);
      expect(peopleGroups(s).frueher.map((x) => x.line).join(' ')).not.toMatch(/\{\w+\}|undefined/);
    }
    console.info('Wiedersehen', seen.size, 'in', years, 'Jahren, Neuigkeiten', news);
    expect(seen.size).toBeGreaterThan(12);
    expect(news).toBeGreaterThan(5);
  }, 60_000);
});
