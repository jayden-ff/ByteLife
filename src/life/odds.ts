import type { Amount, Effects, Outcome } from '../core';

/*
 * Chancen für Ereignis-Antworten, verständlich statt nerdig: "70 % gut".
 * Ein Ausgang zählt als gut, wenn seine Wirkung unterm Strich positiv ist:
 * Summe der Wertänderungen (Mittel eines Bereichs) plus Geld (1.000 € ≈ 1 Punkt, höchstens 10) plus
 * Zusatzeffekte wie Noten oder Leistung (ein Viertel). Tod zählt sehr schlecht.
 * Die Chance ergibt sich aus den Gewichten (outcome.chance) der Ausgänge, genau wie beim Würfeln im Spielkern.
 */

const mid = (a: Amount | undefined): number => (a === undefined ? 0 : Array.isArray(a) ? (a[0] + a[1]) / 2 : a);

export function effectScore(e: Effects | undefined): number {
  if (!e) return 0;
  if (e.death) return -100;
  let score = 0;
  for (const v of Object.values(e.stats ?? {})) score += mid(v as Amount);
  const money = mid(e.money);
  score += Math.sign(money) * Math.min(10, Math.abs(money) / 1000);
  for (const key of ['grades', 'jobPerformance', 'bond', 'salaryPercent']) {
    const v = e[key];
    if (typeof v === 'number' || Array.isArray(v)) score += mid(v as Amount) / 4;
  }
  return score;
}

export interface ChoiceOdds {
  /** Chance auf einen guten Ausgang in Prozent. */
  good: number;
  /** Gibt es überhaupt Zufall (mehrere Ausgänge mit unterschiedlicher Richtung)? */
  uncertain: boolean;
}

export function choiceOdds(outcomes: readonly Outcome[]): ChoiceOdds {
  const weights = outcomes.map((o) => Math.max(0, o.chance ?? 1));
  const total = weights.reduce((a, b) => a + b, 0);
  if (!outcomes.length || total <= 0) return { good: 50, uncertain: false };
  const scores = outcomes.map((o) => effectScore(o.effects));
  const goodWeight = outcomes.reduce((s, _o, i) => s + (scores[i] > 0 ? weights[i] : 0), 0);
  const signs = new Set(scores.map((x) => (x > 0 ? 1 : x < 0 ? -1 : 0)));
  const good = Math.round((goodWeight / total) * 100);
  return { good, uncertain: outcomes.length > 1 && signs.size > 1 };
}
