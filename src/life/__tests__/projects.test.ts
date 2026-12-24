import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import achievementsProjekte from '../../content/de/achievements-projekte.json';
import {
  acceptRaceOffer,
  addCasinoGame,
  answerProjectPrompt,
  applyToAgency,
  autoScene,
  buildCasinoExtra,
  buyAnimals,
  buyLuxury,
  buyPiece,
  buyProperty,
  canRaiseRent,
  answerScene,
  boardMeeting,
  closeScene,
  currentScene,
  collectionOffers,
  dissolveMovement,
  evictTenant,
  evictionCost,
  filmPlanCheck,
  foundFilmCompany,
  foundFoundation,
  foundMovement,
  forceProjectMoment,
  holdGathering,
  investInPitch,
  meetFounders,
  life,
  lifeAgeUp,
  living,
  luxurySaleQuote,
  missionOptions,
  MUSIC,
  netWorth,
  openCasino,
  openMuseum,
  openZoo,
  peekAgent,
  peekCasino,
  peekCollection,
  peekFilm,
  peekLuxury,
  peekMovement,
  peekMusic,
  peekRacing,
  peekStartups,
  peekZoo,
  pickApplicant,
  projectKinds,
  projectMomentFits,
  projectPrompt,
  projectTiles,
  raiseRent,
  richRank,
  runMission,
  sellLuxury,
  sellZoo,
  setLetting,
  setMovementSetting,
  speciesOptions,
  startFilm,
  startKarting,
  startLife,
  startMusic,
  sellStake,
  startupPitches,
  topUp,
  topUpSteps,
  tenantApplicants,
  toggleMovementRule,
  yearProjects,
  type ProjectKind,
} from '..';
import { gruendeStaat } from '../staat-aktionen';
import { withRng } from '../util';
import { extraWealth } from '../hooks';

function adult(seed = 7, age = 35, money = 0): GameState {
  const s = startLife(content, { seed, countryId: 'DE' });
  s.character.age = age;
  s.character.money = money;
  s.character.stats = { happiness: 70, smarts: 70, looks: 60, health: 85, fitness: 70 };
  return s;
}

type Data = Record<string, any>;
const L = (s: GameState) => life(s) as unknown as Data;

/** Ein Leben, in dem jedes Projekt läuft. */
function everything(seed = 7): GameState {
  let s = adult(seed, 40, 900_000_000);
  s = openZoo(s, 2, '').state;
  for (const [id, n] of [['loewe', 3], ['pinguin', 8], ['erdmaennchen', 5], ['zebra', 4], ['schneeleopard', 2], ['nilpferd', 2]] as const) {
    const r = buyAnimals(s, id, n);
    if (r.success) s = r.state;
  }
  s = openCasino(s, 2, '').state;
  for (const g of ['blackjack', 'automat', 'roulette']) {
    const r = addCasinoGame(s, g, 3);
    if (r.success) s = r.state;
  }
  s = buildCasinoExtra(s, 'buehne').state;
  const offers = collectionOffers(s);
  s = offers.state;
  for (const o of offers.offers.slice(0, 4)) s = buyPiece(s, content, o.uid).state;
  s = openMuseum(s, 1, '').state;
  s = foundMovement(s, 'glaube', '').state;
  s = startFilm(s, { genre: 'drama', budget: 0, cast: 'neu', script: 'eigen', title: '' }).state;
  const p = startupPitches(s)[0];
  s = investInPitch(s, p.uid, p.ticketMin).state;
  s = buyLuxury(s, 'motoryacht').state;
  s = buyLuxury(s, 'insel').state;
  s = foundFoundation(s, 'bildung', 20_000_000).state;
  s = gruendeStaat(s, { name: 'Testland', land: 'festung', form: 'republik', flag: { m: 'quer3', c: ['b3322c', 'e3b23c', '1d2129'], e: 'star' }, motto: 's1' }).state;
  s = buyProperty(s, content, 'wohnung_klein', { financing: 'bar', moveIn: false }).state;
  const home = L(s).assets.homes.at(-1);
  s = setLetting(s, home.uid, 'markt').state;
  s = pickApplicant(s, home.uid, 0).state;
  return s;
}

function racer(seed = 5): GameState {
  let s = adult(seed, 8, 0);
  s = startKarting(s).state;
  return s;
}

function spy(seed = 5): GameState {
  let s = adult(seed, 25, 50_000);
  s.character.stats.smarts = 95;
  s.character.stats.fitness = 80;
  for (let t = 0; t < 8 && peekAgent(s)?.stage !== 'dienst'; t++) {
    s = applyToAgency(s, 'aussen').state;
    s.character.age++;
  }
  return s;
}

/** Eine Band mit Song, Album, Vertrag und Fans. */
function musician(solo = false): GameState {
  const s = startMusic(adult(5, 30, 1_000_000), content, { genre: 'rock', part: 'gesang', name: 'Testkapelle', solo }).state;
  const m = peekMusic(s)!;
  m.songs = [1, 2, 3, 5, 6].map((id) => ({ id, title: `Lied ${id}`, theme: 'party', q: 70, age: 30, ...(id < 3 ? { out: 30, pos: 5 } : {}) }));
  m.albums = [{ id: 4, title: 'Platte', band: m.name, age: 30, critics: 30, sales: 9000, tracks: [70, 70] }];
  Object.assign(m, { fans: 5_000_000, peak: 5_000_000, best: 5, stress: 60, deal: { label: MUSIC.labels.find((l) => l.kind === 'hai')!.id, share: 0.1, push: 100, albums: 2, open: 1000, since: 30 } });
  return s;
}

/** Bringt den Stand so hin, dass die Bedingungen eines Moments erfüllt sind (nur für diesen Test). */
function satisfy(base: GameState, kind: string, when: Data = {}): GameState {
  let s = structuredClone(base);
  if (kind === 'rennsport') s = racer();
  if (kind === 'agent') s = spy();
  if (kind === 'musik') s = musician(!!when.solo);
  const st = L(s).staat?.jetzt;
  const zoo = L(s).zoo, cas = L(s).casino, col = L(s).sammlung, mov = L(s).bewegung, film = L(s).film;
  for (const [key, v] of Object.entries(when)) {
    switch (`${kind}:${key}`) {
      case 'zoo:births': zoo.bornLast = ['pinguin']; break;
      case 'zoo:maxWelfare': for (const a of zoo.animals) a.welfare = 40; break;
      case 'zoo:minVisitors': zoo.years.push([s.character.age, Number(v) + 1, 0, 0]); break;
      case 'zoo:minRep': zoo.rep = Math.max(zoo.rep, Number(v)); break;
      case 'zoo:care': zoo.care = (v as string[])[0]; break;
      case 'zoo:threatened': zoo.animals.push({ id: 'roter_panda', count: 2, welfare: 70 }); break;
      case 'casino:legal': if (!v) { L(s).casino = null; s = openCasino(s, 0, '').state; } break;
      case 'casino:maxSize': if (cas.size > Number(v)) { L(s).casino = null; s = openCasino(s, Number(v), '').state; s = addCasinoGame(s, 'automat', 1).state; } break;
      case 'casino:maxSecurity': L(s).casino.security = v; break;
      case 'casino:game': if (!(cas.games[String(v)] > 0)) L(s).casino.games[String(v)] = 1; break;
      case 'sammlung:shownDubious': col.pieces[0].prov = 'unklar'; col.pieces[0].shown = true; break;
      case 'sammlung:ownsDubious': col.pieces[0].prov = 'unklar'; break;
      case 'sammlung:shownUnchecked': col.pieces[0].shown = true; col.pieces[0].appraised = false; break;
      case 'sammlung:pieceValue': col.pieces[0].value = Number(v) * 3; col.pieces[0].genuine = true; col.pieces[0].appraised = true; break;
      case 'sammlung:blackMarket': col.blackMarket = !!v; break;
      case 'sammlung:noBlackMarket': col.blackMarket = !v; break;
      case 'sammlung:minRep': col.museum.rep = Number(v) + 1; break;
      case 'sammlung:maxSecurity': col.museum.security = v; break;
      case 'bewegung:minMembers': mov.members = Math.max(mov.members, Number(v)); break;
      case 'bewegung:maxDevotion': mov.devotion = Number(v); break;
      case 'bewegung:minSuspicion': mov.suspicion = Number(v) + 1; break;
      case 'bewegung:minPlace': mov.place = Number(v); break;
      case 'bewegung:minDues': mov.dues = 'zehnt'; break;
      case 'bewegung:rule': mov.rules.push(v); break;
      case 'musik:maxFans': peekMusic(s)!.fans = Math.min(peekMusic(s)!.fans, Number(v)); break;
      case 'musik:vertrag': if (!v) peekMusic(s)!.deal = null; break;
      case 'musik:hai': if (!v) peekMusic(s)!.deal!.label = MUSIC.labels.find((l) => l.kind !== 'hai')!.id; break;
      case 'film:cast': film.current.cast = v; break;
      case 'film:minBudget': film.current.budget = Math.max(film.current.budget, Number(v)); break;
      case 'film:lastFlop': case 'film:lastHit': {
        const done = { ...film.current, flop: key === 'lastFlop', hit: key === 'lastHit', quality: 50, critics: 50, box: 1000, startAge: s.character.age - 1 };
        film.films.push(done);
        film.current = null;
        film.sequel = null;
        break;
      }
      case 'film:minRep': film.rep = Number(v) + 1; break;
      case 'rennsport:minSeries': L(s).rennsport.series = ['kart_regio', 'kart_national', 'junior', 'touren', 'langstrecke'][Number(v)]; break;
      case 'rennsport:paying': s.character.age = 19; L(s).rennsport.salary = 0; L(s).rennsport.series = 'junior'; break;
      case 'rennsport:minResult': L(s).rennsport.seasons.push({ age: s.character.age, series: L(s).rennsport.series, team: 'mitte', pos: 3 }); break;
      case 'rennsport:injured': L(s).rennsport.injured = 1; break;
      case 'agent:minRank': L(s).agent.rank = Math.max(L(s).agent.rank, Number(v)); break;
      case 'agent:double': L(s).agent.double = !!v; break;
      case 'agent:maxCover': L(s).agent.cover = Number(v); break;
      case 'agent:minSuccess': L(s).agent.success = Number(v); break;
      case 'agent:partner': L(s).people = L(s).people ?? []; break;
      case 'beteiligungen:holdings': case 'beteiligungen:minStage':
        for (const h of L(s).startups.holdings) { h.since = s.character.age - 2; h.stage = Math.max(h.stage, 1); }
        break;
      case 'luxus:minItems': break;
      case 'staat:nb': {
        const w = v as { minRel?: number; maxRel?: number; minZoff?: number };
        for (const n of st.nb) { n.rel = w.minRel ?? w.maxRel ?? 0; n.zoff = w.minZoff ?? 0; }
        break;
      }
      case 'staat:minJahre': st.since = s.character.age - Number(v); break;
      case 'staat:maxHeimat': st.heimat = Number(v); break;
      case 'staat:minRecog': case 'staat:maxRecog': st.recog = Number(v); break;
      case 'staat:minPop': st.pop = Math.max(st.pop, Number(v)); break;
      case 'staat:minister': case 'staat:minister2': {
        const leute = living(s).filter((p) => p.firstName);
        st.cabinet = { aussen: leute[0].id, kasse: leute[1].id };
        break;
      }
      case 'staat:eigenes': st.own = [{ w: 'moewen', t: 'gruss', f: 'geld', nr: 1 }]; break;
      case 'staat:amt': L(s).politics = { ...(L(s).politics ?? {}), history: [], office: { id: 'praesident' } }; break;
      case 'luxus:listed': s.character.money = 90_000_000_000; break;
      case 'vermieter:maxQuality': for (const h of L(s).assets.homes) if (h.tenant) h.tenant.quality = Number(v); break;
      case 'vermieter:minQuality': for (const h of L(s).assets.homes) if (h.tenant) h.tenant.quality = Number(v) + 5; break;
      case 'vermieter:minYears': for (const h of L(s).assets.homes) if (h.tenant) h.tenant.sinceAge = s.character.age - Number(v) - 1; break;
      case 'vermieter:trait': for (const h of L(s).assets.homes) if (h.tenant) h.tenant.trait = (v as string[])[0]; break;
      case 'vermieter:maxCondition': for (const h of L(s).assets.homes) if (h.tenant) h.condition = Number(v) - 5; break;
    }
  }
  return s;
}

const LEFTOVER = /\{[a-z_]+\}/;

describe('Lebensprojekte: Momente', () => {
  const base = everything();
  const kinds = projectKinds();

  it('alle Arten sind angemeldet und im Reiter sichtbar', () => {
    const ids = kinds.map((k) => k.id).sort();
    expect(ids).toEqual(['agent', 'beteiligungen', 'bewegung', 'casino', 'film', 'luxus', 'musik', 'rennsport', 'sammlung', 'staat', 'vermieter', 'zoo']);
    const tiles = projectTiles(base);
    expect(tiles.length).toBe(kinds.length);
    expect(tiles.filter((t) => t.status).length).toBeGreaterThanOrEqual(7);
  });

  for (const kind of projectKinds() as ProjectKind[]) {
    it(`${kind.id}: jeder Moment lässt sich erreichen und jede Antwort auflösen`, () => {
      for (const def of kind.moments) {
        const s = satisfy(base, kind.id, def.when as Data);
        if (kind.id === 'agent' && (def.when as Data)?.partner) {
          // Ohne Partner taucht der Moment nicht auf; mit Partner schon.
          expect(projectMomentFits(s, kind.id, def.id)).toBe(false);
          continue;
        }
        expect(projectMomentFits(s, kind.id, def.id), `${def.id} ${JSON.stringify(def.when)}`).toBe(true);
        const opened = forceProjectMoment(s, kind.id, def.id);
        const prompt = projectPrompt(opened)!;
        expect(prompt.text).not.toMatch(LEFTOVER);
        expect(prompt.title).not.toMatch(LEFTOVER);
        expect(prompt.options.length).toBeGreaterThan(0);
        for (const o of prompt.options) expect(o.label).not.toMatch(LEFTOVER);
        for (let i = 0; i < prompt.options.length; i++) {
          const r = answerProjectPrompt(opened, content, i);
          expect(r.text).not.toMatch(LEFTOVER);
          expect(projectPrompt(r.state)).toBeNull();
          expect(Number.isFinite(r.state.character.money)).toBe(true);
        }
      }
    });
  }

  it('offene Entscheidungen werden beim Jahreswechsel mit dem Standard aufgelöst', () => {
    const opened = forceProjectMoment(base, 'zoo', 'zoo_hitze');
    const next = structuredClone(opened);
    withRng(next, (rng) => yearProjects(next, content, rng, next.character.age + 1));
    const first = projectPrompt(next);
    expect(first?.title === projectPrompt(opened)!.title && first?.text === projectPrompt(opened)!.text).toBe(false);
  });
});

describe('Lebensprojekte: Abläufe', () => {
  it('Zoo: Kauf kostet Geld, Tiere brauchen Platz, Verkauf bringt etwas zurück', () => {
    let s = adult(3, 30, 5_000_000);
    s = openZoo(s, 0, 'Testzoo').state;
    const z = peekZoo(s)!;
    expect(s.character.money).toBeLessThan(5_000_000);
    const before = s.character.money;
    const option = speciesOptions(s).find((o) => o.eligible)!;
    s = buyAnimals(s, option.def.id, 1).state;
    expect(s.character.money).toBeLessThan(before);
    expect(peekZoo(s)!.animals.length).toBe(1);
    const money = s.character.money;
    s = sellZoo(s).state;
    expect(peekZoo(s)).toBeNull();
    expect(s.character.money).toBeGreaterThan(money);
    expect(z.name).toBe('Testzoo');
  });

  it('Casino: ohne Konzession ist das Hinterzimmer illegal', () => {
    let s = adult(3, 30, 2_000_000);
    s = openCasino(s, 0, '').state;
    expect(peekCasino(s)!.licensed).toBe(false);
  });

  it('Sammlung: Stücke landen in der Sammlung und zählen zum Vermögen', () => {
    let s = adult(4, 40, 5_000_000);
    const r = collectionOffers(s);
    s = r.state;
    const before = netWorth(s);
    s = buyPiece(s, content, r.offers[0].uid).state;
    expect(peekCollection(s)!.pieces.length).toBe(1);
    expect(extraWealth(s)).toBeGreaterThan(0);
    expect(netWorth(s)).toBeLessThan(before + 1);
  });

  it('Bewegung: Kasse gehört nicht dir, Auflösen gibt sie weg', () => {
    let s = adult(5, 30, 100_000);
    s = foundMovement(s, 'achtsamkeit', 'Stiller Kreis').state;
    s = setMovementSetting(s, 'dues', 'beitrag').state;
    s = toggleMovementRule(s, 'morgen').state;
    L(s).bewegung.members = 400;
    L(s).bewegung.treasury = 50_000;
    expect(extraWealth(s)).toBe(0);
    const money = s.character.money;
    s = holdGathering(s).state;
    expect(peekMovement(s)!.treasury).toBeLessThan(50_000);
    s = dissolveMovement(s).state;
    expect(peekMovement(s)).toBeNull();
    expect(s.character.money).toBeLessThanOrEqual(money);
  });

  it('Film: Kurzfilm aus eigener Tasche, große Budgets erst mit Ruf und Firma', () => {
    let s = adult(6, 20, 50_000);
    const small = filmPlanCheck(s, { genre: 'drama', budget: 0, cast: 'neu', script: 'eigen', title: '' });
    expect(small.ok).toBe(true);
    expect(small.self).toBe(true);
    const big = filmPlanCheck(s, { genre: 'action', budget: 3, cast: 'stars', script: 'kauf', title: '' });
    expect(big.ok).toBe(false);
    expect(foundFilmCompany(s).success).toBe(false);
    s = startFilm(s, { genre: 'drama', budget: 0, cast: 'neu', script: 'eigen', title: '' }).state;
    expect(peekFilm(s)!.current).not.toBeNull();
  });

  it('Rennsport: Kart ab 8, als Erwachsener ist es zu spät', () => {
    const kart = racer();
    expect(peekRacing(kart)!.stage).toBe('frei');
    expect(peekRacing(kart)!.offers.length).toBeGreaterThan(0);
    expect(peekRacing(acceptRaceOffer(kart, peekRacing(kart)!.offers[0].id).state)!.stage).toBe('aktiv');
    expect(startKarting(adult(5, 30, 1_000_000)).success).toBe(false);
  });

  it('Geheimdienst: kluge Köpfe kommen rein, Einsätze sind begrenzt', () => {
    const s0 = spy();
    expect(peekAgent(s0)!.stage).toBe('dienst');
    let s = s0;
    const opts = missionOptions(s);
    expect(opts.length).toBeGreaterThan(0);
    for (let k = 0; k < 2; k++) {
      const o = missionOptions(s)[0];
      if (!o) break;
      s = runMission(s, o.mission.id, o.approaches[0].id).state;
    }
    expect(peekAgent(s)!.missions).toBe(2);
    const third = missionOptions(s)[0];
    if (third) expect(runMission(s, third.mission.id, third.approaches[0].id).success).toBe(false);
    const dumb = adult(9, 25, 0);
    dumb.character.stats.smarts = 30;
    expect(applyToAgency(dumb, 'aussen').success).toBe(false);
  });

  it('Vermieter: Bewerber sind je Jahr fest, Mieter haben Namen, Erhöhung alle drei Jahre', () => {
    let s = adult(8, 40, 3_000_000);
    s = buyProperty(s, content, 'wohnung_klein', { financing: 'bar', moveIn: false }).state;
    const h = L(s).assets.homes.at(-1);
    s = setLetting(s, h.uid, 'markt').state;
    const a1 = tenantApplicants(s, h.uid);
    const a2 = tenantApplicants(s, h.uid);
    expect(a1.length).toBeGreaterThanOrEqual(2);
    expect(a1.map((a) => a.name)).toEqual(a2.map((a) => a.name));
    s = pickApplicant(s, h.uid, 1).state;
    const home = L(s).assets.homes.find((x: Data) => x.uid === h.uid);
    expect(home.tenant.name).toBe(a1[1].name);
    expect(canRaiseRent(s, home)).toBe(false);
    s.character.age += 3;
    const ready = L(s).assets.homes.find((x: Data) => x.uid === h.uid);
    expect(canRaiseRent(s, ready)).toBe(true);
    s = raiseRent(s, h.uid).state;
    expect(L(s).assets.homes.find((x: Data) => x.uid === h.uid).tenant.bump).toBeCloseTo(0.05);
    const cost = evictionCost(s, L(s).assets.homes.find((x: Data) => x.uid === h.uid));
    const money = s.character.money;
    s = evictTenant(s, h.uid).state;
    expect(L(s).assets.homes.find((x: Data) => x.uid === h.uid).tenant ?? null).toBeNull();
    expect(s.character.money).toBe(money - cost);
  });

  it('Beteiligungen: Gründer treffen, einsteigen, Beirat, nachlegen, verkaufen', () => {
    const talk = (x: GameState) => { while (!currentScene(x)!.result) x = answerScene(x, content, 0); return closeScene(x, content); };
    let s = adult(10, 35, 10_000_000);
    const p = startupPitches(s)[0];
    s = talk(meetFounders(s, content, p.uid).state);
    const met = startupPitches(s).find((x) => x.uid === p.uid)!;
    expect(met.met).toBe(true);
    s = investInPitch(s, p.uid, p.ticketMin).state;
    expect(peekStartups(s)!.holdings.length).toBe(1);
    expect(extraWealth(s)).toBeGreaterThan(0);
    expect(startupPitches(s).some((x) => x.uid === p.uid)).toBe(false);
    expect(sellStake(s, p.uid).success).toBe(false);
    s = talk(boardMeeting(s, content, p.uid).state);
    expect(boardMeeting(s, content, p.uid).success).toBe(false);
    const h = peekStartups(s)!.holdings[0];
    const more = topUp(s, p.uid, topUpSteps(s, h)[0]).state;
    expect(peekStartups(more)!.holdings[0].stake).toBeGreaterThan(h.stake);
    more.character.age += 1;
    expect(sellStake(more, p.uid).success).toBe(true);
  });

  it('Luxus: kaufen, verkaufen mit Abschlag, Stiftung gehört nicht mehr dir, Reichenliste', () => {
    let s = adult(11, 50, 200_000_000);
    s = buyLuxury(s, 'motoryacht').state;
    const item = peekLuxury(s)!.items[0];
    expect(luxurySaleQuote(item)).toBeLessThan(item.paid);
    s = sellLuxury(s, item.uid).state;
    expect(peekLuxury(s)!.items.length).toBe(0);
    const before = netWorth(s);
    s = foundFoundation(s, 'umwelt', 50_000_000).state;
    expect(netWorth(s)).toBeLessThan(before - 49_000_000);
    const { list } = richRank(s);
    expect(list.length).toBe(100);
    expect(new Set(list.map((x) => x.name)).size).toBe(100);
    s.character.money = 200_000_000_000;
    expect(richRank(s).rank).toBe(1);
  });
});

describe('Lebensprojekte: Erfolge und ganzes Leben', () => {
  it('jedes Projekt-Erfolgs-Flag wird irgendwo im Code gesetzt', async () => {
    const files = import.meta.glob('../*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const code = Object.values(files).join('\n');
    const json = import.meta.glob('../../content/de/projects-*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const data = Object.values(json).join('\n');
    const missing: string[] = [];
    for (const a of (achievementsProjekte as { achievements: { id: string; when: { flag?: string } }[] }).achievements) {
      const flag = a.when.flag;
      if (!flag) continue;
      if (!code.includes(`'${flag}'`) && !data.includes(`"${flag}"`)) missing.push(`${a.id}:${flag}`);
    }
    expect(missing).toEqual([]);
  });

  it('ein Leben mit allen Projekten läuft 25 Jahre ohne Fehler', () => {
    let s = everything(21);
    for (let y = 0; y < 25 && s.character.alive; y++) {
      s = lifeAgeUp(s, catalog, content).state;
      if (life(s).scene) s = closeScene(autoScene(s, content, 'first'));
      const open = pendingChoices(s, catalog);
      if (open) s = choose(s, catalog, open.choices[0].index).state;
      if (projectPrompt(s)) s = answerProjectPrompt(s, content, projectPrompt(s)!.defaultIndex).state;
      expect(Number.isFinite(s.character.money)).toBe(true);
      expect(Number.isFinite(netWorth(s))).toBe(true);
    }
  });
});
