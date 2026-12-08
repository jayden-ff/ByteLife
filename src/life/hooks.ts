import type { GameState } from '../core';

/*
 * Verbindungen zwischen den Lebensmodulen ohne Kreisimporte: Module wie Beziehungen oder Besitz
 * registrieren hier ihre Beiträge. Ohne Registrierung gelten neutrale Werte.
 */

type CostFn = (state: GameState, age: number) => number;
type TaxReliefFn = (state: GameState, gross: number, tax: number) => number;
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

/** key: Zeile in der Jahresbilanz (z. B. "hobbys", "berater"). */
export function registerHouseholdCost(fn: CostFn, _key?: string) {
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

// ---------------------------------------------------------------------------
// Steuern, Buchungen, Berater

const taxReliefFns: TaxReliefFn[] = [];
/** Steuerersparnis (z. B. Steuerberater). tax = Lohn-/Einkommensteuer ohne Sozialabgaben. */
export function registerTaxRelief(fn: TaxReliefFn) {
  taxReliefFns.push(fn);
}
export function taxRelief(state: GameState, gross: number, tax: number): number {
  return taxReliefFns.reduce((sum, fn) => sum + fn(state, gross, tax), 0);
}

/** Geldfluss für die Jahresbilanz vermerken (positiv = Einnahme). Das Konto selbst ändert der Aufrufer. */
export function book(state: GameState, key: string, amount: number) {
  const l = state.extra.life as { ledger?: Record<string, number> } | undefined;
  if (!l) return;
  l.ledger ??= {};
  l.ledger[key] = (l.ledger[key] ?? 0) + Math.round(amount);
}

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
