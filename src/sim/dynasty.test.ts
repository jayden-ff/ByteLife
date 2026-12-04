import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runDynastySimulation } from './simulate';

/*
 * Leitplanken für Dynastien über mehrere Generationen (Seed-Simulation).
 * Mit SIM=1 druckt der Test den ganzen Bericht.
 */
describe('Dynastie-Balance', () => {
  it('Familien überleben Generationen, ohne dass Vermögen explodiert', () => {
    const r = runDynastySimulation(Number(process.env.SIM_N ?? 40), catalog, lifeContent, 5, 300);
    if (process.env.SIM) console.log(JSON.stringify(r));
    // Die meisten Familien haben Kinder, viele schaffen drei Generationen.
    expect(r.reached[1]).toBeGreaterThan(0.5);
    expect(r.reached[2]).toBeGreaterThan(0.25);
    // Kein Selbstläufer: Auch in späten Generationen bleibt der Median im Rahmen eines normalen Lebens.
    r.worthP50.forEach((w, i) => r.reached[i] >= 0.2 && expect(w).toBeLessThan(2_000_000));
    const last = r.worthP50.filter((_, i) => r.reached[i] > 0.2).at(-1)!;
    expect(last).toBeLessThan(r.worthP50[0] * 8 + 200_000);
    // Erbschaftssteuer greift, nimmt aber nicht alles.
    expect(r.taxShare).toBeLessThan(0.35);
  }, 300_000);
});
