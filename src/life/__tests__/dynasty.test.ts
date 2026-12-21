import { describe, expect, it } from 'vitest';
import { langsam } from '../../sim/langsam';
import { catalog, lifeContent } from '../../content';
import { playLife } from '../../sim/simulate';
import {
  continueAsHeir,
  dynastyView,
  estatePlan,
  heirOptions,
  inheritanceRule,
  life,
  lifeAgeUp,
  netWorth,
  people,
  personAge,
  taxOn,
  world,
} from '..';
import type { GameState } from '../../core';
import { world as worldState } from '../../world';

/** Erstes Leben (ab Seed) mit lebenden Kindern. */
function deadParentWithKids(start = 1): { seed: number; state: GameState } {
  for (let seed = start; seed < start + 80; seed++) {
    const { state } = playLife(seed, catalog, lifeContent);
    if (heirOptions(state).length) return { seed, state };
  }
  throw new Error('Kein Leben mit Kindern gefunden');
}

describe('Erbschaftssteuer', () => {
  it('Deutschland: Stufentarif auf den ganzen Betrag', () => {
    const de = inheritanceRule('DE');
    expect(taxOn(de, 50_000)).toBe(3500);
    expect(taxOn(de, 100_000)).toBe(11_000);
    expect(taxOn(de, 0)).toBe(0);
  });

  it('Frankreich: Stufen wie bei der Einkommensteuer', () => {
    const fr = inheritanceRule('FR');
    // 8.072 × 5 % + (12.109 − 8.072) × 10 % + (15.932 − 12.109) × 15 % + (20.000 − 15.932) × 20 %
    expect(taxOn(fr, 20_000)).toBe(Math.round(8072 * 0.05 + 4037 * 0.1 + 3823 * 0.15 + 4068 * 0.2));
  });

  it('Österreich und Polen: für Kinder steuerfrei', () => {
    expect(inheritanceRule('AT').childExempt).toBe(true);
    expect(inheritanceRule('PL').childExempt).toBe(true);
    expect(inheritanceRule('XX')).toBe(inheritanceRule('DE'));
  });
});

describe('Als Kind weiterspielen', () => {
  const { state: parent } = deadParentWithKids();
  const heir = heirOptions(parent)[0];

  it('Nachlass verteilt sich ohne Lücke', () => {
    const plan = estatePlan(parent, heir.person.id, 'gerecht');
    if (plan.declined) return;
    const shared = plan.heirShare + plan.spouseShare + plan.siblingShare * plan.siblings + plan.business;
    expect(Math.abs(shared - plan.gross)).toBeLessThanOrEqual(2 + plan.siblings);
    expect(plan.net).toBe(plan.heirShare + plan.business - plan.tax);
  });

  it('Alleinerbe bekommt mehr als bei gerechter Teilung, wenn es Geschwister gibt', () => {
    const a = estatePlan(parent, heir.person.id, 'gerecht');
    const b = estatePlan(parent, heir.person.id, 'alleinerbe');
    if (a.siblings > 0 && a.rest > 0) expect(b.heirShare).toBeGreaterThan(a.heirShare);
    else expect(b.heirShare).toBeGreaterThanOrEqual(a.heirShare);
  });

  it('Kind wird neue Figur mit Familie, Alter und Dynastie', () => {
    const s = continueAsHeir(parent, lifeContent, heir.person.id);
    expect(s.character.alive).toBe(true);
    expect(s.character.firstName).toBe(heir.person.firstName);
    expect(s.character.age).toBe(heir.age);
    expect(worldState(s).countryId).toBe(worldState(parent).countryId);
    const pd = people(s);
    const dead = pd.list.find((p) => (p.role === 'mutter' || p.role === 'vater') && p.firstName === parent.character.firstName);
    expect(dead?.alive).toBe(false);
    expect(dead && personAge(s, dead)).toBe(parent.character.age);
    const siblings = heirOptions(parent).length - 1;
    expect(pd.list.filter((p) => p.role === 'geschwister' && p.alive).length).toBe(siblings);
    const d = dynastyView(s);
    expect(d.generation).toBe(2);
    expect(d.members).toHaveLength(1);
    expect(d.members[0].children.some((c) => c.heir)).toBe(true);
    expect(s.character.flags).toContain('dynastie');
    // Erwachsene haben eine Schulbildung hinter sich.
    if (heir.age >= 20) expect(world.qualifications(s).length).toBeGreaterThan(0);
    // Weiterspielen geht.
    let next = s;
    for (let i = 0; i < 3 && next.character.alive; i++) {
      if (life(next).decision || next.pendingEvent) break;
      next = lifeAgeUp(next, catalog, lifeContent).state;
    }
    expect(next.character.age).toBeGreaterThanOrEqual(s.character.age);
  });

  it('Ist reproduzierbar', () => {
    const a = continueAsHeir(parent, lifeContent, heir.person.id, 'alleinerbe');
    const b = continueAsHeir(parent, lifeContent, heir.person.id, 'alleinerbe');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('Erbe landet beim Kind (Erwachsene sofort, Minderjährige mit 18)', () => {
    const plan = estatePlan(parent, heir.person.id, 'gerecht');
    const s = continueAsHeir(parent, lifeContent, heir.person.id, 'gerecht');
    if (plan.minor) {
      expect(dynastyView(s).trust?.amount ?? 0).toBe(Math.max(0, plan.net));
    } else if (!plan.declined) {
      // Vermögen ≈ Erbe nach Steuer plus eigene Ersparnisse (≥ Erbe minus Rundung)
      expect(netWorth(s)).toBeGreaterThanOrEqual(plan.net - 5);
    }
  });

  it('Lässt den alten Stand unverändert', () => {
    const before = JSON.stringify(parent);
    continueAsHeir(parent, lifeContent, heir.person.id);
    expect(JSON.stringify(parent)).toBe(before);
  });

  it('Alte Spielstände ohne Dynastie und ohne gemerkten Elternteil laufen weiter', () => {
    const old = structuredClone(parent);
    delete old.extra.dynasty;
    for (const p of people(old).list) delete p.otherParentId;
    const s = continueAsHeir(old, lifeContent, heir.person.id);
    expect(dynastyView(s).generation).toBe(2);
    expect(people(s).list.filter((p) => p.role === 'mutter' || p.role === 'vater')).toHaveLength(2);
  });

  langsam('Zweite Generation kann wieder vererben (dritte Generation)', () => {
    let s = continueAsHeir(parent, lifeContent, heir.person.id);
    for (let seed = 1; seed < 30; seed++) {
      const r = playLife(seed, catalog, lifeContent, 'aktiv', s);
      if (heirOptions(r.state).length) {
        const third = continueAsHeir(r.state, lifeContent, heirOptions(r.state)[0].person.id);
        const d = dynastyView(third);
        expect(d.generation).toBe(3);
        expect(d.members.map((m) => m.gen)).toEqual([1, 2]);
        expect(d.achievements.some((a) => a.id === 'gen3')).toBe(true);
        expect(people(third).list.some((p) => p.role === 'grosseltern' || ((p.role === 'mutter' || p.role === 'vater') && !p.alive))).toBe(true);
        return;
      }
      s = continueAsHeir(parent, lifeContent, heir.person.id);
    }
  });
});
