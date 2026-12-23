import { describe, expect, it } from 'vitest';
import { classmates, decideAfterSchool, inClass, interact, interactionsFor, life, lifeAgeUp, people, startLife } from '../life';
import { applyEffects, availableChoiceIndexes, conditionContext, Rng, type GameState } from '../core';
import { catalog, lifeContent } from './index';

const grow = (s: GameState, to: number) => {
  while (s.character.age < to && s.character.alive) {
    if (life(s).decision) s = decideAfterSchool(s, lifeContent, 'arbeiten');
    s = lifeAgeUp({ ...s, pendingEvent: null }, catalog, lifeContent).state;
  }
  return s;
};

describe('Schulklasse', () => {
  it('begleitet durch die Schulzeit und bekommt danach Berufe', () => {
    let s = grow(startLife(lifeContent, { seed: 11, countryId: 'DE' }), 7);
    expect(inClass(s)).toBe(true);
    const first = classmates(s);
    expect(first.filter((p) => p.schule?.platz !== 'lehrer')).toHaveLength(8);
    s = grow(s, 14);
    expect(classmates(s).filter((p) => first.some((f) => f.id === p.id)).length).toBeGreaterThanOrEqual(5);
    expect(classmates(s).some((p) => p.schule?.platz === 'schwarm')).toBe(true);
    s = grow(s, 21);
    expect(inClass(s)).toBe(false);
    expect(classmates(s).filter((p) => p.schule?.platz !== 'lehrer').every((p) => p.occupation)).toBe(true);
  });

  it('erlaubt drei Pausen im Jahr, Lehrkräfte bleiben außerhalb des Bekanntenkreises', () => {
    let s = grow(startLife(lifeContent, { seed: 11, countryId: 'DE' }), 10);
    const teacher = classmates(s).find((p) => p.schule?.platz === 'lehrer' && !p.schule.weg)!;
    s = interact(s, lifeContent, teacher.id, 'k_melde').state;
    for (const p of classmates(s).filter((x) => x.role === 'bekannt' && x.schule?.platz !== 'lehrer').slice(0, 2)) s = interact(s, lifeContent, p.id, 'k_pause').state;
    for (const p of life(s).klasse!.list) expect(interactionsFor(s, p)).toEqual([]);
    s.subjectId = teacher.id;
    applyEffects(s, { subjectRole: 'partner' } as never, new Rng(1), catalog.effectHandlers);
    expect(people(s).list.some((p) => p.id === teacher.id)).toBe(false);
    expect(classmates(s).find((p) => p.id === teacher.id)?.role).toBe('bekannt');
  });

  it('zeigt im Ereignis nur die Antwort der eigenen Rolle', () => {
    const s = grow(startLife(lifeContent, { seed: 11, countryId: 'DE' }), 12);
    life(s).klasse!.rolle = { clown: 9 };
    const e = catalog.byId.get('klasse_ruf')!;
    const own = availableChoiceIndexes(e, s.character, conditionContext(catalog, s));
    expect(own.filter((i) => i < 5)).toEqual([0, 4]);
  });
});
