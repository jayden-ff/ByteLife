import { describe, it } from 'vitest';
import { lifeContent } from '../content';
import { simulateFounder } from './business';
describe.runIf(process.env.BSIM)('Gründer-Bericht', () => {
  it('druckt je Firmenart', () => {
    for (const t of lifeContent.business!.types) {
      const r = simulateFounder(lifeContent, t.id, Number(process.env.BSIM), 10, !!process.env.VC);
      console.log(JSON.stringify(r));
    }
  }, 600000);
});
