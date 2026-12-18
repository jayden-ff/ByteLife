import { Rng, type GameState, type Range, type StatKey, inRange } from '../core';
import militaryRaw from '../content/de/military.json';
import { canWork, endJob, startRetirement } from './career';
import { awardQualification } from './education';
import { book, registerContactBonus, registerHouseholdCost, registerOwnCareer, registerYearHook } from './hooks';
import { genderTitle } from './gender';
import { playerGender, type Gender } from './people';
import { registerPrompt, type MarketPrompt, type PromptOption } from './prompts';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { currentScene, openScene, registerSceneKind, type SceneKind, type SceneStart } from './scenes';
import type { CurrentJob, LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Militär: Wehrpflicht je Land, Laufbahnen (Mannschaften, Unteroffiziere, Offiziere), Ränge, Einsätze,
 * Lehrgänge, Orden, Übergang ins Zivilleben. Inhalte in content/de/military.json, Zustand in
 * life(state).military und life(state).wehrpflicht. Aktive Soldaten haben den Job "militaer", Zivildienst
 * den Job "zivildienst"; deren Jahr rechnet dieses Modul (registerOwnCareer).
 *
 * Rechenweg (Annahmen, per Simulation geprüft, siehe src/sim/military.test.ts):
 * - Sold = Rang-Grundgehalt (deutsches Niveau, regional umgerechnet) · (1 + 1,5 % je Dienstjahr, höchstens +30 %).
 *   Zulagen: Spezialkräfte +15 %, Pilot/in +10 %. Wehrdienst: Monatssold des Landes · Dienstmonate.
 * - Beurteilung (0 bis 100) strebt jedes Jahr zu 20 + Werte der Teilstreitkraft · 0,42 + Lehrgänge · 2 (max. 10)
 *   + Orden · 2 (max. 8) + Laune. Spitzenränge brauchen zusätzlich Einsätze oder Glück.
 * - Beförderung: Mindestjahre im Rang, Mindestbeurteilung, nötiger Lehrgang, dann Chance des Rangs
 *   (oben wird es eng: General 3 % pro Jahr). Ereignisse befördern höchstens ein Jahr früher.
 * - Einsatz: Gefahr 0 bis 5 · Faktor der Teilstreitkraft. Verwundung 3 % je Gefahrenstufe, Tod nur bei
 *   Gefahr ab 3 und sehr selten (0,15 % je Stufe darüber). Zulage steuerfrei aufs Konto.
 * - Ausscheiden nach mindestens 4 Jahren: steuerfreie Übergangsbeihilfe, 6,5 % des Jahressolds je Dienstjahr,
 *   höchstens ein Jahressold. Berufssoldaten gehen mit Altersgrenze (55 bis 62) in Pension:
 *   1,79 % des letzten Solds je Dienstjahr, höchstens 71,75 %.
 */

// ---------------------------------------------------------------------------
// Inhalte

export type MilitaryMode = 'pflicht' | 'fragebogen' | 'freiwillig' | 'registrierung' | 'los';
export type Track = 'mannschaft' | 'unteroffizier' | 'offizier';
export type ServiceKind = 'wehrdienst' | 'zeit' | 'beruf' | 'zivildienst';

export interface MilitaryCountry {
  force: string;
  mode: MilitaryMode;
  genders?: Gender[];
  months?: number;
  /** Sold im Wehrdienst relativ zu 2.600 € im Monat (deutsches Niveau). */
  pay?: number;
  civil?: { name: string; months: number };
  deferMax?: number;
  /** Freikauf (deutsches Niveau, regional umgerechnet). */
  buyout?: number;
  lottery?: number;
  partTime?: boolean;
  ersatz?: { rate: number; untilAge: number };
  exemptFlags?: string[];
  short?: { name: string; months: number };
  /** Kurzinfo zur Wehrpflicht im Land (Anzeige). */
  info: string;
}

export interface BranchDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  stats: Partial<Record<StatKey, number>>;
  danger: number;
  sector: string;
  navy?: boolean;
  hidden?: boolean;
  zulage?: number;
}

export interface RankDef {
  name: string;
  salary: number;
  years: number;
  merit: number;
  chance: number;
  navy?: string;
  medic?: string;
  course?: string;
}

export interface TrackDef {
  id: Track;
  name: string;
  emoji: string;
  desc: string;
  years: number;
  minAge: number;
  maxAge: number;
  minIsced?: number;
  quals?: string[];
  stats: Partial<Record<StatKey, number>>;
}

export interface MissionDef {
  id: string;
  name: string;
  emoji: string;
  danger: number;
  months: number;
  bonus: number;
  branches?: string[];
  tracks?: Track[];
  home?: boolean;
  medal?: string;
}

export interface MedalDef {
  id: string;
  name: string;
  emoji: string;
  kind: 'orden' | 'abzeichen';
  desc: string;
}

export interface CourseDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  stat: StatKey;
  min: number;
  base: number;
  branches?: string[];
  tracks?: Track[];
  minRank?: number;
  merit?: number;
  quals?: string[];
  health?: number;
}

interface MilitaryContent {
  countries: Record<string, MilitaryCountry>;
  branches: BranchDef[];
  tracks: TrackDef[];
  ranks: Record<Track, RankDef[]>;
  missions: MissionDef[];
  medals: MedalDef[];
  courses: CourseDef[];
  studyFields: string[];
  scenes: unknown[];
}

const DATA = localize(militaryRaw) as unknown as MilitaryContent;
export const MILITARY_BRANCHES = DATA.branches;
export const MILITARY_TRACKS = DATA.tracks;
export const MILITARY_MEDALS = DATA.medals;
export const MILITARY_COURSES = DATA.courses;
export const MILITARY_MISSIONS = DATA.missions;
/** Szenen Einsatz und Auswahlverfahren, werden in content/index.ts zu lifeContent.scenes gelegt. */
export const MILITARY_SCENES: unknown[] = DATA.scenes;
/** Wehrsold im Monat (deutsches Niveau), Neuer Wehrdienst 2026. */
export const CONSCRIPT_MONTHLY = 2600;
const STUDY_COST_PER_YEAR = 15000;
const RESERVE_PAY = 2500;

export const branchDef = (id: string | undefined) => DATA.branches.find((b) => b.id === id);
export const medalDef = (id: string) => DATA.medals.find((m) => m.id === id);
export const courseDef = (id: string) => DATA.courses.find((c) => c.id === id);
export const ranksOf = (track: Track) => DATA.ranks[track];

export function militaryCountry(state: GameState): MilitaryCountry {
  return DATA.countries[world.countryId(state)] ?? DATA.countries.DE;
}

// ---------------------------------------------------------------------------
// Zustand

export interface MilitaryMission {
  id: string;
  name: string;
  emoji: string;
  age: number;
  outcome: 'ok' | 'gefecht' | 'verwundet' | 'held';
}

export interface MilitaryData {
  status: 'aktiv' | 'ende';
  service: ServiceKind;
  track: Track;
  branch: string;
  rank: number;
  rankSince: number;
  sinceAge: number;
  /** Alter, in dem die aktuelle Verpflichtung endet. */
  until: number;
  /** Beurteilung, 0 bis 100. */
  merit: number;
  courses: string[];
  medals: string[];
  missions: MilitaryMission[];
  /** Dienstjahre insgesamt (Wehrdienst anteilig). */
  years: number;
  study?: { field: string; untilAge: number; medic: boolean };
  pausedJob?: CurrentJob | null;
  lastMission?: number;
  /** Prompt „Wie geht es weiter?“ steht an. */
  extend?: boolean;
  shortName?: string;
  /** Wehrdienst mit Monaten (für den Sold). */
  months?: number;
  endAge?: number;
  yearDone?: number;
  reservist?: boolean;
  lastReserve?: number;
  /** Höchster Rang (Laufbahn, Index), für die Lebensbilanz. */
  best?: { track: Track; rank: number };
}

export type WehrpflichtStatus = 'offen' | 'gedient' | 'zivildienst' | 'zurueckgestellt' | 'befreit' | 'untauglich' | 'freigekauft' | 'nicht_gezogen' | 'kein_interesse' | 'registriert' | 'gezogen';
export interface WehrpflichtData {
  status: WehrpflichtStatus;
  age: number;
}

type MilLife = LifeData & { military?: MilitaryData | null; wehrpflicht?: WehrpflichtData };

export function militaryData(state: GameState): MilitaryData | null {
  return (state.extra.life as MilLife | undefined)?.military ?? null;
}
function setMilitary(state: GameState, ml: MilitaryData | null) {
  (life(state) as MilLife).military = ml;
}
export function wehrpflicht(state: GameState): WehrpflichtData | null {
  return (state.extra.life as MilLife | undefined)?.wehrpflicht ?? null;
}
function setWehrpflicht(state: GameState, status: WehrpflichtStatus) {
  (life(state) as MilLife).wehrpflicht = { status, age: state.character.age };
}

export function isSoldier(state: GameState): boolean {
  return (state.extra.life as LifeData | undefined)?.job?.id === 'militaer';
}
export function isCivilServant(state: GameState): boolean {
  return (state.extra.life as LifeData | undefined)?.job?.id === 'zivildienst';
}

const used = (state: GameState, id: string) => life(state).actionsThisYear.includes(id);

export function rankName(state: GameState, ml: Pick<MilitaryData, 'track' | 'rank' | 'branch' | 'study'>): string {
  const r = ranksOf(ml.track)[ml.rank];
  if (!r) return '';
  const branch = branchDef(ml.branch);
  const medic = ml.branch === 'sanitaet' && ml.track === 'offizier' && r.medic && (hasFlag(state, 'qual:staatsexamen') || hasFlag(state, 'qual:md'));
  const name = medic ? r.medic! : branch?.navy && r.navy ? r.navy : r.name;
  return genderTitle(name, playerGender(state));
}

function forceName(state: GameState, ml: Pick<MilitaryData, 'branch'>): string {
  const b = branchDef(ml.branch);
  return b ? `${militaryCountry(state).force} · ${b.name}` : militaryCountry(state).force;
}

/** Sold im Jahr (Landeswährung). */
export function militarySalary(state: GameState, ml: MilitaryData): number {
  if (ml.service === 'wehrdienst') {
    const c = militaryCountry(state);
    const months = Math.min(12, ml.months ?? c.months ?? 6);
    return Math.round(world.localWage(state, CONSCRIPT_MONTHLY * (c.pay ?? 1) * months));
  }
  const r = ranksOf(ml.track)[ml.rank];
  const exp = 1 + Math.min(0.3, 0.015 * Math.max(0, ml.years));
  return Math.round(world.localSalary(state, (r?.salary ?? 30000) * exp));
}

function zulage(ml: MilitaryData): number {
  return (branchDef(ml.branch)?.zulage ?? 0) + (ml.courses.includes('pilot') ? 0.1 : 0);
}

function syncJob(state: GameState, ml: MilitaryData) {
  const job = life(state).job;
  if (job?.id !== 'militaer') return;
  const title = rankName(state, ml);
  const salary = militarySalary(state, ml);
  const employer = forceName(state, ml);
  if (job.title !== title || job.employer !== employer) {
    job.steps ??= [{ title: job.title, fromAge: job.sinceAge, salary: job.salary }];
    job.steps.push({ title, fromAge: state.character.age, salary });
  }
  job.title = title;
  job.employer = employer;
  job.salary = salary;
  job.maxSalary = salary;
  job.performance = ml.merit;
  job.level = ml.track === 'offizier' ? (ml.rank >= 7 ? 3 : 2) : ml.track === 'unteroffizier' ? 1 : 0;
  const best = ml.best;
  const order = (t: Track) => (t === 'offizier' ? 2 : t === 'unteroffizier' ? 1 : 0);
  if (!best || order(ml.track) > order(best.track) || (best.track === ml.track && ml.rank > best.rank)) ml.best = { track: ml.track, rank: ml.rank };
  if (ml.track === 'offizier' && ml.rank >= 1) setFlag(state, 'offizier', true);
  if (ml.track === 'offizier' && ml.rank >= 7) setFlag(state, 'general', true);
}

function addMedal(state: GameState, ml: MilitaryData, id: string): string {
  if (ml.medals.includes(id)) return '';
  const m = medalDef(id);
  if (!m) return '';
  ml.medals.push(id);
  if (id === 'tapferkeit') setFlag(state, 'orden_tapferkeit', true);
  addStat(state, 'happiness', m.kind === 'orden' ? 4 : 2);
  return `${m.emoji} ${m.name}`;
}

// ---------------------------------------------------------------------------
// Eintritt

export interface MilitaryEntry {
  track: TrackDef;
  eligible: boolean;
  reason?: string;
  chance: number;
}

function meetsTrack(state: GameState, t: TrackDef): string | null {
  const ch = state.character;
  if (ch.age < t.minAge) return tr`Ab ${t.minAge} Jahren.`;
  if (ch.age > t.maxAge) return tr`Nur bis ${t.maxAge} Jahre.`;
  if (t.minIsced && world.iscedLevel(state) < t.minIsced) return tr`Braucht einen Schulabschluss.`;
  if (t.quals && !t.quals.some((q) => hasFlag(state, `qual:${q}`))) return tr`Braucht Abitur oder Studium.`;
  for (const [k, min] of Object.entries(t.stats) as [StatKey, number][]) {
    if (ch.stats[k] < min) return k === 'fitness' ? tr`Zu wenig Fitness (mindestens ${min}).` : k === 'health' ? tr`Gesundheit reicht nicht (mindestens ${min}).` : tr`Der Eignungstest wäre zu schwer (Klugheit ${min}).`;
  }
  return null;
}

function entryBlocker(state: GameState): string | null {
  const w = canWork(state);
  if (w && state.character.age >= 16) return w;
  if (state.character.age < 17) return tr`Ab 17 Jahren.`;
  if (hasFlag(state, 'vorbestraft')) return tr`Mit Vorstrafe nimmt dich die Armee nicht.`;
  const ml = militaryData(state);
  if (ml?.status === 'aktiv') return tr`Du dienst schon.`;
  if (isCivilServant(state)) return tr`Erst den Zivildienst beenden.`;
  return null;
}

/** Grundchance im Auswahlverfahren (vor der Szene). */
function entryChance(state: GameState, t: TrackDef): number {
  const s = state.character.stats;
  const over = Object.entries(t.stats).reduce((sum, [k, min]) => sum + Math.max(0, s[k as StatKey] - (min ?? 0)), 0) / Object.keys(t.stats).length;
  return clamp((t.id === 'offizier' ? 0.35 : t.id === 'unteroffizier' ? 0.55 : 0.7) + over / 100, 0.1, 0.92);
}

export function militaryEntries(state: GameState): MilitaryEntry[] {
  const block = entryBlocker(state);
  return DATA.tracks.map((t) => {
    const reason = block ?? meetsTrack(state, t) ?? (used(state, 'militaer:bewerbung') ? tr`Dieses Jahr schon beworben.` : null);
    return { track: t, eligible: !reason, reason: reason ?? undefined, chance: entryChance(state, t) };
  });
}

/** Freiwilliger Kurzdienst des Landes (Freiwilliger Wehrdienst, Service national, Dienjaar …). */
export function shortService(state: GameState): { name: string; months: number; reason?: string } | null {
  const c = militaryCountry(state);
  if (!c.short) return null;
  const age = state.character.age;
  const reason = entryBlocker(state) ?? (age > 26 ? tr`Nur bis 26 Jahre.` : state.character.stats.health < 40 ? tr`Gesundheit reicht nicht.` : undefined) ?? undefined;
  return { name: c.short.name, months: c.short.months, reason: reason ?? undefined };
}

function rankSpeaker(content: LifeContent, rng: Rng, title: string): string {
  return `${title} ${rng.pick(content.names.lastNames)}`;
}

/** Bewerbung: öffnet das Auswahlverfahren als Szene. */
export function applyMilitary(state: GameState, content: LifeContent, trackId: Track, branchId: string): SceneStart {
  const entry = militaryEntries(state).find((e) => e.track.id === trackId);
  const branch = branchDef(branchId);
  if (!entry || !branch || branch.hidden) throw new Error(`Unbekannte Laufbahn "${trackId}" oder Teilstreitkraft "${branchId}".`);
  if (!entry.eligible) return { state, success: false, text: entry.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push('militaer:bewerbung');
  const force = militaryCountry(next).force;
  withRng(next, (rng) => {
    openScene(next, content, rng, 'auswahl' as SceneKind, {
      spezial: 0,
      base: entry.chance,
      track: trackId,
      branch: branchId,
      title: entry.track.name,
      employer: force,
      speaker: rankSpeaker(content, rng, tr`Hauptfeldwebel`),
    });
  });
  const text = tr`🎖️ Einladung zum Auswahlverfahren bei ${force}.`;
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

function newMilitary(state: GameState, service: ServiceKind, track: Track, branch: string, years: number, months?: number): MilitaryData {
  const age = state.character.age;
  const prev = militaryData(state);
  return {
    status: 'aktiv',
    service,
    track,
    branch,
    rank: 0,
    rankSince: age,
    sinceAge: age,
    until: age + Math.max(1, years),
    merit: 50,
    courses: prev?.courses ?? [],
    medals: prev?.medals ?? [],
    missions: prev?.missions ?? [],
    years: prev?.years ?? 0,
    months,
    best: prev?.best,
    reservist: prev?.reservist,
  };
}

function startJob(state: GameState, ml: MilitaryData, pause: boolean) {
  const l = life(state);
  if (l.job && l.job.id !== 'militaer') {
    if (pause) ml.pausedJob = l.job;
    else endJob(state, 'gekündigt');
  }
  l.sideJob = null;
  const title = rankName(state, ml);
  const salary = militarySalary(state, ml);
  l.job = {
    id: 'militaer',
    title,
    salary,
    maxSalary: salary,
    performance: ml.merit,
    sinceAge: state.character.age,
    level: 0,
    levelSinceAge: state.character.age,
    employer: forceName(state, ml),
    steps: [{ title, fromAge: state.character.age, salary }],
  };
  setFlag(state, 'hasJob', true);
  setFlag(state, 'soldat', true);
  syncJob(state, ml);
}

/** Dienst antreten (Zeitsoldat/in in einer Laufbahn). */
function enlist(state: GameState, track: Track, branch: string, rng: Rng): string {
  const t = DATA.tracks.find((x) => x.id === track)!;
  const ml = newMilitary(state, 'zeit', track, branch, t.years);
  const force = militaryCountry(state).force;
  setMilitary(state, ml);
  if (track === 'offizier' && !hasFlag(state, 'qual:bachelor') && !hasFlag(state, 'qual:master')) {
    const medic = branch === 'sanitaet' && state.character.stats.smarts >= 65;
    const field = medic ? 'medizin' : rng.pick(DATA.studyFields);
    ml.study = { field, untilAge: state.character.age + (medic ? 6 : 4), medic };
  } else if (track === 'offizier') {
    // Mit Studium: nach der Offiziersausbildung direkt Leutnant.
    ml.rank = 1;
  }
  startJob(state, ml, false);
  const rank = rankName(state, ml);
  return ml.study
    ? tr`🎖️ Angenommen! Du beginnst als ${rank} bei ${force} und studierst ${fieldName(ml.study.field)} an der Universität der Streitkräfte. Dienstzeit: ${t.years} Jahre.`
    : tr`🎖️ Angenommen! Du dienst jetzt als ${rank} bei ${force}. Dienstzeit: ${t.years} Jahre.`;
}

function fieldName(id: string): string {
  const names: Record<string, string> = {
    medizin: tr`Medizin`, maschinenbau: tr`Maschinenbau`, elektrotechnik: tr`Elektrotechnik`, informatik: tr`Informatik`, bwl: tr`BWL`,
    psychologie: tr`Psychologie`, vwl: tr`VWL`, sport: tr`Sportwissenschaft`, wirtschaftsinformatik: tr`Wirtschaftsinformatik`,
  };
  return names[id] ?? id;
}

/** Wehrdienst oder freiwilliger Kurzdienst antreten. Ein laufender Job ruht und kommt danach zurück. */
function startShort(state: GameState, months: number, name: string, pause = true): string {
  const branch = 'heer';
  const ml = newMilitary(state, 'wehrdienst', 'mannschaft', branch, Math.ceil(months / 12), months);
  ml.shortName = name;
  setMilitary(state, ml);
  startJob(state, ml, pause);
  return tr`🪖 ${name}: ${months} Monate bei ${militaryCountry(state).force}. Grundausbildung ab Montag.`;
}

export function startShortService(state: GameState): { state: GameState; success: boolean; text: string } {
  const s = shortService(state);
  if (!s) return { state, success: false, text: tr`Gibt es in diesem Land nicht.` };
  if (s.reason) return { state, success: false, text: s.reason };
  const next = clone(state);
  const text = startShort(next, s.months, s.name, false);
  log(next, text);
  return { state: next, success: true, text };
}

registerSceneKind('auswahl' as SceneKind, {
  label: tr`Chance auf Aufnahme`,
  chance: (_s, sc, perf) => clamp(Number(sc.ctx.base) * (0.4 + 1.2 * perf), 0.03, 0.95),
  finish: (state, _content, sc, perf, rng) => {
    const p = clamp(Number(sc.ctx.base) * (0.4 + 1.2 * perf), 0.03, 0.95);
    const spezial = Number(sc.ctx.spezial) > 0;
    if (!rng.chance(p)) {
      addStat(state, 'happiness', -3);
      const text = spezial ? tr`Nicht bestanden. Nur wenige schaffen die Auswahl der Spezialkräfte. Du bleibst in deiner Einheit.` : tr`Abgelehnt. Du kannst dich nächstes Jahr wieder bewerben.`;
      log(state, text);
      return { text, emoji: '📭', good: false };
    }
    if (spezial) {
      const ml = militaryData(state);
      if (!ml) return { text: '', emoji: '🎖️', good: false };
      ml.branch = 'spezial';
      ml.merit = clamp(ml.merit + 10, 0, 100);
      addMedal(state, ml, 'spezialkraefte');
      setFlag(state, 'spezialkraefte', true);
      syncJob(state, ml);
      const text = tr`🦅 Bestanden! Du gehörst jetzt zu den Spezialkräften. Darüber reden darfst du nicht.`;
      log(state, text);
      return { text, emoji: '🦅', good: true };
    }
    const text = enlist(state, String(sc.ctx.track) as Track, String(sc.ctx.branch), rng);
    addStat(state, 'happiness', 6);
    log(state, text);
    return { text, emoji: '🎖️', good: true };
  },
});

// ---------------------------------------------------------------------------
// Einsätze

export function missionPool(_state: GameState, ml: MilitaryData): MissionDef[] {
  return DATA.missions.filter((m) => {
    if (ml.service === 'wehrdienst' && !m.home) return false;
    if (m.branches && !m.branches.includes(ml.branch)) return false;
    if (m.tracks && !m.tracks.includes(ml.track)) return false;
    return true;
  });
}

interface MissionResult {
  text: string;
  emoji: string;
  good: boolean;
}

/** Einsatz auswerten. perf 0 bis 1 (aus der Szene oder aus den Werten). */
function resolveMission(state: GameState, ml: MilitaryData, m: MissionDef, rng: Rng, perf: number, ctx: { held?: number; wound?: number; gefecht?: number } = {}): MissionResult {
  const age = state.character.age;
  const danger = m.danger * (branchDef(ml.branch)?.danger ?? 1);
  ml.lastMission = age;
  const parts: string[] = [];
  // Tod: nur bei gefährlichen Einsätzen, sehr selten.
  const deathP = danger >= 3 ? 0.0015 * (danger - 2) * (1.3 - perf) : 0;
  if (rng.chance(deathP)) {
    const text = tr`${m.emoji} ${m.name}: Du kehrst nicht zurück. Deine Einheit hält eine Trauerfeier.`;
    log(state, text);
    state.character.alive = false;
    state.character.causeOfDeath = tr`Im Einsatz gefallen`;
    endJob(state, 'tod');
    return { text, emoji: '🕯️', good: false };
  }
  const woundP = clamp(0.03 * danger * (1.2 - perf) + 0.25 * (ctx.wound ?? 0), 0, 0.6);
  const wounded = rng.chance(woundP);
  const held = (ctx.held ?? 0) > 0 && perf >= 0.6;
  const gefecht = (ctx.gefecht ?? 0) > 0 || (danger >= 3 && rng.chance(0.25 * (danger - 2)));
  let outcome: MilitaryMission['outcome'] = 'ok';
  if (wounded) {
    outcome = 'verwundet';
    addStat(state, 'health', -rng.int(8, 22));
    addStat(state, 'happiness', -6);
    parts.push(addMedal(state, ml, 'verwundet'));
    if (rng.chance(0.35)) setFlag(state, 'ptbs', true);
  } else if (gefecht && rng.chance(0.12 + 0.05 * danger)) setFlag(state, 'ptbs', true);
  if (gefecht) {
    if (outcome === 'ok') outcome = 'gefecht';
    parts.push(addMedal(state, ml, 'gefecht'));
  }
  if (held) {
    outcome = 'held';
    const tapfer = danger >= 3 && rng.chance(0.25 + 0.4 * (perf - 0.6));
    if (tapfer) parts.push(addMedal(state, ml, 'tapferkeit'));
  }
  ml.missions.push({ id: m.id, name: m.name, emoji: m.emoji, age, outcome });
  setFlag(state, 'einsatz', true);
  ml.merit = clamp(ml.merit + Math.round(-4 + 14 * perf) + (held ? 6 : 0), 0, 100);
  if (m.medal) parts.push(addMedal(state, ml, m.medal));
  if (!m.home) {
    const abroad = ml.missions.filter((x) => !DATA.missions.find((d) => d.id === x.id)?.home).length;
    parts.push(addMedal(state, ml, 'einsatzmedaille'));
    if (abroad >= 3) parts.push(addMedal(state, ml, 'einsatzmedaille_silber'));
    if (abroad >= 6) parts.push(addMedal(state, ml, 'einsatzmedaille_gold'));
  }
  // Auslandsverwendungszuschlag: steuerfrei.
  const bonus = Math.round(world.localWage(state, m.bonus));
  if (bonus > 0) {
    state.character.money += bonus;
    book(state, 'militaer', bonus);
  }
  addStat(state, 'happiness', m.home ? 3 : -2);
  const medals = parts.filter(Boolean);
  const head = wounded
    ? tr`${m.emoji} ${m.name}: Du wirst verwundet, kommst aber nach Hause.`
    : held
      ? tr`${m.emoji} ${m.name}: Du hast unter Gefahr anderen geholfen. Alle reden darüber.`
      : perf >= 0.6
        ? tr`${m.emoji} ${m.name}: Ein erfolgreicher Einsatz.`
        : tr`${m.emoji} ${m.name}: Du bist zurück. Es lief nicht alles glatt.`;
  const money = bonus > 0 ? tr` Zulage: ${formatMoney(bonus, state)} (steuerfrei).` : '';
  const text = `${head}${money}${medals.length ? ` ${tr`Auszeichnung:`} ${medals.join(', ')}.` : ''}`;
  log(state, text);
  return { text, emoji: m.emoji, good: !wounded };
}

export function missionBlocker(state: GameState): string | null {
  const ml = militaryData(state);
  if (!ml || ml.status !== 'aktiv' || !isSoldier(state)) return tr`Nur im aktiven Dienst.`;
  if (ml.study) return tr`Erst das Studium abschließen.`;
  if (ml.lastMission !== undefined && ml.lastMission >= state.character.age) return tr`Dieses Jahr warst du schon im Einsatz.`;
  if (!missionPool(state, ml).length) return tr`Gerade kein passender Einsatz.`;
  if (state.character.stats.health < 35) return tr`Gesundheit reicht nicht.`;
  return null;
}

/** Freiwillig für einen Einsatz melden: öffnet die Szene. */
export function volunteerMission(state: GameState, content: LifeContent): SceneStart {
  const block = missionBlocker(state);
  if (block) return { state, success: false, text: block };
  const next = clone(state);
  const ml = militaryData(next)!;
  const text = withRng(next, (rng) => {
    const m = rng.pick(missionPool(next, ml));
    ml.lastMission = next.character.age;
    openScene(next, content, rng, 'einsatz' as SceneKind, {
      mission: m.id,
      danger: Math.round(m.danger * (branchDef(ml.branch)?.danger ?? 1)),
      title: m.name,
      employer: forceName(next, ml),
      speaker: rankSpeaker(content, rng, ml.track === 'offizier' ? tr`Oberst` : tr`Hauptmann`),
      see: ml.branch === 'marine' || m.id === 'piraterie' || m.id === 'embargo' ? 1 : 0,
      heim: m.home ? 1 : 0,
      sani: ml.branch === 'sanitaet' ? 1 : 0,
      cyber: ml.branch === 'cyber' ? 1 : 0,
      spezial: ml.branch === 'spezial' ? 1 : 0,
      lead: ml.track === 'mannschaft' ? 0 : 1,
      held: 0,
      wound: 0,
      gefecht: 0,
    });
    return tr`${m.emoji} Marschbefehl: ${m.name} (${m.months} Monate).`;
  });
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

registerSceneKind('einsatz' as SceneKind, {
  label: tr`Einsatz gut überstehen`,
  chance: (_s, _sc, perf) => clamp(0.3 + 0.7 * perf, 0.05, 0.98),
  finish: (state, _content, sc, perf, rng) => {
    const ml = militaryData(state);
    const m = DATA.missions.find((x) => x.id === sc.ctx.mission);
    if (!ml || !m) return { text: tr`Der Einsatz ist vorbei.`, emoji: '🎖️', good: true };
    const r = resolveMission(state, ml, m, rng, perf, { held: Number(sc.ctx.held), wound: Number(sc.ctx.wound), gefecht: Number(sc.ctx.gefecht) });
    if (state.character.alive) syncJob(state, ml);
    return r;
  },
});

// ---------------------------------------------------------------------------
// Lehrgänge und Aktionen

export interface MilitaryAction {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  chance?: number;
  enabled: boolean;
  reason?: string;
}

function courseChance(state: GameState, c: CourseDef): number {
  const v = state.character.stats[c.stat];
  return clamp(c.base + (v - c.min) / 80, 0.1, 0.95);
}

function courseBlocker(state: GameState, ml: MilitaryData, c: CourseDef): string | null {
  if (ml.courses.includes(c.id)) return tr`Schon bestanden.`;
  if (c.id === 'fuehrerschein' && hasFlag(state, 'fuehrerschein')) return tr`Hast du schon.`;
  if (ml.study && c.id !== 'sprachen') return tr`Erst das Studium abschließen.`;
  if (ml.service === 'wehrdienst' && !['fuehrerschein', 'schuetzenschnur', 'leistungsabzeichen', 'sanitaeter'].includes(c.id)) return tr`Nicht im kurzen Wehrdienst.`;
  if (c.branches && !c.branches.includes(ml.branch)) return tr`Nicht in deiner Teilstreitkraft.`;
  if (c.tracks && !c.tracks.includes(ml.track)) return tr`Nicht in deiner Laufbahn.`;
  if (c.minRank !== undefined && ml.rank < c.minRank) return tr`Erst nach einer Beförderung.`;
  if (c.merit !== undefined && ml.merit < c.merit) return tr`Braucht eine bessere Beurteilung (${c.merit}).`;
  if (c.quals && !c.quals.some((q) => hasFlag(state, `qual:${q}`))) return tr`Braucht Abitur oder Studium.`;
  if (c.health !== undefined && state.character.stats.health < c.health) return tr`Gesundheit reicht nicht.`;
  if (c.id === 'offizier' && state.character.age > 32) return tr`Nur bis 32 Jahre.`;
  return null;
}

export function militaryActions(state: GameState): MilitaryAction[] {
  const ml = militaryData(state);
  const out: MilitaryAction[] = [];
  const blocked = hasFlag(state, 'inHaft') ? tr`Nicht in Haft.` : !state.character.alive ? tr`Nicht möglich.` : undefined;
  const add = (a: Omit<MilitaryAction, 'enabled'>, reason?: string | null) => out.push({ ...a, enabled: !reason && !blocked, reason: reason ?? blocked });
  const age = state.character.age;
  if (ml?.status === 'aktiv' && isSoldier(state)) {
    const pool = missionPool(state, ml);
    add({ id: 'einsatz', emoji: '🌍', label: tr`Für einen Einsatz melden`, hint: pool.length ? tr`Gefährlich, aber mit steuerfreier Zulage, Orden und besserer Beurteilung.` : tr`Im Wehrdienst nur Hilfseinsätze im Inland.` }, missionBlocker(state));
    const slot = used(state, 'militaer:lehrgang') ? tr`Ein Lehrgang pro Jahr.` : null;
    for (const c of DATA.courses) {
      const reason = courseBlocker(state, ml, c);
      // Bestandene und unpassende Lehrgänge nicht anzeigen, damit die Liste kurz bleibt.
      if (reason && (ml.courses.includes(c.id) || (c.branches && !c.branches.includes(ml.branch)) || (c.tracks && !c.tracks.includes(ml.track)))) continue;
      add({ id: `lehrgang:${c.id}`, emoji: c.emoji, label: c.name, hint: c.desc, chance: courseChance(state, c) }, reason ?? slot);
    }
    if (['heer', 'marine'].includes(ml.branch) && ml.service !== 'wehrdienst' && !ml.study) {
      const reason = age > 35 ? tr`Nur bis 35 Jahre.` : state.character.stats.fitness < 60 ? tr`Fitness ab 60.` : used(state, 'militaer:auswahl') ? tr`Dieses Jahr schon versucht.` : null;
      add({ id: 'spezial', emoji: '🦅', label: tr`Auswahl der Spezialkräfte`, hint: tr`Tagelange Prüfung an der Grenze. Wer besteht, bekommt +15 % Zulage und gefährlichere Einsätze.` }, reason);
    }
    if (hasFlag(state, 'ptbs')) add({ id: 'therapie', emoji: '🫂', label: tr`Zum Truppenpsychologen`, hint: tr`Die Erinnerungen an den Einsatz belasten dich. Hilfe ist kostenlos.` }, used(state, 'militaer:therapie') ? tr`Dieses Jahr schon gemacht.` : null);
    const repay = repayCost(state, ml);
    add({ id: 'entlassung', emoji: '📝', label: ml.service === 'wehrdienst' ? tr`Wehrdienst abbrechen` : tr`Entlassung beantragen`, hint: repay > 0 ? tr`Du musst ${formatMoney(repay, state)} Studienkosten zurückzahlen.` : ml.service === 'beruf' ? tr`Du verlierst den Anspruch auf die Pension.` : tr`Der Dienst endet sofort.` }, ml.service === 'wehrdienst' && militaryCountry(state).mode === 'pflicht' ? tr`Pflichtdienst, abbrechen geht nicht.` : null);
  } else if (ml && ml.status === 'ende' && ml.reservist && age < 60) {
    add({ id: 'reserve', emoji: '🎒', label: tr`Reserveübung`, hint: tr`Zwei Wochen Übung, Kameraden wiedersehen. Bringt ${formatMoney(world.localWage(state, RESERVE_PAY), state)}.` }, used(state, 'militaer:reserve') ? tr`Dieses Jahr schon gemacht.` : !canWork(state) || hasFlag(state, 'retired') ? null : null);
  }
  if (hasFlag(state, 'ptbs') && !(ml?.status === 'aktiv' && isSoldier(state))) {
    const cost = world.localPrice(state, 1500);
    add({ id: 'therapie', emoji: '🫂', label: tr`Therapie für Veteranen`, hint: tr`Gespräche helfen gegen die Bilder im Kopf. Kostet ${formatMoney(cost, state)}.` }, used(state, 'militaer:therapie') ? tr`Dieses Jahr schon gemacht.` : state.character.money < cost ? tr`Zu teuer.` : null);
  }
  return out;
}

function repayCost(state: GameState, ml: MilitaryData): number {
  if (ml.track !== 'offizier' || ml.service !== 'zeit') return 0;
  const left = Math.max(0, ml.until - state.character.age);
  if (!left) return 0;
  const studied = ml.study || hasFlag(state, 'militaer_studium');
  return studied ? Math.round(world.localPrice(state, STUDY_COST_PER_YEAR * Math.min(4, left))) : 0;
}

export function militaryAction(state: GameState, content: LifeContent, id: string): { state: GameState; success: boolean; text: string } {
  if (id === 'einsatz') return volunteerMission(state, content);
  if (id === 'spezial') return startSelection(state, content);
  const a = militaryActions(state).find((x) => x.id === id);
  if (!a) throw new Error(`Unbekannte Aktion "${id}".`);
  if (!a.enabled) return { state, success: false, text: a.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const ml = militaryData(next);
  const text = withRng(next, (rng) => {
    if (id.startsWith('lehrgang:')) {
      life(next).actionsThisYear.push('militaer:lehrgang');
      return takeCourse(next, ml!, courseDef(id.slice(9))!, rng);
    }
    life(next).actionsThisYear.push(`militaer:${id}`);
    switch (id) {
      case 'therapie': {
        if (!(ml?.status === 'aktiv' && isSoldier(next))) {
          const cost = world.localPrice(next, 1500);
          next.character.money -= cost;
          book(next, 'sonstiges', -cost);
        }
        if (rng.chance(0.55)) {
          setFlag(next, 'ptbs', false);
          addStat(next, 'happiness', 8);
          return tr`🫂 Die Gespräche helfen. Die Nächte werden ruhiger.`;
        }
        addStat(next, 'happiness', 2);
        return tr`🫂 Ein Anfang. Es braucht noch Zeit.`;
      }
      case 'reserve': {
        const pay = Math.round(world.localWage(next, RESERVE_PAY));
        next.character.money += pay;
        book(next, 'militaer', pay);
        addStat(next, 'fitness', 2);
        addStat(next, 'happiness', 2);
        return tr`🎒 Zwei Wochen Reserveübung. Alte Kameraden, neue Technik. ${formatMoney(pay, next)} gibt es dafür.`;
      }
      case 'entlassung': {
        const cost = repayCost(next, ml!);
        if (cost > 0) {
          next.character.money -= cost;
          book(next, 'sonstiges', -cost);
        }
        return endService(next, ml!, 'antrag');
      }
    }
    return '';
  });
  if (text) log(next, text);
  return { state: next, success: true, text };
}

function takeCourse(state: GameState, ml: MilitaryData, c: CourseDef, rng: Rng): string {
  if (!rng.chance(courseChance(state, c))) {
    ml.merit = clamp(ml.merit - 2, 0, 100);
    return tr`${c.emoji} ${c.name}: nicht bestanden. Nächstes Jahr wieder.`;
  }
  ml.courses.push(c.id);
  ml.merit = clamp(ml.merit + 4, 0, 100);
  const extra: string[] = [];
  switch (c.id) {
    case 'fuehrerschein':
      setFlag(state, 'fuehrerschein', true);
      break;
    case 'schuetzenschnur':
    case 'leistungsabzeichen':
    case 'einzelkaempfer':
    case 'fallschirm':
      extra.push(addMedal(state, ml, c.id));
      addStat(state, 'fitness', 2);
      break;
    case 'pilot':
      extra.push(addMedal(state, ml, 'pilot'));
      setFlag(state, 'pilotenschein', true);
      break;
    case 'sanitaeter':
      setFlag(state, 'sanitaeter', true);
      break;
    case 'sprachen':
      addStat(state, 'smarts', 3);
      break;
    case 'it_sicherheit':
      setFlag(state, 'it_sicherheit', true);
      addStat(state, 'smarts', 2);
      break;
    case 'unteroffizier':
      ml.track = 'unteroffizier';
      ml.rank = 0;
      ml.rankSince = state.character.age;
      ml.until = Math.max(ml.until, ml.sinceAge + 8);
      break;
    case 'offizier': {
      ml.track = 'offizier';
      ml.rankSince = state.character.age;
      ml.until = Math.max(ml.until, state.character.age + 8);
      if (hasFlag(state, 'qual:bachelor') || hasFlag(state, 'qual:master')) ml.rank = 1;
      else {
        ml.rank = 0;
        ml.study = { field: rng.pick(DATA.studyFields), untilAge: state.character.age + 4, medic: false };
      }
      break;
    }
  }
  syncJob(state, ml);
  const medals = extra.filter(Boolean);
  const rank = rankName(state, ml);
  if (c.id === 'unteroffizier' || c.id === 'offizier') return tr`${c.emoji} ${c.name} bestanden! Du bist jetzt ${rank}. Deine Dienstzeit verlängert sich.`;
  return tr`${c.emoji} ${c.name} bestanden!${medals.length ? ` ${medals.join(', ')}` : ''}`;
}

/** Auswahlverfahren der Spezialkräfte (Szene). */
export function startSelection(state: GameState, content: LifeContent): SceneStart {
  const a = militaryActions(state).find((x) => x.id === 'spezial');
  if (!a?.enabled) return { state, success: false, text: a?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push('militaer:auswahl');
  const s = next.character.stats;
  withRng(next, (rng) => {
    openScene(next, content, rng, 'auswahl' as SceneKind, {
      spezial: 1,
      base: clamp(0.18 + (s.fitness - 60) / 120 + (s.health - 60) / 200, 0.08, 0.5),
      title: tr`Spezialkräfte`,
      employer: militaryCountry(next).force,
      speaker: rankSpeaker(content, rng, tr`Oberstabsfeldwebel`),
    });
  });
  const text = tr`🦅 Du meldest dich zur Auswahl der Spezialkräfte.`;
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

// ---------------------------------------------------------------------------
// Dienstende

const AGE_LIMIT: Record<Track, number[]> = {
  mannschaft: [55],
  unteroffizier: [55],
  offizier: [56, 56, 56, 56, 58, 60, 61, 62, 62, 62, 62],
};
function ageLimit(ml: MilitaryData): number {
  const l = AGE_LIMIT[ml.track];
  return l[Math.min(ml.rank, l.length - 1)];
}

/** Dienst beenden (Vertragsende, Antrag). Gibt den Logtext zurück, setzt die Prompt-Markierung. */
function endService(state: GameState, ml: MilitaryData, why: 'ende' | 'antrag' | 'haft' | 'pension'): string {
  const l = life(state);
  const age = state.character.age;
  const salary = l.job?.id === 'militaer' ? l.job.salary : militarySalary(state, ml);
  const rank = rankName(state, ml);
  ml.status = 'ende';
  ml.endAge = age;
  ml.extend = false;
  if (l.job?.id === 'militaer') endJob(state, why === 'haft' ? 'entlassen' : why === 'pension' ? 'rente' : 'gekündigt');
  setFlag(state, 'soldat', false);
  setFlag(state, 'gedient', true);
  if (ml.years >= 4 || ml.missions.some((m) => !DATA.missions.find((d) => d.id === m.id)?.home)) setFlag(state, 'veteran', true);
  if (ml.years >= 0.5 && why !== 'haft') ml.reservist = true;
  if (ml.reservist) setFlag(state, 'reservist', true);
  if (wehrpflicht(state)?.status !== 'zivildienst') setWehrpflicht(state, 'gedient');
  const parts: string[] = [];
  if (why === 'pension') {
    const pension = Math.round(salary * Math.min(0.7175, 0.0179375 * ml.years));
    startRetirement(state);
    l.pension = Math.max(l.pension ?? 0, pension);
    parts.push(tr`🎖️ Mit ${age} gehst du als ${rank} in Pension: ${formatMoney(l.pension, state)} brutto im Jahr.`);
    if (ml.track === 'offizier' && ml.rank >= 7 && ml.merit >= 75) {
      const m = addMedal(state, ml, 'verdienstorden');
      if (m) parts.push(tr`Zum Abschied: ${m}.`);
    }
    return parts.join(' ');
  }
  // Übergangsbeihilfe nach mindestens 4 Jahren (steuerfrei).
  if (ml.service !== 'wehrdienst' && ml.years >= 4 && why !== 'haft') {
    const amount = Math.round(salary * Math.min(1, 0.065 * ml.years));
    state.character.money += amount;
    book(state, 'militaer', amount);
    parts.push(tr`Übergangsbeihilfe: ${formatMoney(amount, state)} (steuerfrei).`);
  }
  // Ruhender Job kommt zurück (Arbeitsplatzschutz).
  const paused = ml.pausedJob;
  ml.pausedJob = null;
  if (paused && !l.job && why !== 'haft') {
    l.job = { ...paused, sinceAge: paused.sinceAge };
    setFlag(state, 'hasJob', true);
    parts.push(tr`Du kehrst als ${paused.title} an deinen alten Arbeitsplatz zurück.`);
  }
  const head = why === 'antrag'
    ? tr`📝 Du scheidest als ${rank} aus dem Dienst aus.`
    : why === 'haft'
      ? tr`📝 Nach der Verurteilung wirst du aus dem Dienst entlassen.`
      : ml.service === 'wehrdienst'
        ? tr`🪖 ${ml.shortName ?? tr`Wehrdienst`} vorbei. Du gehst als ${rank} nach Hause.`
        : tr`🎖️ Deine Dienstzeit ist um. Du verlässt die Truppe als ${rank}.`;
  if (why === 'ende' && age < 50) ml.extend = true;
  return [head, ...parts].join(' ');
}

function canBecomeCareer(state: GameState, ml: MilitaryData): boolean {
  return ml.service === 'zeit' && ml.track !== 'mannschaft' && ml.merit >= 60 && state.character.age <= 40;
}
function careerChance(ml: MilitaryData): number {
  return clamp(0.45 + (ml.merit - 60) / 80, 0.2, 0.9);
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Ein Jahr im aktiven Dienst (aus workYear, nachdem der Sold gezahlt ist). Gibt Zulagen zurück (brutto). */
function militaryYear(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const ml = ensureMilitary(state);
  if (ml.yearDone === age) return 0;
  ml.yearDone = age;
  const s = state.character.stats;
  const branch = branchDef(ml.branch);
  const job = life(state).job!;
  const extra = Math.round(job.salary * zulage(ml));
  ml.years += ml.service === 'wehrdienst' ? Math.min(12, ml.months ?? 6) / 12 : 1;
  void content;

  // Studium an der Universität der Streitkräfte.
  if (ml.study) {
    addStat(state, 'smarts', 2);
    if (age >= ml.study.untilAge) {
      const f = ml.study.field;
      if (ml.study.medic) {
        awardQualification(state, 'staatsexamen', { field: 'medizin' });
        awardQualification(state, 'md', { field: 'medizin' });
      } else {
        awardQualification(state, 'bachelor', { field: f });
        awardQualification(state, 'master', { field: f });
      }
      setFlag(state, 'militaer_studium', true);
      ml.study = undefined;
      ml.rank = Math.max(ml.rank, ml.track === 'offizier' ? (f === 'medizin' ? 3 : 1) : ml.rank);
      ml.rankSince = age;
      syncJob(state, ml);
      log(state, tr`🎓 Studium an der Universität der Streitkräfte geschafft (${fieldName(f)}). Du bist jetzt ${rankName(state, ml)}.`, age);
    }
  }

  // Beurteilung.
  const w = branch?.stats ?? { fitness: 0.5, smarts: 0.5 };
  const statScore = Object.entries(w).reduce((sum, [k, f]) => sum + (f ?? 0) * s[k as StatKey], 0);
  const orden = ml.medals.filter((m) => medalDef(m)?.kind === 'orden').length;
  const target = 20 + statScore * 0.42 + Math.min(10, ml.courses.length * 2) + Math.min(8, orden * 2) + (s.happiness - 50) / 8;
  ml.merit = clamp(Math.round(ml.merit + (target - ml.merit) * 0.3 + rng.int(-5, 5)), 0, 100);

  // Belastung.
  addStat(state, 'happiness', ml.service === 'wehrdienst' ? -1 : -2);
  addStat(state, 'fitness', ml.study ? 0 : 1);
  if (ml.branch === 'spezial' && rng.chance(0.3)) addStat(state, 'health', -2);
  if (hasFlag(state, 'ptbs')) addStat(state, 'happiness', -3);

  // Automatischer Einsatz (der Dienst fragt nicht immer).
  if (!ml.study && ml.service !== 'wehrdienst' && (ml.lastMission ?? -9) < age - 1) {
    const pool = missionPool(state, ml);
    const p = 0.15 * (ml.branch === 'spezial' ? 1.8 : ml.branch === 'cyber' ? 0.5 : 1);
    if (pool.length && rng.chance(p)) {
      const m = rng.pick(pool);
      const perf = clamp(0.35 + (statScore - 50) / 100 + ml.merit / 400 + (rng.next() - 0.5) * 0.4, 0, 1);
      resolveMission(state, ml, m, rng, perf);
      if (!state.character.alive) return 0;
    }
  } else if (ml.service === 'wehrdienst' && rng.chance(0.12)) {
    const home = missionPool(state, ml);
    if (home.length) resolveMission(state, ml, rng.pick(home), rng, clamp(0.5 + (s.fitness - 50) / 100, 0, 1));
  }

  // Ehrenzeichen für Dienstjahre.
  const medals: string[] = [];
  if (ml.years >= 5 && ml.merit >= 50) medals.push(addMedal(state, ml, 'ehrenzeichen_bronze'));
  if (ml.years >= 10 && ml.merit >= 60) medals.push(addMedal(state, ml, 'ehrenzeichen_silber'));
  if (ml.years >= 20 && ml.merit >= 70) medals.push(addMedal(state, ml, 'ehrenzeichen_gold'));
  const got = medals.filter(Boolean);
  if (got.length) log(state, tr`🎖️ Auszeichnung: ${got.join(', ')}.`, age);

  // Beförderung.
  if (!ml.study) promoteMilitary(state, ml, rng, age);
  syncJob(state, ml);

  // Ende der Verpflichtung oder Altersgrenze.
  if (ml.service === 'beruf' && age >= ageLimit(ml)) {
    log(state, endService(state, ml, 'pension'), age);
  } else if (ml.service !== 'beruf' && age >= ml.until) {
    log(state, endService(state, ml, 'ende'), age);
  }
  return extra;
}

/**
 * Beförderung nach Dienstzeit im Rang, Beurteilung, Lehrgang und Planstellen (chance).
 * 'frueh' (Ereignis): ein Jahr früher und mit etwas schwächerer Beurteilung, ohne Würfeln.
 */
function promoteMilitary(state: GameState, ml: MilitaryData, rng: Rng, age: number, mode: 'normal' | 'frueh' = 'normal'): boolean {
  const ranks = ranksOf(ml.track);
  const next = ranks[ml.rank + 1];
  if (!next) return false;
  if (ml.service === 'wehrdienst' && ml.rank >= 1) return false;
  const early = mode === 'frueh';
  if (age - ml.rankSince < next.years - (early ? 1 : 0)) return false;
  if (ml.merit < next.merit - (early ? 8 : 0)) return false;
  if (next.course && !ml.courses.includes(next.course)) return false;
  if (!early && !rng.chance(next.chance)) return false;
  ml.rank += 1;
  ml.rankSince = age;
  const name = rankName(state, ml);
  addStat(state, 'happiness', 4);
  log(state, tr`⭐ Beförderung! Du bist jetzt ${name}.`, age);
  return true;
}

function ensureMilitary(state: GameState): MilitaryData {
  const ml = militaryData(state);
  if (ml && ml.status === 'aktiv') return ml;
  // Alter Spielstand oder Job ohne Daten (z. B. aus einem Test): als Zeitsoldat/in anlegen.
  const job = life(state).job;
  const officer = job?.id === 'offizier' || /Leutnant|Hauptmann|Major|Oberst|General/.test(job?.title ?? '');
  const track: Track = officer ? 'offizier' : 'mannschaft';
  const fresh = newMilitary(state, 'zeit', track, 'heer', 4);
  fresh.rank = officer ? clamp((job?.level ?? 0) * 2 + 1, 1, 9) : clamp(job?.level ?? 0, 0, 5);
  fresh.sinceAge = job?.sinceAge ?? state.character.age;
  fresh.years = Math.max(0, state.character.age - fresh.sinceAge);
  fresh.until = Math.max(state.character.age + 2, fresh.sinceAge + (officer ? 13 : 8));
  setMilitary(state, fresh);
  if (job) {
    job.id = 'militaer';
    syncJob(state, fresh);
  }
  setFlag(state, 'soldat', true);
  return fresh;
}

/** Alte Spielstände mit den Jobs "bundeswehr" und "offizier" umstellen. Gibt eine Kopie zurück, wenn sich etwas ändert. */
export function migrateMilitary(state: GameState): GameState {
  const job = (state.extra.life as LifeData | undefined)?.job;
  if (!job || (job.id !== 'bundeswehr' && job.id !== 'offizier')) return state;
  const next = structuredClone(state);
  ensureMilitary(next);
  return next;
}

/** Zivildienst (eigenes Jahr): Sold wie Wehrdienst, endet nach der Dienstzeit. */
function civilYear(state: GameState, _content: LifeContent, _rng: Rng, age: number): number {
  const l = life(state);
  const wp = wehrpflicht(state);
  addStat(state, 'happiness', 1);
  const ml = militaryData(state);
  const until = ml?.service === 'zivildienst' ? ml.until : (l.job?.sinceAge ?? age) + 1;
  if (age >= until) {
    const title = l.job?.title ?? '';
    endJob(state, 'gekündigt');
    if (ml) {
      ml.status = 'ende';
      ml.endAge = age;
      const paused = ml.pausedJob;
      ml.pausedJob = null;
      if (paused) {
        l.job = paused;
        setFlag(state, 'hasJob', true);
      }
    }
    setFlag(state, 'zivildienst', true);
    setFlag(state, 'gedient', true);
    if (wp) wp.status = 'zivildienst';
    log(state, tr`🤝 Dein Dienst als ${title} ist vorbei. Viele dort werden dich vermissen.`, age);
  }
  return 0;
}

function startCivil(state: GameState, rng: Rng): string {
  const c = militaryCountry(state);
  const civil = c.civil!;
  const l = life(state);
  const where = rng.pick([tr`Pflegeheim Sonnenhof`, tr`Rettungsdienst`, tr`Kinderklinik`, tr`Lebensmitteltafel`, tr`Werkstatt für Menschen mit Behinderung`, tr`Jugendherberge`]);
  const title = genderTitle(tr`${civil.name}leistende/r`, playerGender(state));
  const ml: MilitaryData = { ...newMilitary(state, 'zivildienst', 'mannschaft', 'heer', Math.ceil(civil.months / 12), civil.months), status: 'aktiv' };
  if (l.job) ml.pausedJob = l.job;
  setMilitary(state, ml);
  const salary = Math.round(world.localWage(state, CONSCRIPT_MONTHLY * (c.pay ?? 1) * Math.min(12, civil.months) * 0.9));
  l.sideJob = null;
  l.job = { id: 'zivildienst', title, salary, maxSalary: salary, performance: 60, sinceAge: state.character.age, level: 0, levelSinceAge: state.character.age, employer: where, steps: [{ title, fromAge: state.character.age, salary }] };
  setFlag(state, 'hasJob', true);
  setWehrpflicht(state, 'zivildienst');
  return tr`🤝 ${civil.name}: ${civil.months} Monate bei ${where}.`;
}

/** Wehrpflicht-Ablauf, der ohne Entscheidung läuft (Registrierung, Los, Musterung untauglich), Reserve, Haft. */
function militaryHookYear(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const ml = militaryData(state);
  const l = life(state);
  // Haft oder anderer Job: aktiver Dienst endet.
  if (ml?.status === 'aktiv' && ml.service !== 'zivildienst' && l.job?.id !== 'militaer') {
    log(state, endService(state, ml, hasFlag(state, 'inHaft') ? 'haft' : 'antrag'), age);
  }
  if (ml && ml.status === 'ende' && ml.reservist && age >= 60) {
    ml.reservist = false;
    setFlag(state, 'reservist', false);
  }
  const c = militaryCountry(state);
  const wp = wehrpflicht(state);
  const g = playerGender(state);
  if (age < 18 || !state.character.alive || wp) return;
  if (c.genders && !c.genders.includes(g)) return;
  if (c.mode === 'registrierung') {
    setWehrpflicht(state, 'registriert');
    log(state, tr`📋 Du registrierst dich, wie alle Männer mit 18, beim Selective Service. Eingezogen wird niemand, solange es keinen Krieg gibt.`, age);
    return;
  }
  if (c.mode === 'los') {
    if (rng.chance(c.lottery ?? 0.5)) {
      if (c.partTime) {
        setWehrpflicht(state, 'gedient');
        setFlag(state, 'gedient', true);
        addStat(state, 'fitness', 3);
        log(state, tr`⚪ Bei der Auslosung ziehst du eine weiße Kugel: Ein Jahr lang dienst du samstags. Frühsport, Marschieren, Gemeinschaftsarbeit.`, age);
      } else {
        setWehrpflicht(state, 'gezogen');
        log(state, tr`📨 Du wirst zum Wehrdienst eingezogen.`, age);
      }
    } else {
      setWehrpflicht(state, 'nicht_gezogen');
      log(state, tr`⚫ Bei der Auslosung hast du Glück: Du musst nicht dienen.`, age);
    }
    return;
  }
  if (c.mode === 'pflicht' && (c.exemptFlags ?? []).some((f) => hasFlag(state, f))) {
    setWehrpflicht(state, 'befreit');
    log(state, tr`🥇 Dank deiner Medaille bist du vom Wehrdienst befreit.`, age);
    return;
  }
  if (c.mode === 'pflicht' && (state.character.stats.health < 30 || state.character.stats.fitness < 15)) {
    setWehrpflicht(state, 'untauglich');
    log(state, tr`🩺 Musterung: untauglich. Du musst nicht dienen.`, age);
  }
}

function musterungDue(state: GameState): boolean {
  const age = state.character.age;
  const c = militaryCountry(state);
  const wp = wehrpflicht(state);
  if (age < 18 || age > (c.deferMax ?? 26) + 2 || hasFlag(state, 'inHaft')) return false;
  if (c.genders && !c.genders.includes(playerGender(state))) return false;
  if (militaryData(state)?.status === 'aktiv') return false;
  if (life(state).stage || life(state).decision) return false;
  if (c.mode === 'pflicht') return !wp || (wp.status === 'zurueckgestellt' && age > wp.age);
  if (c.mode === 'fragebogen') return !wp;
  if (c.mode === 'los') return wp?.status === 'gezogen';
  return false;
}

registerPrompt({
  kind: 'musterung',
  cooldown: 0,
  maxTimes: 0,
  weight: (s) => (musterungDue(s) ? 1000 : 0),
  make: (s): MarketPrompt => {
    const c = militaryCountry(s);
    const age = s.character.age;
    const sold = formatMoney(Math.round(world.localWage(s, CONSCRIPT_MONTHLY * (c.pay ?? 1))), s);
    if (c.mode === 'fragebogen') {
      const short = c.short ?? { name: tr`Freiwilliger Wehrdienst`, months: 6 };
      return {
        kind: 'musterung',
        emoji: '📨',
        title: tr`Post von der ${c.force}`,
        text: tr`Ein Fragebogen zum Wehrdienst. Ausfüllen ist für Männer Pflicht, dienen ist freiwillig.`,
        options: [
          { label: tr`🪖 ${short.name} (${short.months} Monate)`, hint: tr`Rund ${sold} im Monat. Ein laufender Job ruht und wartet auf dich.` },
          { label: tr`🙅 Kein Interesse ankreuzen`, hint: tr`Fragebogen ausgefüllt, fertig.` },
          { label: tr`🗑️ Ignorieren`, hint: tr`Wer nicht antwortet, bekommt ein Bußgeld.` },
        ],
        defaultIndex: 1,
        data: { months: short.months, name: short.name },
      };
    }
    const options: PromptOption[] = [{ label: tr`🪖 Wehrdienst leisten (${c.months} Monate)`, hint: tr`Rund ${sold} im Monat. Ein laufender Job ruht und wartet auf dich.` }];
    const ids = ['dienen'];
    if (c.civil) {
      options.push({ label: tr`🤝 ${c.civil.name} (${c.civil.months} Monate)`, hint: tr`Im Pflegeheim, Rettungsdienst oder in der Kinderklinik helfen.` });
      ids.push('zivil');
    }
    if (c.buyout) {
      const cost = world.localPrice(s, c.buyout);
      options.push({ label: tr`💰 Freikaufen (${formatMoney(cost, s)})`, hint: tr`Nur vier Wochen Grundausbildung.` });
      ids.push('freikauf');
    }
    if (c.deferMax && age < c.deferMax) {
      options.push({ label: tr`⏳ Zurückstellen lassen`, hint: tr`Später dienen, spätestens mit ${c.deferMax}.` });
      ids.push('zurueck');
    }
    return {
      kind: 'musterung',
      emoji: '🪖',
      title: tr`Musterung: tauglich`,
      text: tr`Die ${c.force} hat dich gemustert. Wie leistest du deine Wehrpflicht?`,
      options,
      defaultIndex: 0,
      data: { ids: ids.join(','), cost: c.buyout ? world.localPrice(s, c.buyout) : 0 },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const c = militaryCountry(s);
    if (c.mode === 'fragebogen') {
      setWehrpflicht(s, i === 0 ? 'gedient' : 'kein_interesse');
      if (i === 0) return startShort(s, Number(p.data.months), String(p.data.name));
      if (i === 2) {
        const fine = world.localPrice(s, 250);
        s.character.money -= fine;
        book(s, 'sonstiges', -fine);
        return tr`🗑️ Der Fragebogen landet im Altpapier. Ein paar Wochen später kommt ein Bußgeldbescheid über ${formatMoney(fine, s)}.`;
      }
      return tr`🙅 Du kreuzt „kein Interesse“ an. Für dich ist das Thema erledigt.`;
    }
    const id = String(p.data.ids).split(',')[i] ?? 'dienen';
    if (id === 'zivil') return startCivil(s, rng);
    if (id === 'freikauf') {
      const cost = Number(p.data.cost);
      if (s.character.money < cost) {
        setWehrpflicht(s, 'gedient');
        return tr`Für den Freikauf fehlt das Geld. ` + startShort(s, c.months ?? 6, tr`Wehrdienst`);
      }
      s.character.money -= cost;
      book(s, 'sonstiges', -cost);
      setWehrpflicht(s, 'freigekauft');
      setFlag(s, 'gedient', true);
      return tr`💰 Du kaufst dich frei. Nach vier Wochen Grundausbildung bist du wieder zu Hause.`;
    }
    if (id === 'zurueck') {
      setWehrpflicht(s, 'zurueckgestellt');
      return tr`⏳ Du wirst zurückgestellt. Die Musterung holt dich später wieder ein.`;
    }
    setWehrpflicht(s, 'gedient');
    return startShort(s, c.months ?? 6, tr`Wehrdienst`);
  },
});

// Werbung für den freiwilligen Kurzdienst (Frankreich, Niederlande, Polen, Indien).
registerPrompt({
  kind: 'militaer_werbung',
  cooldown: 3,
  maxTimes: 1,
  weight: (s) => {
    const c = militaryCountry(s);
    const age = s.character.age;
    return c.mode === 'freiwillig' && c.short && age >= 18 && age <= 22 && !militaryData(s) && !life(s).stage && !shortService(s)?.reason ? 1.5 : 0;
  },
  make: (s) => {
    const c = militaryCountry(s);
    const short = c.short!;
    return {
      kind: 'militaer_werbung',
      emoji: '🎖️',
      title: tr`${short.name}?`,
      text: tr`Auf dem Handy taucht Werbung der ${c.force} auf: ${short.months} Monate, Sold, Führerschein inklusive.`,
      options: [
        { label: tr`🪖 Mitmachen`, hint: tr`${short.months} Monate Dienst. Ein laufender Job endet.` },
        { label: tr`👋 Weiterscrollen`, hint: tr`Nichts passiert.` },
      ],
      defaultIndex: 1,
      data: { months: short.months, name: short.name },
    };
  },
  resolve: (s, _c, _rng, p, i) => {
    if (i !== 0) return tr`👋 Du scrollst weiter.`;
    if (shortService(s)?.reason) return tr`Gerade passt es nicht.`;
    return startShort(s, Number(p.data.months), String(p.data.name), false);
  },
});

registerPrompt({
  kind: 'dienstzeitende',
  cooldown: 0,
  maxTimes: 0,
  weight: (s) => {
    const ml = militaryData(s);
    // Nur direkt nach dem Dienstende (zwei Jahre), nicht Jahrzehnte später nach der Rente.
    return ml?.extend && !life(s).job && s.character.age <= (ml.endAge ?? 0) + 2 ? 1000 : 0;
  },
  make: (s) => {
    const ml = militaryData(s)!;
    const options: PromptOption[] = [
      { label: ml.service === 'wehrdienst' ? tr`🎖️ Bleiben: 4 Jahre als Zeitsoldat/in` : tr`🎖️ Um 4 Jahre verlängern`, hint: tr`Gleicher Rang, weiter Sold, Einsätze und Lehrgänge.` },
      { label: tr`👋 Ins Zivilleben`, hint: tr`Als Reservist/in kannst du später zu Übungen kommen.` },
    ];
    const ids = ['verlaengern', 'gehen'];
    if (canBecomeCareer(s, ml)) {
      options.push({ label: tr`⭐ Berufssoldat/in werden`, hint: tr`Bis zur Altersgrenze dienen, danach Pension. Klappt es nicht, verlängerst du um 4 Jahre.`, chance: Math.round(careerChance(ml) * 100) });
      ids.push('beruf');
    }
    return {
      kind: 'dienstzeitende',
      emoji: '🎖️',
      title: tr`Wie geht es weiter?`,
      text: tr`Deine Dienstzeit als ${rankName(s, ml)} ist um. {firma} würde dich gern behalten.`.replace('{firma}', militaryCountry(s).force),
      options,
      defaultIndex: 1,
      data: { ids: ids.join(',') },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const ml = militaryData(s);
    if (!ml) return '';
    ml.extend = false;
    const id = String(p.data.ids).split(',')[i] ?? 'gehen';
    if (id === 'gehen') return tr`👋 Auf ins Zivilleben.`;
    if (s.character.stats.health < 30) return tr`🩺 Die Truppenärztin rät ab. Deine Gesundheit reicht nicht mehr.`;
    const age = s.character.age;
    const career = id === 'beruf' && rng.chance(careerChance(ml));
    if (ml.service === 'wehrdienst') {
      ml.service = 'zeit';
      ml.months = undefined;
    }
    ml.status = 'aktiv';
    ml.endAge = undefined;
    if (career) {
      ml.service = 'beruf';
      ml.until = ageLimit(ml);
    } else ml.until = age + 4;
    ml.yearDone = age;
    startJob(s, ml, false);
    if (id === 'beruf' && !career) return tr`Für Berufssoldaten gab es keinen Platz. Du verlängerst um 4 Jahre und versuchst es später wieder.`;
    return career ? tr`⭐ Du wirst Berufssoldat/in. Bis zur Pension bleibst du bei der Truppe.` : tr`🎖️ Du verlängerst um 4 Jahre.`;
  },
});

// ---------------------------------------------------------------------------
// Ereignisse

registerLifeCondition('militaer', (s, v) => {
  const ml = militaryData(s);
  const o = (v ?? {}) as { active?: boolean; service?: string[]; track?: Track[]; branch?: string[]; rank?: Range; veteran?: boolean; study?: boolean };
  const active = !!ml && ml.status === 'aktiv' && isSoldier(s);
  if (o.active !== undefined && active !== o.active) return false;
  if (o.veteran !== undefined && hasFlag(s, 'veteran') !== o.veteran) return false;
  if (!ml) return o.active === false || o.veteran === false;
  if (o.service && !o.service.includes(ml.service)) return false;
  if (o.track && !o.track.includes(ml.track)) return false;
  if (o.branch && !o.branch.includes(ml.branch)) return false;
  if (o.rank && !inRange(ml.rank, o.rank)) return false;
  if (o.study !== undefined && !!ml.study !== o.study) return false;
  return true;
});

registerLifeEffect('militaer', () => (s, v, rng) => {
  const ml = militaryData(s);
  if (!ml) return;
  const o = (v ?? {}) as { merit?: number | [number, number]; medal?: string; mission?: boolean; promote?: boolean; ptbs?: boolean };
  const num = (x: number | [number, number]) => (Array.isArray(x) ? rng.int(x[0], x[1]) : x);
  if (o.merit !== undefined) ml.merit = clamp(ml.merit + num(o.merit), 0, 100);
  if (o.medal) {
    const m = addMedal(s, ml, o.medal);
    if (m) log(s, tr`Auszeichnung: ${m}.`);
  }
  if (o.ptbs !== undefined) setFlag(s, 'ptbs', o.ptbs);
  if (o.mission && ml.status === 'aktiv' && !ml.study) {
    const pool = missionPool(s, ml);
    if (pool.length) resolveMission(s, ml, rng.pick(pool), rng, clamp(0.4 + ml.merit / 250, 0, 1));
  }
  if (o.promote && ml.status === 'aktiv') promoteMilitary(s, ml, rng, s.character.age, 'frueh');
  if (ml.status === 'aktiv') syncJob(s, ml);
});

// ---------------------------------------------------------------------------
// Anbindung

registerOwnCareer('militaer', {
  year: militaryYear,
  promote: (state) => {
    const ml = militaryData(state);
    if (!ml || ml.status !== 'aktiv') return false;
    const ok = withRng(state, (rng) => promoteMilitary(state, ml, rng, state.character.age, 'frueh'));
    if (ok) syncJob(state, ml);
    else ml.merit = clamp(ml.merit + 5, 0, 100);
    return ok;
  },
  reason: () => tr`Läuft über den Reiter 🎖️ Militär (Bewerbung und Auswahlverfahren).`,
});

registerOwnCareer('zivildienst', {
  year: civilYear,
  reason: () => tr`Gehört zur Wehrpflicht (Reiter 🎖️ Militär).`,
});

registerYearHook(militaryHookYear);

// Wehrpflichtersatz (Schweiz): Wer nicht dient, zahlt bis 37 einen Teil des Einkommens.
registerHouseholdCost((state, age) => {
  const c = militaryCountry(state);
  const wp = wehrpflicht(state);
  if (!c.ersatz || !wp || age > c.ersatz.untilAge) return 0;
  if (!['untauglich', 'zurueckgestellt', 'befreit'].includes(wp.status)) return 0;
  const income = life(state).job?.salary ?? 0;
  return Math.round(Math.max(world.localPrice(state, 400), income * c.ersatz.rate));
}, 'wehrersatz');

// Gediente haben Kontakte zu Behörden und Sicherheitsfirmen, Piloten zur Luftfahrt, IT-Spezialisten zur IT.
registerContactBonus((state, sector) => {
  if (sector === 'luftfahrt' && hasFlag(state, 'pilotenschein')) return 1.8;
  if (sector === 'it' && hasFlag(state, 'it_sicherheit')) return 1.3;
  if (sector === 'gesundheit' && hasFlag(state, 'sanitaeter')) return 1.15;
  if ((sector === 'staat' || sector === 'sicherheit') && hasFlag(state, 'veteran')) return 1.3;
  return 1;
});

// ---------------------------------------------------------------------------
// Anzeige

export interface MilitaryView {
  data: MilitaryData | null;
  active: boolean;
  country: MilitaryCountry;
  wehrpflicht: WehrpflichtData | null;
  rank: string;
  rankEmoji: string;
  nextRank?: { name: string; years: number; merit: number; course?: string; courseDone: boolean; yearsLeft: number };
  branch?: BranchDef;
  salary: number;
  yearsLeft: number;
  medals: MedalDef[];
  missions: MilitaryMission[];
  ladder: { name: string; emoji: string; reached: boolean; current: boolean }[];
}

export function rankEmoji(ml: Pick<MilitaryData, 'track' | 'rank'>): string {
  if (ml.track === 'offizier') return ml.rank >= 7 ? '🌟' : ml.rank >= 4 ? '⭐' : ml.rank >= 1 ? '✴️' : '🎓';
  if (ml.track === 'unteroffizier') return ml.rank >= 4 ? '🎗️' : '🔰';
  return '🪖';
}

export function militaryView(state: GameState): MilitaryView {
  const ml = militaryData(state);
  const age = state.character.age;
  const active = !!ml && ml.status === 'aktiv' && isSoldier(state);
  const ranks = ml ? ranksOf(ml.track) : [];
  const nxt = ml ? ranks[ml.rank + 1] : undefined;
  return {
    data: ml,
    active,
    country: militaryCountry(state),
    wehrpflicht: wehrpflicht(state),
    rank: ml ? rankName(state, ml) : '',
    rankEmoji: ml ? rankEmoji(ml) : '🪖',
    nextRank: ml && nxt && ml.service !== 'wehrdienst' ? { name: genderTitle(branchDef(ml.branch)?.navy && nxt.navy ? nxt.navy : nxt.name, playerGender(state)), years: nxt.years, merit: nxt.merit, course: nxt.course ? courseDef(nxt.course)?.name : undefined, courseDone: !nxt.course || ml.courses.includes(nxt.course), yearsLeft: Math.max(0, nxt.years - (age - ml.rankSince)) } : undefined,
    branch: ml ? branchDef(ml.branch) : undefined,
    salary: active ? (life(state).job?.salary ?? 0) : 0,
    yearsLeft: ml && active ? Math.max(0, (ml.service === 'beruf' ? ageLimit(ml) : ml.until) - age) : 0,
    medals: (ml?.medals ?? []).map((id) => medalDef(id)).filter((m): m is MedalDef => !!m),
    missions: ml?.missions ?? [],
    ladder: ml ? ranks.map((r, i) => ({ name: genderTitle(branchDef(ml.branch)?.navy && r.navy ? r.navy : r.name, playerGender(state)), emoji: rankEmoji({ track: ml.track, rank: i }), reached: i <= ml.rank, current: i === ml.rank })) : [],
  };
}
