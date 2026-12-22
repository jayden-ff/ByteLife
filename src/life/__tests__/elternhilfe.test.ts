import { describe, expect, it } from 'vitest';
import { interact, interactionsFor, life, parents, people, pocketMoney, startLife, studySupport, type FamilyWealth } from '..';
import { lifeContent } from '../../content';

/** Neues Leben in einer bestimmten Familie, beide Eltern da, ohne Geschwister. */
function born(wealth: FamilyWealth, bond = 70) {
  let seed = 1;
  let s = startLife(lifeContent, { seed });
  while (parents(s).length < 2) s = startLife(lifeContent, { seed: ++seed });
  const pd = people(s);
  pd.wealth = wealth;
  pd.list = pd.list.filter((p) => p.role !== 'geschwister');
  for (const p of pd.list) p.bond = bond;
  return s;
}

describe('Rückhalt der Eltern', () => {
  it('mehr Wohlstand bringt mehr Taschengeld und mehr Hilfe im Studium', () => {
    const all = (['arm', 'mittel', 'wohlhabend', 'reich'] as const).map((w) => born(w));
    const pocket = all.map((s) => pocketMoney(s, 14));
    const study = all.map((s) => studySupport(s, 30_000, 20));
    for (const row of [pocket, study]) expect([...row].sort((a, b) => a - b)).toEqual(row);
    expect(pocket[0]).toBeGreaterThan(0);
    expect(study[3]).toBeLessThanOrEqual(30_000);
  });

  it('kein Taschengeld vor 6, als Erwachsener oder wenn der Geldhahn zu ist', () => {
    const s = born('mittel');
    expect(pocketMoney(s, 5)).toBe(0);
    expect(pocketMoney(s, 20)).toBe(0);
    life(s).eltern = { stopUntil: 15 };
    expect(pocketMoney(s, 14)).toBe(0);
    expect(pocketMoney(s, 15)).toBeGreaterThan(0);
  });

  it('ohne Eltern gibt es nichts', () => {
    const s = born('reich');
    for (const p of people(s).list) p.alive = false;
    expect(pocketMoney(s, 12)).toBe(0);
    expect(studySupport(s, 5000, 20)).toBe(0);
  });

  it('erfolgreich nach mehr Taschengeld fragen wirkt dauerhaft', () => {
    const s = born('wohlhabend', 100);
    s.character.age = 12;
    const mum = parents(s)[0];
    expect(interactionsFor(s, mum).some((a) => a.id === 'eltern_mehr')).toBe(true);
    for (let i = 0; i < 40; i++) {
      s.rngState = i * 7919 + 1;
      const r = interact(s, lifeContent, mum.id, 'eltern_mehr');
      if (!r.success) continue;
      expect(pocketMoney(r.state, 14)).toBeGreaterThan(pocketMoney(s, 14));
      return;
    }
    throw new Error('Nie Ja gesagt.');
  });
});
