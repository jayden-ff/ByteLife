import type { GameState } from '../core';
import { commitments, householdCosts, taxRelief } from './hooks';
import { formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Jahresbilanz: Netto aus Arbeit und Rente minus Lebenshaltung, plus Zinsen.
 *
 * Annahmen:
 * - Lebenshaltung eines Erwachsenen = Grundbedarf am Wohnort (Welt-Modul, Rückfall 14.000 €) + 82 % von allem,
 *   was darüber hinaus netto reinkommt (wer mehr verdient, lebt teurer). Sparquote damit etwa 4 % bei
 *   30.000 € brutto, 10 % bei 60.000 € und 14 % bei 120.000 €; die deutsche Sparquote liegt bei rund 11 %.
 * - Wer mehr verdient, gibt anteilig mehr aus: bis zu 90 % des Überschusses bei sehr hohen Einkommen.
 * - Im Ruhestand werden 90 % der Rente über dem Grundbedarf ausgegeben, dazu bis 25 % des Grundbedarfs aus dem Ersparten.
 *   Ab 78 mit schlechter Gesundheit kommt Pflege dazu (CARE_COST). So schmilzt Erspartes im Alter wie im echten Leben.
 * - Bis 18 zahlen die Eltern. In Schule, Ausbildung, Studium oder Freiwilligenjahr bucht das Bildungsmodul
 *   die Lebenshaltung (Vergütung, Gebühren); hier wird dann nichts zusätzlich abgezogen.
 * - Ohne Einkommen gibt es Grundsicherung in Höhe des Grundbedarfs, solange weniger als 15.000 € auf dem Konto sind.
 * - Guthaben bringt 1,5 % Zinsen (real). Schulden kosten 9 %, aber nicht, solange man von Grundsicherung lebt
 *   (Pfändungsschutz). Wer über 10 Jahre im Minus ist, bekommt nach der Privatinsolvenz die Restschuld erlassen.
 * - Kinder, Partner und Besitz melden ihre Kosten über householdCosts().
 * - Kreditraten für Immobilien (commitments()) schmälern den Lebensstil: Wer abbezahlt, spart 80 % der Rate an anderer Stelle ein.
 */

export const SAVINGS_INTEREST = 0.015;
export const DEBT_INTEREST = 0.09;
export const WELFARE_LIMIT = 15_000;
export const LIFESTYLE_SHARE = 0.82;
/** Im Ruhestand wird die Rente ganz ausgegeben, dazu Reisen, Hilfe im Haushalt usw. */
export const RETIREMENT_EXTRA = 0.25;
/** Eigenanteil für Pflege pro Jahr (deutsche Euro, Pflegeheim etwa 2.500 € im Monat). */
export const CARE_COST = 30_000;

const EDUCATION_FLAGS = ['inSchool', 'inAusbildung', 'inStudium', 'inGapYear'];

export function inEducation(state: GameState): boolean {
  return !!life(state).stage || EDUCATION_FLAGS.some((f) => state.character.flags.includes(f));
}

/** businessGross: Gewinn der eigenen Firma (positiv), wird mit dem Lohn zusammen versteuert. */
export function yearFinance(state: GameState, age: number, workGross: number, businessGross = 0) {
  const l = life(state);
  const ch = state.character;
  const gross = workGross + businessGross;
  const net = gross > 0 ? world.netIncome(state, gross) : 0;
  // Steuerberater & Co. (registerTaxRelief): kommt als Erstattung aufs Konto, nicht in den Lebensstil.
  // Grob 60 % der Abzüge sind Steuern, der Rest Sozialabgaben.
  const refund = gross > 0 ? Math.round(taxRelief(state, gross, (gross - net) * 0.6)) : 0;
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
      // Kreditraten (Immobilien) gehen vom frei verfügbaren Geld ab, nicht vom Grundbedarf.
      const excess = Math.max(0, income - base - 0.8 * commitments(state));
      // Wer viel verdient, gibt auch anteilig mehr aus (bis +10 Prozentpunkte ab dem Vierfachen des Grundbedarfs).
      const share = l.retired ? 0.9 : LIFESTYLE_SHARE + 0.1 * Math.min(1, excess / (4 * Math.max(base, 1000)));
      // Im Ruhestand gönnt man sich etwas vom Ersparten (höchstens 5 % des Kontos im Jahr).
      const retireExtra = l.retired ? Math.min(RETIREMENT_EXTRA * base, 0.05 * Math.max(0, ch.money)) : 0;
      expenses = base + retireExtra + share * excess;
      // Pflege im hohen Alter bei schlechter Gesundheit.
      if (age >= 78 && ch.stats.health < 35) {
        if (!hasFlag(state, 'pflege')) log(state, tr`🧑‍⚕️ Du brauchst jetzt Pflege. Das kostet jeden Monat einen großen Eigenanteil.`, age);
        setFlag(state, 'pflege', true);
        // Was man nicht selbst zahlen kann, übernimmt das Sozialamt.
        expenses += Math.min(world.localPrice(state, CARE_COST), Math.max(0, ch.money + income - expenses));
      }
      if (income < base && ch.money < WELFARE_LIMIT) {
        income = base;
        welfare = true;
      }
    }
  }
  expenses += householdCosts(state, age);

  ch.money += Math.round(income - expenses) + refund;
  if (ch.money > 0) ch.money += Math.round(ch.money * SAVINGS_INTEREST);
  else if (ch.money < 0 && !welfare) ch.money += Math.round(ch.money * DEBT_INTEREST);

  l.vars ??= {};
  l.vars.schuldenJahre = ch.money < 0 ? (l.vars.schuldenJahre ?? 0) + 1 : 0;
  if (l.vars.schuldenJahre >= 10) {
    log(state, tr`Privatinsolvenz: Nach Jahren im Minus werden dir ${formatMoney(-ch.money, state)} Schulden erlassen.`, age);
    ch.money = 0;
    l.vars.schuldenJahre = 0;
    setFlag(state, 'insolvenz', true);
  }

  l.lastYear = { income: Math.round(income), expenses: Math.round(expenses) };
  l.lifetimeEarnings = (l.lifetimeEarnings ?? 0) + workGross;
}
