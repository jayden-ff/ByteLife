import type { GameState } from '../core';
import { householdCosts } from './hooks';
import { formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';

/*
 * Jahresbilanz: Netto aus Arbeit und Rente minus Lebenshaltung, plus Zinsen.
 *
 * Annahmen:
 * - Lebenshaltung eines Erwachsenen = Grundbedarf am Wohnort (Welt-Modul, Rückfall 14.000 €) + 75 % von allem,
 *   was darüber hinaus netto reinkommt (wer mehr verdient, lebt teurer). Sparquote damit etwa 5 % bei
 *   30.000 € brutto, 15 % bei 60.000 € und 20 % bei 120.000 €; die deutsche Sparquote liegt bei rund 11 %.
 * - Bis 18 zahlen die Eltern. In Schule, Ausbildung, Studium oder Freiwilligenjahr bucht das Bildungsmodul
 *   die Lebenshaltung (Vergütung, Gebühren); hier wird dann nichts zusätzlich abgezogen.
 * - Ohne Einkommen gibt es Grundsicherung in Höhe des Grundbedarfs, solange weniger als 15.000 € auf dem Konto sind.
 * - Guthaben bringt 1,5 % Zinsen (real). Schulden kosten 9 %, aber nicht, solange man von Grundsicherung lebt
 *   (Pfändungsschutz). Wer über 10 Jahre im Minus ist, bekommt nach der Privatinsolvenz die Restschuld erlassen.
 * - Kinder, Partner und Besitz melden ihre Kosten über householdCosts().
 */

export const SAVINGS_INTEREST = 0.015;
export const DEBT_INTEREST = 0.09;
export const WELFARE_LIMIT = 15_000;
export const LIFESTYLE_SHARE = 0.75;

const EDUCATION_FLAGS = ['inSchool', 'inAusbildung', 'inStudium', 'inGapYear'];

export function inEducation(state: GameState): boolean {
  return !!life(state).stage || EDUCATION_FLAGS.some((f) => state.character.flags.includes(f));
}

export function yearFinance(state: GameState, age: number, workGross: number) {
  const l = life(state);
  const ch = state.character;
  const net = workGross > 0 ? world.netIncome(state, workGross) : 0;
  const pensionNet = l.retired && l.pension > 0 ? world.netIncome(state, l.pension) : 0;
  let income = net + pensionNet;
  let expenses = 0;
  let welfare = false;

  if (age >= 18 && !hasFlag(state, 'inHaft')) {
    const base = world.livingCost(state);
    if (inEducation(state) && income < base) {
      // Lebenshaltung in Schule, Ausbildung und Studium bucht das Bildungsmodul (Vergütung, Gebühren, Lücke).
      expenses = 0;
    } else {
      expenses = base + LIFESTYLE_SHARE * Math.max(0, income - base);
      if (income < base && ch.money < WELFARE_LIMIT) {
        income = base;
        welfare = true;
      }
    }
  }
  expenses += householdCosts(state, age);

  ch.money += Math.round(income - expenses);
  if (ch.money > 0) ch.money += Math.round(ch.money * SAVINGS_INTEREST);
  else if (ch.money < 0 && !welfare) ch.money += Math.round(ch.money * DEBT_INTEREST);

  l.vars ??= {};
  l.vars.schuldenJahre = ch.money < 0 ? (l.vars.schuldenJahre ?? 0) + 1 : 0;
  if (l.vars.schuldenJahre >= 10) {
    log(state, `Privatinsolvenz: Nach Jahren im Minus werden dir ${formatMoney(-ch.money, state)} Schulden erlassen.`, age);
    ch.money = 0;
    l.vars.schuldenJahre = 0;
    setFlag(state, 'insolvenz', true);
  }

  l.lastYear = { income: Math.round(income), expenses: Math.round(expenses) };
  l.lifetimeEarnings = (l.lifetimeEarnings ?? 0) + workGross;
}
