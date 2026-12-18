import { describe, it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { allAchievements, allChallenges, metaContext, testCondition, trackAchievements } from '../meta';
import { playLife, type Policy } from './simulate';

/**
 * Wie oft schaffen Bot-Leben welchen Erfolg? Nur mit ACHSIM=<Anzahl Leben>, z. B.
 *   ACHSIM=200 npx vitest run src/sim/achievements-report.test.ts --silent=false
 * Hilft beim Einstufen (bronze … platin) und findet Erfolge, die nie freigeschaltet werden.
 * Challenges werden am Lebensende und jedes Jahr geprüft (wie im Spiel).
 */
describe.runIf(process.env.ACHSIM)('Erfolgs-Bericht', () => {
  it('druckt Freischaltquoten', () => {
    const n = Number(process.env.ACHSIM);
    const counts = new Map<string, number>();
    const chall = new Map<string, number>();
    let total = 0;
    const policies: Policy[] = ['aktiv', 'aktiv', 'aktiv', 'passiv', 'kriminell'];
    for (let i = 0; i < n; i++) {
      const policy = policies[i % policies.length];
      const done = new Set<string>();
      const hook = (s: Parameters<typeof trackAchievements>[0]) => {
        trackAchievements(s, lifeContent);
        const ctx = metaContext(s, lifeContent);
        for (const c of allChallenges()) if (!done.has(c.id) && testCondition(c.when, ctx)) done.add(c.id);
        return s;
      };
      const { state } = playLife(1000 + i, catalog, lifeContent, policy, undefined, hook);
      hook(state);
      for (const id of Object.keys((state.extra.achievements as { unlocked: Record<string, number> }).unlocked)) counts.set(id, (counts.get(id) ?? 0) + 1);
      for (const id of done) chall.set(id, (chall.get(id) ?? 0) + 1);
      total += Object.keys((state.extra.achievements as { unlocked: Record<string, number> }).unlocked).length;
    }
    const rows = allAchievements().map((a) => ({ id: a.id, rarity: a.rarity, rate: Math.round(((counts.get(a.id) ?? 0) / n) * 1000) / 10 }));
    rows.sort((a, b) => b.rate - a.rate);
    console.log(`\n${n} Leben, im Schnitt ${(total / n).toFixed(1)} Erfolge je Leben`);
    for (const r of rows) console.log(`${String(r.rate).padStart(5)} %  ${r.rarity.padEnd(7)} ${r.id}`);
    const cRows = allChallenges().map((c) => ({ id: c.id, level: c.level, rate: Math.round(((chall.get(c.id) ?? 0) / n) * 1000) / 10 })).sort((a, b) => b.rate - a.rate);
    console.log('\nChallenges:');
    for (const r of cRows) console.log(`${String(r.rate).padStart(5)} %  ${r.level.padEnd(7)} ${r.id}`);
  }, 900_000);
});
