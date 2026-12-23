import { describe, expect, it } from 'vitest';
import { pickPool, SHOWN, type GameState, type PoolItem } from '..';

const state = () => ({ seed: 7, rngState: 1, character: { age: 20 } }) as unknown as GameState;
const pool = (n: number, own = n, more: Partial<PoolItem>[] = []): PoolItem[] => Array.from({ length: n }, (_, i) => ({ i, neu: i >= own, ...more[i] }));

describe('Antwort-Pool', () => {
  it('zeigt vier und wiederholt nichts, bevor alle dran waren', () => {
    const s = state();
    const seen = new Set<number>();
    for (let round = 0; round < 3; round++) {
      s.rngState += 991;
      const shown = pickPool(s, 'x', pool(12));
      expect(shown).toHaveLength(SHOWN);
      for (const i of shown) expect(seen.has(i)).toBe(false);
      shown.forEach((i) => seen.add(i));
    }
    expect(seen.size).toBe(12);
    expect(pickPool(s, 'x', pool(12))).toHaveLength(SHOWN);
  });

  it('Zusatzantworten kommen zuerst, eine ursprüngliche ist immer dabei', () => {
    const s = state();
    for (let k = 0; k < 20; k++) {
      s.rngState += 77;
      const shown = pickPool(s, 'y', pool(11, 3));
      expect(shown.filter((i) => i < 3).length).toBeGreaterThanOrEqual(1);
      expect(shown.some((i) => i >= 3)).toBe(true);
    }
  });

  it('feste Antworten und jeder Zweig bleiben wählbar', () => {
    const s = state();
    for (let k = 0; k < 20; k++) {
      s.rngState += 5;
      const shown = pickPool(s, 'z', pool(10, 3, [{ zweig: 'ja' }, { zweig: 'nein' }, { fest: true }, { zweig: 'ja' }]));
      expect(shown).toContain(2);
      expect(shown).toContain(1);
      expect(shown.some((i) => i === 0 || i === 3)).toBe(true);
    }
  });
});
