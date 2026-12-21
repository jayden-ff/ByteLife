import { describe, expect, it } from 'vitest';
import { applyEffects, Rng } from '../core';
import { addPerson, adoptPet, breakUp, continueAsHeir, custodyOf, estatePlan, heirOptions, lawCases, life, lifeAgeUp, livingPets, MAX_PETS, PET_KINDS, petViews, playWithPet, setWill, startLife, willFor } from '../life';
import { householdCostLines } from '../life/hooks';
import { catalog, lifeContent } from './index';

function family() {
  const s = startLife(lifeContent, { seed: 9, countryId: 'DE' });
  s.character.age = 45;
  s.character.money = 400_000;
  const rng = new Rng(3);
  const spouse = addPerson(s, lifeContent, rng, { role: 'ehepartner', ageRange: [44, 46], origin: 'dating', bond: 60 });
  const kids = [20, 19, 8].map((age) => {
    const k = addPerson(s, lifeContent, rng, { role: 'kind', age, origin: 'familie', bond: 80 });
    k.ageOffset = age - 45;
    k.otherParentId = spouse.id;
    return k;
  });
  return { s, spouse, kids };
}

describe('Testament', () => {
  it('bevorzugt ein Kind, die anderen bekommen den Pflichtteil und einen Fall in der Akte', () => {
    const { s, kids } = family();
    const signed = setWill(s, kids[0].id).state;
    signed.character.alive = false;
    const plans = heirOptions(signed).map((h) => estatePlan(signed, h.person.id, willFor(signed, h.person.id)));
    expect(plans.map((p) => p.will)).toEqual(['alleinerbe', 'pflicht', 'pflicht']);
    expect(plans[0].net).toBeGreaterThan(plans[1].net * 2);
    const next = continueAsHeir(signed, lifeContent, kids[1].id, 'pflicht');
    expect(lawCases(next).some((c) => c.kind === 'pflichtteil')).toBe(true);
  });
});

describe('Sorgerecht', () => {
  it('kommt im Jahr nach der Trennung als Frage und ändert Wohnort und Kosten', () => {
    const { s, spouse, kids } = family();
    breakUp(s, spouse, 'Getrennt.');
    const next = lifeAgeUp(s, catalog, lifeContent).state;
    expect(next.pendingEvent?.eventId).toBe('sorge_start');
    applyEffects(next, { custody: 'beide' } as never, new Rng(1), catalog.effectHandlers);
    expect(custodyOf(next)).toBe('beide');
    expect(householdCostLines(next, 46).kinder).toBeLessThan(householdCostLines(s, 45).kinder);
    expect(kids[0].custody).toBeUndefined();
    applyEffects(next, { custody: 'gericht' } as never, new Rng(1), catalog.effectHandlers);
    expect(['ich', 'ex']).toContain(custodyOf(next));
    expect(lawCases(next).some((c) => c.kind === 'sorgerecht')).toBe(custodyOf(next) === 'ex');
  });
});

describe('Haustiere', () => {
  it('ziehen ein, werden älter, lernen Tricks und sterben irgendwann', () => {
    let s = family().s;
    for (const k of PET_KINDS.slice(0, 3)) s = adoptPet(s, k.id).state;
    expect(livingPets(s)).toHaveLength(MAX_PETS);
    s = playWithPet(s, livingPets(s)[0].id, 'zeit').state;
    expect(playWithPet(s, livingPets(s)[0].id, 'zeit').success).toBe(false);
    for (let i = 0; i < 20 && s.character.alive; i++) s = lifeAgeUp({ ...s, pendingEvent: null }, catalog, lifeContent).state;
    expect(petViews(s).some((p) => !p.alive)).toBe(true);
    expect(life(s).pets!.length).toBeGreaterThanOrEqual(MAX_PETS);
  });
});
