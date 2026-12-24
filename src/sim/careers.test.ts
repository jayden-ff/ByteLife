import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { careerReport, playCareer } from './careers';

/*
 * Sport- und Militärwege mit gezielten Bots. Der kurze Lauf prüft nur, dass alles durchläuft und plausibel bleibt.
 * Großer Bericht: KSIM=200 npx vitest run src/sim/careers.test.ts --silent=false (optional KSIM_COUNTRY=US).
 */
describe('Sport- und Militärkarriere (Bots)', () => {
  it('Sportbots: einige werden Profi, Geld bleibt im Rahmen', () => {
    const lives = Array.from({ length: 24 }, (_, i) => playCareer(400 + i, catalog, lifeContent, 'sport'));
    const r = careerReport(lives);
    expect(r.everPro).toBeGreaterThan(0.05);
    expect(r.everPro).toBeLessThan(0.8);
    expect(r.millionaires).toBeLessThan(0.5);
    for (const l of lives) expect(Number.isFinite(l.netWorth)).toBe(true);
  }, 60_000);

  it('Militärbots: dienen, steigen auf, Einsätze und Orden, selten gefallen', () => {
    const lives = Array.from({ length: 48 }, (_, i) => playCareer(700 + i, catalog, lifeContent, 'militaer'));
    const r = careerReport(lives);
    expect(r.served).toBeGreaterThan(0.5);
    expect(r.medals).toBeGreaterThan(0);
    expect(r.generals).toBeLessThan(0.3);
    expect(r.killedInAction).toBeLessThan(0.15);
    expect(r.millionaires).toBeLessThan(0.4);
  }, 120_000);
});

describe.runIf(process.env.KSIM)('Bericht', () => {
  it('Bericht', () => {
    const n = Number(process.env.KSIM);
    const country = process.env.KSIM_COUNTRY ?? 'DE';
    for (const kind of ['sport', 'militaer'] as const) {
      const lives = Array.from({ length: n }, (_, i) => playCareer(10_000 + i, catalog, lifeContent, kind, country));
      console.log(kind, country, JSON.stringify(careerReport(lives)));
    }
  }, 1_200_000);
});
