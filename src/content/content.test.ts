import { describe, expect, it } from 'vitest';
import { validateEvents, type GameEvent } from '../core';
import { LIFE_CONDITION_KEYS, LIFE_EFFECT_KEYS } from '../life';
import { allEvents, catalog, lifeContent } from './index';

describe('Inhaltsdaten (de)', () => {
  it('Ereignisse sind gültig und Ids eindeutig', () => {
    expect(validateEvents(allEvents, { extraEffectKeys: [...LIFE_EFFECT_KEYS], extraConditionKeys: [...LIFE_CONDITION_KEYS], allowSubject: true })).toEqual([]);
    const ids = (allEvents as GameEvent[]).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(catalog.list.length).toBeGreaterThan(100);
  });

  it('Jobs: Stufen mit steigendem Gehalt, bekannte Fächer und Branchen', () => {
    const fields = new Set([...Object.keys(lifeContent.fields.study), ...Object.keys(lifeContent.fields.apprenticeship)]);
    const sectors = new Set(lifeContent.employers.map((e) => e.sector));
    for (const job of lifeContent.jobs) {
      expect(job.levels.length, job.id).toBeGreaterThan(0);
      for (let i = 1; i < job.levels.length; i++) expect(job.levels[i].salary, `${job.id} Stufe ${i}`).toBeGreaterThan(job.levels[i - 1].salary);
      for (const f of job.requires.fields ?? []) expect(fields.has(f), `${job.id}: Fach ${f}`).toBe(true);
      expect(sectors.has(job.sector), `${job.id}: Branche ${job.sector} ohne Arbeitgeber`).toBe(true);
      expect(job.selectivity).toBeGreaterThan(0);
      expect(job.selectivity).toBeLessThanOrEqual(1);
    }
  });

  it('Jeder Beruf hat mindestens einen passenden Arbeitgeber', () => {
    const jobIds = new Set(lifeContent.jobs.map((j) => j.id));
    for (const e of lifeContent.employers) for (const id of e.jobs ?? []) expect(jobIds.has(id), `${e.id}: Job ${id}`).toBe(true);
    for (const job of lifeContent.jobs) {
      const sector = lifeContent.employers.filter((e) => e.sector === job.sector);
      const ok = sector.some((e) => e.jobs?.includes(job.id)) || sector.some((e) => !e.jobs);
      expect(ok, `${job.id}: kein Arbeitgeber`).toBe(true);
    }
  });

  it('Folgeereignisse und Job-Bedingungen verweisen auf vorhandene Jobs', () => {
    const jobIds = new Set(lifeContent.jobs.map((j) => j.id));
    for (const e of allEvents as GameEvent[]) {
      const conds = [e.conditions, ...(e.choices ?? []).map((c) => c.conditions)];
      for (const c of conds) for (const id of ((c as { job?: string[] } | undefined)?.job ?? [])) expect(jobIds.has(id), `${e.id}: Job ${id}`).toBe(true);
    }
  });

  it('Bildungsstufen verweisen auf bekannte Abschlüsse', () => {
    for (const stage of lifeContent.stages) {
      if (stage.grants) expect(lifeContent.levels).toContain(stage.grants);
    }
  });
});
