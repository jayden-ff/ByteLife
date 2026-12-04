import { describe, expect, it } from 'vitest';
import { Rng } from '../rng';

describe('Rng', () => {
  it('liefert mit gleichem Seed dieselbe Folge', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBe(20);
  });

  it('setzt aus gespeichertem Zustand genau fort', () => {
    const a = new Rng(7);
    a.next();
    a.next();
    const resumed = new Rng(a.state);
    expect(resumed.next()).toBe(a.next());
  });

  it('bleibt in [0, 1) und int() in den Grenzen', () => {
    const r = new Rng(1);
    for (let i = 0; i < 5000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const n = r.int(3, 6);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('wählt nach Gewicht und nie mit Gewicht 0', () => {
    const r = new Rng(99);
    const counts = [0, 0, 0];
    for (let i = 0; i < 10000; i++) counts[r.weightedIndex([1, 0, 3])]++;
    expect(counts[1]).toBe(0);
    expect(counts[2] / counts[0]).toBeGreaterThan(2.5);
    expect(counts[2] / counts[0]).toBeLessThan(3.5);
    expect(r.weightedIndex([0, 0])).toBe(-1);
  });
});
