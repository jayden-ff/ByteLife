import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, Rng, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  aktionen, antraege, autoScene, beantragen, beantworteDuell, betraege, bitten, decideAfterSchool, duell, DUELL_AKTIONEN, DUELL_POOLS, duellFrage, duellVorbei, eintreiben, finishYear, geistRufen,
  geistWartet, gegner, herausfordern, life, lifeAgeUp, lifeEffectHandlers, living, migrateState, mitspieler, MITSPIELER, partnerOf, people, schirm, schlaegt, setBand, spuken, startDuell, tue, verlassen, weitergeben, wettkaempfe,
  WETTKAEMPFE, ANTRAEGE, zugVorbei, zurueckzahlen, type DuellStart,
} from '..';

const figur = (seed: number, firstName: string, gender: 'female' | 'male') => ({ seed, countryId: 'DE', cityId: 'hannover', firstName, lastName: 'Test', appearance: { gender } });
function neu(o: Partial<DuellStart> = {}, seed = 5): GameState {
  return startDuell(lifeContent, catalog, { figuren: [figur(seed, 'Greta', 'female'), figur(seed + 100, 'Paul', 'male')], startAge: 0, takt: 1, ende: null, gleich: true, ...o }, 'mittel');
}
/** Übergabe samt Weg durch die Bildschirme. */
const weiter = (s: GameState) => schirm(weitergeben(s, lifeContent), null);

function offenes(s: GameState, bot: Rng): GameState {
  for (let i = 0; i < 40; i++) {
    const f = duellFrage(s);
    if (f) { s = beantworteDuell(s, lifeContent, bot.int(0, f.options.length - 1)).state; continue; }
    if (life(s).decision) { s = decideAfterSchool(s, lifeContent, 'arbeiten'); continue; }
    const open = pendingChoices(s, catalog);
    if (open) { s = choose(s, catalog, bot.pick(open.choices).index).state; finishYear(s); continue; }
    if (life(s).scene) { s = autoScene(s, lifeContent, 'random', (n) => bot.int(0, n - 1)); continue; }
    break;
  }
  return s;
}

function bosheiten(s: GameState, bot: Rng): GameState {
  const liste = [...aktionen(s, 'nett'), ...aktionen(s, 'fies')].filter((x) => !x.sperre);
  for (let i = 0; i < 2 && liste.length; i++) s = tue(s, lifeContent, bot.pick(liste).a.id, betraege(s, 'geben')[0] ?? 0).state;
  const a = antraege(s).filter((x) => !x.sperre);
  if (a.length && bot.chance(0.4)) s = beantragen(s, bot.pick(a).a.id).state;
  const w = wettkaempfe(s);
  if (w.length && bot.chance(0.4)) s = herausfordern(s, bot.pick(w).id, bot.int(0, 2), 0).state;
  if (betraege(s, 'bitten').length && bot.chance(0.2)) s = bitten(s, bot.pick(betraege(s, 'bitten'))).state;
  if (bot.chance(0.1)) s = zurueckzahlen(eintreiben(s).state).state;
  if (duell(s).band !== 'nichts' && duell(s).band !== 'ex' && bot.chance(0.03)) s = verlassen(s).state;
  return s;
}

/** Ein ganzes Duell mit zufälligen Entscheidungen. Prüft nach jeder Übergabe, dass beide Leben zusammenpassen. */
function spiele(seed: number, o: Partial<DuellStart> = {}): GameState {
  const bot = new Rng(seed);
  let s = schirm(neu(o, seed), null);
  for (let zug = 0; zug < 400 && !duellVorbei(s); zug++) {
    s = offenes(s, bot);
    if (s.character.alive && !zugVorbei(s)) s = bosheiten(s, bot);
    while (s.character.alive && !zugVorbei(s)) {
      if (geistWartet(s)) s = schirm(spuken(geistRufen(s), lifeContent, 0), null);
      s = offenes(lifeAgeUp(s, catalog, lifeContent).state, bot);
    }
    const name = s.character.firstName;
    s = weitergeben(s, lifeContent);
    if (duell(s).schirm === 'ergebnis') break;
    s = schirm(s, null);
    expect(gegner(duell(s)).firstName).toBe(name);
    const p = mitspieler(s)!;
    expect(people(s).list.filter((x) => x.id === MITSPIELER)).toHaveLength(1);
    expect(p.alive).toBe(gegner(duell(s)).alive);
    expect(partnerOf(s)?.id === MITSPIELER).toBe(p.alive && ['paar', 'ehe'].includes(duell(s).band));
    expect(living(s, 'partner', 'ehepartner').length, `${s.character.age}`).toBeLessThanOrEqual(1);
    const andere = JSON.parse(duell(s).andere) as GameState;
    expect(andere.extra.duell).toBeUndefined();
  }
  return s;
}

describe('Duell zu zweit', () => {
  it('Inhalte: Pools groß genug, nur bekannte Wirkungen, jeder Text mit Antwort', () => {
    const kern = ['stats', 'setFlags', 'clearFlags'];
    const bekannt = new Set([...kern, ...Object.keys(lifeEffectHandlers(lifeContent))]);
    const fx = (e: unknown, wo: string) => { for (const k of Object.keys((e ?? {}) as object)) expect(bekannt.has(k), `${wo}: ${k}`).toBe(true); };
    for (const a of DUELL_AKTIONEN) {
      expect(a.antworten.length, a.id).toBeGreaterThan(a.sonder === 'spion' ? 0 : 1);
      for (const e of [a.ok, a.fail, a.wirkung]) fx(e, a.id);
      if (a.chance !== undefined) expect(a.ichFail, a.id).toBeTruthy();
    }
    for (const g of [...DUELL_AKTIONEN, ...DUELL_POOLS, ...ANTRAEGE]) {
      for (const x of g.antworten) {
        for (const e of [x.ich, x.ichFail, x.du]) fx(e, `${g.id}: ${x.label}`);
        if (x.probe || x.chance) expect(x.textFail, `${g.id}: ${x.label}`).toBeTruthy();
      }
    }
    for (const a of ANTRAEGE) expect(a.antworten.filter((x) => x.ja).length, a.id).toBeGreaterThan(1);
    for (const p of DUELL_POOLS) expect(p.antworten.length, p.id).toBeGreaterThanOrEqual(10);
    expect(new Set(DUELL_AKTIONEN.map((a) => a.id)).size).toBe(DUELL_AKTIONEN.length);
    for (const w of WETTKAEMPFE) expect(w.taktik).toHaveLength(3);
    for (const a of [0, 1, 2]) { expect(schlaegt(a, (a + 1) % 3)).toBe(1); expect(schlaegt((a + 1) % 3, a)).toBe(-1); expect(schlaegt(a, a)).toBe(0); }
  });

  it('Übergabe: Beide Leben wechseln sich ab und überstehen Speichern und Laden', () => {
    let s = schirm(neu({ startAge: 18, takt: 2 }), null);
    expect(s.character.firstName).toBe('Greta');
    expect(mitspieler(s)?.firstName).toBe('Paul');
    const bot = new Rng(3);
    s = offenes(s, bot);
    while (!zugVorbei(s)) s = offenes(lifeAgeUp(s, catalog, lifeContent).state, bot);
    expect(s.character.age).toBe(20);
    s = weitergeben(migrateState(JSON.parse(JSON.stringify(s)) as GameState), lifeContent);
    expect(s.character.firstName).toBe('Paul');
    expect(s.character.age).toBe(18);
    expect(duell(s).bis).toBe(20);
    expect(gegner(duell(s))).toMatchObject({ firstName: 'Greta', age: 20 });
  });

  it('Gemeinheit: kommt beim anderen an, und wer richtig beschuldigt, bekommt Schadenersatz', () => {
    let s = schirm(neu({ startAge: 25, takt: 1 }), null);
    s = tue(s, lifeContent, 'geruecht').state;
    for (let i = 0; i < 30 && !duell(s).post.some((x) => x.art === 'tat' && !x.offen); i++) s = tue({ ...schirm(neu({ startAge: 25 }, 40 + i), null) }, lifeContent, 'geruecht').state;
    s = weiter(s);
    const f = duellFrage(s)!;
    expect(f.title).toBe('Wer war das?');
    expect(f.options).toHaveLength(4);
    const r = beantworteDuell(s, lifeContent, 0);
    expect(r.text).toContain('Volltreffer');
    expect(duell(r.state).punkte[1]).toBe(15);
    expect(weiter(r.state).character.log.some((l) => JSON.stringify(l).includes('Aufgeflogen'))).toBe(true);
  });

  it('Heirat, gemeinsames Kind und Scheidung gelten in beiden Leben', () => {
    let s = schirm(neu({ startAge: 25 }), null);
    setBand(s, 'paar');
    duell(s).naehe = 60;
    s = weiter(s);
    // Der andere erfährt es über die Post, hier von Hand.
    setBand(s, 'paar');
    s = beantragen(s, 'heirat').state;
    s = weiter(s);
    const ja = (x: GameState) => {
      const d = duell(x);
      d.fragen[0].wahl[0] = 's0';
      return beantworteDuell(x, lifeContent, 0).state;
    };
    s = ja(s);
    expect(mitspieler(s)?.role).toBe('ehepartner');
    s = autoScene(s, lifeContent, 'random', () => 0);
    s = weiter(s);
    expect(mitspieler(s)?.role).toBe('ehepartner');
    for (let i = 0; i < 12 && !living(s, 'kind').length; i++) {
      duell(s).genutzt = [];
      s = weiter(beantragen(s, 'kind').state);
      s = ja(s);
    }
    const kind = living(s, 'kind')[0];
    expect(kind).toBeDefined();
    s = weiter(s);
    expect(living(s, 'kind')[0]).toMatchObject({ firstName: kind.firstName, duell: kind.duell });
    s.character.money = 90_000;
    s = verlassen(s).state;
    expect(partnerOf(s)).toBeUndefined();
    const vorher = (JSON.parse(duell(s).andere) as GameState).character.money;
    s = weiter(s);
    expect(mitspieler(s)?.role).toBe('ex');
    expect(s.character.money).toBeGreaterThan(vorher);
  });

  it('ganze Duelle laufen durch, bis beide tot sind oder das Schlussalter erreicht ist', () => {
    for (const seed of [1, 2]) {
      const s = spiele(seed, { startAge: 16, takt: 5 });
      expect(duell(s).schirm, `Seed ${seed}`).toBe('ergebnis');
      expect(duellVorbei(s)).toBe(true);
    }
    const s = spiele(3, { startAge: 0, takt: 2, ende: 30 });
    expect(s.character.age).toBeLessThanOrEqual(30);
    expect(duell(s).schirm).toBe('ergebnis');
  }, 60_000);
});
