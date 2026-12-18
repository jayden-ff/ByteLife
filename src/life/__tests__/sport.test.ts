import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  acceptSportOffer,
  askForPromotion,
  autoScene,
  closeScene,
  hasFlag,
  life,
  lifeAgeUp,
  migrateSport,
  sportData,
  sportOptions,
  sportTiers,
  sportDef,
  startLife,
  startTryout,
  talentStars,
} from '..';

const content = lifeContent;

function kid(seed = 3, age = 8, fitness = 80): GameState {
  const s = startLife(content, { seed, countryId: 'DE', appearance: { gender: seed % 2 ? 'male' : 'female' } });
  s.character.age = age;
  s.character.stats = { happiness: 70, smarts: 60, looks: 50, health: 85, fitness };
  return s;
}

/** Probetraining bis zur Aufnahme (Zufall: mehrere Kinder probieren). */
function youthPlayer(sportId = 'fussball'): GameState {
  for (let seed = 1; seed < 60; seed++) {
    let s = startTryout(kid(seed), content, sportId).state;
    s = closeScene(autoScene(s, content, 'best'));
    if (sportData(s)?.stage === 'jugend') return s;
  }
  throw new Error('Kein Kind wurde aufgenommen.');
}

function ageUp(s: GameState): GameState {
  let next = lifeAgeUp(s, catalog, content).state;
  if (life(next).scene) next = closeScene(autoScene(next, content, 'first'));
  const open = pendingChoices(next, catalog);
  if (open) next = choose(next, catalog, open.choices[0].index).state;
  return next;
}

describe('Sport: Talent und Probetraining', () => {
  it('Talent ist selten: die meisten Kinder haben 1 oder 2 Sterne, Weltklasse-Talente sind die Ausnahme', () => {
    const stars: number[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const s = startTryout(kid(seed, 8, 40 + (seed % 40)), content, 'fussball').state;
      const talent = (life(s) as unknown as { sportTalent: Record<string, number> }).sportTalent.fussball;
      stars.push(talentStars(talent));
    }
    const share = (f: (n: number) => boolean) => stars.filter(f).length / stars.length;
    expect(share((n) => n <= 2)).toBeGreaterThan(0.55);
    expect(share((n) => n >= 4)).toBeLessThan(0.12);
    expect(share((n) => n === 5)).toBeGreaterThan(0);
  });

  it('nach dem Probetraining spielst du in einem Jugendverein', () => {
    const s = youthPlayer();
    const sp = sportData(s)!;
    expect(sp.stage).toBe('jugend');
    expect(sp.club).toBeTruthy();
    expect(sp.skill).toBeGreaterThan(0);
    // Pro Jahr nur ein Probetraining je Sportart.
    expect(sportOptions(s).find((o) => o.def.id === 'fussball')?.eligible).toBe(false);
  });

  it('Jugendjahre entwickeln die Stärke und schreiben Saisons', () => {
    let s = youthPlayer();
    const before = sportData(s)!.skill;
    for (let i = 0; i < 3; i++) s = ageUp(s);
    const sp = sportData(s)!;
    expect(sp.seasons.length).toBeGreaterThanOrEqual(3);
    expect(sp.history.length).toBeGreaterThan(1);
    expect(sp.skill).toBeGreaterThanOrEqual(before - 2);
  });
});

describe('Sport: Profi', () => {
  function readyForPro(): GameState {
    let s = youthPlayer();
    const sp = sportData(s)!;
    sp.talent = 85;
    sp.skill = 70;
    s.character.age = 17;
    s.character.stats.fitness = 90;
    for (let i = 0; i < 4 && !sportData(s)!.offers.length; i++) s = ageUp(s);
    return s;
  }

  it('starke Jugendspieler bekommen Profiangebote und unterschreiben', () => {
    const s = readyForPro();
    const sp = sportData(s)!;
    expect(sp.offers.length).toBeGreaterThan(0);
    const best = [...sp.offers].sort((a, b) => b.salary - a.salary)[0];
    const signed = acceptSportOffer(s, content, best.id).state;
    expect(life(signed).job?.id).toBe('profisport');
    expect(life(signed).job!.salary).toBeGreaterThan(0);
    expect(sportData(signed)!.stage).toBe('profi');
    expect(sportData(signed)!.everPro).toBe(true);
    expect(hasFlag(signed, 'sport_profi')).toBe(true);
  });

  it('eine Profisaison bringt Gehalt, Spiele und eine Bewertung', () => {
    const s0 = readyForPro();
    const o = sportData(s0)!.offers[0];
    let s = acceptSportOffer(s0, content, o.id).state;
    const money = s.character.money;
    s = ageUp(s);
    const sp = sportData(s)!;
    const last = sp.seasons.at(-1)!;
    expect(last.tier).toBeGreaterThanOrEqual(1);
    expect(last.games).toBeGreaterThan(0);
    expect(s.character.money).toBeGreaterThan(money);
  });

  it('Beförderung im Karriere-Reiter greift beim Profisport nicht', () => {
    const s0 = readyForPro();
    const s = acceptSportOffer(s0, content, sportData(s0)!.offers[0].id).state;
    const r = askForPromotion(s, content);
    expect(r.success).toBe(false);
    expect(life(r.state).job?.title).toBe(life(s).job?.title);
  });

  it('Amateure mit zu wenig Stärke dürfen nicht zum Profi-Probetraining', () => {
    const s = youthPlayer();
    const sp = sportData(s)!;
    sp.stage = 'amateur';
    sp.skill = 15;
    s.character.age = 21;
    life(s).actionsThisYear = [];
    const opt = sportOptions(s).find((o) => o.def.id === sp.sportId)!;
    expect(opt.path).toBe('profi');
    expect(opt.eligible).toBe(false);
    sp.skill = sportTiers(sportDef(sp.sportId)!)[1].level;
    expect(sportOptions(s).find((o) => o.def.id === sp.sportId)!.eligible).toBe(true);
  });

  it('alte Spielstände mit Profisport-Job bekommen Sportdaten', () => {
    const s = kid(5, 25);
    life(s).job = { id: 'profisport', title: 'Profisportler/in', salary: 200_000, performance: 60, sinceAge: 20, level: 2 };
    const m = migrateSport(s);
    expect(m).not.toBe(s);
    expect(sportData(m)?.stage).toBe('profi');
    expect(sportData(m)!.tier).toBeGreaterThanOrEqual(1);
    expect(sportData(s)).toBeFalsy();
  });
});
