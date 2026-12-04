import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runSimulation } from './simulate';

/** Ausführlicher Bericht, nur mit SIM=1 (npm run sim). SIM_N bestimmt die Zahl der Leben. */
describe.runIf(process.env.SIM)('Balance-Bericht', () => {
  it('druckt Verteilungen', () => {
    const n = Number(process.env.SIM_N ?? 500);
    for (const policy of ['aktiv', 'passiv'] as const) {
      const r = runSimulation(n, catalog, lifeContent, policy);
      console.log(`\n=== ${n} Leben, Spielweise ${policy} ===\n` + JSON.stringify(r, null, 1));
    }
  }, 600_000);
});
