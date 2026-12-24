import type { GameState, Rng } from '../core';
import type { CurrentJob, LifeContent } from './types';
import type { Person, SubjectSpec } from './people';

/*
 * Verbindungen zwischen den Lebensmodulen ohne Kreisimporte: Module wie Beziehungen oder Besitz
 * registrieren hier ihre Beiträge. Ohne Registrierung gelten neutrale Werte.
 */

type CostFn = (state: GameState, age: number) => number;
type BonusFn = (state: GameState, sector: string) => number;

const costFns: { fn: CostFn; key: string }[] = [];
const commitmentFns: ((state: GameState) => number)[] = [];

/** Feste Zahlungen (z. B. Kreditraten), die den Lebensstil schmälern: Wer abbezahlt, gibt weniger für anderes aus. */
export function registerCommitment(fn: (state: GameState) => number) {
  commitmentFns.push(fn);
}
export function commitments(state: GameState): number {
  return commitmentFns.reduce((sum, fn) => sum + fn(state), 0);
}
const bonusFns: BonusFn[] = [];

/** key: Zeile in der Jahresbilanz (z. B. "kinder", "auto", "hobbys"), sonst "sonstiges". */
export function registerHouseholdCost(fn: CostFn, key = 'sonstiges') {
  costFns.push({ fn, key });
}
export function registerContactBonus(fn: BonusFn) {
  bonusFns.push(fn);
}

/** Jährliche Zusatzkosten (Kinder, Auto, Wohnung, Sucht ...). */
export function householdCosts(state: GameState, age: number): number {
  return costFns.reduce((sum, c) => sum + c.fn(state, age), 0);
}

/** Wie householdCosts, aber je Zeile der Jahresbilanz. */
export function householdCostLines(state: GameState, age: number): Record<string, number> {
  const lines: Record<string, number> = {};
  for (const c of costFns) {
    const v = c.fn(state, age);
    if (v) lines[c.key] = (lines[c.key] ?? 0) + v;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Jahresbilanz: Geldflüsse außerhalb von yearFinance (Raten, Mieteinnahmen, Reparaturen, Nebeneinkommen ...)

/** Bucht einen Geldfluss in die Jahresbilanz. Positiv = Einnahme, negativ = Ausgabe. Ändert das Konto nicht. */
export function book(state: GameState, key: string, amount: number) {
  const l = state.extra.life as { ledger?: Record<string, number> } | undefined;
  if (!l) return;
  l.ledger ??= {};
  l.ledger[key] = (l.ledger[key] ?? 0) + Math.round(amount);
}

type TaxReliefFn = (state: GameState, gross: number, tax: number) => number;
const taxReliefFns: TaxReliefFn[] = [];
/** Steuerersparnis (z. B. durch Steuerberatung). tax = Lohn-/Einkommensteuer ohne Sozialabgaben. */
export function registerTaxRelief(fn: TaxReliefFn) {
  taxReliefFns.push(fn);
}
export function taxRelief(state: GameState, gross: number, tax: number): number {
  return taxReliefFns.reduce((sum, fn) => sum + fn(state, gross, tax), 0);
}

/** Faktor für Bewerbungen durch Kontakte in der Branche (1 = keiner). */
export function contactBonus(state: GameState, sector: string): number {
  return bonusFns.reduce((f, fn) => f * fn(state, sector), 1);
}

// ---------------------------------------------------------------------------
// Reisesperre (z. B. Pandemie in weltlage.ts)

type TravelBlockFn = (state: GameState) => string | undefined;
const travelBlockFns: TravelBlockFn[] = [];
export function registerTravelBlock(fn: TravelBlockFn) {
  travelBlockFns.push(fn);
}
/** Grund, warum gerade niemand verreisen kann, oder undefined. */
export function travelBlock(state: GameState): string | undefined {
  for (const fn of travelBlockFns) {
    const reason = fn(state);
    if (reason) return reason;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Umzug (src/life/relocation.ts). Andere Module (z. B. Politik, Justiz) reagieren hier auf einen Ortswechsel.

export interface MoveInfo {
  fromCountry: string;
  fromRegion: string;
  fromCity: string;
  toCountry: string;
  toRegion: string;
  toCity: string;
  age: number;
  /** Wechselkursfaktor neue/alte Währung. Geldbeträge eigener Module damit umrechnen. */
  rate: number;
}
type MoveFn = (state: GameState, move: MoveInfo) => void;
const moveFns: MoveFn[] = [];
export function registerMoveHook(fn: MoveFn) {
  moveFns.push(fn);
}
/** Nach einem Umzug aufrufen (state ist schon am neuen Ort). */
export function runMoveHooks(state: GameState, move: MoveInfo) {
  for (const fn of moveFns) fn(state, move);
}

// ---------------------------------------------------------------------------
// Eigene Laufbahnen (Profisport in sport.ts, Militär in military.ts): Jobs, deren Jahr, Aufstieg und Ende ein
// eigenes Modul rechnet. Sie stehen in jobs.json (Branche, Ereignisbedingungen), laufen aber nicht über die Jobsuche.

export interface OwnCareer {
  /**
   * Jahreslauf statt Leistung, Gehaltserhöhung und Beförderung aus career.ts. Das Gehalt ist schon gezahlt;
   * zurück kommt zusätzliches Brutto (Prämien, Sponsoren …).
   */
  year: (state: GameState, content: LifeContent, rng: Rng, age: number) => number;
  /** Beförderung durch ein Ereignis (Effekt promote). */
  promote?: (state: GameState, content: LifeContent) => boolean;
  /** Warum der Job nicht in der Jobsuche geht (z. B. „Über den Reiter 🏅 Sport“). */
  reason: () => string;
}
const ownCareers = new Map<string, OwnCareer>();
export function registerOwnCareer(jobId: string, def: OwnCareer) {
  ownCareers.set(jobId, def);
}
export function ownCareer(jobId: string | undefined): OwnCareer | undefined {
  return jobId ? ownCareers.get(jobId) : undefined;
}

// ---------------------------------------------------------------------------
// Schulklasse (klasse.ts): Freundschaften aus der Schule und Ereignis-Personen kommen aus der festen Klasse.
interface ClassApi {
  friend: (state: GameState, rng: Rng) => Person | undefined;
  subject: (state: GameState, spec: SubjectSpec, rng: Rng) => string | undefined;
}
let classApi: ClassApi | undefined;
export function registerClass(api: ClassApi) {
  classApi = api;
}
export const schoolFriend: ClassApi['friend'] = (state, rng) => classApi?.friend(state, rng);
export const classSubject: ClassApi['subject'] = (state, spec, rng) => classApi?.subject(state, spec, rng);

// Gestrandet (insel.ts): Ereignis-Personen aus der Gruppe auf der Insel.
let inselSubjectFn: ClassApi['subject'] | undefined;
export function registerInselSubject(fn: ClassApi['subject']) {
  inselSubjectFn = fn;
}
export const inselSubject: ClassApi['subject'] = (state, spec, rng) => inselSubjectFn?.(state, spec, rng);

type IncomeFn = (state: GameState, rng: Rng, age: number) => number;
const incomeFns: IncomeFn[] = [];
/** Weiteres Bruttoeinkommen des Jahres, wird wie Lohn versteuert (z. B. Samtly). */
export function registerIncome(fn: IncomeFn) {
  incomeFns.push(fn);
}
export function extraIncome(state: GameState, rng: Rng, age: number): number {
  return incomeFns.reduce((sum, fn) => sum + fn(state, rng, age), 0);
}

type YearHook = (state: GameState, content: LifeContent, rng: Rng, age: number) => void;
const yearHooks: YearHook[] = [];
/** Zusätzlicher Jahreslauf nach den Hobbys (z. B. Jugendsport, Wehrpflicht). age = neues Lebensjahr. */
export function registerYearHook(fn: YearHook) {
  yearHooks.push(fn);
}
export function runYearHooks(state: GameState, content: LifeContent, rng: Rng, age: number) {
  for (const fn of yearHooks) fn(state, content, rng, age);
}

type DismissalFn = (state: GameState, job: CurrentJob, age: number) => void;
const dismissalFns: DismissalFn[] = [];
/** Unfreiwillige Entlassung (nicht bei Abfindung oder eigener Kündigung). age = Lebensjahr, in dem sie gilt. */
export function registerDismissalHook(fn: DismissalFn) {
  dismissalFns.push(fn);
}
export function runDismissalHooks(state: GameState, job: CurrentJob, age: number) {
  for (const fn of dismissalFns) fn(state, job, age);
}

// ---------------------------------------------------------------------------
// Berater

/** Stufe eines angestellten Beraters (0 = keiner). Liest den Zustand direkt, damit jedes Modul ohne Kreisimport fragen kann. */
export function advisorTier(state: GameState, id: string): number {
  const a = (state.extra.life as { advisors?: { hired: Record<string, { tier: number }> } } | undefined)?.advisors;
  return a?.hired[id]?.tier ?? 0;
}

type FactorFn = (state: GameState, kind: string) => number;
const factorFns: FactorFn[] = [];
/** Preisfaktoren für Kosten anderer Module, z. B. "renovierung" (Heimwerken) oder "immobilienkauf" (Makler). */
export function registerCostFactor(fn: FactorFn) {
  factorFns.push(fn);
}
export function costFactor(state: GameState, kind: string): number {
  return factorFns.reduce((f, fn) => f * fn(state, kind), 1);
}

// ---------------------------------------------------------------------------
// Eltern

type StudyAidFn = (state: GameState, cost: number, age: number) => void;
let studyAidFn: StudyAidFn | undefined;
/** Zuschuss der Eltern zu Bildungskosten (elternhilfe.ts). Läuft direkt nach dem Abbuchen, damit keine Schuldzinsen anfallen. */
export function registerStudyAid(fn: StudyAidFn) {
  studyAidFn = fn;
}
export function runStudyAid(state: GameState, cost: number, age: number) {
  studyAidFn?.(state, cost, age);
}

// ---------------------------------------------------------------------------
// Ruhm (src/life/fame.ts)

type FameSourceFn = (state: GameState) => number;
const fameSourceFns: FameSourceFn[] = [];
/** Bekanntheit aus anderen Modulen (z. B. Profisport, Militär) als Sockel 0 bis 100. fame.ts nimmt das Maximum aller Quellen. */
export function registerFameSource(fn: FameSourceFn) {
  fameSourceFns.push(fn);
}
export function fameSourceFloor(state: GameState): number {
  return fameSourceFns.reduce((m, fn) => Math.max(m, fn(state)), 0);
}
/** Bekanntheit 0 bis 100 (fame.ts). Liest den Zustand direkt, damit jedes Modul ohne Kreisimport fragen kann. */
export function fameScore(state: GameState): number {
  return (state.extra.life as { fame?: { fame: number } } | undefined)?.fame?.fame ?? 0;
}

// ---------------------------------------------------------------------------
// Vermögen aus weiteren Modulen (Projekte: Zoo, Casino, Museum, Beteiligungen, Luxus, Stiftung …)

type WealthFn = (state: GameState) => number;
const wealthFns: { fn: WealthFn; key: string }[] = [];
/**
 * Wert eines Moduls fürs Vermögen (netWorth). Beim Tod zählt er zum Nachlass wie Bargeld:
 * Die Erben bekommen den Gegenwert, das Projekt selbst endet.
 */
export function registerWealth(fn: WealthFn, key: string) {
  if (!wealthFns.some((w) => w.key === key)) wealthFns.push({ fn, key });
}
export function extraWealth(state: GameState): number {
  return wealthFns.reduce((sum, w) => sum + w.fn(state), 0);
}

// ---------------------------------------------------------------------------
// Dynastie und Texte

type HeirFn = (old: GameState, next: GameState, kidId: string) => void;
const heirFns: HeirFn[] = [];
/** Nach dem Tod als Kind weiterspielen: old ist der alte Stand, next der neue (wird verändert), kidId die Person-Id im alten. */
export function registerHeirHook(fn: HeirFn) {
  heirFns.push(fn);
}
export function runHeirHooks(old: GameState, next: GameState, kidId: string) {
  for (const fn of heirFns) fn(old, next, kidId);
}

type WordsFn = (state: GameState) => Record<string, string>;
const wordFns: WordsFn[] = [];
/** Weitere Platzhalter für Ereignistexte (formatLifeText), z. B. {reich}. */
export function registerTextWords(fn: WordsFn) {
  wordFns.push(fn);
}
export function textWords(state: GameState): Record<string, string> {
  return Object.assign({}, ...wordFns.map((fn) => fn(state)));
}

// Alter des Körpers, wenn es vom Lebensalter abweicht (rückwärts altern im Chaos-Modus). Zählt für Krankheiten und das Gesicht.
type BodyAgeFn = (state: GameState, age: number) => number;
let bodyAgeFn: BodyAgeFn | undefined;
export function registerBodyAge(fn: BodyAgeFn) {
  bodyAgeFn = fn;
}
export function bodyAge(state: GameState, age = state.character.age): number {
  return bodyAgeFn?.(state, age) ?? age;
}
