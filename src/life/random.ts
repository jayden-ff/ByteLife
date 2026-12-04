import type { Rng } from '../core';

/** Normalverteilte Zufallszahl (Box-Muller). */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-9, rng.next());
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Verteilungsfunktion der Standardnormalverteilung (Näherung nach Abramowitz/Stegun, Fehler < 1e-4). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

/** Wahrscheinlichkeit auf ganze Prozent, nie genau 0 oder 100 (es bleibt immer ein Rest Zufall). */
export function percent(p: number): number {
  return Math.min(99, Math.max(1, Math.round(p * 100)));
}
