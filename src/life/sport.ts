import { inRange, type GameState, type Range, Rng, type StatKey } from '../core';
import sportRaw from '../content/de/sport.json';
import { endJob } from './career';
import { advisorTier, book, registerContactBonus, registerFameSource, registerOwnCareer, registerYearHook } from './hooks';
import { genderTitle } from './gender';
import { people, playerGender } from './people';
import { registerPrompt, type PromptOption } from './prompts';
import { gauss, percent } from './random';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { currentScene, openScene, registerSceneKind, type SceneKind, type SceneStart, type SceneState } from './scenes';
import type { CurrentJob, LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, jahre, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Sportkarriere: Talent entdecken, Jugend, Profiligen, Transfers, Verletzungen, Nationalteam, Titel.
 * Inhalte in content/de/sport.json (Sportarten, Ligen, Verletzungen, erfundene Vereine), Szenen Probetraining
 * und Finale ebendort. Zustand in life(state).sport. Profis haben den Job "profisport" (jobs.json); dessen Jahr
 * rechnet dieses Modul (registerOwnCareer), nicht career.ts.
 *
 * Rechenweg (Annahmen, per Simulation geprüft, siehe src/sim/sport.test.ts):
 * - Talent (Potenzial) 15 bis 99 wird beim ersten Probetraining gewürfelt: 28 + 0,3 · Fitness + 0,12 · Gesundheit
 *   + Hobby-Können / 10 ± 12 (Normalverteilung). Stärke wächst bis zum Spitzenalter um 14 % des Abstands zum
 *   Talent pro Jahr (Extra-Training, Leistungszentrum und Internat mehr), danach sinkt sie mit jedem Jahr schneller.
 * - Stufen 0 bis 4 (Amateur, Regionalliga, Zweite Liga, Erste Liga, Spitzenklub; Einzelsport: Klassen bis Weltspitze).
 *   level ist die Stärke, ab der man dort Stammkraft ist. Saisonnote = 50 + 2,2 · (Stärke − level) + Form-Einfluss ± 7.
 * - Gehalt = Stufengehalt · Faktor der Sportart · Beliebtheit im Land · Qualität (0,5 bis 1,35), regional umgerechnet.
 * - Verletzungsrisiko pro Saison 10 % · Faktor der Sportart, steigt ab 28 und mit Extra-Training, sinkt mit Physio.
 * - Sponsoren ab Bekanntheit 30: 1,5 Mio. € · Bekanntheit² · Faktor der Sportart · Beliebtheit.
 */

// ---------------------------------------------------------------------------
// Inhalte

export type SportKind = 'team' | 'solo';

export interface SportDef {
  id: string;
  name: string;
  emoji: string;
  kind: SportKind;
  /** Hobby, das als Vorerfahrung zählt (hobbies.json). */
  hobby?: string;
  /** Berufsbezeichnung als Profi. */
  pro: string;
  skills: Partial<Record<StatKey, number>>;
  /** Frühestes Alter für einen Profivertrag. */
  minPro: number;
  /** Spitzenalter: Bis dahin wächst die Stärke, danach sinkt sie. */
  peak: number;
  /** Übliches Karriereende. */
  retire: number;
  /** Verletzungsfaktor (1 = Fußball). */
  injury: number;
  /** Gehaltsfaktor gegenüber Fußball. */
  pay: number;
  /** Spiele pro Saison (Mannschaftssport). */
  games?: number;
  stat: { label: string; per: [number, number] };
  /** Beliebtheit je Land (Gehälter, Sponsoren). Unter 0,25 gibt es keine Profiligen. */
  popularity: Record<string, number>;
  /** Stärke der Nationalmannschaft je Land, 0 bis 1. */
  nations: Record<string, number>;
}

export interface SportTierDef {
  name: string;
  emoji: string;
  level: number;
  /** Jahresgehalt in Euro auf deutschem Niveau (Fußball, Beliebtheit 1). */
  salary: number;
}

interface InjuryDef {
  id: string;
  name: string;
  emoji: string;
  weight: number;
  /** Anteil der Saison, der ausfällt. */
  out: number;
  /** Stärkeverlust. */
  skill: number;
  severe?: boolean;
  careerEnd?: number;
  health?: number;
  sports?: string[];
  minAge?: number;
}

interface SportContent {
  sports: SportDef[];
  tiers: Record<SportKind, SportTierDef[]>;
  clubs: { region: string; names: string[] }[];
  injuries: InjuryDef[];
  competitions: Record<SportKind, Record<'league' | 'cup' | 'continental' | 'world' | 'region' | 'games', string>>;
}

const DATA = localize(sportRaw) as unknown as SportContent;
export const SPORTS: SportDef[] = DATA.sports;
/** Szenen Probetraining und Finale, werden in content/index.ts zu lifeContent.scenes gelegt. */
export const SPORT_SCENES: unknown[] = (DATA as unknown as { scenes: unknown[] }).scenes;
export const MIN_POPULARITY = 0.25;
export const YOUTH_MIN_AGE = 6;
export const YOUTH_MAX_AGE = 18;
export const LATE_MAX_AGE = 24;
export const SPONSOR_BASE = 1_500_000;

export function sportDef(id: string | undefined): SportDef | undefined {
  return SPORTS.find((s) => s.id === id);
}

export function sportTiers(def: SportDef): SportTierDef[] {
  return DATA.tiers[def.kind];
}

export function competitionName(def: SportDef, key: keyof SportContent['competitions']['team']): string {
  return DATA.competitions[def.kind][key];
}

// ---------------------------------------------------------------------------
// Zustand

export type SportStage = 'jugend' | 'profi' | 'amateur' | 'ende';

export interface SportOffer {
  id: string;
  club?: string;
  tier: number;
  /** Bruttojahresgehalt in Landeswährung. */
  salary: number;
  years: number;
  /** Gilt bis zu diesem Alter. */
  untilAge: number;
  kind: 'profi' | 'verlaengerung' | 'wechsel';
}

export interface SportTitle {
  age: number;
  name: string;
  emoji: string;
  kind: 'liga' | 'pokal' | 'kontinental' | 'wm' | 'region' | 'weltspiele' | 'major' | 'aufstieg' | 'jugend' | 'national';
  medal?: 'gold' | 'silber' | 'bronze';
}

export interface SportSeason {
  age: number;
  tier: number;
  club?: string;
  games: number;
  stat: number;
  rating: number;
  role: string;
  place?: string;
  injury?: string;
}

export interface SportInjury {
  id: string;
  name: string;
  emoji: string;
  out: number;
  skill: number;
  careerEnd: number;
  severe: boolean;
  age: number;
  /** Behandlung steht noch aus (Entscheidung). */
  pending?: boolean;
}

export interface SportData {
  sportId: string;
  stage: SportStage;
  talent: number;
  skill: number;
  sinceAge: number;
  /** Verein (Mannschaftssport) oder Jugendverein. */
  club?: string;
  /** Stufe 0 bis 4: Liga des Vereins oder Klasse im Einzelsport. */
  tier: number;
  /** Jugend: 0 Verein, 1 Leistungszentrum, 2 Sportinternat. */
  academy: number;
  contractUntil?: number;
  /** Vertrag ist ausgelaufen, Entscheidung offen. */
  contractDue?: boolean;
  injury?: SportInjury | null;
  offers: SportOffer[];
  seasons: SportSeason[];
  titles: SportTitle[];
  /** Länderspiele. */
  caps: number;
  /** Tore, Punkte, Siege … je nach Sportart (stat.label). */
  goals: number;
  games: number;
  youthCaps?: number;
  nextTournament?: number;
  tournamentKind?: number;
  bannedUntil?: number;
  dopedUntil?: number;
  freeYears?: number;
  peakTier: number;
  everPro?: boolean;
  /** Handgeld, wird im nächsten Jahr als Brutto ausgezahlt. */
  bonus?: number;
  /** Sponsoren und Prämien im letzten Jahr (brutto). */
  lastSponsor?: number;
  lastPrize?: number;
  earned?: number;
  /** Was im laufenden Jahr gemacht wurde (wirkt auf die nächste Saison). */
  plan?: { extra?: boolean; physio?: boolean; mental?: boolean };
  /** [Alter, Stärke] für den Verlauf. */
  history: [number, number][];
  endAge?: number;
  /** Lebensjahr, für das der Jahreslauf schon gerechnet ist (Profi-Jahr vor dem allgemeinen Jahreslauf). */
  yearDone?: number;
  /** Davon im Jahr ausgezahltes Handgeld (für die Anzeige der Prämien). */
  bonusPaid?: number;
}

type SportLife = LifeData & { sport?: SportData | null; sportTalent?: Record<string, number> };

export function sportData(state: GameState): SportData | null {
  return (state.extra.life as SportLife | undefined)?.sport ?? null;
}

function setSport(state: GameState, sp: SportData | null) {
  (life(state) as SportLife).sport = sp;
}

export function isPro(state: GameState): boolean {
  return (state.extra.life as LifeData | undefined)?.job?.id === 'profisport';
}

const used = (state: GameState, id: string) => life(state).actionsThisYear.includes(id);

// ---------------------------------------------------------------------------
// Hilfen

function countryOf(state: GameState): string {
  return world.countryId(state);
}

export function popularity(state: GameState, def: SportDef): number {
  return def.popularity[countryOf(state)] ?? 0.4;
}

function nationStrength(state: GameState, def: SportDef): number {
  return def.nations[countryOf(state)] ?? 0.4;
}

const REGION: Record<string, string> = {
  DE: 'de', AT: 'de', CH: 'de', GB: 'en', AU: 'en', ZA: 'en', NG: 'en', IN: 'en', CA: 'us', US: 'us',
  FR: 'rom', IT: 'rom', ES: 'rom', MX: 'rom', BR: 'rom', AR: 'rom',
};

function clubPool(state: GameState, def: SportDef): string[] {
  const c = countryOf(state);
  let region = REGION[c] ?? 'int';
  // Nordamerikanische Ligen für Basketball, Eishockey und Baseball; Fußball dort mit „United“.
  if (region === 'us' && def.id === 'fussball') region = 'en';
  if (region !== 'us' && ['basketball', 'eishockey', 'baseball'].includes(def.id) && ['US', 'CA'].includes(c)) region = 'us';
  return DATA.clubs.find((x) => x.region === region)?.names ?? DATA.clubs[0].names;
}

function pickClub(state: GameState, def: SportDef, rng: Rng, avoid: (string | undefined)[] = []): string {
  const pool = clubPool(state, def).filter((n) => !avoid.includes(n));
  return rng.pick(pool.length ? pool : clubPool(state, def));
}

/** Stärke im Wettkampf: Fitness, Gesundheit, Doping. */
export function effectiveSkill(state: GameState, sp: SportData): number {
  const s = state.character.stats;
  let eff = sp.skill + (s.fitness - 60) / 8;
  if (s.health < 60) eff -= (60 - s.health) / 6;
  if (sp.dopedUntil !== undefined && state.character.age <= sp.dopedUntil) eff += 6;
  return eff;
}

/** Jahresgehalt in einer Stufe für diese Stärke (Landeswährung). */
export function tierSalary(state: GameState, def: SportDef, tier: number, eff: number): number {
  const t = sportTiers(def)[tier];
  const q = clamp(0.6 + (0.4 * (eff - t.level + 10)) / 25, 0.5, 1.35);
  return world.localWage(state, t.salary * def.pay * popularity(state, def) * q);
}

/** Job-Stufe für andere Module (Ruhm): 0 Nachwuchs, 1 Profi untere Ligen, 2 oberste Liga, 3 Weltklasse/Nationalteam. */
function jobLevel(sp: SportData, national: boolean): number {
  if (sp.tier >= 4 || (national && sp.tier >= 3)) return 3;
  if (sp.tier >= 3) return 2;
  return sp.tier >= 1 ? 1 : 0;
}

function jobTitle(state: GameState, def: SportDef, sp: SportData): string {
  return `${genderTitle(def.pro, playerGender(state))} · ${sportTiers(def)[sp.tier].name}`;
}

/** Talent-Sterne 1 bis 5 (Einschätzung der Trainer). */
export function talentStars(talent: number): number {
  return clamp(Math.ceil((talent - 15) / 13), 1, 5);
}

export function marketValue(state: GameState, sp: SportData): number {
  const j = life(state).job;
  if (!j || j.id !== 'profisport') return 0;
  const age = state.character.age;
  const f = age <= 21 ? 5 : age <= 24 ? 4 : age <= 27 ? 3.2 : age <= 30 ? 2.2 : age <= 33 ? 1.2 : 0.5;
  return Math.round((j.salary * f * (0.8 + sp.skill / 250)) / 1000) * 1000;
}

/** Weltranglistenplatz im Einzelsport. */
export function worldRank(sp: SportData): number {
  const bands: [number, number][] = [[800, 3000], [250, 800], [61, 250], [11, 60], [1, 10]];
  const [hi, lo] = bands[sp.tier] ?? bands[0];
  const r = clamp(((sp.seasons.at(-1)?.rating ?? 50) - 30) / 60, 0, 1);
  return Math.max(1, Math.round(hi - (hi - lo) * r));
}

function addTitle(state: GameState, sp: SportData, t: SportTitle) {
  sp.titles.push(t);
  if (['liga', 'pokal', 'kontinental', 'wm', 'region', 'weltspiele', 'major'].includes(t.kind) && (t.kind !== 'liga' || sp.tier >= 3)) setFlag(state, 'sport_titel', true);
  if (t.kind === 'wm' && (t.medal ?? 'gold') === 'gold') setFlag(state, 'sport_weltmeister', true);
  if (t.kind === 'weltspiele') {
    setFlag(state, 'sport_medaille_weltspiele', true);
    if (t.medal === 'gold') setFlag(state, 'sport_gold', true);
  }
  addStat(state, 'happiness', t.kind === 'aufstieg' || t.kind === 'jugend' ? 4 : 8);
}

// ---------------------------------------------------------------------------
// Talent und Probetraining

function hobbySkill(state: GameState, def: SportDef): number {
  if (!def.hobby) return 0;
  return life(state).hobbies?.find((h) => h.id === def.hobby)?.skill ?? 0;
}

/** Talent für eine Sportart: beim ersten Blick der Scouts gewürfelt, danach fest. */
function talentFor(state: GameState, def: SportDef, rng: Rng): number {
  const l = life(state) as SportLife;
  l.sportTalent ??= {};
  if (l.sportTalent[def.id] === undefined) {
    // Rechtsschief: die meisten Kinder sind Freizeitsportler, wenige echte Ausnahmetalente.
    const g = gauss(rng);
    l.sportTalent[def.id] = clamp(Math.round(talentBase(state, def) + 10 * g + 5 * Math.max(0, g) ** 2), 5, 99);
  }
  return l.sportTalent[def.id];
}

function talentBase(state: GameState, def: SportDef): number {
  const s = state.character.stats;
  return 10 + 0.15 * s.fitness + 0.06 * s.health + (def.skills.smarts ?? 0) * (s.smarts - 50) * 0.2 + hobbySkill(state, def) / 10;
}

/** Ohne Zufall geschätzte Talent-Einschätzung für die Anzeige der Chance (vor dem ersten Probetraining). */
function talentGuess(state: GameState, def: SportDef): number {
  return (life(state) as SportLife).sportTalent?.[def.id] ?? talentBase(state, def);
}

export interface SportOption {
  def: SportDef;
  popularity: number;
  eligible: boolean;
  reason?: string;
  /** Chance beim Probetraining (vor dem Gespräch), 0 bis 1. */
  chance: number;
  /** Jugend oder Erwachsene (Amateur mit Profichance). */
  path: 'jugend' | 'amateur' | 'profi';
}

export function canStartSport(state: GameState): string | null {
  const ch = state.character;
  const sp = sportData(state);
  if (!ch.alive) return tr`Die Figur lebt nicht mehr.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht in Haft.`;
  if (ch.age < YOUTH_MIN_AGE) return tr`Probetraining ab ${YOUTH_MIN_AGE}.`;
  if (sp && sp.stage !== 'ende' && sp.stage !== 'amateur') return tr`Du bist schon dabei.`;
  if (sp?.everPro) return tr`Deine Profikarriere ist vorbei.`;
  if (ch.age > LATE_MAX_AGE + 2) return tr`Für eine Profikarriere ist es zu spät. Sport bleibt ein Hobby.`;
  return null;
}

export function tryoutBaseChance(state: GameState, def: SportDef): number {
  const s = state.character.stats;
  const age = state.character.age;
  const talent = talentGuess(state, def);
  let p = 0.3 + (talent - 24) / 40 + (s.fitness - 50) / 200 + (hasFlag(state, 'nachwuchskader') && def.hobby && hobbySkill(state, def) > 0 ? 0.2 : 0);
  // Spätstarter haben es schwer.
  if (age > YOUTH_MAX_AGE) p *= 0.55;
  return clamp(p, 0.04, 0.9);
}

/** Amateur beim Probetraining eines Profivereins: zählt die aktuelle Stärke, nicht das Talent. */
function proTryoutChance(state: GameState, def: SportDef, sp: SportData): number {
  return clamp(0.25 + (effectiveSkill(state, sp) - sportTiers(def)[1].level) / 20, 0.04, 0.85);
}

export function sportOptions(state: GameState): SportOption[] {
  const block = canStartSport(state);
  const sp = sportData(state);
  const age = state.character.age;
  return SPORTS.map((def) => {
    const pop = popularity(state, def);
    const path: SportOption['path'] = sp?.stage === 'amateur' ? 'profi' : age <= YOUTH_MAX_AGE ? 'jugend' : 'amateur';
    let reason = block ?? undefined;
    if (!reason && pop < MIN_POPULARITY) reason = tr`In deinem Land kaum verbreitet, keine Profiligen.`;
    if (!reason && sp?.stage === 'amateur' && sp.sportId !== def.id) reason = tr`Du spielst schon ${sportDef(sp.sportId)?.name ?? ''}.`;
    if (!reason && used(state, `probetraining:${def.id}`)) reason = tr`Dieses Jahr schon zum Probetraining.`;
    if (!reason && sp?.stage === 'amateur' && age > LATE_MAX_AGE + 2) reason = tr`Zu alt für den Sprung zu den Profis.`;
    const need = sportTiers(def)[1].level - 8;
    if (!reason && path === 'profi' && sp && sp.skill < need) reason = tr`Für ein Profi-Probetraining fehlt dir noch Stärke (${sp.skill} von ${need}).`;
    const chance = reason ? 0 : path === 'profi' && sp ? proTryoutChance(state, def, sp) : tryoutBaseChance(state, def);
    return { def, popularity: pop, eligible: !reason, reason, chance, path };
  });
}

function sceneFlags(def: SportDef): Record<string, number> {
  return { solo: def.kind === 'solo' ? 1 : 0, fb: def.id === 'fussball' ? 1 : 0, tor: ['fussball', 'handball', 'eishockey'].includes(def.id) ? 1 : 0 };
}

const COACHES = ['Brandt', 'Keller', 'Novak', 'Santos', 'Rossi', 'Moreau', 'Becker', 'Okafor', 'Tanaka', 'Kowalski', 'Lindqvist', 'Herrera'];
function coachName(rng: Rng): string {
  return `${rng.chance(0.3) ? tr`Trainerin` : tr`Trainer`} ${rng.pick(COACHES)}`;
}

/** Probetraining als Szene. Erfolg: Jugendverein, Amateurverein oder (als Amateur) ein Profiangebot. */
export function startTryout(state: GameState, content: LifeContent, sportId: string): SceneStart {
  const opt = sportOptions(state).find((o) => o.def.id === sportId);
  if (!opt) throw new Error(`Unbekannte Sportart "${sportId}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push(`probetraining:${sportId}`);
  const def = opt.def;
  const text = withRng(next, (rng) => {
    const talent = talentFor(next, def, rng);
    // Mit bekanntem Talent rechnen (die Scouts sehen es).
    const sp0 = sportData(next);
    const base = opt.path === 'profi' && sp0 ? proTryoutChance(next, def, sp0) : tryoutBaseChance(next, def);
    const tierClub = opt.path === 'profi' ? 1 : 0;
    const club = pickClub(next, def, rng, [sportData(next)?.club]);
    const where = def.kind === 'team' ? club : tr`Landesstützpunkt`;
    openScene(next, content, rng, 'probetraining' as SceneKind, {
      sportId,
      path: opt.path,
      base,
      talent,
      tier: tierClub,
      employer: where,
      title: def.name,
      speaker: coachName(rng),
      ...sceneFlags(def),
    });
    return tr`${def.emoji} Einladung zum Probetraining bei ${where}!`;
  });
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

function newSport(state: GameState, def: SportDef, rng: Rng, stage: SportStage, club: string | undefined): SportData {
  const age = state.character.age;
  const talent = talentFor(state, def, rng);
  const s = state.character.stats;
  const start = clamp(Math.round(8 + s.fitness / 6 + hobbySkill(state, def) * 0.35 + Math.max(0, age - 6) * 2), 5, Math.max(10, talent - 5));
  return {
    sportId: def.id,
    stage,
    talent,
    skill: start,
    sinceAge: age,
    club,
    tier: 0,
    academy: talent >= 60 && stage === 'jugend' ? 1 : 0,
    offers: [],
    seasons: [],
    titles: [],
    caps: 0,
    goals: 0,
    games: 0,
    peakTier: 0,
    history: [[age, start]],
  };
}

registerSceneKind('probetraining' as SceneKind, {
  label: tr`Chance auf einen Platz`,
  chance: (_s, sc, perf) => clamp(Number(sc.ctx.base) * (0.35 + 1.3 * perf), 0.03, 0.95),
  finish: (state, _content, sc, perf, rng) => finishTryout(state, sc, perf, rng),
});

function finishTryout(state: GameState, sc: SceneState, perf: number, rng: Rng) {
  const def = sportDef(String(sc.ctx.sportId));
  const p = clamp(Number(sc.ctx.base) * (0.35 + 1.3 * perf), 0.03, 0.95);
  if (!def || !rng.chance(p)) {
    addStat(state, 'happiness', -3);
    const speaker = String(sc.ctx.speaker);
    const text = perf < 0.35 ? tr`Abgelehnt. „Vielleicht nächstes Jahr.“` : tr`Knapp abgelehnt. ${speaker} macht dir Mut, es wieder zu versuchen.`;
    log(state, text);
    return { text, emoji: '📭', good: false };
  }
  const path = String(sc.ctx.path);
  const club = String(sc.ctx.employer);
  addStat(state, 'happiness', 8);
  if (path === 'profi') {
    // Amateur mit Profi-Probetraining: Vertragsangebot in der untersten Profiliga.
    const sp = sportData(state)!;
    const offer = makeOffer(state, def, sp, rng, 1, 'profi', club);
    sp.offers = [offer, ...sp.offers.filter((o) => o.kind !== 'profi')].slice(0, 4);
    const text = tr`Angenommen! ${club} bietet dir einen Profivertrag an. Du findest ihn unter Arbeit bei „Sport“.`;
    log(state, text);
    return { text, emoji: '✍️', good: true };
  }
  const stage: SportStage = path === 'jugend' ? 'jugend' : 'amateur';
  const sp = newSport(state, def, rng, stage, def.kind === 'team' ? club : undefined);
  setSport(state, sp);
  setFlag(state, 'sportverein', true);
  const stars = '⭐'.repeat(talentStars(sp.talent));
  const text = stage === 'jugend'
    ? tr`Angenommen! Du spielst jetzt in der Jugend von ${club}. Die Trainer schätzen dein Talent: ${stars}`
    : tr`Angenommen! Du spielst jetzt bei ${club} in der Amateurliga. Mit guten Leistungen kommen Profiangebote. Talent: ${stars}`;
  log(state, text);
  return { text, emoji: def.emoji, good: true };
}

// ---------------------------------------------------------------------------
// Angebote

function makeOffer(state: GameState, def: SportDef, sp: SportData, rng: Rng, tier: number, kind: SportOffer['kind'], club?: string): SportOffer {
  const eff = effectiveSkill(state, sp);
  const salary = Math.round(tierSalary(state, def, tier, eff) * (0.9 + rng.next() * 0.35));
  const age = state.character.age;
  const years = clamp(rng.int(1, 4) + (age < 24 ? 1 : 0) - (age > 31 ? 2 : 0), 1, 5);
  return {
    id: `s${age}_${tier}_${rng.int(100, 999)}`,
    club: def.kind === 'team' ? (club ?? pickClub(state, def, rng, [sp.club])) : undefined,
    tier,
    salary,
    years,
    untilAge: age + 1,
    kind,
  };
}

/** Interesse von Vereinen: höhere Stufen nur bei passender Stärke. Höchstens max Angebote, beste zuerst. */
function scoutOffers(state: GameState, def: SportDef, sp: SportData, rng: Rng, max: number, minTier: number, kind: SportOffer['kind']): SportOffer[] {
  const eff = effectiveSkill(state, sp);
  const rating = sp.seasons.at(-1)?.rating ?? 50;
  const tiers = sportTiers(def);
  const out: SportOffer[] = [];
  for (let t = tiers.length - 1; t >= Math.max(1, minTier) && out.length < max; t--) {
    const p = clamp(0.05 + (eff - tiers[t].level) / 22 + (rating - 50) / 220, 0, 0.85);
    if (rng.chance(p)) out.push(makeOffer(state, def, sp, rng, t, kind));
  }
  return out;
}

export function acceptSportOffer(state: GameState, _content: LifeContent, offerId: string) {
  const sp0 = sportData(state);
  const o = sp0?.offers.find((x) => x.id === offerId);
  if (!sp0 || !o) throw new Error('Das Angebot gibt es nicht mehr.');
  if (hasFlag(state, 'inHaft')) return { state, success: false, text: tr`Nicht in Haft.` };
  const next = clone(state);
  const text = signOffer(next, sportData(next)!, o);
  return { state: next, success: true, text };
}

export function declineSportOffer(state: GameState, offerId: string) {
  const next = clone(state);
  const sp = sportData(next);
  if (!sp) return next;
  const o = sp.offers.find((x) => x.id === offerId);
  sp.offers = sp.offers.filter((x) => x.id !== offerId);
  if (o) log(next, o.club ? tr`Du lehnst das Angebot von ${o.club} ab.` : tr`Du lehnst das Angebot ab.`);
  return next;
}

/** Vertrag unterschreiben (verändert state). */
function signOffer(state: GameState, sp: SportData, o: SportOffer): string {
  const def = sportDef(sp.sportId)!;
  const l = life(state);
  const age = state.character.age;
  const before = l.job?.id === 'profisport' ? l.job : null;
  const tiers = sportTiers(def);
  sp.offers = [];
  sp.contractDue = false;
  sp.tier = o.tier;
  sp.club = o.club ?? sp.club;
  sp.contractUntil = age + o.years;
  sp.peakTier = Math.max(sp.peakTier, o.tier);
  sp.freeYears = 0;
  sp.stage = 'profi';
  sp.everPro = true;
  const title = jobTitle(state, def, sp);
  if (before) {
    // Wechsel oder Verlängerung: Stelle bleibt, Station kommt dazu.
    if (o.kind === 'wechsel' || before.employer !== sp.club || before.salary !== o.salary) {
      before.steps ??= [{ title: before.title, fromAge: before.sinceAge, salary: before.salary }];
      if (before.title !== title || before.employer !== sp.club) before.steps.push({ title, fromAge: age, salary: o.salary });
    }
    before.title = title;
    before.employer = sp.club;
    before.salary = o.salary;
    before.maxSalary = o.salary;
    before.level = jobLevel(sp, hasFlag(state, 'sport_nationalteam'));
    // Handgeld beim Wechsel (10 %) oder bei der Verlängerung (5 %).
    sp.bonus = (sp.bonus ?? 0) + Math.round(o.salary * (o.kind === 'verlaengerung' ? 0.05 : 0.1));
  } else {
    if (l.job) endJob(state, 'gekündigt');
    if (l.sideJob) l.sideJob = null;
    const job: CurrentJob = {
      id: 'profisport',
      title,
      salary: o.salary,
      maxSalary: o.salary,
      performance: 55,
      sinceAge: age,
      level: jobLevel(sp, hasFlag(state, 'sport_nationalteam')),
      levelSinceAge: age,
      employer: sp.club,
      steps: [{ title, fromAge: age, salary: o.salary }],
    };
    l.job = job;
    setFlag(state, 'hasJob', true);
    sp.bonus = (sp.bonus ?? 0) + Math.round(o.salary * 0.05);
  }
  setFlag(state, 'sport_profi', true);
  if (o.tier >= 4) setFlag(state, 'sport_star', true);
  addStat(state, 'happiness', o.kind === 'verlaengerung' ? 3 : 8);
  const where = def.kind === 'team' ? tr` bei ${sp.club} (${tiers[o.tier].name})` : tr` (${tiers[o.tier].name})`;
  const text = o.kind === 'verlaengerung'
    ? tr`✍️ Vertrag verlängert${where}: ${jahre(o.years)}, ${formatMoney(o.salary, state)} im Jahr.`
    : o.kind === 'profi' && !before
      ? tr`✍️ Dein erster Profivertrag${where}: ${jahre(o.years)}, ${formatMoney(o.salary, state)} im Jahr.`
      : tr`🔁 Wechsel perfekt${where}: ${jahre(o.years)}, ${formatMoney(o.salary, state)} im Jahr.`;
  log(state, text);
  return text;
}

// ---------------------------------------------------------------------------
// Aktionen (je einmal pro Lebensjahr)

export interface SportAction {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  enabled: boolean;
  reason?: string;
  cost?: number;
  chance?: number;
}

const INTERNAT_COST = 9000;
const TRAINER_COST = 2500;

export function sportActions(state: GameState): SportAction[] {
  const sp = sportData(state);
  const age = state.character.age;
  const out: SportAction[] = [];
  const blocked = hasFlag(state, 'inHaft') ? tr`Nicht in Haft.` : !state.character.alive ? tr`Nicht möglich.` : undefined;
  const slot = (id: string) => (used(state, `sport:${id}`) ? tr`Dieses Jahr schon gemacht.` : undefined);
  const add = (a: Omit<SportAction, 'enabled'>, reason?: string) => out.push({ ...a, enabled: !reason && !blocked, reason: reason ?? blocked });
  const active = sp && (sp.stage === 'jugend' || sp.stage === 'amateur' || (sp.stage === 'profi' && isPro(state)));
  if (sp && active) {
    add({ id: 'extra', emoji: '💪', label: tr`Extra-Training`, hint: tr`Mehr Fortschritt, aber höheres Verletzungsrisiko und weniger Freizeit.` }, slot('extra'));
    add({ id: 'physio', emoji: '🧘', label: tr`Regeneration und Physio`, hint: tr`Senkt das Verletzungsrisiko der nächsten Saison, stärkt die Gesundheit.` }, slot('physio'));
    add({ id: 'mental', emoji: '🧠', label: tr`Mentaltraining`, hint: tr`Bessere Form und Nerven in großen Spielen.` }, slot('mental'));
  }
  if (sp?.stage === 'profi' && isPro(state) && sportDef(sp.sportId)?.kind === 'team') {
    add({ id: 'wechsel', emoji: '🔁', label: tr`Wechselwunsch äußern`, hint: tr`Vereine dürfen dir Angebote machen. Im eigenen Verein sorgt das für Unruhe.` }, slot('wechsel'));
  }
  if (sp?.stage === 'jugend' && sp.academy < 2 && age >= 11 && age <= 17) {
    const cost = world.localPrice(state, INTERNAT_COST);
    const scholarship = sp.talent >= 58;
    const wealth = people(state).wealth;
    add(
      { id: 'internat', emoji: '🏫', label: tr`Ins Sportinternat`, hint: scholarship ? tr`Mit Stipendium: Training und Schule unter einem Dach. Deine Noten leiden nicht mehr.` : tr`Training und Schule unter einem Dach. Deine Eltern zahlen ${formatMoney(cost, state)} im Jahr.`, cost: scholarship ? 0 : cost },
      !scholarship && wealth === 'arm' ? tr`Zu teuer für deine Familie, und für ein Stipendium reicht das Talent nicht.` : undefined,
    );
  }
  if (age >= 18 && !isPro(state) && !hasFlag(state, 'trainerschein') && (sp || hasFlag(state, 'ex_profi'))) {
    const cost = world.localPrice(state, TRAINER_COST);
    const chance = clamp(0.5 + (state.character.stats.smarts - 50) / 100 + (sp?.everPro ? 0.2 : 0), 0.2, 0.95);
    add({ id: 'trainerschein', emoji: '📋', label: tr`Trainerschein machen`, hint: tr`Öffnet Jobs als Trainer/in. Kostet ${formatMoney(cost, state)}.`, cost, chance }, slot('trainerschein') ?? (state.character.money < cost ? tr`Zu teuer.` : undefined));
  }
  return out;
}

export function sportAction(state: GameState, _content: LifeContent, id: string) {
  const a = sportActions(state).find((x) => x.id === id);
  if (!a) throw new Error(`Aktion "${id}" gibt es gerade nicht.`);
  if (!a.enabled) return { state, success: false, text: a.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push(`sport:${id}`);
  const sp = sportData(next);
  const job = life(next).job;
  const text = withRng(next, (rng) => {
    switch (id) {
      case 'extra': {
        sp!.plan = { ...sp!.plan, extra: true };
        sp!.skill = clamp(sp!.skill + rng.int(1, 3), 1, Math.max(sp!.skill, sp!.talent + 6));
        addStat(next, 'fitness', rng.int(1, 3));
        addStat(next, 'happiness', -2);
        return tr`💪 Extraschichten im Training. Du wirst besser, aber der Körper ächzt.`;
      }
      case 'physio': {
        sp!.plan = { ...sp!.plan, physio: true };
        addStat(next, 'health', rng.int(1, 3));
        if (sp!.injury && !sp!.injury.pending) sp!.injury.out = Math.max(0, sp!.injury.out - 0.1);
        return tr`🧘 Physio, Eisbad, Schlaf. Dein Körper dankt es dir.`;
      }
      case 'mental': {
        sp!.plan = { ...sp!.plan, mental: true };
        addStat(next, 'happiness', rng.int(2, 4));
        if (job?.id === 'profisport') job.performance = clamp(job.performance + rng.int(4, 9), 0, 100);
        return tr`🧠 Mit der Sportpsychologin arbeitest du an Fokus und Nerven.`;
      }
      case 'wechsel': {
        const def = sportDef(sp!.sportId)!;
        if (job) job.performance = clamp(job.performance - 3, 0, 100);
        const offers = scoutOffers(next, def, sp!, rng, 3, Math.max(1, sp!.tier - 1), 'wechsel');
        sp!.offers = [...offers, ...sp!.offers.filter((o) => o.kind !== 'wechsel')].slice(0, 4);
        return offers.length ? tr`🔁 Dein Berater hört sich um. Interessierte Vereine: ${offers.length}. Die Angebote stehen im Reiter Sport.` : tr`🔁 Dein Berater hört sich um, aber gerade will dich niemand.`;
      }
      case 'internat': {
        // Die Eltern zahlen (oder ein Stipendium), nicht das eigene Konto.
        sp!.academy = 2;
        return tr`🏫 Du ziehst ins Sportinternat. Training, Schule und Freunde unter einem Dach.`;
      }
      case 'trainerschein': {
        next.character.money -= a.cost ?? 0;
        book(next, 'sport', -(a.cost ?? 0));
        if (rng.chance(a.chance ?? 0.6)) {
          setFlag(next, 'trainerschein', true);
          return tr`📋 Trainerschein bestanden! Jetzt kannst du dich als Trainer/in bewerben.`;
        }
        return tr`📋 Durch die Prüfung zum Trainerschein gefallen. Nächstes Jahr wieder.`;
      }
      default:
        throw new Error(`Unbekannte Aktion "${id}".`);
    }
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Sport aufgeben (Jugend, Amateur) oder die Profikarriere beenden. */
export function quitSport(state: GameState) {
  const sp0 = sportData(state);
  if (!sp0 || sp0.stage === 'ende') throw new Error('Du bist nicht im Leistungssport.');
  const next = clone(state);
  const text = endCareer(next, sportData(next)!, 'freiwillig');
  return { state: next, success: true, text };
}

function endCareer(state: GameState, sp: SportData, why: 'freiwillig' | 'alter' | 'verletzung' | 'vereinslos' | 'sperre'): string {
  const def = sportDef(sp.sportId)!;
  const age = state.character.age;
  const wasPro = isPro(state);
  if (wasPro) endJob(state, 'karriereende');
  sp.stage = 'ende';
  sp.endAge = age;
  sp.offers = [];
  sp.contractDue = false;
  setFlag(state, 'sport_profi', false);
  setFlag(state, 'sportverein', false);
  if (sp.everPro) setFlag(state, 'ex_profi', true);
  if (why === 'verletzung') setFlag(state, 'sport_verletzung_karriereende', true);
  if (!sp.everPro) {
    const text = tr`${def.emoji} Du hörst mit dem Leistungssport auf.`;
    return text;
  }
  const big = sp.titles.filter((t) => !['jugend', 'aufstieg'].includes(t.kind)).length;
  const summary = tr`${sp.games} Spiele, ${sp.goals} ${def.stat.label}${sp.caps ? tr`, ${sp.caps} Länderspiele` : ''}${big ? tr`, ${big} Titel` : ''}`;
  const lead = why === 'verletzung' ? tr`Die Verletzung beendet deine Karriere.` : why === 'alter' ? tr`Mit ${age} ist Schluss.` : why === 'vereinslos' ? tr`Kein Verein meldet sich mehr.` : why === 'sperre' ? tr`Nach der Sperre findest du nicht mehr zurück.` : tr`Du beendest deine Karriere.`;
  addStat(state, 'happiness', why === 'freiwillig' || why === 'alter' ? 2 : -8);
  const text = tr`🏁 ${lead} Bilanz: ${summary}.`;
  log(state, text);
  return text;
}

// ---------------------------------------------------------------------------
// Jahreslauf: Entwicklung, Verletzung, Saison

function develop(state: GameState, sp: SportData, def: SportDef, rng: Rng, age: number) {
  const plan = sp.plan ?? {};
  const fit = state.character.stats.fitness;
  let gain: number;
  if (age <= def.peak) {
    const cap = sp.talent + (plan.extra ? 4 : 0) + sp.academy;
    const rate = (sp.stage === 'amateur' ? 0.08 : 0.14) + sp.academy * 0.02 + (plan.extra ? 0.04 : 0) + advisorTier(state, 'coach') * 0.01;
    gain = sp.skill < cap ? (cap - sp.skill) * rate + (fit - 55) / 25 + rng.int(-1, 2) : rng.int(-1, 0);
  } else if (age > def.peak + 1) {
    const decline = 0.7 * (age - def.peak - 1) + rng.next() * 2 - (fit >= 75 ? 1 : 0) - (plan.physio ? 0.5 : 0);
    gain = -Math.max(0, decline);
  } else {
    gain = rng.int(-1, 1) + (plan.extra ? 1 : 0);
  }
  if (sp.dopedUntil !== undefined && age <= sp.dopedUntil) gain += 1;
  sp.skill = clamp(Math.round(sp.skill + gain), 1, 99);
  sp.history.push([age, sp.skill]);
  if (sp.history.length > 40) sp.history.shift();
}

function injuryRisk(state: GameState, sp: SportData, def: SportDef, age: number): number {
  const plan = sp.plan ?? {};
  const s = state.character.stats;
  let p = 0.1 * def.injury * (1 + Math.max(0, age - 28) / 12);
  if (s.fitness < 50) p *= 1.4;
  if (s.health < 50) p *= 1.4;
  if (plan.extra) p *= 1.3;
  if (plan.physio) p *= 0.65;
  if (sp.stage === 'jugend') p *= 0.4;
  return clamp(p, 0.02, 0.45);
}

function rollInjury(state: GameState, sp: SportData, def: SportDef, rng: Rng, age: number): SportInjury | null {
  if (!rng.chance(injuryRisk(state, sp, def, age))) return null;
  const pool = DATA.injuries.filter((i) => (!i.sports || i.sports.includes(def.id)) && (i.minAge ?? 0) <= age && (sp.stage !== 'jugend' || !i.severe));
  const d = pool[rng.weightedIndex(pool.map((i) => i.weight))];
  if (!d) return null;
  if (d.health) addStat(state, 'health', d.health);
  // Privatarzt (Berater): schnellere Heilung.
  const doc = advisorTier(state, 'arzt');
  return { id: d.id, name: d.name, emoji: d.emoji, out: d.out * (1 - 0.1 * doc), skill: d.skill, careerEnd: (d.careerEnd ?? 0) * def.injury, severe: !!d.severe, age, pending: !!d.severe && age >= 18 };
}

/** Folgen einer Verletzung nach der Behandlung (verändert state). */
function applyInjury(state: GameState, sp: SportData, inj: SportInjury, rng: Rng, choice: 'normal' | 'spezial' | 'schnell'): string {
  let loss = inj.skill;
  let end = inj.careerEnd * (1 + Math.max(0, state.character.age - 30) / 10);
  if (choice === 'spezial') {
    loss = Math.round(loss / 2);
    end /= 2;
  }
  if (choice === 'schnell') {
    loss = Math.round(loss * 1.5) + 1;
    end = end * 2 + 0.03;
    addStat(state, 'health', -5);
  }
  loss = Math.max(0, loss - advisorTier(state, 'arzt'));
  sp.skill = clamp(sp.skill - loss, 1, 99);
  inj.pending = false;
  if (end > 0 && rng.chance(end)) return endCareer(state, sp, 'verletzung');
  return loss > 0 ? tr`${inj.emoji} Nach der ${inj.name} fehlt dir etwas Spritzigkeit (Stärke −${loss}).` : tr`${inj.emoji} Die ${inj.name} ist ausgeheilt.`;
}

interface SeasonResult {
  rating: number;
  games: number;
  stat: number;
  role: string;
}

function playSeason(state: GameState, sp: SportData, def: SportDef, rng: Rng, out: number, form: number): SeasonResult {
  const tiers = sportTiers(def);
  const eff = effectiveSkill(state, sp);
  const gap = eff - tiers[sp.tier].level;
  const rating = Math.round(clamp(50 + gap * 2.2 + (form - 50) * 0.35 + gauss(rng) * 7 - out * 10, 5, 99));
  const role = rating >= 62 ? tr`Stammkraft` : rating >= 42 ? tr`Rotation` : tr`Ersatz`;
  const share = (rating >= 62 ? 0.9 : rating >= 42 ? 0.55 : 0.15) * (1 - out);
  const per = def.stat.per;
  const q = Math.pow(rating / 100, 1.5);
  let games: number;
  let stat: number;
  if (def.kind === 'team') {
    games = Math.round((def.games ?? 34) * share);
    stat = Math.round(games * (per[0] + (per[1] - per[0]) * q) * (0.8 + rng.next() * 0.4));
  } else {
    games = Math.round(rng.int(12, 22) * (1 - out));
    stat = Math.round((per[0] + (per[1] - per[0]) * q) * (1 - out) * (0.7 + rng.next() * 0.6));
  }
  sp.games += games;
  sp.goals += stat;
  return { rating, games, stat, role };
}

/** Finale: als Szene, wenn gerade keine andere läuft, sonst sofort ausgewürfelt. Gibt true zurück, wenn gewonnen (oder offen). */
/** name: Anzeige des Finales ("Pokalfinale"), prize: Name des Titels, der in der Liste landet ("Pokal"). */
function playFinal(state: GameState, content: LifeContent | undefined, def: SportDef, rng: Rng, comp: SportTitle['kind'], name: string, prize: string, base: number, team: string): boolean | 'scene' {
  if (content && !currentScene(state) && content.scenes?.some((s) => s.kind === ('finale' as SceneKind))) {
    openScene(state, content, rng, 'finale' as SceneKind, { comp, base: clamp(base, 0.1, 0.9), title: name, prize, employer: team, speaker: coachName(rng), ...sceneFlags(def) });
    log(state, tr`🏆 Du stehst im Finale: ${name}!`);
    return 'scene';
  }
  return rng.chance(clamp(base, 0.05, 0.9));
}

const TITLE_EMOJI: Record<SportTitle['kind'], string> = { liga: '🏆', pokal: '🏆', kontinental: '🌍', wm: '🌎', region: '🏅', weltspiele: '🥇', major: '🎖️', aufstieg: '⬆️', jugend: '🧒', national: '🏅' };

registerSceneKind('finale' as SceneKind, {
  label: tr`Siegchance`,
  chance: (_s, sc, perf) => clamp(Number(sc.ctx.base) * (0.4 + 1.2 * perf), 0.04, 0.96),
  finish: (state, _content, sc, perf, rng) => {
    const sp = sportData(state);
    const p = clamp(Number(sc.ctx.base) * (0.4 + 1.2 * perf), 0.04, 0.96);
    const name = String(sc.ctx.title);
    const prizeName = String(sc.ctx.prize ?? name);
    if (!sp) return { text: tr`Das Finale ist vorbei.`, emoji: '🏟️', good: false };
    if (rng.chance(p)) {
      const kind = String(sc.ctx.comp) as SportTitle['kind'];
      addTitle(state, sp, { age: state.character.age, name: prizeName, emoji: TITLE_EMOJI[kind] ?? '🏆', kind, ...(kind === 'weltspiele' || (kind === 'wm' && sportDef(sp.sportId)?.kind === 'solo') ? { medal: 'gold' as const } : {}) });
      const prize = prizeFor(state, sp, kind);
      sp.lastPrize = (sp.lastPrize ?? 0) + prize;
      sp.bonus = (sp.bonus ?? 0) + prize;
      const text = tr`🏆 Gewonnen! ${name}. Den Moment vergisst du nie.`;
      log(state, text);
      return { text, emoji: '🏆', good: true };
    }
    if (String(sc.ctx.comp) === 'weltspiele' || (String(sc.ctx.comp) === 'wm' && sportDef(sp.sportId)?.kind === 'solo')) {
      addTitle(state, sp, { age: state.character.age, name: prizeName, emoji: '🥈', kind: String(sc.ctx.comp) as SportTitle['kind'], medal: 'silber' });
    }
    addStat(state, 'happiness', -6);
    const text = perf < 0.35 ? tr`Verloren. ${name}: Heute lief nichts zusammen.` : tr`Knapp verloren. ${name}: Es hat so wenig gefehlt.`;
    log(state, text);
    return { text, emoji: '😞', good: false };
  },
});

/** Prämie für einen Titel (brutto, Landeswährung). */
function prizeFor(state: GameState, _sp: SportData, kind: SportTitle['kind']): number {
  const j = life(state).job;
  const salary = j?.id === 'profisport' ? j.salary : 0;
  const share: Partial<Record<SportTitle['kind'], number>> = { liga: 0.15, pokal: 0.08, kontinental: 0.25, wm: 0.3, region: 0.15, weltspiele: 0.2, major: 0.35, national: 0.05 };
  return Math.round(salary * (share[kind] ?? 0));
}

function nationalEligible(state: GameState, sp: SportData, def: SportDef): boolean {
  if (def.kind === 'solo') return sp.tier >= 3;
  return sp.tier >= 3 && effectiveSkill(state, sp) >= 76;
}

/** Bekanntheit 0 bis 1 für Sponsoren. */
export function sportFame(state: GameState, sp: SportData): number {
  const majors = sp.titles.filter((t) => !['jugend', 'aufstieg'].includes(t.kind)).length;
  const f = sp.tier * 14 + (hasFlag(state, 'sport_nationalteam') ? 15 : 0) + Math.min(20, majors * 3) + (hasFlag(state, 'sport_star') ? 10 : 0) + (state.character.stats.looks - 50) / 5;
  return clamp(f / 100, 0, 1);
}

function sponsorIncome(state: GameState, sp: SportData, def: SportDef): number {
  const f = sportFame(state, sp);
  if (f < 0.3) return 0;
  const pr = 1 + 0.12 * advisorTier(state, 'pr');
  return world.localWage(state, SPONSOR_BASE * f * f * def.pay * popularity(state, def) * pr);
}

/** Profi-Jahr (Job profisport). Gibt zusätzliches Brutto zurück (Handgeld, Prämien, Sponsoren). */
function proYear(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const sp = ensureSport(state, rng);
  const def = sportDef(sp.sportId)!;
  const job = life(state).job!;
  let gross = sp.bonus ?? 0;
  sp.bonusPaid = gross;
  sp.bonus = 0;
  sp.lastPrize = 0;
  sp.yearDone = age;

  // Offene Entscheidungen vom Vorjahr mit Standard auflösen.
  if (sp.injury?.pending) log(state, applyInjury(state, sp, sp.injury, rng, 'normal'), age);
  if (!isPro(state)) return gross;
  if (sp.contractDue) {
    const pick = sp.offers.find((o) => o.kind === 'verlaengerung') ?? sp.offers[0];
    if (pick) signOffer(state, sp, pick);
    else {
      becomeFree(state, sp, age);
      return gross;
    }
  }
  sp.offers = sp.offers.filter((o) => o.untilAge >= age);

  develop(state, sp, def, rng, age);
  const inj = rollInjury(state, sp, def, rng, age);
  sp.injury = inj;
  // Form: Laune, Mentaltraining, Coach; Verletzung drückt.
  const plan = sp.plan ?? {};
  const target = 48 + (state.character.stats.happiness - 50) / 3 + (plan.mental ? 8 : 0) + advisorTier(state, 'coach') * 3 - (inj ? 10 : 0);
  job.performance = clamp(Math.round(job.performance + (target - job.performance) * 0.4 + rng.int(-8, 8)), 0, 100);
  const out = inj?.out ?? 0;
  const res = playSeason(state, sp, def, rng, out, job.performance);
  const tiers = sportTiers(def);
  const season: SportSeason = { age, tier: sp.tier, club: sp.club, games: res.games, stat: res.stat, rating: res.rating, role: res.role, ...(inj ? { injury: inj.name } : {}) };
  const parts: string[] = [];

  // Platzierung, Titel, Auf- und Abstieg
  const comp = (k: keyof SportContent['competitions']['team']) => competitionName(def, k);
  let finalOpen = false;
  if (def.kind === 'team') {
    const pos = rng.next() * 0.6 + 0.2 + (res.rating - 50) / 250 + (sp.tier >= 4 ? 0.18 : 0);
    if (pos >= 0.8) {
      season.place = tr`Meister`;
      // Aufstieg nur, wenn du mithalten kannst. Sonst holst du den Titel, und der Verein plant ohne dich weiter.
      if (sp.tier <= 2 && effectiveSkill(state, sp) >= tiers[sp.tier + 1].level - 6) {
        addTitle(state, sp, { age, name: tr`Aufstieg in die ${tiers[sp.tier + 1].name}`, emoji: '⬆️', kind: 'aufstieg' });
        sp.tier += 1;
        sp.peakTier = Math.max(sp.peakTier, sp.tier);
        job.salary = Math.round(Math.max(job.salary * 1.3, tierSalary(state, def, sp.tier, effectiveSkill(state, sp)) * 0.8));
        parts.push(tr`⬆️ Aufstieg in die ${tiers[sp.tier].name}!`);
      } else {
        addTitle(state, sp, { age, name: tr`${comp('league')} (${tiers[sp.tier].name})`, emoji: '🏆', kind: 'liga' });
        gross += prizeFor(state, sp, 'liga');
        parts.push(tr`🏆 ${comp('league')}!`);
      }
    } else if (pos >= 0.6) season.place = tr`Spitzengruppe`;
    else if (pos >= 0.3) season.place = tr`Mittelfeld`;
    else {
      season.place = tr`Abstiegskampf`;
      if (sp.tier >= 1 && sp.tier <= 3 && rng.chance(0.5)) {
        sp.tier -= 1;
        job.salary = Math.round(job.salary * 0.75);
        parts.push(sp.tier >= 1 ? tr`⬇️ Abstieg in die ${tiers[sp.tier].name}.` : tr`⬇️ Abstieg in die ${tiers[sp.tier].name}. Dein Vertrag gilt nur für Profiligen.`);
      }
    }
    // Pokal und Kontinentalpokal
    if (sp.tier >= 2 && rng.chance(0.05 + (sp.tier - 2) * 0.04)) {
      const r = playFinal(state, content, def, rng, 'pokal', tr`${comp('cup')}finale`, comp('cup'), 0.5 + (res.rating - 60) / 200, sp.club ?? '');
      finalOpen ||= r === 'scene';
      if (r === true) {
        addTitle(state, sp, { age, name: comp('cup'), emoji: '🏆', kind: 'pokal' });
        gross += prizeFor(state, sp, 'pokal');
        parts.push(tr`🏆 ${comp('cup')}sieg!`);
      }
    }
    if (sp.tier >= 4 && !finalOpen && rng.chance(0.18)) {
      const r = playFinal(state, content, def, rng, 'kontinental', tr`Finale im ${comp('continental')}`, comp('continental'), 0.45 + (res.rating - 60) / 200, sp.club ?? '');
      finalOpen ||= r === 'scene';
      if (r === true) {
        addTitle(state, sp, { age, name: comp('continental'), emoji: '🌍', kind: 'kontinental' });
        gross += prizeFor(state, sp, 'kontinental');
        parts.push(tr`🌍 ${comp('continental')} gewonnen!`);
      }
    }
  } else {
    // Einzelsport: Klasse steigt oder fällt mit den Ergebnissen.
    if (sp.tier < 4 && res.rating >= 66 && effectiveSkill(state, sp) >= tiers[sp.tier + 1].level - 4) {
      sp.tier += 1;
      sp.peakTier = Math.max(sp.peakTier, sp.tier);
      parts.push(tr`⬆️ Aufstieg in die ${tiers[sp.tier].name}.`);
    } else if (sp.tier > 1 && res.rating < 36) {
      sp.tier -= 1;
      parts.push(tr`⬇️ Zurück in die ${tiers[sp.tier].name}.`);
    }
    // Einkommen folgt der Klasse.
    job.salary = Math.round(tierSalary(state, def, sp.tier, effectiveSkill(state, sp)) * (0.8 + res.rating / 250));
    if (sp.tier <= 2 && rng.chance(clamp((res.rating - 50) / 80, 0, 0.5))) {
      addTitle(state, sp, { age, name: comp('league'), emoji: '🏅', kind: 'national' });
      parts.push(tr`🏅 ${comp('league')} gewonnen!`);
    }
    if (sp.tier >= 3 && rng.chance(clamp((res.rating - 62) / 60, 0, 0.5))) {
      const r = playFinal(state, content, def, rng, 'major', tr`Finale beim ${comp('cup')}`, comp('cup'), 0.5 + (res.rating - 70) / 150, '');
      finalOpen ||= r === 'scene';
      if (r === true) {
        addTitle(state, sp, { age, name: comp('cup'), emoji: '🎖️', kind: 'major' });
        gross += prizeFor(state, sp, 'major');
        parts.push(tr`🎖️ Sieg beim ${comp('cup')}!`);
      }
    }
    season.place = tr`Platz ${worldRank({ ...sp, seasons: [...sp.seasons, season] })} der Weltrangliste`;
  }

  // Nationalteam und große Turniere
  let national = false;
  if (nationalEligible(state, sp, def)) {
    const p = def.kind === 'solo' ? 0.9 : clamp((effectiveSkill(state, sp) - 74) / 12 + (res.rating - 60) / 100, 0, 0.95);
    if (rng.chance(p)) {
      national = true;
      const n = def.kind === 'team' ? rng.int(4, 10) : 1;
      sp.caps += n;
      if (!hasFlag(state, 'sport_nationalteam')) parts.push(def.kind === 'team' ? tr`🇺🇳 Erste Berufung ins Nationalteam!` : tr`🇺🇳 Erste Nominierung für dein Land!`);
      setFlag(state, 'sport_nationalteam', true);
    }
  }
  sp.nextTournament ??= age + (age % 2);
  if (age >= sp.nextTournament) {
    const kindIdx = sp.tournamentKind ?? 0;
    sp.tournamentKind = (kindIdx + 1) % 2;
    sp.nextTournament = age + 2;
    // Mannschaft: WM oder Kontinentalmeisterschaft; Einzelsport: WM oder Weltspiele.
    const tKind: SportTitle['kind'] = kindIdx === 0 ? 'wm' : def.kind === 'team' ? 'region' : 'weltspiele';
    const tName = kindIdx === 0 ? comp('world') : def.kind === 'team' ? comp('region') : comp('games');
    if (national && !finalOpen) {
      const nation = nationStrength(state, def);
      const reach = def.kind === 'team' ? clamp(nation * nation * 0.55 + (res.rating - 60) / 300, 0.02, 0.6) : clamp((effectiveSkill(state, sp) - 74) / 20 + (res.rating - 60) / 150, 0.03, 0.75);
      if (rng.chance(reach)) {
        const winBase = def.kind === 'team' ? 0.45 + (nation - 0.75) / 2 : 0.5 + (effectiveSkill(state, sp) - 85) / 40;
        const r = playFinal(state, content, def, rng, tKind, tr`${tName}: Finale`, tName, winBase, tr`Nationalteam`);
        finalOpen ||= r === 'scene';
        if (r === true) {
          addTitle(state, sp, { age, name: tName, emoji: tKind === 'weltspiele' ? '🥇' : '🌎', kind: tKind, ...(def.kind === 'solo' ? { medal: 'gold' as const } : {}) });
          gross += prizeFor(state, sp, tKind);
          parts.push(tr`🌎 ${tName} gewonnen!`);
        } else if (r === false) {
          if (def.kind === 'solo') addTitle(state, sp, { age, name: tName, emoji: '🥈', kind: tKind, medal: 'silber' });
          parts.push(tr`${tName}: im Finale verloren.`);
        }
      } else if (def.kind === 'solo' && rng.chance(0.35)) {
        addTitle(state, sp, { age, name: tName, emoji: '🥉', kind: tKind, medal: 'bronze' });
        parts.push(tr`🥉 Bronze bei der ${tName}.`);
      } else parts.push(tr`${tName}: Aus vor dem Finale.`);
    }
  }
  job.level = jobLevel(sp, national);
  if (sp.tier >= 4 || (national && res.rating >= 80)) setFlag(state, 'sport_star', true);

  // Sponsoren
  const sponsor = sponsorIncome(state, sp, def);
  sp.lastSponsor = sponsor;
  sp.lastPrize = Math.max(0, gross - (sp.bonusPaid ?? 0));
  gross += sponsor;
  sp.earned = (sp.earned ?? 0) + job.salary + gross;

  // Bilanz der Saison
  sp.seasons.push(season);
  if (sp.seasons.length > 30) sp.seasons.shift();
  addStat(state, 'happiness', res.rating >= 62 ? 2 : res.rating < 40 ? -4 : 0);
  if (inj) parts.unshift(tr`${inj.emoji} ${inj.name}${inj.out >= 0.5 ? tr`, monatelang raus` : ''}.`);
  const where = def.kind === 'team' ? `${sp.club} (${tiers[season.tier].name})` : tiers[sp.tier].name;
  const head = tr`${def.emoji} Saison bei ${where}: ${res.games} ${def.kind === 'team' ? tr`Spiele` : tr`Turniere`}, ${res.stat} ${def.stat.label}, Note ${(res.rating / 10).toFixed(1)} (${res.role}).`;
  log(state, [head, ...parts].join(' '), age);
  if (inj && !inj.pending) log(state, applyInjury(state, sp, inj, rng, 'normal'), age);
  if (!isPro(state)) return gross;

  // Doping-Kontrolle
  if (sp.dopedUntil !== undefined && age <= sp.dopedUntil + 1 && rng.chance(0.3)) {
    sp.dopedUntil = undefined;
    sp.bannedUntil = age + 2;
    setFlag(state, 'doping', true);
    endJob(state, 'entlassen');
    setFlag(state, 'sport_profi', false);
    sp.club = undefined;
    sp.offers = [];
    addStat(state, 'happiness', -15);
    log(state, tr`💉 Positive Dopingprobe! Zwei Jahre Sperre, der Vertrag ist aufgelöst.`, age);
    return gross;
  }

  // Vertrag, Angebote, Karriereende
  sp.plan = {};
  const tooOld = age >= def.retire + 6 || (age >= def.retire + 2 && res.rating < 40);
  if (tooOld) {
    endCareer(state, sp, 'alter');
    return gross;
  }
  if (def.kind === 'team') {
    if (sp.tier === 0) {
      // Abgestiegen in die Amateurliga: Profivertrag endet.
      becomeFree(state, sp, age);
      return gross;
    }
    if ((sp.contractUntil ?? age) <= age) {
      const offers: SportOffer[] = [];
      if (res.rating >= 45 && age < def.retire + 3) offers.push(makeOffer(state, def, sp, rng, sp.tier, 'verlaengerung', sp.club));
      offers.push(...scoutOffers(state, def, sp, rng, 3, sp.tier - 1, 'wechsel'));
      if (!offers.length) {
        becomeFree(state, sp, age);
        return gross;
      }
      sp.offers = offers.slice(0, 4);
      sp.contractDue = true;
      log(state, tr`📝 Dein Vertrag läuft aus. Angebote auf dem Tisch: ${offers.length}.`, age);
    } else if (res.rating >= 66 && rng.chance(0.4)) {
      const offers = scoutOffers(state, def, sp, rng, 2, sp.tier + 1, 'wechsel');
      if (offers.length) {
        sp.offers = [...offers, ...sp.offers].slice(0, 4);
        log(state, tr`📬 ${offers.map((o) => o.club).join(tr` und `)} wollen dich verpflichten. Die Angebote stehen im Reiter Sport.`, age);
      }
    }
  } else if (sp.tier <= 1 && age >= def.retire) {
    endCareer(state, sp, 'alter');
  }
  return gross;
}

/** Ohne Vertrag (vereinslos). */
function becomeFree(state: GameState, sp: SportData, age: number) {
  if (isPro(state)) endJob(state, 'gekündigt');
  setFlag(state, 'sport_profi', false);
  sp.contractDue = false;
  sp.offers = [];
  sp.freeYears = 0;
  sp.club = undefined;
  addStat(state, 'happiness', -6);
  log(state, tr`📭 Kein neuer Vertrag. Du bist vereinslos und hältst dich allein fit.`, age);
}

/** Jahreslauf ohne Profivertrag: Jugend, Amateure, Vereinslose. */
function sportYear(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const sp = sportData(state);
  if (!sp || sp.stage === 'ende' || !state.character.alive || sp.yearDone === age) return;
  sp.yearDone = age;
  const def = sportDef(sp.sportId);
  if (!def) return;
  if (hasFlag(state, 'inHaft')) {
    if (sp.stage === 'profi' && !isPro(state)) endCareer(state, sp, 'vereinslos');
    else if (sp.stage !== 'profi') endCareer(state, sp, 'freiwillig');
    return;
  }
  if (sp.stage === 'profi') {
    if (isPro(state)) return; // läuft über proYear
    // Job ist weg (Ereignis, Sperre, Abstieg): vereinslos.
    if (sp.club) {
      sp.club = undefined;
      log(state, tr`📭 Du stehst ohne Verein da.`, age);
    }
    sp.freeYears = (sp.freeYears ?? 0) + 1;
    develop(state, sp, def, rng, age);
    sp.skill = clamp(sp.skill - 2, 1, 99);
    const banned = sp.bannedUntil !== undefined && age < sp.bannedUntil;
    if (!banned) {
      const offers = scoutOffers(state, def, sp, rng, 2, 1, 'profi');
      sp.offers = offers;
      if (offers.length) log(state, tr`📬 Angebote für dich: ${offers.length}. Sie stehen im Reiter Sport.`, age);
    }
    if (!banned && (sp.freeYears >= 3 || age >= def.retire + 2) && !sp.offers.length) endCareer(state, sp, banned ? 'sperre' : 'vereinslos');
    else if (banned && age >= def.retire) endCareer(state, sp, 'sperre');
    return;
  }

  // Jugend und Amateure
  develop(state, sp, def, rng, age);
  const l = life(state);
  if (sp.stage === 'jugend' && l.stage) {
    // Training kostet Zeit für die Schule (nicht im Internat).
    const hit = sp.academy >= 2 ? 0 : sp.plan?.extra ? 3 : 1;
    l.grades = clamp(l.grades - hit, 0, 100);
  }
  const inj = rollInjury(state, sp, def, rng, age);
  if (inj) {
    log(state, tr`${inj.emoji} ${inj.name} im Training. Ein paar Wochen Pause.`, age);
    sp.skill = clamp(sp.skill - Math.min(1, inj.skill), 1, 99);
  }
  const res = playSeason(state, sp, def, rng, inj?.out ?? 0, 50 + (sp.plan?.mental ? 8 : 0) + (state.character.stats.happiness - 50) / 3);
  sp.seasons.push({ age, tier: 0, club: sp.club, games: res.games, stat: res.stat, rating: res.rating, role: res.role });
  if (sp.seasons.length > 30) sp.seasons.shift();
  sp.plan = {};
  addStat(state, 'happiness', 1);

  if (sp.stage === 'jugend') {
    if (rng.chance(clamp(0.08 + (res.rating - 55) / 120, 0, 0.35))) {
      addTitle(state, sp, { age, name: tr`Jugendmeisterschaft`, emoji: '🧒', kind: 'jugend' });
      log(state, tr`🧒 Mit deiner Jugendmannschaft holst du die Meisterschaft!`, age);
    }
    if (age >= 14 && sp.skill >= 46 + (age - 14) * 2 && rng.chance(0.45)) {
      sp.youthCaps = (sp.youthCaps ?? 0) + rng.int(2, 6);
      if (!hasFlag(state, 'sport_jugendnational')) log(state, tr`🧒 Berufung in die Jugendnationalmannschaft!`, age);
      setFlag(state, 'sport_jugendnational', true);
    }
  }
  // Profiangebote
  const tiers = sportTiers(def);
  const ready = age >= def.minPro && sp.skill >= tiers[1].level - 4;
  if (ready && (sp.stage === 'jugend' || age <= LATE_MAX_AGE + 2)) {
    const offers = scoutOffers(state, def, sp, rng, 3, 1, 'profi');
    if (offers.length) {
      sp.offers = offers;
      log(state, tr`📬 Profivertrag! Angebote für dich: ${offers.length}. Du findest sie im Reiter Sport.`, age);
    } else sp.offers = sp.offers.filter((o) => o.untilAge >= age);
  } else sp.offers = sp.offers.filter((o) => o.untilAge >= age);
  if (sp.stage === 'jugend' && age >= 20 && !sp.offers.length) {
    sp.stage = 'amateur';
    log(state, tr`${def.emoji} Die Jugendzeit ist vorbei. Ohne Profivertrag spielst du jetzt in der Amateurliga weiter.`, age);
  } else if (sp.stage === 'amateur' && age > LATE_MAX_AGE + 6) {
    endCareer(state, sp, 'freiwillig');
  }
}

/** Spielstand mit altem Profisport-Job (vor diesem Modul): Sportzustand aus der Stufe ableiten. */
function ensureSport(state: GameState, rng: Rng): SportData {
  const existing = sportData(state);
  if (existing) return existing;
  const job = life(state).job;
  const level = job?.level ?? 1;
  const hobby = life(state).hobbies?.find((h) => SPORTS.some((s) => s.hobby === h.id));
  const def = SPORTS.find((s) => s.hobby === hobby?.id) ?? SPORTS[0];
  const tier = clamp(level + 1, 1, 4);
  const skill = sportTiers(def)[tier].level + 3;
  const sp: SportData = {
    sportId: def.id,
    stage: 'profi',
    talent: skill + 6,
    skill,
    sinceAge: job?.sinceAge ?? state.character.age,
    club: def.kind === 'team' ? (job?.employer ?? pickClub(state, def, rng)) : undefined,
    tier,
    academy: 0,
    contractUntil: state.character.age + 2,
    offers: [],
    seasons: [],
    titles: [],
    caps: 0,
    goals: 0,
    games: 0,
    peakTier: tier,
    everPro: true,
    history: [[state.character.age, skill]],
  };
  setSport(state, sp);
  if (job) job.title = jobTitle(state, def, sp);
  setFlag(state, 'sport_profi', true);
  return sp;
}

/** Alte Spielstände beim Laden umstellen (Profisportler ohne Sportdaten). Gibt eine Kopie zurück, wenn sich etwas ändert. */
export function migrateSport(state: GameState): GameState {
  if (!isPro(state) || sportData(state)) return state;
  const next = structuredClone(state);
  // Eigener Zufall, damit der Spielzufall nach dem Laden gleich bleibt.
  ensureSport(next, new Rng(next.character.age * 7919 + 17));
  return next;
}

// ---------------------------------------------------------------------------
// Entscheidungen (Geld-Entscheidungs-Slot, ab 18)

registerPrompt({
  kind: 'sport_verletzung',
  cooldown: 0,
  maxTimes: 0,
  weight: (s) => (sportData(s)?.injury?.pending && isPro(s) ? 1000 : 0),
  make: (s) => {
    const sp = sportData(s)!;
    const inj = sp.injury!;
    const cost = world.localPrice(s, 40_000);
    const options: PromptOption[] = [
      { label: tr`🏥 Operation und Reha nach Plan`, hint: tr`Der Klub zahlt. Der sichere Weg.` },
      { label: tr`✈️ Spezialklinik im Ausland (${formatMoney(cost, s)})`, hint: tr`Halbiert den Stärkeverlust und das Risiko, dass die Karriere endet.` },
      { label: tr`💉 Fitspritzen und schnell zurück`, hint: tr`Du verpasst weniger, aber das Risiko für bleibende Schäden steigt deutlich.` },
    ];
    return {
      kind: 'sport_verletzung',
      emoji: inj.emoji,
      title: inj.name,
      text: tr`Diagnose: ${inj.name}. Wie willst du zurückkommen?${inj.careerEnd > 0 ? tr` Ärzte schätzen das Risiko, dass die Karriere endet, auf ${percent(inj.careerEnd)} %.` : ''}`,
      options,
      defaultIndex: 0,
      data: { cost },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const sp = sportData(s);
    if (!sp?.injury?.pending) return '';
    if (i === 1) {
      const cost = Number(p.data.cost);
      if (s.character.money < cost) return applyInjury(s, sp, sp.injury, rng, 'normal');
      s.character.money -= cost;
      book(s, 'sport', -cost);
    }
    return applyInjury(s, sp, sp.injury, rng, i === 1 ? 'spezial' : i === 2 ? 'schnell' : 'normal');
  },
});

registerPrompt({
  kind: 'sport_vertrag',
  cooldown: 0,
  maxTimes: 0,
  weight: (s) => (sportData(s)?.contractDue && isPro(s) && sportData(s)!.offers.length ? 1000 : 0),
  make: (s) => {
    const sp = sportData(s)!;
    const def = sportDef(sp.sportId)!;
    const tiers = sportTiers(def);
    const offers = sp.offers.slice(0, 3);
    const options: PromptOption[] = offers.map((o) => ({
      label: o.kind === 'verlaengerung' ? tr`✍️ Verlängern bei ${o.club ?? ''}` : tr`🔁 Wechsel zu ${o.club ?? ''}`,
      hint: tr`${tiers[o.tier].emoji} ${tiers[o.tier].name} · ${formatMoney(o.salary, s)} im Jahr · ${jahre(o.years)}`,
    }));
    if (s.character.age >= 28) options.push({ label: tr`🏁 Karriere beenden`, hint: tr`Ein guter Moment, um aufzuhören?` });
    return {
      kind: 'sport_vertrag',
      emoji: '📝',
      title: tr`Dein Vertrag läuft aus`,
      text: tr`Dein Vertrag bei ${sp.club ?? ''} endet. Dein Berater legt dir die Angebote hin.`,
      options,
      defaultIndex: 0,
      data: { ids: offers.map((o) => o.id).join(','), names: [...offers.map((_, i) => `angebot${i}`), ...(s.character.age >= 28 ? ['ende'] : [])].join(','), klub: sp.club ?? '', gehalt: Math.max(...offers.map((o) => o.salary)) },
    };
  },
  resolve: (s, _c, _rng, p, i) => {
    const sp = sportData(s);
    if (!sp) return '';
    const ids = String(p.data.ids).split(',');
    if (i >= ids.length) return endCareer(s, sp, 'freiwillig');
    const o = sp.offers.find((x) => x.id === ids[i]);
    return o ? signOffer(s, sp, o) : '';
  },
});

registerPrompt({
  kind: 'sport_doping',
  cooldown: 5,
  maxTimes: 2,
  weight: (s) => {
    const sp = sportData(s);
    return sp && isPro(s) && sp.tier >= 2 && !hasFlag(s, 'doping') ? 1.2 : 0;
  },
  make: (_s, _c, rng) => ({
    kind: 'sport_doping',
    emoji: '💉',
    title: tr`Ein verlockendes Angebot`,
    text: rng.pick([
      tr`Ein Betreuer zeigt dir ein Mittel, das bei Kontrollen „nicht auffällt“. Zwei Jahre Leistungsschub, verspricht er.`,
      tr`Nach dem Training drückt dir ein Fremder eine Visitenkarte in die Hand: „Für Leute, die ganz nach oben wollen.“`,
    ]),
    options: [
      { label: tr`💉 Nehmen`, hint: tr`Mehr Stärke für zwei Saisons. Jede Saison 30 % Risiko einer positiven Probe: zwei Jahre Sperre.` },
      { label: tr`🙅 Ablehnen`, hint: tr`Sauber bleiben.` },
      { label: tr`📣 Beim Verband melden`, hint: tr`Richtig, aber im Umfeld macht dich das nicht nur beliebt.` },
    ],
    defaultIndex: 1,
    data: {},
  }),
  resolve: (s, _c, rng, _p, i) => {
    const sp = sportData(s);
    if (!sp) return '';
    if (i === 0) {
      sp.dopedUntil = s.character.age + 2;
      addStat(s, 'health', -3);
      return tr`💉 Du nimmst das Mittel. Die Werte im Training explodieren. Hoffentlich bleibt es dabei.`;
    }
    if (i === 2) {
      const job = life(s).job;
      if (rng.chance(0.5)) {
        addStat(s, 'happiness', 4);
        return tr`📣 Der Betreuer fliegt raus. Du wirst zum Gesicht einer Anti-Doping-Kampagne.`;
      }
      if (job) job.performance = clamp(job.performance - 5, 0, 100);
      return tr`📣 Der Betreuer fliegt raus. In der Kabine gilt man dich jetzt als Petze.`;
    }
    return tr`🙅 Du lehnst ab. Ehrlich gewinnt.`;
  },
});

// ---------------------------------------------------------------------------
// Ereignis-Bedingungen und -Effekte für events-sport.json

registerLifeCondition('sport', (s, v) => {
  const sp = sportData(s);
  const o = (v ?? {}) as { stage?: string[]; kind?: SportKind; sports?: string[]; tier?: Range; injured?: boolean; national?: boolean; pro?: boolean };
  if (!sp) return false;
  const def = sportDef(sp.sportId);
  if (o.stage && !o.stage.includes(sp.stage)) return false;
  if (o.pro !== undefined && isPro(s) !== o.pro) return false;
  if (o.kind && def?.kind !== o.kind) return false;
  if (o.sports && !o.sports.includes(sp.sportId)) return false;
  if (o.tier && !inRange(sp.tier, o.tier)) return false;
  if (o.injured !== undefined && !!sp.injury === !o.injured) return false;
  if (o.national !== undefined && hasFlag(s, 'sport_nationalteam') !== o.national) return false;
  return true;
});

registerLifeEffect('sport', () => (s, v, rng) => {
  const sp = sportData(s);
  if (!sp) return;
  const o = (v ?? {}) as { form?: number | [number, number]; skill?: number | [number, number]; offers?: number; quit?: boolean; ban?: number };
  const num = (x: number | [number, number]) => (Array.isArray(x) ? rng.int(x[0], x[1]) : x);
  const job = life(s).job;
  if (o.form !== undefined && job?.id === 'profisport') job.performance = clamp(job.performance + num(o.form), 0, 100);
  if (o.skill !== undefined) sp.skill = clamp(sp.skill + num(o.skill), 1, 99);
  if (o.offers) {
    const def = sportDef(sp.sportId);
    if (def && sp.stage !== 'ende') {
      const offers = scoutOffers(s, def, sp, rng, o.offers, Math.max(1, sp.tier), isPro(s) ? 'wechsel' : 'profi');
      sp.offers = [...offers, ...sp.offers].slice(0, 4);
    }
  }
  if (o.ban) {
    sp.bannedUntil = s.character.age + o.ban;
    if (isPro(s)) endJob(s, 'entlassen');
    setFlag(s, 'sport_profi', false);
  }
  if (o.quit && sp.stage !== 'ende') endCareer(s, sp, 'freiwillig');
});

// ---------------------------------------------------------------------------
// Anbindung

registerOwnCareer('profisport', {
  year: proYear,
  // Ein Ereignis "Beförderung" heißt im Sport: Formschub.
  promote: (state) => {
    const j = life(state).job;
    if (j) j.performance = clamp(j.performance + 10, 0, 100);
    return true;
  },
  reason: () => tr`Läuft über den Reiter 🏅 Sport (Probetraining, Angebote).`,
});

registerYearHook(sportYear);

// Bekanntheit für den Ruhm-Reiter: aktive Profis zählen voll, ehemalige Stars verblassen über 30 Jahre.
registerFameSource((state) => {
  const sp = sportData(state);
  if (!sp?.everPro) return 0;
  const f = sportFame(state, sp) * 100;
  if (sp.stage === 'profi') return f * 0.8;
  const since = Math.max(0, state.character.age - (sp.endAge ?? state.character.age));
  return f * 0.6 * Math.max(0.3, 1 - since / 30);
});

// Ehemalige Profis haben Kontakte in den Sport und in die Medien.
registerContactBonus((state, sector) => {
  if (!hasFlag(state, 'ex_profi') && !isPro(state)) return 1;
  if (sector === 'sport') return 1.6;
  if (sector === 'medien' && (hasFlag(state, 'sport_nationalteam') || hasFlag(state, 'sport_star'))) return 1.25;
  return 1;
});

// ---------------------------------------------------------------------------
// Anzeige

export interface SportView {
  def: SportDef;
  sp: SportData;
  tier: SportTierDef;
  pro: boolean;
  free: boolean;
  stars: number;
  effective: number;
  salary: number;
  marketValue: number;
  rank?: number;
  lastSeason?: SportSeason;
  sponsor: number;
  stageLabel: string;
  nextTier?: SportTierDef;
}

export function sportView(state: GameState): SportView | null {
  const sp = sportData(state);
  if (!sp) return null;
  const def = sportDef(sp.sportId);
  if (!def) return null;
  const tiers = sportTiers(def);
  const pro = isPro(state);
  const free = sp.stage === 'profi' && !pro;
  const stageLabel = sp.stage === 'jugend' ? tr`Jugend` : sp.stage === 'amateur' ? tr`Amateur` : sp.stage === 'ende' ? tr`Karriere beendet` : free ? tr`Vereinslos` : tr`Profi`;
  return {
    def,
    sp,
    tier: tiers[sp.tier],
    pro,
    free,
    stars: talentStars(sp.talent),
    effective: Math.round(effectiveSkill(state, sp)),
    salary: pro ? life(state).job!.salary : 0,
    marketValue: def.kind === 'team' ? marketValue(state, sp) : 0,
    rank: def.kind === 'solo' && pro ? worldRank(sp) : undefined,
    lastSeason: sp.seasons.at(-1),
    sponsor: sp.lastSponsor ?? 0,
    stageLabel,
    nextTier: tiers[sp.tier + 1],
  };
}
