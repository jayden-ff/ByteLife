import type { GameState } from '../core';

/*
 * Verbindungen zwischen den Lebensmodulen ohne Kreisimporte: Module wie Beziehungen oder Besitz
 * registrieren hier ihre Beiträge. Ohne Registrierung gelten neutrale Werte.
 */

type CostFn = (state: GameState, age: number) => number;
type BonusFn = (state: GameState, sector: string) => number;

const costFns: CostFn[] = [];
const commitmentFns: ((state: GameState) => number)[] = [];

/** Feste Zahlungen (z. B. Kreditraten), die den Lebensstil schmälern: Wer abbezahlt, gibt weniger für anderes aus. */
export function registerCommitment(fn: (state: GameState) => number) {
  commitmentFns.push(fn);
}
export function commitments(state: GameState): number {
  return commitmentFns.reduce((sum, fn) => sum + fn(state), 0);
}
const bonusFns: BonusFn[] = [];

export function registerHouseholdCost(fn: CostFn) {
  costFns.push(fn);
}
export function registerContactBonus(fn: BonusFn) {
  bonusFns.push(fn);
}

/** Jährliche Zusatzkosten (Kinder, Auto, Wohnung, Sucht ...). */
export function householdCosts(state: GameState, age: number): number {
  return costFns.reduce((sum, fn) => sum + fn(state, age), 0);
}

/** Faktor für Bewerbungen durch Kontakte in der Branche (1 = keiner). */
export function contactBonus(state: GameState, sector: string): number {
  return bonusFns.reduce((f, fn) => f * fn(state, sector), 1);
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
