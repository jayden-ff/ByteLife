import { describe, it } from 'vitest';
import { lifeContent } from '../content';
import { simulateFounder } from './business';
describe.runIf(process.env.BSIM)('Gründer-Bericht', () => {
  it('druckt je Firmenart', () => {
    // TYPEN=hotel,airline für einzelne, JAHRE=20 für längere Läufe.
    for (const t of lifeContent.business!.types.filter((x) => !process.env.TYPEN || process.env.TYPEN.split(',').includes(x.id))) {
      const r = simulateFounder(lifeContent, t.id, Number(process.env.BSIM), Number(process.env.JAHRE ?? 10), !!process.env.VC);
      console.log(JSON.stringify(r));
    }
  }, 600000);
});
