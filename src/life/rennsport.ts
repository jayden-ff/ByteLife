import type { GameState, Rng } from '../core';
import racingRaw from '../content/de/projects-racing.json';
import { fameScore, registerFameSource, registerOwnCareer, registerYearHook } from './hooks';
import { enterOwnJob, inOwnJob, leaveOwnJob, updateOwnJob } from './own-job';
import { payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Motorsport (Reiter ✨ Projekte → 🏎️ Motorsport). Daten: content/de/projects-racing.json. Job „rennfahrer“, sobald
 * ein Team Gehalt zahlt (eigene Logik über registerOwnCareer).
 *
 * Modell (gerundet, bitte prüfen):
 * - Leistung einer Saison = Können × Talent + Auto des Teams + (Fitness − 50)/10 + Momente × 3 + Zufall (σ 7).
 *   19 Gegner: Stärke der Serie + Auto (je ein Drittel Spitze, Mitte, hinten) + Zufall (σ 7). Platz = 1 + Gegner davor.
 * - Können wächst je Saison um 5 × (1 − Können/95), +1,5 in einer stärkeren Serie, +1 bis 18; ab 33 sinkt es. Talent (0,85 bis 1,15) kommt aus dem Seed.
 * - Kosten: Kart zahlt bis 18 die Familie, dazu bis 30.000 € je Saison für andere Serien. Danach kostet ein Cockpit (Serie × Team) minus Sponsorgeld, das an
 *   Platz, Aussehen und Bekanntheit hängt (bis 90 %). Bezahlte Cockpits gibt es in Formel Prima nur im Spitzenteam,
 *   in Grand-Prix-Weltserie, Tourenwagen und Langstrecke immer; Gehalt × Team × (1 + 0,3 je Titel, höchstens 5).
 * - Unfälle: 7 % je Saison (Gesundheit −5 bis −25), 1,2 % schwer (eine Saison Pause).
 * - Angebote kommen nach jeder Saison: Aufstieg ab Platz 5 (mit Geld ab 8), in die Weltserie nur als Erster oder Zweiter bis 27.
 */

const RACE = localize(racingRaw, ['teamNames', 'sponsors']);
export type RaceSeries = (typeof RACE.series)[number] & { paidTop?: number; top?: boolean };
export type RaceTeam = (typeof RACE.teams)[number];
export const RACING_DATA = RACE;
export const RACING_MIN_AGE = 8;
const JOB = 'rennfahrer';
const FAMILY_SUPPORT = 30_000;

export interface RaceSeason {
  age: number;
  series: string;
  team: string;
  pos: number;
}

export interface RaceOffer {
  id: number;
  series: string;
  team: string;
  teamName: string;
  /** Eigenanteil pro Saison (nach Sponsor), 0 bei bezahlten Cockpits. */
  cost: number;
  salary: number;
  sponsor: number;
  years: number;
}

export interface RacingData {
  stage: 'aktiv' | 'frei' | 'ende';
  series: string;
  team: string;
  teamName: string;
  skill: number;
  talent: number;
  contractUntil: number;
  salary: number;
  seasons: RaceSeason[];
  titles: number;
  podiums: number;
  best: number;
  standing: number;
  resultMod: number;
  fameBonus: number;
  injured: number;
  bumpTeam: boolean;
  offers: RaceOffer[];
  nextOffer: number;
  lastYear: number;
  sponsorName: string;
}

export function peekRacing(state: GameState): RacingData | null {
  return ((state.extra.life as { rennsport?: RacingData } | undefined)?.rennsport ?? null) as RacingData | null;
}

const byId = <T extends { id: string }>(list: readonly T[], id: string): T => list.find((x) => x.id === id) ?? list[0];
export const raceSeries = (id: string) => byId(RACE.series as RaceSeries[], id);
export const raceTeam = (id: string) => byId(RACE.teams, id);
export const seriesIndex = (id: string) => RACE.series.findIndex((s) => s.id === id);
/** Berufsstufe (jobs.json rennfahrer) nach Bezahlung, nicht nach Reihenfolge der Serien. */
const JOB_LEVEL: Record<string, number> = { kart_regio: 0, kart_national: 1, junior: 2, nova: 3, prima: 4, touren: 5, langstrecke: 6, gp: 7 };
const jobLevel = (id: string) => JOB_LEVEL[id] ?? 0;
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

function hashTalent(state: GameState): number {
  const s = `${state.character.firstName}${state.character.lastName}${state.seed ?? ''}`;
  let h = 7;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 100_003;
  return 0.85 + (h % 31) / 100;
}

export function isRacingPro(state: GameState): boolean {
  return inOwnJob(state, JOB);
}

function teamNameFor(series: string, team: string, salt: number): string {
  const i = (seriesIndex(series) * 3 + RACE.teams.findIndex((t) => t.id === team) + salt) % RACE.teamNames.length;
  return RACE.teamNames[i];
}

function sponsorShare(state: GameState, r: RacingData | null, pos: number): number {
  const fame = fameScore(state);
  const looks = state.character.stats.looks;
  return clamp((12 - pos) / 14 + looks / 250 + fame / 200 + (r?.titles ?? 0) * 0.05, 0, 0.9);
}

function makeOffer(state: GameState, r: RacingData | null, seriesId: string, teamId: string, pos: number): RaceOffer | null {
  const s = raceSeries(seriesId);
  const t = raceTeam(teamId);
  const age = state.character.age;
  if (age < s.minAge || age > s.maxAge) return null;
  const titles = r?.titles ?? 0;
  let salary = s.salary > 0 ? price(state, s.salary * t.salary * (1 + Math.min(5, titles) * 0.3)) : 0;
  let cost = 0;
  let sponsor = 0;
  if (!salary && s.paidTop && teamId === 'spitze' && pos <= 3) salary = price(state, s.paidTop);
  if (!salary) {
    const full = price(state, s.cost * t.cost);
    sponsor = Math.round(full * sponsorShare(state, r, pos));
    cost = full - sponsor;
    // Bis 18 zahlt die Familie das Kartfahren und einen Teil darüber hinaus.
    if (age < 18) cost = seriesId.startsWith('kart') ? 0 : Math.max(0, cost - price(state, FAMILY_SUPPORT));
  }
  const salt = (r?.nextOffer ?? 0) + age;
  return { id: 0, series: s.id, team: t.id, teamName: teamNameFor(s.id, t.id, salt), cost: Math.round(cost), salary: Math.round(salary), sponsor, years: salary ? 2 : 1 };
}

/** Angebote nach einer Saison (oder für den Einstieg). */
function buildOffers(state: GameState, r: RacingData, pos: number) {
  const cur = raceSeries(r.series);
  const list: RaceOffer[] = [];
  const tier = pos <= 3 || r.bumpTeam ? 'spitze' : pos <= 10 ? 'mitte' : 'hinten';
  const push = (o: RaceOffer | null) => {
    if (!o || list.some((x) => x.series === o.series && x.team === o.team)) return;
    o.id = r.nextOffer++;
    list.push(o);
  };
  // Aufstieg
  const upLimit = cur.cost > 0 ? 8 : 5;
  if (pos <= upLimit) {
    for (const nid of cur.next) {
      const n = raceSeries(nid);
      if (seriesIndex(nid) < seriesIndex(r.series) && !n.top) continue;
      const t = pos <= 2 ? 'mitte' : 'hinten';
      if (n.top && (pos > 2 || state.character.age > 27) && !(r.bumpTeam && pos <= 4)) continue;
      push(makeOffer(state, r, nid, r.bumpTeam ? 'mitte' : t, pos));
    }
  }
  // Bleiben
  push(makeOffer(state, r, r.series, tier, pos));
  if (tier !== 'hinten') push(makeOffer(state, r, r.series, 'hinten', pos));
  r.bumpTeam = false;
  r.offers = list;
}

// ---------------------------------------------------------------------------
// Aktionen

export function startKarting(state: GameState) {
  if (peekRacing(state)) return { state, success: false, text: tr`Du fährst schon.` };
  const age = state.character.age;
  if (age < RACING_MIN_AGE) return { state, success: false, text: tr`Kartfahren ab ${RACING_MIN_AGE}.` };
  if (age > 25) return { state, success: false, text: tr`Für den Einstieg in den Rennsport ist es zu spät.` };
  const next = clone(state);
  const r: RacingData = {
    stage: 'frei',
    series: age <= 16 ? 'kart_regio' : 'kart_national',
    team: 'mitte',
    teamName: '',
    skill: 20 + next.character.stats.fitness / 10,
    talent: hashTalent(next),
    contractUntil: 0,
    salary: 0,
    seasons: [],
    titles: 0,
    podiums: 0,
    best: 99,
    standing: 50,
    resultMod: 0,
    fameBonus: 0,
    injured: 0,
    bumpTeam: false,
    offers: [],
    nextOffer: 1,
    lastYear: -1,
    sponsorName: '',
  };
  (life(next) as { rennsport?: RacingData }).rennsport = r;
  buildOffers(next, r, 10);
  if (age > 16) {
    // Späte Einsteiger beginnen in der Kart-Meisterschaft, ohne Familie als Geldgeber.
    r.offers = r.offers.filter((o) => o.series === 'kart_national');
  }
  setFlag(next, 'rennfahrer_kart', true);
  const text = tr`🛞 Dein erster Kart-Lehrgang. Helm auf, Visier runter: Du willst Rennen fahren.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function acceptRaceOffer(state: GameState, offerId: number) {
  const r0 = peekRacing(state);
  const o = r0?.offers.find((x) => x.id === offerId);
  if (!r0 || !o) return { state, success: false, text: tr`Das Angebot gibt es nicht mehr.` };
  if (o.cost > state.character.money) return { state, success: false, text: tr`Dafür fehlt dir das Geld.` };
  const next = clone(state);
  const r = peekRacing(next)!;
  const s = raceSeries(o.series);
  if (o.cost > 0) spend(next, 'rennsport', o.cost);
  r.series = o.series;
  r.team = o.team;
  r.teamName = o.teamName;
  r.salary = o.salary;
  r.contractUntil = next.character.age + o.years;
  r.stage = 'aktiv';
  r.offers = [];
  r.sponsorName = o.sponsor > 0 ? RACE.sponsors[(o.id * 5) % RACE.sponsors.length] : '';
  if (o.salary > 0) {
    const title = tr`Rennfahrer/in (${s.name})`;
    if (isRacingPro(next)) updateOwnJob(next, title, o.salary, jobLevel(o.series), o.teamName);
    else enterOwnJob(next, JOB, title, o.salary, jobLevel(o.series), o.teamName);
    setFlag(next, 'rennfahrer_profi', true);
  } else if (isRacingPro(next)) leaveOwnJob(next, JOB, 'gekündigt');
  const text = o.salary > 0
    ? tr`✍️ ${o.teamName} (${s.name}): ${o.years} Jahre, ${formatMoney(o.salary, next)} im Jahr.`
    : o.cost > 0
      ? tr`✍️ Cockpit bei ${o.teamName} (${s.name}). Eigenanteil ${formatMoney(o.cost, next)}${o.sponsor ? tr`, ${r.sponsorName} zahlt ${formatMoney(o.sponsor, next)}` : ''}.`
      : tr`✍️ Du startest für ${o.teamName} im ${s.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function retireRacing(state: GameState) {
  const r0 = peekRacing(state);
  if (!r0 || r0.stage === 'ende') return { state, success: false, text: '' };
  const next = clone(state);
  const r = peekRacing(next)!;
  r.stage = 'ende';
  r.offers = [];
  leaveOwnJob(next, JOB, 'karriereende');
  if (r.seasons.length >= 5) setFlag(next, 'ex_rennfahrer', true);
  const text = r.titles ? tr`🏁 Du hängst den Helm an den Nagel. ${r.titles} Titel, ${r.podiums} Podien.` : tr`🏁 Du hängst den Helm an den Nagel.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Saison

export function seasonPosition(state: GameState, r: RacingData, rng: Rng): number {
  const s = raceSeries(r.series);
  const t = raceTeam(r.team);
  const perf = r.skill * r.talent + t.car + (state.character.stats.fitness - 50) / 10 + r.resultMod * 3 + gauss(rng) * 7;
  let ahead = 0;
  for (let i = 0; i < 19; i++) {
    const car = RACE.teams[i % 3].car;
    if (s.level + car + gauss(rng) * 7 > perf) ahead++;
  }
  return ahead + 1;
}

function season(state: GameState, rng: Rng, age: number): number {
  const r = peekRacing(state);
  if (!r || r.lastYear === age) return 0;
  r.lastYear = age;
  if (r.stage === 'ende') return 0;
  // Alter: Können wächst, ab 33 sinkt es.
  if (age >= 33) r.skill = Math.max(0, r.skill - (age >= 37 ? 2.5 : 1.2));
  if (r.stage !== 'aktiv') {
    if (r.stage === 'frei' && !r.offers.length && age <= 45) buildOffers(state, r, 12);
    return 0;
  }
  const s = raceSeries(r.series);
  let gross = 0;
  if (r.injured > 0) {
    r.injured -= 1;
    log(state, tr`🩼 Du verpasst die Saison wegen deiner Verletzung.`, age);
  } else {
    const pos = seasonPosition(state, r, rng);
    r.seasons.push({ age, series: r.series, team: r.team, pos });
    if (r.seasons.length > 50) r.seasons.shift();
    r.best = Math.min(r.best, pos);
    if (pos <= 3) r.podiums += 1;
    r.skill = clamp(r.skill + 5 * (1 - r.skill / 95) + (s.level > r.skill ? 1.5 : 0) + (age < 18 ? 1 : 0), 0, 100);
    r.standing = clamp(Math.round(r.standing + (50 + (10 - pos) * 4 - r.standing) * 0.4), 0, 100);
    const prize = price(state, s.prize * Math.max(0, 11 - pos) / 10 + (pos === 1 ? s.prize * 3 : 0));
    if (prize > 0) {
      if (isRacingPro(state)) gross += Math.round(prize);
      else payProject(state, 'rennsport', prize);
    }
    if (pos === 1) {
      r.titles += 1;
      setFlag(state, s.id.startsWith('kart') ? 'kart_meister' : 'renn_meister', true);
      if (s.top) setFlag(state, 'gp_weltmeister', true);
      if (s.id === 'langstrecke') setFlag(state, 'langstrecke_sieger', true);
    }
    if (s.top) setFlag(state, 'grand_prix_fahrer', true);
    addStat(state, 'happiness', pos === 1 ? 8 : pos <= 3 ? 4 : pos >= 15 ? -2 : 0);
    log(state, pos === 1 ? tr`🏆 Meister im ${s.name}! Saison auf Platz 1 für ${r.teamName}.` : tr`${s.emoji} Saison im ${s.name}: Platz ${pos} von 20 für ${r.teamName}.`, age);
    // Unfälle
    if (rng.chance(0.012)) {
      r.injured = 1;
      addStat(state, 'health', -35);
      log(state, tr`🚑 Schwerer Unfall. Du überlebst, aber die nächste Saison ist gelaufen.`, age);
    } else if (rng.chance(0.07)) {
      addStat(state, 'health', -rng.int(5, 25));
      log(state, tr`💥 Heftiger Abflug in der Saison. Ein paar Wochen Reha.`, age);
    }
    r.resultMod = 0;
    if (age >= r.contractUntil) {
      r.stage = 'frei';
      buildOffers(state, r, pos);
    }
  }
  if (isRacingPro(state) && r.stage === 'frei') {
    // Vertrag ausgelaufen: Bis zur Unterschrift kein Gehalt.
    leaveOwnJob(state, JOB, 'gekündigt');
  }
  if (age > s.maxAge && r.stage === 'aktiv' && age >= r.contractUntil) r.stage = 'frei';
  r.fameBonus = Math.round(r.fameBonus * 0.7);
  return gross;
}

registerOwnCareer(JOB, {
  year: (state, _content, rng, age) => season(state, rng, age),
  promote: (state) => {
    const r = peekRacing(state);
    if (r) r.resultMod += 1;
    return true;
  },
  reason: () => tr`Läuft über den Reiter ✨ Projekte → 🏎️ Motorsport.`,
});

registerYearHook((state, _content, rng, age) => {
  if (!state.character.alive) return;
  season(state, rng, age);
});

// ---------------------------------------------------------------------------
// Anmeldung

registerProjectKind({
  id: 'rennsport',
  emoji: '🏎️',
  name: tr`Motorsport`,
  pitch: tr`Vom Kart bis zur Weltserie.`,
  minAge: RACING_MIN_AGE,
  order: 20,
  status: (s) => {
    const r = peekRacing(s);
    if (!r) return null;
    if (r.stage === 'ende') return tr`Karriere beendet · ${r.titles} Titel`;
    if (r.stage === 'frei') return tr`Ohne Cockpit`;
    return tr`${raceSeries(r.series).name}`;
  },
  active: (s) => peekRacing(s)?.stage === 'aktiv',
  amount: (s) => {
    const r = peekRacing(s);
    if (!r) return 0;
    const ser = raceSeries(r.series);
    return Math.max(price(s, 2_000), r.salary || price(s, ser.cost));
  },
  when: (s, key, v) => {
    const r = peekRacing(s);
    if (!r) return false;
    switch (key) {
      case 'minSeries': return seriesIndex(r.series) >= Number(v);
      case 'paying': return (!r.salary && raceSeries(r.series).cost > 0 && s.character.age >= 18) === !!v;
      case 'minResult': return r.seasons.length > 0 && r.seasons[r.seasons.length - 1].pos <= Number(v);
      case 'injured': return (r.injured > 0) === !!v;
      default: return undefined;
    }
  },
  fx: (s, key, v, rng) => {
    const r = peekRacing(s);
    if (!r) return;
    const n = Number(v);
    switch (key) {
      case 'result': r.resultMod += n; return;
      case 'standing': r.standing = clamp(r.standing + n, 0, 100); return;
      case 'fame': r.fameBonus = clamp(r.fameBonus + n * 2, 0, 40); return;
      case 'skill': r.skill = clamp(r.skill + n, 0, 100); return;
      case 'upgradeTeam': r.bumpTeam = true; return;
      case 'injury':
        if (rng.chance(n)) {
          addStat(s, 'health', -rng.int(8, 20));
          return tr`🚑 Du musst ins Krankenhaus.`;
        }
        return;
      default:
    }
  },
  moments: RACE.moments as unknown as ProjectMomentDef[],
});

registerFameSource((s) => {
  const r = peekRacing(s);
  if (!r || !r.seasons.length) return 0;
  const ser = raceSeries(r.series);
  const base = ser.top ? 45 : seriesIndex(r.series) >= 4 ? 22 : seriesIndex(r.series) >= 2 ? 8 : 2;
  const fade = r.stage === 'ende' ? 0.5 : 1;
  return Math.round((base + r.titles * (ser.top ? 12 : 3) + r.fameBonus) * fade);
});
registerLifeCondition('rennsport', (s, v) => {
  const r = peekRacing(s);
  if (typeof v === 'boolean') return (!!r && r.stage !== 'ende') === v;
  const w = v as { minSeries?: number; pro?: boolean };
  if (!r) return false;
  if (w.minSeries !== undefined && seriesIndex(r.series) < w.minSeries) return false;
  if (w.pro !== undefined && isRacingPro(s) !== w.pro) return false;
  return true;
});

export function racingYearForTests(state: GameState, _content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => season(next, rng, next.character.age));
  return next;
}
