import { describe, expect, it } from 'vitest';
import { Rng, type GameState } from '../../core';
import { lifeContent } from '../../content';
import { autoScene, currentScene, life, openScene, sceneView, startLife, type SceneKind } from '..';

/*
 * Abwechslung in Szenen: Fragen, die gerade erst dran waren, kommen selten wieder,
 * und Fragen mit Antwort-Pool zeigen nur einen Teil ihrer Antworten.
 */

function adult(seed: number, age = 27): GameState {
  const s = startLife(lifeContent, { seed, countryId: 'DE' });
  s.character.age = age;
  return s;
}

function playMany(kind: SceneKind, n: number, seed = 5) {
  let s = adult(seed);
  const rng = new Rng(seed * 31 + 7);
  const runs: string[][] = [];
  for (let i = 0; i < n; i++) {
    const sc = openScene(s, lifeContent, rng, kind, kind === 'interview' ? { base: 0.5, level: 1 } : {});
    runs.push([...sc.steps]);
    s = autoScene(s, lifeContent, 'random');
  }
  return { s, runs };
}

describe('Szenen-Abwechslung', () => {
  it('aufeinanderfolgende Dates wiederholen kaum Fragen', () => {
    const { runs } = playMany('date', 8);
    let repeats = 0;
    for (let i = 1; i < runs.length; i++) repeats += runs[i].filter((id) => runs[i - 1].includes(id)).length;
    // Fünf Fragen je Date: im Mittel weniger als eine Wiederholung zum vorherigen Date.
    expect(repeats / (runs.length - 1)).toBeLessThan(1);
    expect(new Set(runs.flat()).size).toBeGreaterThanOrEqual(25);
  });

  it('Bewerbungsgespräche ziehen aus einem großen Pool', () => {
    const { runs } = playMany('interview', 8);
    expect(new Set(runs.flat()).size).toBeGreaterThanOrEqual(22);
  });

  it('merkt sich die letzten Fragen je Art', () => {
    const { s } = playMany('raise', 3);
    expect(life(s).sceneSeen?.raise?.length).toBeGreaterThan(4);
  });

  it('Fragen mit Pool zeigen höchstens so viele Antworten wie vorgesehen', () => {
    const def = lifeContent.scenes!.find((d) => d.kind === 'date')!;
    const pooled = new Set(def.steps.filter((st) => st.show).map((st) => st.id));
    expect(pooled.size).toBeGreaterThan(5);
    const rng = new Rng(99);
    let checked = 0;
    for (let seed = 1; seed <= 30 && checked < 10; seed++) {
      const s = adult(seed);
      const sc = openScene(s, lifeContent, rng, 'date');
      for (const id of sc.steps) {
        const step = def.steps.find((x) => x.id === id)!;
        if (!step.show || currentScene(s)?.steps[currentScene(s)!.index] !== id) continue;
        expect(sceneView(s, lifeContent)!.choices.length).toBeLessThanOrEqual(step.show);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('Ländergebundene Fragen kommen nur im passenden Land', () => {
    const rng = new Rng(3);
    for (let seed = 1; seed <= 40; seed++) {
      const s = adult(seed);
      const sc = openScene(s, lifeContent, rng, 'interview', { base: 0.5 });
      expect(sc.steps).not.toContain('o_visitenkarte');
    }
  });
});
