import type { GameState, Rng } from '../core';
import { businessHistory, currentBusiness } from './business';
import { canWork, jobDef, jobOffers, makeJobOffer, type JobOffer } from './career';
import type { LifeContent } from './types';
import { clamp, life, log } from './util';
import { tr } from '../i18n';

/*
 * Branchenerfahrung: Wer in einer Branche gearbeitet oder dort eine Firma geführt hat, bekommt Jobs aus dieser
 * Branche vorgeschlagen (Reiter "Deine Branche") und gelegentlich Angebote von Headhuntern.
 * - Jahre zählen aus Jobs (voll) und eigenen Firmen (voll). Bei der Bewerbung zählt eine eigene Firma in derselben Branche
 *   wie Berufserfahrung zu drei Vierteln (career.ts → experienceYears), das hebt Chance und Einstiegsstufe.
 * - Headhunter: ab einem Jahr Branchenerfahrung, Chance pro Jahr mit Job je nach Leistung 2 bis 10 % (unter 55 nie, Angebot
 *   über dem aktuellen Gehalt), 30 % ohne Job, 60 % direkt nach dem
 *   Verkauf oder Ende der eigenen Firma. Wer eine Firma mit mindestens 10 (50) Leuten geführt hat, steigt 1 (2) Stufen höher ein.
 */

export interface BranchExperience {
  sector: string;
  years: number;
  /** Eigene Firma in dieser Branche (läuft oder lief). */
  founder: boolean;
  /** Größtes geführtes Team in dieser Branche. */
  peakStaff: number;
}

export function branchExperience(state: GameState, content: LifeContent): BranchExperience[] {
  const l = life(state);
  const age = state.character.age;
  const map = new Map<string, BranchExperience>();
  const add = (sector: string | undefined, years: number, founder = false, staff = 0) => {
    if (!sector || years <= 0) return;
    const e = map.get(sector) ?? { sector, years: 0, founder: false, peakStaff: 0 };
    e.years += years;
    e.founder ||= founder;
    e.peakStaff = Math.max(e.peakStaff, staff);
    map.set(sector, e);
  };
  for (const c of l.career) add(jobDef(content, c.id)?.sector, c.toAge - c.fromAge);
  if (l.job) add(jobDef(content, l.job.id)?.sector, age - l.job.sinceAge);
  for (const r of businessHistory(state)) add(r.sector, r.toAge - r.fromAge, true, r.peakStaff);
  const b = currentBusiness(state);
  if (b) add(b.sector, age - b.foundedAge, true, Math.max(b.peakStaff ?? 0, b.staff + b.team.length));
  return [...map.values()].filter((e) => e.years >= 1).sort((a, b) => b.years - a.years);
}

/** Jobs aus den Branchen, in denen du Erfahrung hast, beste Chancen zuerst. */
export function branchJobs(state: GameState, content: LifeContent): (JobOffer & { branchYears: number })[] {
  const exp = branchExperience(state, content);
  if (!exp.length) return [];
  const years = new Map(exp.map((e) => [e.sector, e.years]));
  return jobOffers(state, content)
    .filter((o) => years.has(o.job.sector))
    .map((o) => ({ ...o, branchYears: years.get(o.job.sector)! }))
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.branchYears - a.branchYears || b.chance - a.chance);
}

export function headhunterChance(state: GameState, content: LifeContent): number {
  const l = life(state);
  const age = state.character.age;
  if (age < 21 || age > 62 || l.retired || canWork(state)) return 0;
  if (!branchExperience(state, content).length) return 0;
  const b = currentBusiness(state);
  if (b && !b.ousted) return 0.04;
  const last = businessHistory(state).at(-1);
  if (last && age - last.toAge <= 1) return 0.6;
  if (!l.job) return 0.3;
  // Mit Job melden sich Headhunter nur bei guter Leistung: 2 % (Leistung 55) bis 10 % (Leistung 100).
  return l.job.performance < 55 ? 0 : 0.02 + 0.08 * clamp((l.job.performance - 55) / 45, 0, 1);
}

/** Im Jahreslauf: vielleicht meldet sich ein Headhunter aus deiner Branche. */
export function yearHeadhunter(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const p = headhunterChance(state, content);
  if (p <= 0 || !rng.chance(p)) return;
  const exp = branchExperience(state, content);
  const pick = exp[rng.weightedIndex(exp.map((e) => e.years + (e.founder ? 3 : 0)))];
  const levelUp = pick.peakStaff >= 50 ? 2 : pick.peakStaff >= 10 ? 1 : 0;
  const who = rng.pick([tr`Eine Headhunterin`, tr`Ein Headhunter`, tr`Eine Personalberatung`]);
  const offer = makeJobOffer(state, content, rng, { sector: pick.sector, levelUp, salaryMul: 1.05, from: who, beat: !!life(state).job });
  if (!offer) return;
  log(state, tr`📞 ${who} meldet sich: ${offer.title}${offer.employer ? tr` bei ${offer.employer}` : ''}. „Mit Ihrer Erfahrung in der Branche sind Sie genau richtig.“${life(state).job ? tr` Das wären ${Math.round((offer.salary / life(state).job!.salary - 1) * 100)} % mehr als jetzt.` : ''}`, age);
}
