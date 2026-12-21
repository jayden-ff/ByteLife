import type { GameState } from '../core';
import { endJob } from './career';
import { playerGender } from './people';
import { genderTitle } from './gender';
import type { CareerEntry, CurrentJob } from './types';
import { life, setFlag } from './util';

/*
 * Kleine Helfer für Laufbahnen mit eigener Logik (Filmregie, Motorsport, Geheimdienst):
 * Stelle antreten, Stufe und Gehalt setzen, Stelle beenden. Die Jobs stehen in jobs.json und melden sich mit
 * registerOwnCareer an, damit career.ts sie nicht befördert und die Jobsuche sie nicht anbietet.
 */

export function inOwnJob(state: GameState, id: string): boolean {
  return (state.extra.life as { job?: CurrentJob | null } | undefined)?.job?.id === id;
}

/** Stelle antreten (alter Job und Nebenjob enden). Verändert state. */
export function enterOwnJob(state: GameState, id: string, title: string, salary: number, level: number, employer?: string) {
  const l = life(state);
  if (l.job && l.job.id !== id) endJob(state, 'gekündigt');
  if (l.sideJob) l.sideJob = null;
  const t = genderTitle(title, playerGender(state));
  const age = state.character.age;
  if (l.job?.id === id) {
    updateOwnJob(state, title, salary, level, employer);
    return;
  }
  l.job = {
    id,
    title: t,
    salary: Math.round(salary),
    maxSalary: Math.round(salary),
    performance: 60,
    sinceAge: age,
    level,
    levelSinceAge: age,
    ...(employer ? { employer } : {}),
    steps: [{ title: t, fromAge: age, salary: Math.round(salary) }],
  };
  setFlag(state, 'hasJob', true);
}

/** Titel, Gehalt, Stufe oder Arbeitgeber ändern. Neue Station nur bei neuem Titel oder Arbeitgeber. */
export function updateOwnJob(state: GameState, title: string, salary: number, level: number, employer?: string) {
  const j = life(state).job;
  if (!j) return;
  const t = genderTitle(title, playerGender(state));
  const age = state.character.age;
  const changed = j.title !== t || (employer !== undefined && j.employer !== employer);
  j.salary = Math.round(salary);
  j.maxSalary = Math.max(j.maxSalary ?? 0, j.salary);
  if (j.level !== level) j.levelSinceAge = age;
  j.level = level;
  if (changed) {
    j.steps ??= [{ title: j.title, fromAge: j.sinceAge, salary: j.salary }];
    j.steps.push({ title: t, fromAge: age, salary: j.salary });
  }
  j.title = t;
  if (employer !== undefined) j.employer = employer;
}

export function leaveOwnJob(state: GameState, id: string, reason: CareerEntry['reason'] = 'gekündigt') {
  if (inOwnJob(state, id)) endJob(state, reason);
}
