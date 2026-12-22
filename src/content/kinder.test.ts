import { describe, expect, it } from 'vitest';
import { applyEffects, Rng } from '../core';
import { addPerson, adoptionView, autoScene, childChance, continueAsHeir, currentScene, haveChild, interact, interactionsFor, kidView, lifeAgeUp, living, partnerOf, people, personAge, startAdoption, startLife, KID_PATHS, KID_TRAITS, type Gender } from '../life';
import { catalog, lifeContent } from './index';

function adult(age = 30, gender: Gender = 'f', partnerGender: Gender = 'm') {
  const s = startLife(lifeContent, { seed: 21, countryId: 'DE' });
  s.character.age = age;
  s.character.money = 500_000;
  people(s).playerGender = gender;
  people(s).list = [];
  const partner = addPerson(s, lifeContent, new Rng(4), { role: 'partner', gender: partnerGender, age, origin: 'dating', bond: 95 });
  return { s, partner };
}

describe('Kinder mit Charakter', () => {
  it('Züge und Wege verweisen nur auf bekannte Ids', () => {
    const ids = KID_PATHS.map((p) => p.id);
    for (const t of KID_TRAITS) for (const id of Object.keys(t.paths)) expect(ids).toContain(id);
    for (const p of KID_PATHS) expect([p.titles.length, p.ups.length]).toEqual([4, 3]);
  });

  it('wachsen heran, gehen ihren Weg, bekommen Enkel, und das Leben geht als Kind weiter', () => {
    let found = false;
    for (let seed = 1; seed <= 12 && !found; seed++) {
      let { s, partner } = adult();
      s.rngState = seed * 7919;
      haveChild(s, lifeContent, new Rng(seed), partner, 1);
      const [a, b] = living(s, 'kind');
      expect([a.twinId, b.twinId]).toEqual([b.id, a.id]);
      for (let i = 0; i < 42 && s.character.alive; i++) {
        s.character.stats.health = 95;
        s = lifeAgeUp({ ...s, pendingEvent: null }, catalog, lifeContent).state;
        if (currentScene(s)) s = autoScene(s, lifeContent, 'best');
      }
      const parent = living(s, 'kind').find((k) => people(s).list.some((x) => x.role === 'enkel' && x.alive && x.parentId === k.id));
      if (!parent) continue;
      found = true;
      expect(kidView(s, parent)?.path).toBeTruthy();
      const names = people(s).list.filter((x) => x.role === 'enkel' && x.alive && x.parentId === parent.id).map((x) => x.firstName).sort();
      const next = continueAsHeir({ ...s, character: { ...s.character, alive: false } }, lifeContent, parent.id);
      expect(living(next, 'kind').map((x) => x.firstName).sort()).toEqual(names);
    }
    expect(found).toBe(true);
  });
});

describe('Adoption', () => {
  it('zwei Männer können adoptieren und bekommen keine Kinderwunsch-Aktion', () => {
    const { s, partner } = adult(32, 'm', 'm');
    expect(childChance(s, partner)).toBe(0);
    const ids = interactionsFor(s, partner).map((a) => a.id);
    expect(ids).toContain('leihmutter');
    expect(ids).not.toContain('kind');
    const r = startAdoption(s, lifeContent);
    expect(currentScene(r.state)?.steps).toHaveLength(4);
    autoScene(r.state, lifeContent, 'best');
    s.character.flags.push('adoption_liste');
    expect(adoptionView(s)?.waiting).toBe(true);
    applyEffects(s, { adopt: [4, 7] } as never, new Rng(1), catalog.effectHandlers);
    expect(living(s, 'kind').map((k) => personAge(s, k))).toEqual([4, 7]);
    expect(adoptionView(s)?.waiting).toBe(false);
  });
});

describe('Hochzeit', () => {
  it('folgt auf den Antrag als Szene mit sechs Fragen und hinterlässt Gäste', () => {
    for (let i = 1; i < 20; i++) {
      const { s, partner } = adult();
      s.rngState = i * 1000;
      const r = interact(s, lifeContent, partner.id, 'antrag');
      if (!r.success) continue;
      expect(currentScene(r.state)?.steps).toHaveLength(6);
      const done = autoScene(r.state, lifeContent, 'best');
      expect(partnerOf(done)?.role).toBe('ehepartner');
      expect(partnerOf(done)?.wedding?.guests).toBeGreaterThan(1);
      return;
    }
    throw new Error('Kein Antrag angenommen');
  });
});
