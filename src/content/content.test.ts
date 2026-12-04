import { describe, expect, it } from 'vitest';
import { validateEvents } from '../core';
import { LIFE_EFFECT_KEYS } from '../life';
import events from './de/events.json';
import { lifeContent } from './index';

describe('Inhaltsdaten (de)', () => {
  it('Ereignisse sind gültig', () => {
    expect(validateEvents(events.events, { extraEffectKeys: [...LIFE_EFFECT_KEYS] })).toEqual([]);
  });

  it('enthält 20 bis 30 Ereignisse mit eindeutigen Ids', () => {
    const ids = events.events.map((e) => e.id);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    expect(ids.length).toBeLessThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('Jobs verlangen nur bekannte Bildungsstufen', () => {
    for (const job of lifeContent.jobs) {
      if (job.requires.education) expect(lifeContent.levels).toContain(job.requires.education);
    }
  });

  it('Bildungsstufen verweisen auf bekannte Abschlüsse', () => {
    for (const stage of lifeContent.stages) {
      if (stage.grants) expect(lifeContent.levels).toContain(stage.grants);
    }
  });
});
