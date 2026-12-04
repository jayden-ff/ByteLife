import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runPoliticsSimulation } from './politics';
import { runSimulation } from './simulate';

/** PSIM=200 npx vitest run src/sim/politics-report.test.ts --silent=false */
describe.runIf(process.env.PSIM)('Politik-Bericht', () => {
  it('druckt Kennzahlen', () => {
    const n = Number(process.env.PSIM);
    console.log(JSON.stringify(runPoliticsSimulation(n, catalog, lifeContent, 'ehrlich')));
    console.log(JSON.stringify(runPoliticsSimulation(n, catalog, lifeContent, 'korrupt')));
    const base = runSimulation(n, catalog, lifeContent, 'aktiv', 1);
    console.log(JSON.stringify({ basis: true, medianNetWorth: base.netWorthAtDeath.p50, p90: base.netWorthAtDeath.p90 }));
  }, 1_200_000);
});
