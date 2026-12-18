import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runFameSimulation } from './fame';
import { runSimulation } from './simulate';

/** FSIM=200 npx vitest run src/sim/fame-report.test.ts --silent=false */
describe.runIf(process.env.FSIM)('Ruhm-Bericht', () => {
  it('druckt Kennzahlen', () => {
    const n = Number(process.env.FSIM);
    for (const v of (process.env.FBOT ?? 'creator,gelegentlich,riskant').split(',')) console.log(JSON.stringify(runFameSimulation(n, catalog, lifeContent, v as 'creator')));
    if (!process.env.NOBASE) {
      const base = runSimulation(n, catalog, lifeContent, 'aktiv', 1);
      console.log(JSON.stringify({ basis: true, medianNetWorth: base.netWorthAtDeath.p50, p90: base.netWorthAtDeath.p90, millionaires: base.peakMoney.millionaires }));
    }
  }, 1_800_000);
});
