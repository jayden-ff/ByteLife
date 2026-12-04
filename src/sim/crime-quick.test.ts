import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runSimulation } from './simulate';

/** Schneller Krimi-Bericht: CSIM=200 npx vitest run src/sim/crime-quick.test.ts --silent=false */
describe.runIf(process.env.CSIM)('krimi', () => {
  it('bericht', () => {
    const n = Number(process.env.CSIM);
    for (const policy of ['kriminell', 'aktiv'] as const) {
      const r = runSimulation(n, catalog, lifeContent, policy, 1);
      console.log(policy, JSON.stringify({ lifespan: r.lifespan, netWorthAtDeath: r.netWorthAtDeath, peakMoney: r.peakMoney, prison: r.prison, crime: r.crime, married: r.married, topSalary: r.topSalary, causes: r.causes }));
    }
  }, 900000);
});
