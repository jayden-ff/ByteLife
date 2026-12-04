import type { GameState } from '../core';

/*
 * Verbindungen zwischen den Lebensmodulen ohne Kreisimporte: Module wie Beziehungen oder Besitz
 * registrieren hier ihre Beiträge. Ohne Registrierung gelten neutrale Werte.
 */

type CostFn = (state: GameState, age: number) => number;
type BonusFn = (state: GameState, sector: string) => number;

const costFns: CostFn[] = [];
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

export interface MoveInfo {
  fromCountry: string;
  fromRegion: string;
  fromCity: string;
  toCountry: string;
  toRegion: string;
  toCity: string;
  age: number;
  /** Wechselkursfaktor neu/alt (1 im selben Land). */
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

/** Faktor für Bewerbungen durch Kontakte in der Branche (1 = keiner). */
export function contactBonus(state: GameState, sector: string): number {
  return bonusFns.reduce((f, fn) => f * fn(state, sector), 1);
}
