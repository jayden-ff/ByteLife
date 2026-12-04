import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runSimulation } from './simulate';

/*
 * Leitplanken für die Kriminalität: Ein Bot, der ab 14 fast jedes Jahr die lukrativste Tat begeht,
 * darf nicht regelmäßig reich werden und muss die Folgen spüren (Haft, Vorstrafen).
 * Ausführlicher Bericht: CSIM=200 npx vitest run src/sim/crime-quick.test.ts --silent=false
 */
describe('Balance Kriminalität', () => {
  it('Verbrechen lohnt sich selten dauerhaft', () => {
    const r = runSimulation(40, catalog, lifeContent, 'kriminell', 9000);
    expect(r.netWorthAtDeath.p50).toBeLessThan(600_000);
    expect(r.peakMoney.millionaires).toBeLessThan(0.4);
    expect(r.prison).toBeGreaterThan(0.7);
    expect(r.crime.prisonYearsP50).toBeGreaterThanOrEqual(5);
    expect(r.crime.prisonYearsP50).toBeLessThanOrEqual(42);
    expect(r.crime.successRate).toBeGreaterThan(0.4);
    expect(r.crime.successRate).toBeLessThan(0.85);
    expect(r.lifespan.p50).toBeGreaterThanOrEqual(65);
  }, 300_000);
});
