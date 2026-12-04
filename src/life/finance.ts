import type { GameState } from '../core';
import { householdCosts } from './hooks';
import { hasFlag, life } from './util';
import { world } from './world';

/*
 * Jahresbilanz: Netto aus Arbeit und Rente minus Lebenshaltung, plus Zinsen.
 *
 * Annahmen:
 * - Lebenshaltung eines Erwachsenen = Grundbedarf am Wohnort (Welt-Modul, Rückfall 9.000 €) + 35 % des Nettos
 *   (wer mehr verdient, lebt teurer). So spart ein Durchschnittsverdiener rund 10 bis 15 % seines Nettos.
 * - Bis 18 zahlen die Eltern. In Schule, Ausbildung oder Studium kosten Miete und Essen 4.000 € im Jahr.
 * - Ohne Einkommen gibt es Grundsicherung (75 % des Grundbedarfs), solange weniger als 15.000 € auf dem Konto sind.
 * - Guthaben bringt 1,5 % Zinsen, Schulden kosten 9 %.
 * - Kinder, Partner und Besitz melden ihre Kosten über householdCosts().
 */

export const STUDENT_LIVING = 4000;
export const SAVINGS_INTEREST = 0.015;
export const DEBT_INTEREST = 0.09;
export const WELFARE_LIMIT = 15_000;
export const LIFESTYLE_SHARE = 0.35;

export function yearFinance(state: GameState, age: number, workGross: number) {
  const l = life(state);
  const ch = state.character;
  const net = workGross > 0 ? world.netIncome(state, workGross) : 0;
  const pensionNet = l.retired && l.pension > 0 ? world.netIncome(state, l.pension) : 0;
  let income = net + pensionNet;
  let expenses = 0;

  if (age >= 18 && !hasFlag(state, 'inHaft')) {
    const base = world.livingCost(state);
    if (l.stage && income < base) {
      expenses = world.localPrice(state, STUDENT_LIVING);
    } else {
      expenses = base + LIFESTYLE_SHARE * Math.max(0, income - base);
      if (income === 0 && ch.money < WELFARE_LIMIT) income += Math.round(base * 0.75);
    }
  }
  expenses += householdCosts(state, age);

  ch.money += Math.round(income - expenses);
  if (ch.money > 0) ch.money += Math.round(ch.money * SAVINGS_INTEREST);
  else if (ch.money < 0) ch.money += Math.round(ch.money * DEBT_INTEREST);

  l.lastYear = { income: Math.round(income), expenses: Math.round(expenses) };
  l.lifetimeEarnings = (l.lifetimeEarnings ?? 0) + workGross;
}
