import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, Rng, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import { addPerson, autoScene, breakUp, continueAsHeir, coupRisk, decideAfterSchool, doDecree, doDuty, finishYear, kroneRank, kroneView, life, lifeAgeUp, living, renounce, startLife, startLifeAt, succession } from '..';

const royal = (seed: number) => startLife(lifeContent, { seed, countryId: 'DE', royal: true });

function year(s: GameState, bot: Rng): GameState {
  if (life(s).decision) s = decideAfterSchool(s, lifeContent, 'arbeiten');
  s = lifeAgeUp(s, catalog, lifeContent).state;
  const open = pendingChoices(s, catalog);
  if (open) { s = choose(s, catalog, bot.pick(open.choices).index).state; finishYear(s); }
  if (life(s).scene) s = autoScene(s, lifeContent, 'random', (n) => bot.int(0, n - 1));
  return s;
}

/** Erwachsene Figur auf dem Thron, die Krönung ist geschafft. */
function crowned(seed = 3): GameState {
  const s = royal(seed);
  s.character.age = 30;
  s.character.money = 1e6;
  const k = life(s).krone!;
  k.monarch = 'ich';
  k.line = [];
  k.reigns = [{ from: 30 }];
  return s;
}

describe('Königshaus', () => {
  it('adelige Geburt gibt Platz und Familie, normale Leben bleiben ohne Krone', () => {
    const v = kroneView(royal(1))!;
    expect(v.place).toBeGreaterThan(0);
    expect(['prinz', 'erbe']).toContain(v.rank);
    expect(kroneView(startLife(lifeContent, { seed: 1, royal: false }))).toBeNull();
  });

  it('spielt ganze Leben durch, höchstens ein Monarch, Thron nie doppelt', () => {
    const ranks = new Set<string>();
    for (let seed = 1; seed <= 14; seed++) {
      const bot = new Rng(seed);
      let s = royal(seed);
      while (s.character.alive && s.character.age < 85) {
        s = year(s, bot);
        const v = kroneView(s);
        if (!v) continue;
        ranks.add(v.rank);
        expect(new Set(v.line.map((c) => c.key)).size).toBe(v.line.length);
        if (v.rank === 'herrscher') expect(v.place).toBe(0);
        if (v.active) expect(v.monarch, `Seed ${seed}, ${s.character.age}`).not.toBe('niemand');
      }
    }
    expect([...ranks]).toEqual(expect.arrayContaining(['prinz', 'erbe', 'herrscher']));
  });

  it('Termine und Erlasse wirken, höchstens ein Erlass im Jahr', () => {
    let s = crowned();
    s = doDuty(s, 'winken').state;
    expect(life(s).krone!.done).toBe(1);
    const before = life(s).krone!.volk;
    s = doDecree(s, 'schulessen').state;
    expect(life(s).krone!.volk).toBeGreaterThan(before);
    expect(doDecree(s, 'katzen').success).toBe(false);
    life(s).krone!.volk = 5;
    expect(coupRisk(s)).toBeGreaterThan(0.2);
  });

  it('Einheiraten: Titel mit der Hochzeit, Ende mit der Scheidung', () => {
    const s = startLife(lifeContent, { seed: 5, royal: false });
    s.character.age = 28;
    const p = addPerson(s, lifeContent, new Rng(1), { role: 'partner', age: 28 });
    s.subjectId = p.id;
    catalog.effectHandlers.krone(s, { adel: true }, new Rng(2), {} as never);
    expect(kroneRank(s)).toBe('verlobt');
    p.role = 'ehepartner';
    expect(kroneRank(s)).toBe('angeheiratet');
    life(s).krone!.married = true;
    breakUp(s, p, 'Aus.');
    expect(kroneRank(s)).toBe('ex');
  });

  it('Kind erbt den Thron, minderjährig regiert der Kronrat, Abdanken gibt weiter', () => {
    const s = crowned();
    const kid = addPerson(s, lifeContent, new Rng(1), { role: 'kind', age: 0, lastName: s.character.lastName });
    s.character.age = 55;
    expect(succession(s)[0].key).toBe(kid.id);
    const gone = renounce(s, lifeContent).state;
    expect(kroneRank(gone)).toBe('buergerlich');
    expect(living(gone, 'kind')).toHaveLength(1);
    s.character.alive = false;
    expect(kroneRank(continueAsHeir(s, lifeContent, kid.id))).toBe('herrscher');
    const young = crowned();
    const baby = addPerson(young, lifeContent, new Rng(1), { role: 'kind', age: 0, lastName: 'X' });
    young.character.age = 38;
    young.character.alive = false;
    expect(kroneRank(continueAsHeir(young, lifeContent, baby.id))).toBe('kindkoenig');
  });

  it('Umsturz führt ins Exil, die Rückkehr wieder auf den Thron', () => {
    const s = crowned();
    const fx = (v: unknown) => catalog.effectHandlers.krone(s, v, new Rng(2), {} as never);
    fx({ sturz: true });
    expect(kroneRank(s)).toBe('exil');
    fx({ thron: true });
    expect(kroneRank(s)).toBe('herrscher');
    expect(life(s).krone!.reigns).toHaveLength(2);
  });

  it('Einstieg mit 18 behält die Krone', () => {
    expect(kroneView(startLifeAt(lifeContent, catalog, { seed: 4, countryId: 'JP', royal: true }, 18))).not.toBeNull();
  });
});
