/**
 * Kleiner, deterministischer Zufallsgenerator (mulberry32).
 * Der gesamte Zustand ist eine 32-Bit-Zahl und lässt sich im Spielstand speichern.
 */
export class Rng {
  private s: number;

  constructor(state: number) {
    this.s = state >>> 0;
  }

  /** Erzeugt einen Generator aus einem Seed. Ohne Seed wird einer gewürfelt. */
  static fromSeed(seed?: number): Rng {
    return new Rng(seed ?? randomSeed());
  }

  get state(): number {
    return this.s;
  }

  /** Gleichverteilt in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Ganze Zahl in [min, max], beide inklusive. */
  int(min: number, max: number): number {
    if (max < min) [min, max] = [max, min];
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** true mit Wahrscheinlichkeit p (0 bis 1). */
  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick() auf leerer Liste');
    return items[this.int(0, items.length - 1)];
  }

  /** Wählt nach Gewicht. Einträge mit Gewicht <= 0 werden nie gewählt. Gibt -1 zurück, wenn nichts wählbar ist. */
  weightedIndex(weights: readonly number[]): number {
    const total = weights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
    if (total <= 0) return -1;
    let roll = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i] > 0 ? weights[i] : 0;
      if (roll < w) return i;
      roll -= w;
    }
    return weights.length - 1;
  }
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}
