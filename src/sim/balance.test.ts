import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { runSimulation } from './simulate';

/*
 * Leitplanken für die Balance. Grobe Bereiche, damit eine Änderung an Inhalten oder Formeln
 * nicht unbemerkt alles kippt (z. B. jeder wird Millionär oder stirbt mit 40).
 * Den ausführlichen Bericht gibt es mit npm run sim.
 */
describe('Balance-Leitplanken', () => {
  it('aktive Spielweise: plausible Lebensdauer, Vermögen und Lebensläufe', () => {
    // Gemessen mit 320 Leben: 20 % Millionäre. Bei 160 Leben schwankt das um rund 3 Punkte.
    const r = runSimulation(160, catalog, lifeContent, 'aktiv', 5000);
    expect(r.lifespan.p50).toBeGreaterThanOrEqual(70);
    expect(r.lifespan.p50).toBeLessThanOrEqual(88);
    expect(r.peakMoney.millionaires).toBeLessThan(0.27);
    expect(r.netWorthAtDeath.p50).toBeGreaterThan(30_000);
    expect(r.netWorthAtDeath.p50).toBeLessThan(450_000);
    expect(r.money.negativeShare).toBeLessThan(0.25);
    expect(r.prison).toBeLessThan(0.2);
    expect(r.married).toBeGreaterThan(0.4);
    expect(r.eventsSeen / r.eventsTotal).toBeGreaterThan(0.6);
  }, 240_000);

  it('passive Spielweise: niemand stürzt dauerhaft ins Bodenlose', () => {
    const r = runSimulation(60, catalog, lifeContent, 'passiv', 7000);
    expect(r.lifespan.p50).toBeGreaterThanOrEqual(60);
    expect(r.money.p10).toBeGreaterThan(-60_000);
  }, 120_000);
});
