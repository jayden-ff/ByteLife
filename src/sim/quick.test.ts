import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runSimulation } from './simulate';
describe.runIf(process.env.QSIM)('q', () => {
  it('q', () => {
    const r = runSimulation(Number(process.env.QSIM), catalog, lifeContent, 'aktiv', 1);
    const { education, causes, topJobs, levels, neverSeen, ...rest } = r;
    console.log(JSON.stringify(rest));
  }, 600000);
});
