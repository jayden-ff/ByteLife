import { clampStat, type GameState, type Rng, type StatKey } from '../core';
import type { CareerEntry, Employer, JobDef, LifeContent, SideJobDef } from './types';
import { recordPenalty } from './justice';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { gradeScore, matchingQualifications, meetsQualification, TARGET_PRESTIGE, world } from './world';
import { contactBonus, ownCareer, runDismissalHooks } from './hooks';
import { tr } from '../i18n';
import { genderTitle } from './gender';
import { playerGender } from './people';

/*
 * Karriere: Bewerbung mit realistischen Voraussetzungen, Karrierestufen, Beförderung, Gehalt, Rente.
 *
 * Rechenweg (Annahmen, per Simulation geprüft, siehe scripts/simulate.ts):
 * - Bewerbungschance = selectivity · (0,55 + 0,9 · Werte) · Note · Hochschulansehen · Erfahrung · Kontakte · Vorstrafe · Alter,
 *   begrenzt auf 2 % bis 95 %. "Werte" ist der gewichtete Schnitt der für den Job wichtigen Stats (0 bis 1).
 * - Leistung bewegt sich jährlich um 30 % auf einen Zielwert zu (25 + 55 · Werte + Glückseinfluss), plus Zufall ±6.
 *   Einsatz (Überstunden, Ereignisse) hebt sie kurzfristig. Unter 20 droht Kündigung.
 * - Gehalt steigt jährlich um 1 % bis 3 % je nach Leistung, höchstens 15 % über das Stufengehalt.
 * - Beförderung, sobald die Jahre auf der Stufe reichen und die Leistung stimmt: Chance 35 % + Leistungsüberschuss,
 *   mal 0,6 je bereits erreichter Stufe (Pyramide: oben gibt es weniger Stellen).
 * - Rentenpunkte: Brutto / Durchschnittslohn (50.000 €), höchstens 2 pro Jahr. Rente = Punkte · 490 € pro Jahr (brutto).
 */

export const WORK_MIN_AGE = 16;
export const RETIREMENT_AGE = 67;
export const EARLY_RETIREMENT_AGE = 63;
export const AVERAGE_WAGE = 50_000;
export const PENSION_PER_POINT = 490;

export const STAT_LABEL: Record<StatKey, string> = {
  happiness: tr`Glück`,
  smarts: tr`Intelligenz`,
  looks: tr`Aussehen`,
  health: tr`Gesundheit`,
  fitness: tr`Fitness`,
};

export function jobDef(content: LifeContent, id: string): JobDef | undefined {
  return content.jobs.find((j) => j.id === id);
}

/** Gewichteter Schnitt der für den Job wichtigen Werte, 0 bis 1. */
export function skillScore(state: GameState, job: Pick<JobDef, 'skills'>): number {
  const skills = job.skills ?? { smarts: 1 };
  let sum = 0;
  let weight = 0;
  for (const [k, w] of Object.entries(skills) as [StatKey, number][]) {
    sum += state.character.stats[k] * w;
    weight += w;
  }
  return weight > 0 ? sum / weight / 100 : 0.5;
}

/** Jahre Berufserfahrung im selben Beruf (voll) und in derselben Branche (halb). */
export function experienceYears(state: GameState, content: LifeContent, job: JobDef): number {
  const l = life(state);
  const entries: Pick<CareerEntry, 'id' | 'fromAge' | 'toAge'>[] = [...l.career];
  if (l.job) entries.push({ id: l.job.id, fromAge: l.job.sinceAge, toAge: state.character.age });
  let years = 0;
  for (const e of entries) {
    const d = e.toAge - e.fromAge;
    if (e.id === job.id) years += d;
    else if (jobDef(content, e.id)?.sector === job.sector) years += d / 2;
  }
  // Eine eigene Firma in derselben Branche zählt zu drei Vierteln (branch.ts).
  const firms = [...(l.businessHistory ?? []), ...(l.business ? [{ sector: l.business.sector, fromAge: l.business.foundedAge, toAge: state.character.age }] : [])];
  for (const f of firms) if (f.sector === job.sector) years += (f.toAge - f.fromAge) * 0.75;
  return years;
}

/** Einstiegsstufe: Wer Erfahrung mitbringt, steigt höher ein (nie auf der obersten Stufe). */
export function startLevel(state: GameState, content: LifeContent, job: JobDef): number {
  const years = experienceYears(state, content, job) * 0.8;
  let level = 0;
  let needed = 0;
  for (let i = 1; i < job.levels.length - 1; i++) {
    needed += job.levels[i].years ?? 3;
    const req = job.levels[i].requires;
    if (years < needed || (req && !meetsQualification(state, req))) break;
    level = i;
  }
  if (level === 0 && fastTrack(state, job)) level = 1;
  return level;
}

/** Bester passender Abschluss für einen Job: Ansehen der Hochschule (0 ohne) und Note 0 bis 100. */
function bestCredentials(state: GameState, job: JobDef): { prestige: number; grade: number; matched: boolean } {
  const r = job.requires;
  if (!r.qualificationsAny && !r.fields) return { prestige: 0, grade: 60, matched: false };
  const quals = matchingQualifications(state, r);
  const grades = quals.map((q) => gradeScore(q.grade)).filter((g): g is number => g !== undefined);
  return { prestige: Math.max(0, ...quals.map((q) => q.prestige ?? 0)), grade: grades.length ? Math.max(...grades) : 60, matched: quals.length > 0 };
}

/** Titel, die Berufserfahrung voraussetzen (Senior, Lead, Leitung, Manager …). */
export const SENIOR_TITLE = /senior|lead|leitung|leiter|head|manager|partner|chef|direktor|vp /i;

/** Entgelt der Einstiegsstufe (Euro, deutsches Niveau), unter dem ein Job für Fachkräfte als Aushilfsjob gilt. */
export const BASIC_JOB_SALARY = 30_000;

/** Höchster Abschluss der Figur: 2 = Studium, 1 = Ausbildung/Meister, 0 = keiner davon. */
export function professionalLevel(state: GameState): number {
  const ids = new Set(world.qualifications(state).map((q) => q.id));
  if (ACADEMIC.some((q) => ids.has(q))) return 2;
  if (ids.has('ausbildung') || ids.has('meister')) return 1;
  return 0;
}

/**
 * Unter der eigenen Qualifikation: Wer studiert oder eine Ausbildung hat, bekommt Jobs ohne Voraussetzungen
 * mit kleinem Einstiegsgehalt (Partyclown, Kasse, Callcenter) nicht mehr angeboten und sieht sie in der
 * Liste erst auf Wunsch. Bewerben geht weiterhin.
 */
export function isUnderqualifiedFor(state: GameState, job: JobDef, profLevel = professionalLevel(state)): boolean {
  if (profLevel === 0 || job.talent) return false;
  const r = job.requires;
  if (r.qualificationsAny?.length || r.fields?.length) return false;
  return job.levels[0].salary < BASIC_JOB_SALARY;
}

/**
 * Fast Track: Mit Abschluss einer Target-Uni (Ansehen ab 4 von 5) und guter Note startet man in akademischen Jobs
 * mit mindestens vier Stufen direkt auf Stufe 2 (Traineeprogramm).
 */
export function fastTrack(state: GameState, job: JobDef): boolean {
  if (job.talent || job.levels.length < 4 || !isAcademic(job)) return false;
  // Kein Sprung direkt auf einen Senior- oder Führungsposten: dafür braucht es Berufserfahrung.
  if (SENIOR_TITLE.test(job.levels[1].title)) return false;
  const req = job.levels[1].requires;
  if (req && !meetsQualification(state, req)) return false;
  const c = bestCredentials(state, job);
  return c.prestige >= TARGET_PRESTIGE && c.grade >= 65;
}

/**
 * Bildungsbonus aufs Gehalt (Faktor) für Jobs mit Abschlussvoraussetzung.
 * Note: 100 Punkte +8 %, 30 Punkte −6 %. Nur in akademischen Berufen: Ansehen der Hochschule je Punkt über/unter 3 (von 5) 6 %,
 * Master/Staatsexamen +3 %, Doktor/MBA +6 %. In Ausbildungsberufen: Meister +5 %. Gesamt 0,88 bis 1,22.
 */
export function educationPremium(state: GameState, job: JobDef): number {
  const c = bestCredentials(state, job);
  if (!c.matched) return 1;
  let bonus = (c.grade - 60) / 500;
  const ids = new Set(world.qualifications(state).map((q) => q.id));
  if (isAcademic(job)) {
    if (c.prestige > 0) bonus += 0.06 * (c.prestige - 3);
    if (['doktor', 'md', 'jd', 'mba'].some((q) => ids.has(q))) bonus += 0.06;
    else if (ids.has('master') || ids.has('staatsexamen')) bonus += 0.03;
  } else if (ids.has('meister')) bonus += 0.05;
  return clamp(1 + bonus, 0.88, 1.22);
}

/** Akademischer Beruf: verlangt einen Hochschulabschluss (und keine Ausbildung reicht). */
const ACADEMIC = ['bachelor', 'master', 'staatsexamen', 'doktor', 'mba', 'jd', 'md'];
function isAcademic(job: JobDef): boolean {
  const q = job.requires.qualificationsAny;
  return !!q && q.some((x) => ACADEMIC.includes(x)) && !q.includes('ausbildung');
}

/**
 * Wechselprämie: Wer im aktuellen Job gut ist (Leistung ab 60), bekommt beim Wechsel mehr als bisher.
 * Gleicher Beruf oder gleiche Branche: 3 bis 8 % mehr, Branchenwechsel die Hälfte. Schlechte Leistung: nichts.
 */
export function switchPremium(state: GameState, content: LifeContent, job: JobDef): number {
  const cur = life(state).job;
  if (!cur || cur.performance < 60) return 0;
  const def = jobDef(content, cur.id);
  const base = 0.03 + 0.05 * clamp((cur.performance - 60) / 40, 0, 1);
  return cur.id === job.id || def?.sector === job.sector ? base : base / 2;
}

/**
 * Höchstgehalt beim Wechsel oder Abwerben auf einer Stufe: knapp unter dem Gehalt der nächsthöheren Stufe (mit Bildungsbonus).
 * Die Stufe selbst steigt nur durch Beförderung, Erfahrung oder Angebote eine Stufe höher (Headhunter, Alumni).
 * So lohnt sich ein Wechsel, aber Gehälter schaukeln sich nicht über die Karrierestufen hinaus hoch.
 */
export function switchCeiling(state: GameState, job: JobDef, level: number, prestige = 3): number {
  const next = job.levels[level + 1] ? level + 1 : level;
  return levelSalary(state, job, next, prestige) * (next > level ? 0.95 : 1.15) * educationPremium(state, job);
}

/** Gehalt und Gehaltsdeckel für eine neue Stelle: Stufe, Arbeitgeber, Bildungsbonus und Wechselprämie. */
export function offerSalary(state: GameState, content: LifeContent, job: JobDef, level: number, prestige = 3, salaryMul = 1): { salary: number; cap: number } {
  const edu = educationPremium(state, job);
  const cap = levelCap(state, job, level, prestige) * edu;
  let salary = Math.min(cap, levelSalary(state, job, level, prestige) * edu * salaryMul);
  const prem = switchPremium(state, content, job);
  const cur = life(state).job;
  if (prem > 0 && cur) salary = Math.max(salary, Math.min(switchCeiling(state, job, level, prestige), cur.salary * (1 + prem)));
  return { salary: Math.round(salary), cap: Math.round(Math.max(cap, salary * 1.08)) };
}

export interface JobOffer {
  job: JobDef;
  /** Gehaltsbonus durch Abschluss, Hochschule und Note (0,12 = +12 %). */
  eduBonus?: number;
  /** Gehalt gegenüber dem aktuellen Job (0,15 = +15 %). Gute Leistung bringt beim Wechsel eine Prämie (switchPremium). */
  switchBonus?: number;
  fastTrack?: boolean;
  eligible: boolean;
  /** Warum der Job (noch) nicht geht. */
  reason?: string;
  /** Titel und Bruttogehalt der Einstiegsstufe (regional umgerechnet). */
  title: string;
  salary: number;
  level: number;
  /** Geschätzte Chance der Bewerbung, 0 bis 1. */
  chance: number;
  /** Job liegt deutlich unter der eigenen Qualifikation (Aushilfsjob für Fachkräfte). */
  belowQualification?: boolean;
}

export function canWork(state: GameState): string | null {
  const l = life(state);
  const age = state.character.age;
  if (!state.character.alive) return tr`Die Figur lebt nicht mehr.`;
  if (age < WORK_MIN_AGE) return tr`Arbeiten geht erst ab ${WORK_MIN_AGE}.`;
  if (l.retired) return tr`Du bist in Rente.`;
  if (hasFlag(state, 'inHaft')) return tr`Aus dem Gefängnis heraus geht das nicht.`;
  if (l.stage) return tr`Erst die laufende Ausbildung beenden oder abbrechen.`;
  if (l.decision) return tr`Entscheide zuerst, wie es nach der Schule weitergeht.`;
  return null;
}

/** Prüft die Voraussetzungen. null heißt: erfüllt. */
export function jobBlocker(state: GameState, content: LifeContent, job: JobDef): string | null {
  const ch = state.character;
  const r = job.requires;
  // Profisport und Militär laufen über ihre eigenen Reiter.
  const own = ownCareer(job.id);
  if (own) return own.reason();
  if (r.minAge !== undefined && ch.age < r.minAge) return tr`Ab ${r.minAge} Jahren.`;
  if (r.maxAge !== undefined && ch.age > r.maxAge) return tr`Einstieg nur bis ${r.maxAge} Jahre.`;
  if (job.countries && !job.countries.includes(world.countryId(state))) return tr`Gibt es in deinem Land nicht.`;
  if (r.cleanRecord && hasFlag(state, 'vorbestraft')) return tr`Nur mit sauberem Führungszeugnis.`;
  if (!meetsQualification(state, r)) return tr`Braucht ${qualificationLabel(content, job)}.`;
  for (const [key, range] of Object.entries(r.stats ?? {}) as [StatKey, { min?: number; max?: number }][]) {
    if (range.min !== undefined && ch.stats[key] < range.min) return tr`${STAT_LABEL[key]} zu niedrig.`;
  }
  if (r.flagsAll && !r.flagsAll.every((f) => ch.flags.includes(f))) return r.flagsAll.includes('fuehrerschein') ? tr`Braucht einen Führerschein.` : tr`Voraussetzung fehlt.`;
  if (r.flagsAny && !r.flagsAny.some((f) => ch.flags.includes(f))) return tr`Dafür fehlt dir die Erfahrung (Hobby).`;
  return null;
}

const QUAL_LABEL: Record<string, string> = {
  pflichtschule: tr`Schulabschluss`, mittlere_reife: tr`mittlere Reife`, fachhochschulreife: tr`Fachhochschulreife`, hochschulreife: tr`Abitur`,
  ausbildung: tr`Ausbildung`, meister: tr`Meister`, associate: tr`Associate`, bachelor: tr`Bachelor`, master: tr`Master`, staatsexamen: tr`Staatsexamen`,
  mba: 'MBA', jd: 'J.D.', md: 'M.D.', doktor: tr`Doktor`,
};

export function qualificationLabel(content: LifeContent, job: JobDef): string {
  const r = job.requires;
  const quals = r.qualificationsAny ? [...new Set(r.qualificationsAny.map((q) => QUAL_LABEL[q] ?? q))].slice(0, 3).join(' oder ') : tr`einen Abschluss`;
  if (!r.fields) return quals;
  const names = r.fields.slice(0, 3).map((f) => content.fields.study[f] ?? content.fields.apprenticeship[f] ?? f);
  return `${quals} in ${names.join(', ')}${r.fields.length > 3 ? ' o. ä.' : ''}`;
}

/** Geschätzte Chance einer Bewerbung (ohne Arbeitgeber-Ansehen). */
export function applicationChance(state: GameState, content: LifeContent, job: JobDef): number {
  const ch = state.character;
  let p = job.selectivity * (0.55 + 0.9 * skillScore(state, job));
  const quals = matchingQualifications(state, job.requires);
  if (job.requires.qualificationsAny || job.requires.fields) {
    const grades = quals.map((q) => gradeScore(q.grade)).filter((g): g is number => g !== undefined);
    const best = grades.length ? Math.max(...grades) : 60;
    if (job.minGrade !== undefined && best < job.minGrade) p *= 0.25;
    p *= 0.8 + (0.4 * best) / 100;
    const prestige = Math.max(0, ...quals.map((q) => q.prestige ?? 0));
    if (prestige > 0) p *= 1 + 0.12 * (prestige - 3);
  }
  p *= 1 + Math.min(0.3, 0.05 * experienceYears(state, content, job));
  p *= contactBonus(state, job.sector);
  p *= recordPenalty(state);
  if (ch.age > 58) p *= 0.5;
  else if (ch.age > 50) p *= 0.75;
  return clamp(p, 0.02, 0.95);
}

export function levelSalary(state: GameState, job: JobDef, level: number, prestige = 3): number {
  const base = job.levels[level].salary * (0.85 + 0.06 * prestige);
  // Mindestlohn gilt für normale Vollzeitstellen, nicht für Talentberufe oder Ausbildungsstufen mit kleinem Entgelt.
  return job.talent || job.levels[level].salary < 15_000 ? world.localWage(state, base) : world.localSalary(state, base);
}

/** Gehaltsdeckel auf einer Stufe: höchstens 15 % über dem Stufengehalt und unter dem der nächsten Stufe. */
export function levelCap(state: GameState, job: JobDef, level: number, prestige = 3): number {
  const own = levelSalary(state, job, level, prestige) * 1.15;
  const next = job.levels[level + 1];
  return Math.round(next ? Math.min(own, levelSalary(state, job, level + 1, prestige) * 0.95) : own);
}

export function jobOffers(state: GameState, content: LifeContent): JobOffer[] {
  const l = life(state);
  const blocked = canWork(state);
  const prof = professionalLevel(state);
  return content.jobs.map((job) => {
    const level = startLevel(state, content, job);
    const { salary } = offerSalary(state, content, job, level);
    const cur = l.job?.salary ?? 0;
    const base = {
      job,
      title: genderTitle(job.levels[level].title, playerGender(state)),
      salary,
      level,
      chance: 0,
      eduBonus: educationPremium(state, job) - 1,
      switchBonus: cur > 0 ? salary / cur - 1 : undefined,
      fastTrack: level === 1 && fastTrack(state, job),
      belowQualification: isUnderqualifiedFor(state, job, prof),
    };
    if (blocked) return { ...base, eligible: false, reason: blocked };
    if (l.job?.id === job.id) return { ...base, eligible: false, reason: tr`Das ist dein aktueller Job.` };
    const reason = jobBlocker(state, content, job);
    if (reason) return { ...base, eligible: false, reason };
    if (l.actionsThisYear.includes(`bewerbung:${job.id}`)) return { ...base, eligible: false, reason: tr`Dieses Jahr schon beworben.` };
    return { ...base, eligible: true, chance: applicationChance(state, content, job) };
  });
}

export interface ActionResult {
  state: GameState;
  success: boolean;
  text: string;
}

export function endJob(state: GameState, reason: CareerEntry['reason']) {
  const l = life(state);
  if (!l.job) return;
  l.career.push({
    id: l.job.id,
    title: l.job.title,
    fromAge: l.job.sinceAge,
    toAge: state.character.age,
    lastSalary: l.job.salary,
    employer: l.job.employer,
    level: l.job.level,
    steps: l.job.steps ?? [{ title: l.job.title, fromAge: l.job.sinceAge, salary: l.job.salary }],
    reason,
  });
  l.job = null;
  setFlag(state, 'hasJob', false);
}

export function pickEmployer(content: LifeContent, job: JobDef, rng: Rng): Employer | undefined {
  const sector = content.employers.filter((e) => e.sector === job.sector);
  const specific = sector.filter((e) => e.jobs?.includes(job.id));
  const list = specific.length ? specific : sector.filter((e) => !e.jobs);
  if (!list.length) return undefined;
  return list[rng.weightedIndex(list.map((e) => 6 - e.prestige))];
}

/**
 * Einstellen: Job antreten (alter Job und Nebenjob enden). Verändert state direkt, gibt den Logtext zurück.
 * salaryMul verändert das Einstiegsgehalt (Verhandlung im Gespräch, Angebot über Kontakte).
 */
export function hire(state: GameState, content: LifeContent, job: JobDef, level: number, employer?: Employer, salaryMul = 1, fixedSalary?: number): string {
  const l = life(state);
  // Gehalt vor dem Kündigen berechnen: Die Wechselprämie hängt am alten Job.
  const before = l.job?.salary ?? 0;
  const pay = offerSalary(state, content, job, level, employer?.prestige ?? 3, salaryMul);
  const salary = fixedSalary !== undefined ? Math.round(fixedSalary) : pay.salary;
  const cap = Math.max(pay.cap, Math.round(salary * 1.08));
  if (l.job) endJob(state, 'gekündigt');
  if (l.sideJob) l.sideJob = null;
  l.offers = (l.offers ?? []).filter((o) => o.jobId !== job.id);
  l.job = {
    id: job.id,
    title: genderTitle(job.levels[level].title, playerGender(state)),
    salary,
    maxSalary: cap,
    performance: 50,
    sinceAge: state.character.age,
    level,
    levelSinceAge: state.character.age,
    employerId: employer?.id,
    employer: employer?.name,
    steps: [{ title: genderTitle(job.levels[level].title, playerGender(state)), fromAge: state.character.age, salary }],
  };
  setFlag(state, 'hasJob', true);
  addStat(state, 'happiness', 5);
  const where = employer ? tr` bei ${employer.emoji} ${employer.name}` : '';
  const jump = before > 0 && salary > before ? tr` Das sind ${Math.round((salary / before - 1) * 100)} % mehr als vorher.` : '';
  const text = tr`Zusage! Du arbeitest jetzt als ${l.job.title}${where} (${formatMoney(l.job.salary, state)} im Jahr).${jump}`;
  log(state, text);
  return text;
}

/** Chance, dass ein Arbeitgeber die Bewerbung annimmt (Bewerbungschance mal Arbeitgeberfaktor). */
export function employerChance(chance: number, employer?: Employer): number {
  return clamp(chance * (employer ? 1.2 - 0.08 * employer.prestige : 1), 0.02, 0.95);
}

/** Chance, nach den Unterlagen zum Gespräch eingeladen zu werden. Im Gespräch entscheidet sich der Rest. */
export function screeningChance(chance: number): number {
  return Math.min(0.95, chance * 1.6 + 0.1);
}

/** Sofort-Bewerbung ohne Gespräch (Simulation, Tests). Gesamtchance wie Einladung mal mittelmäßiges Gespräch. */
export function applyForJob(state: GameState, content: LifeContent, jobId: string): ActionResult {
  const offer = jobOffers(state, content).find((o) => o.job.id === jobId);
  if (!offer) throw new Error(`Unbekannter Job "${jobId}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? tr`Nicht möglich.` };

  const next = clone(state);
  const l = life(next);
  const job = offer.job;
  l.actionsThisYear.push(`bewerbung:${jobId}`);
  const { employer, success } = withRng(next, (rng) => {
    const employer = pickEmployer(content, job, rng);
    return { employer, success: rng.chance(employerChance(offer.chance, employer)) };
  });
  if (!success) {
    const text = tr`Absage als ${offer.title}${employer ? tr` bei ${employer.emoji} ${employer.name}` : ''}.`;
    log(next, text);
    return { state: next, success, text };
  }
  const text = hire(next, content, job, offer.level, employer);
  return { state: next, success, text };
}

// ---------------------------------------------------------------------------
// Jobangebote (von Freunden, Headhuntern, Ereignissen). Gelten bis zum Ende des nächsten Lebensjahrs.

export interface JobOfferData {
  id: string;
  jobId: string;
  level: number;
  employerId?: string;
  employer?: string;
  title: string;
  salary: number;
  /** Wer das Angebot vermittelt hat. */
  from?: string;
  untilAge: number;
}

export interface MakeOfferOptions {
  /** Branche, aus der das Angebot kommt. */
  sector?: string;
  jobIds?: string[];
  /** Stufen über der Einstiegsstufe. */
  levelUp?: number;
  salaryMul?: number;
  from?: string;
  /** Abwerben: Das Angebot liegt über dem aktuellen Gehalt, je nach Leistung 4 bis 12 %. */
  beat?: boolean;
}

/** Mindestgehalt eines Abwerbe-Angebots: 4 % (Leistung 55) bis 12 % (Leistung 100) über dem aktuellen Gehalt. */
export function poachTarget(state: GameState): number {
  const j = life(state).job;
  if (!j) return 0;
  return Math.round(j.salary * (1.04 + 0.08 * clamp((j.performance - 55) / 45, 0, 1)));
}

/** Erstellt ein passendes Angebot (oder null, wenn gerade nichts passt) und legt es in life.offers ab. */
export function makeJobOffer(state: GameState, content: LifeContent, rng: Rng, opts: MakeOfferOptions = {}): JobOfferData | null {
  const l = life(state);
  if (canWork(state) || l.retired) return null;
  // Gleicher Beruf auf gleicher Stufe nur beim Abwerben (dann bei einem anderen Arbeitgeber für mehr Geld).
  const fits = (j: JobDef) => !jobBlocker(state, content, j) && (!!opts.beat || !(l.job?.id === j.id && startLevel(state, content, j) + (opts.levelUp ?? 0) <= (l.job.level ?? 0)));
  // Abwerben lohnt sich nur bei guter Leistung.
  if (opts.beat && l.job && l.job.performance < 55) return null;
  const target = opts.beat ? poachTarget(state) : 0;
  // Beim Abwerben nur Berufe, die das Zielgehalt überhaupt zahlen können.
  const offerLevel = (j: JobDef) => {
    const own = l.job?.id === j.id ? (l.job.level ?? 0) : 0;
    return Math.max(0, Math.min(j.levels.length - 2, Math.max(own, startLevel(state, content, j) + (opts.levelUp ?? 0))));
  };
  const canPay = (j: JobDef) => !target || switchCeiling(state, j, offerLevel(j)) >= target;
  let pool = content.jobs.filter((j) => (!opts.jobIds || opts.jobIds.includes(j.id)) && (!opts.sector || j.sector === opts.sector) && fits(j) && canPay(j));
  if (!pool.length && opts.sector && !target) pool = content.jobs.filter((j) => !j.talent && fits(j) && j.selectivity >= 0.5);
  // Fachkräften keine Aushilfsjobs anbieten, solange es etwas Passenderes gibt.
  if (!opts.jobIds) {
    const prof = professionalLevel(state);
    const fitting = pool.filter((j) => !isUnderqualifiedFor(state, j, prof));
    if (fitting.length) pool = fitting;
    else if (prof > 0 && !opts.sector) return null;
  }
  if (!pool.length) return null;
  const job = pool[rng.weightedIndex(pool.map((j) => 1 + j.levels[0].salary / 40_000))];
  const level = offerLevel(job);
  let employer = pickEmployer(content, job, rng);
  // Abwerben kommt von einem anderen Arbeitgeber.
  for (let i = 0; i < 3 && employer && employer.id === l.job?.employerId; i++) employer = pickEmployer(content, job, rng);
  const offer: JobOfferData = {
    id: `o${state.character.age}_${job.id}_${rng.int(100, 999)}`,
    jobId: job.id,
    level,
    employerId: employer?.id,
    employer: employer?.name,
    title: genderTitle(job.levels[level].title, playerGender(state)),
    salary: Math.max(Math.min(target, Math.round(switchCeiling(state, job, level, employer?.prestige))), offerSalary(state, content, job, level, employer?.prestige, opts.salaryMul ?? 1).salary),
    ...(opts.from ? { from: opts.from } : {}),
    untilAge: state.character.age + 1,
  };
  l.offers = [...(l.offers ?? []).filter((o) => o.jobId !== job.id), offer].slice(-4);
  return offer;
}

export function acceptOffer(state: GameState, content: LifeContent, offerId: string): ActionResult {
  const o = life(state).offers?.find((x) => x.id === offerId);
  if (!o) throw new Error('Das Angebot gibt es nicht mehr.');
  const blocked = canWork(state);
  if (blocked) return { state, success: false, text: blocked };
  const job = jobDef(content, o.jobId);
  if (!job) throw new Error('Unbekannter Job.');
  const next = clone(state);
  const l = life(next);
  l.offers = (l.offers ?? []).filter((x) => x.id !== offerId);
  const employer = content.employers.find((e) => e.id === o.employerId);
  const text = hire(next, content, job, o.level, employer, 1, o.salary);
  return { state: next, success: true, text };
}

export function declineOffer(state: GameState, offerId: string): GameState {
  const next = clone(state);
  const l = life(next);
  const o = l.offers?.find((x) => x.id === offerId);
  l.offers = (l.offers ?? []).filter((x) => x.id !== offerId);
  if (o) log(next, tr`Du lehnst das Angebot als ${o.title} ab.`);
  return next;
}

export function quitJob(state: GameState): GameState {
  if (!life(state).job) throw new Error('Du hast keinen Job.');
  const next = clone(state);
  const title = life(next).job!.title;
  endJob(next, 'gekündigt');
  log(next, tr`Du hast als ${title} gekündigt.`);
  return next;
}

/** Befördert auf die nächste Stufe (aus Ereignis oder Jahreslauf). Gibt false zurück, wenn es keine gibt. */
export function promote(state: GameState, content: LifeContent): boolean {
  const l = life(state);
  const own = ownCareer(l.job?.id);
  if (own) return own.promote?.(state, content) ?? false;
  const job = l.job && jobDef(content, l.job.id);
  if (!l.job || !job) return false;
  const level = (l.job.level ?? 0) + 1;
  if (level >= job.levels.length) return false;
  const prestige = content.employers.find((e) => e.id === l.job!.employerId)?.prestige ?? 3;
  l.job.level = level;
  l.job.levelSinceAge = state.character.age;
  l.job.title = genderTitle(job.levels[level].title, playerGender(state));
  const edu = educationPremium(state, job);
  l.job.salary = Math.max(l.job.salary, Math.round(levelSalary(state, job, level, prestige) * edu));
  l.job.maxSalary = Math.max(Math.round(levelCap(state, job, level, prestige) * edu), l.job.salary);
  l.job.performance = clampStat(l.job.performance - 10);
  (l.job.steps ??= [{ title: genderTitle(job.levels[level - 1].title, playerGender(state)), fromAge: l.job.sinceAge, salary: l.job.salary }]).push({ title: l.job.title, fromAge: state.character.age, salary: l.job.salary });
  if (level === job.levels.length - 1) setFlag(state, 'karrierespitze', true);
  addStat(state, 'happiness', 8);
  log(state, tr`Beförderung! Du bist jetzt ${l.job.title} (${formatMoney(l.job.salary, state)} im Jahr).`);
  return true;
}

export function promotionReady(state: GameState, content: LifeContent): { ok: boolean; reason?: string } {
  const l = life(state);
  const job = l.job && jobDef(content, l.job.id);
  if (!l.job || !job) return { ok: false, reason: tr`Kein Job.` };
  const next = job.levels[(l.job.level ?? 0) + 1];
  if (!next) return { ok: false, reason: tr`Du bist schon ganz oben.` };
  const years = state.character.age - (l.job.levelSinceAge ?? l.job.sinceAge);
  if (years < (next.years ?? 3)) return { ok: false, reason: tr`Noch ${(next.years ?? 3) - years} Jahr(e) Erfahrung nötig.` };
  if (next.requires && !meetsQualification(state, next.requires)) return { ok: false, reason: tr`Dafür fehlt ein Abschluss.` };
  if (l.job.performance < (next.minPerformance ?? 55)) return { ok: false, reason: tr`Deine Leistung reicht noch nicht.` };
  return { ok: true };
}

/** Jährliche Arbeit: Gehalt, Leistung, Beförderung, Kündigung, Rentenpunkte. Gibt das Bruttoeinkommen zurück. */
export function workYear(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const l = life(state);
  const ch = state.character;
  let gross = 0;
  if (l.offers?.length) l.offers = l.offers.filter((o) => o.untilAge >= age);

  if (l.sideJob) {
    const def = content.sideJobs.find((s) => s.id === l.sideJob!.id);
    if (def?.requiresFlag && !ch.flags.includes(def.requiresFlag)) {
      log(state, tr`Dein Nebenjob (${l.sideJob.title}) endet.`, age);
      l.sideJob = null;
    } else {
      gross += l.sideJob.salary;
      addStat(state, 'happiness', -1);
    }
  }

  if (!l.job) return gross;
  const job = jobDef(content, l.job.id);
  const stress = job?.stress ?? 5;
  gross += l.job.salary;
  l.pensionPoints = (l.pensionPoints ?? 0) + Math.min(2, l.job.salary / world.localWage(state, AVERAGE_WAGE));
  // Eigene Laufbahnen (Profisport, Militär) rechnen Form, Aufstieg und Vertragsende selbst.
  const own = ownCareer(l.job.id);
  if (own) return gross + own.year(state, content, rng, age);

  const skill = job ? skillScore(state, job) : 0.5;
  // Leistung strebt zu einem Zielwert, der von den passenden Werten und der Laune abhängt.
  const target = 25 + 55 * skill + (ch.stats.happiness - 50) / 5;
  l.job.performance = clampStat(l.job.performance + (target - l.job.performance) * 0.3 + rng.int(-6, 6));
  const raise = 1.01 + 0.02 * Math.max(0, (l.job.performance - 50) / 50);
  l.job.salary = Math.min(l.job.maxSalary ?? Infinity, Math.round(l.job.salary * raise));

  addStat(state, 'happiness', -Math.round(stress / 4));
  if (stress >= 7) addStat(state, 'health', -1);
  if (stress >= 9 && rng.chance(0.3)) addStat(state, 'health', -2);

  if (job?.maxAgeInJob && age >= job.maxAgeInJob) {
    const title = l.job.title;
    endJob(state, 'karriereende');
    log(state, tr`Mit ${age} ist Schluss als ${title}. Deine aktive Karriere endet.`, age);
    return gross;
  }

  if (l.job.performance < 20 && rng.chance(0.45)) {
    const title = l.job.title;
    runDismissalHooks(state, l.job, age);
    endJob(state, 'entlassen');
    addStat(state, 'happiness', -10);
    log(state, tr`Du wurdest als ${title} entlassen.`, age);
    return gross;
  }

  const ready = promotionReady(state, content);
  if (ready.ok && job) {
    const next = job.levels[(l.job.level ?? 0) + 1];
    const over = l.job.performance - (next.minPerformance ?? 55);
    // Pyramide: Je höher die Stufe, desto weniger Stellen gibt es. Pro Stufe sinkt die Chance um 40 %.
    const pyramid = Math.pow(0.6, l.job.level ?? 0);
    const chance = (job.talent ? 0.1 + 0.3 * skill + over / 200 : 0.35 + over / 100) * pyramid;
    if (rng.chance(clamp(chance, 0.05, 0.9))) promote(state, content);
  }
  return gross;
}

// ---------------------------------------------------------------------------
// Aktionen im Job (je einmal pro Jahr)

export function workHard(state: GameState): ActionResult {
  const l = life(state);
  if (!l.job) throw new Error('Du hast keinen Job.');
  if (l.actionsThisYear.includes('job:hart')) return { state, success: false, text: tr`Dieses Jahr schon gemacht.` };
  const next = clone(state);
  const nl = life(next);
  nl.actionsThisYear.push('job:hart');
  withRng(next, (rng) => {
    nl.job!.performance = clampStat(nl.job!.performance + rng.int(5, 12));
    addStat(next, 'happiness', -rng.int(1, 4));
    if (rng.chance(0.2)) addStat(next, 'health', -2);
  });
  const text = tr`Du hast Überstunden gemacht und richtig reingehauen.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function askForRaise(state: GameState): ActionResult {
  const l = life(state);
  if (!l.job) throw new Error('Du hast keinen Job.');
  if (l.actionsThisYear.includes('job:gehalt')) return { state, success: false, text: tr`Dieses Jahr schon gefragt.` };
  const next = clone(state);
  const nl = life(next);
  nl.actionsThisYear.push('job:gehalt');
  const job = nl.job!;
  const text = withRng(next, (rng) => {
    const p = clamp(0.1 + (job.performance - 50) / 60, 0.03, 0.8);
    if (job.salary >= (job.maxSalary ?? Infinity)) return tr`Mehr ist auf deiner Stufe nicht drin. Dafür brauchst du eine Beförderung.`;
    if (rng.chance(p)) {
      const pct = rng.int(3, 8);
      job.salary = Math.min(job.maxSalary ?? Infinity, Math.round(job.salary * (1 + pct / 100)));
      return tr`Gehaltserhöhung um ${pct} %. Neues Gehalt: ${formatMoney(job.salary, next)}.`;
    }
    job.performance = clampStat(job.performance - 3);
    if (job.performance < 35 && rng.chance(0.15)) {
      runDismissalHooks(next, job, next.character.age);
      endJob(next, 'entlassen');
      return tr`Die Frage kam schlecht an. Kurz darauf wurdest du entlassen.`;
    }
    return tr`Abgelehnt. Erst mal mehr Leistung zeigen.`;
  });
  log(next, text);
  return { state: next, success: text.startsWith('Gehaltserhöhung'), text };
}

export function askForPromotion(state: GameState, content: LifeContent): ActionResult {
  const l = life(state);
  if (!l.job) throw new Error('Du hast keinen Job.');
  // Eigene Laufbahnen (Militär, Profisport) befördern nach eigenen Regeln.
  const own = ownCareer(l.job.id);
  if (own) return { state, success: false, text: own.reason() };
  if (l.actionsThisYear.includes('job:befoerderung')) return { state, success: false, text: tr`Dieses Jahr schon gefragt.` };
  const ready = promotionReady(state, content);
  const next = clone(state);
  life(next).actionsThisYear.push('job:befoerderung');
  if (!ready.ok) {
    const text = tr`Noch keine Beförderung: ${ready.reason}`;
    return { state: next, success: false, text };
  }
  const ok = withRng(next, (rng) => rng.chance(clamp((0.3 + (life(next).job!.performance - 60) / 80) * Math.pow(0.6, life(next).job!.level ?? 0), 0.05, 0.85)));
  if (ok) {
    promote(next, content);
    return { state: next, success: true, text: tr`Geschafft! Du bist jetzt ${life(next).job!.title}.` };
  }
  const text = tr`Die Führung will noch ein Jahr abwarten.`;
  log(next, text);
  return { state: next, success: false, text };
}

// ---------------------------------------------------------------------------
// Nebenjobs (neben Schule oder Studium, ab 13)

export function sideJobOffers(state: GameState, content: LifeContent): { job: SideJobDef; eligible: boolean; reason?: string }[] {
  const ch = state.character;
  const l = life(state);
  return content.sideJobs.map((job) => {
    if (l.job) return { job, eligible: false, reason: tr`Du hast schon einen richtigen Job.` };
    if (l.sideJob?.id === job.id) return { job, eligible: false, reason: tr`Machst du schon.` };
    if (ch.age < job.minAge) return { job, eligible: false, reason: tr`Ab ${job.minAge} Jahren.` };
    if (job.requiresFlag && !ch.flags.includes(job.requiresFlag)) return { job, eligible: false, reason: tr`Nur während des Studiums.` };
    for (const [key, range] of Object.entries(job.stats ?? {}) as [StatKey, { min?: number }][]) {
      if (range.min !== undefined && ch.stats[key] < range.min) return { job, eligible: false, reason: tr`${STAT_LABEL[key]} zu niedrig.` };
    }
    if (hasFlag(state, 'inHaft')) return { job, eligible: false, reason: tr`Nicht aus der Haft heraus.` };
    return { job, eligible: true };
  });
}

export function takeSideJob(state: GameState, content: LifeContent, id: string): ActionResult {
  const offer = sideJobOffers(state, content).find((o) => o.job.id === id);
  if (!offer) throw new Error(`Unbekannter Nebenjob "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).sideJob = { id, title: genderTitle(offer.job.title, playerGender(next)), salary: world.localWage(next, offer.job.salary), sinceAge: next.character.age };
  const text = tr`Neuer Nebenjob: ${life(next).sideJob!.title}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function quitSideJob(state: GameState): GameState {
  const next = clone(state);
  const l = life(next);
  if (!l.sideJob) throw new Error('Du hast keinen Nebenjob.');
  log(next, tr`Du hörst mit dem Nebenjob auf (${l.sideJob.title}).`);
  l.sideJob = null;
  return next;
}

// ---------------------------------------------------------------------------
// Rente

export function canRetire(state: GameState): boolean {
  const l = life(state);
  return state.character.alive && !l.retired && state.character.age >= EARLY_RETIREMENT_AGE;
}

export function startRetirement(state: GameState) {
  const l = life(state);
  if (l.job) endJob(state, 'rente');
  const early = Math.max(0, RETIREMENT_AGE - state.character.age);
  // Abschlag bei Frührente: 3,6 % pro Jahr (wie in Deutschland).
  const points = l.pensionPoints ?? 0;
  l.retired = true;
  l.pension = Math.round(points * world.localWage(state, PENSION_PER_POINT) * (1 - 0.036 * early));
  setFlag(state, 'retired', true);
  log(state, l.pension > 0 ? tr`Du gehst in Rente. Brutto gibt es ${formatMoney(l.pension, state)} im Jahr.` : tr`Du gehst in Rente.`);
}

export function retire(state: GameState): GameState {
  if (!canRetire(state)) throw new Error(`Rente ist erst ab ${EARLY_RETIREMENT_AGE} möglich.`);
  const next = clone(state);
  startRetirement(next);
  return next;
}
