import {
  ageUp,
  clampStat,
  createCatalog,
  Rng,
  type EventCatalog,
  type GameState,
  type StatKey,
  type TurnResult,
} from '../core';
import type { CareerEntry, EducationLevel, JobDef, LifeContent, LifeData } from './types';
import { formatLocalMoney, localPrice, localSalary, yearlySavings } from '../world';
import { createCharacter, migrateWorld, type CharacterOptions } from './character';
import {
  canLeaveEducation,
  currentStage,
  educationOptions,
  educationYear,
  leaveEducation,
  skipEducation,
  startEducation,
} from './education';

/*
 * Lebensmodul: Schule, Ausbildung, Studium, Jobs, Rente und Schnellaktionen.
 * Es liegt über dem Spielkern und speichert alles in state.extra.life.
 * Alle Funktionen geben einen neuen Zustand zurück.
 *
 * Annahmen (bewusst einfach, bitte prüfen):
 * - Vom Gehalt bleibt, was nach Steuern, Abgaben und Lebenshaltung im Land und in der Stadt übrig ist (src/world/economy.ts).
 * - Jobgehälter in jobs.json sind Euro auf deutschem Niveau und werden beim Einstieg auf Land und Stadt umgerechnet.
 * - Kinder und junge Erwachsene erholen sich leicht (Gesundheit +0 bis 2 pro Jahr bis 25).
 * - Erwachsene ohne Job, Ausbildung, Studium oder Rente verlieren 1.500 pro Jahr und etwas Glück.
 * - Rente: mit 67 automatisch, freiwillig ab 60. Rente pro Jahr = 40 % des letzten Ersparten-Anteils.
 * - Gehalt steigt jährlich um 1,5 %, höchstens auf das Doppelte des Einstiegsgehalts. Bei Leistung unter 15 droht die Entlassung.
 */

export const SAVINGS_RATE = 0.15;
/** Gehalt wächst höchstens auf das Doppelte des Einstiegsgehalts. */
export const MAX_SALARY_FACTOR = 2;
export const YEARLY_RAISE = 1.015;
export const LIVING_COST_WITHOUT_INCOME = 1500;
export const RETIREMENT_AGE = 67;
export const EARLY_RETIREMENT_AGE = 60;
export const ADULT_AGE = 18;
export const WORK_MIN_AGE = 16;

export const LIFE_EFFECT_KEYS = ['grades', 'jobPerformance', 'salaryPercent'] as const;

const clone = (s: GameState): GameState => structuredClone(s);

export function life(state: GameState): LifeData {
  const data = state.extra.life as LifeData | undefined;
  if (!data) throw new Error('Kein Lebensmodul im Spielstand. Wurde startLife() benutzt?');
  return data;
}

function setFlag(state: GameState, flag: string, on: boolean) {
  const flags = state.character.flags;
  const has = flags.includes(flag);
  if (on && !has) flags.push(flag);
  if (!on && has) state.character.flags = flags.filter((f) => f !== flag);
}

function log(state: GameState, text: string, age = state.character.age) {
  state.character.log.push({ age, text });
}

function addStat(state: GameState, key: StatKey, delta: number) {
  state.character.stats[key] = clampStat(state.character.stats[key] + delta);
}

/** Führt fn mit einem Rng aus, der am Spielstand hängt, und speichert dessen Zustand zurück. */
function withRng<T>(state: GameState, fn: (rng: Rng) => T): T {
  const rng = new Rng(state.rngState);
  const result = fn(rng);
  state.rngState = rng.state;
  return result;
}

export function levelRank(content: LifeContent, level: EducationLevel): number {
  return content.levels.indexOf(level);
}

/** Ereigniskatalog mit den Zusatzeffekten des Lebensmoduls. */
export function createLifeCatalog(events: unknown): EventCatalog {
  return createCatalog(events, {
    effectHandlers: {
      grades: (state, value) => {
        const l = state.extra.life as LifeData | undefined;
        if (l) l.grades = clampStat(l.grades + Number(value));
      },
      jobPerformance: (state, value) => {
        const l = state.extra.life as LifeData | undefined;
        if (l?.job) l.job.performance = clampStat(l.job.performance + Number(value));
      },
      salaryPercent: (state, value) => {
        const l = state.extra.life as LifeData | undefined;
        if (l?.job) l.job.salary = Math.min(l.job.maxSalary ?? Infinity, Math.round(l.job.salary * (1 + Number(value) / 100)));
      },
    },
  });
}

export interface StartOptions extends CharacterOptions {}

/** Neues Leben. Ohne Angaben werden Name, Aussehen und Geburtsort (Deutschland) gewürfelt. */
export function startLife(_content: LifeContent, options: StartOptions = {}): GameState {
  return createCharacter(options);
}

/** Spielstand auf den aktuellen Stand bringen (z. B. Weltzustand für alte Stände). */
export function migrateState(state: GameState): GameState {
  return migrateWorld(state);
}

// ---------------------------------------------------------------------------
// Bildung (Logik in ./education.ts, Daten in content/world/schools.json und universities.json)

export function gradeLabel(grades: number): string {
  const note = 1 + (100 - grades) / 20;
  return Math.min(6, Math.max(1, note)).toFixed(1).replace('.', ',');
}

/** Nach der Schule: ein Bildungsweg (Stufen-Id) oder direkt arbeiten. */
export type AfterSchoolChoice = string;

/** Optionen nach der Schule: alle Bildungswege des Landes plus direkt arbeiten. */
export function afterSchoolOptions(state: GameState, _content?: LifeContent) {
  return [
    ...educationOptions(state).map((o) => ({ id: o.stage.id, label: o.stage.name, emoji: o.stage.emoji, enabled: o.eligible, hint: o.eligible ? o.hint : (o.reason ?? ''), pick: o.stage.pick })),
    { id: 'arbeiten', label: 'Direkt arbeiten', emoji: '💼', enabled: true, hint: 'Jobs ohne weiteren Abschluss', pick: undefined },
  ];
}

/** Nach der Schule entscheiden. Für Studium und Ausbildung mit Berufswahl die Funktionen aus ./education nutzen. */
export function decideAfterSchool(state: GameState, _content: LifeContent, choice: AfterSchoolChoice, vocationId?: string): GameState {
  if (life(state).decision !== 'nachDerSchule') throw new Error('Gerade steht keine Entscheidung nach der Schule an.');
  if (choice === 'arbeiten') return skipEducation(state);
  const r = startEducation(state, choice, vocationId);
  if (!r.success) throw new Error(r.text);
  return r.state;
}

/** Laufende Schule, Ausbildung oder Studium abbrechen (Schule ab dem Alter, das das Land erlaubt). */
export function canDropOut(state: GameState, _content?: LifeContent): boolean {
  return canLeaveEducation(state);
}

export function dropOut(state: GameState, _content?: LifeContent): GameState {
  return leaveEducation(state);
}

// ---------------------------------------------------------------------------
// Jobs

export interface JobOffer {
  job: JobDef;
  eligible: boolean;
  /** Warum der Job (noch) nicht geht. */
  reason?: string;
}

export function canWork(state: GameState): string | null {
  const l = life(state);
  const age = state.character.age;
  if (!state.character.alive) return 'Die Figur lebt nicht mehr.';
  if (age < WORK_MIN_AGE) return `Arbeiten geht erst ab ${WORK_MIN_AGE}.`;
  if (l.retired) return 'Du bist in Rente.';
  if (l.stage && !currentStage(state)?.stage.parallelWork) return 'Erst die laufende Ausbildung beenden oder abbrechen.';
  if (l.decision) return 'Entscheide zuerst, wie es nach der Schule weitergeht.';
  return null;
}

export function jobOffers(state: GameState, content: LifeContent): JobOffer[] {
  const l = life(state);
  const ch = state.character;
  const blocked = canWork(state);
  return content.jobs.map((job) => {
    if (blocked) return { job, eligible: false, reason: blocked };
    if (l.job?.id === job.id) return { job, eligible: false, reason: 'Das ist dein aktueller Job.' };
    const r = job.requires;
    if (r.minAge !== undefined && ch.age < r.minAge) return { job, eligible: false, reason: `Ab ${r.minAge} Jahren.` };
    if (r.education && levelRank(content, l.education) < levelRank(content, r.education)) {
      return { job, eligible: false, reason: `Braucht ${EDUCATION_LABEL[r.education]}.` };
    }
    for (const [key, range] of Object.entries(r.stats ?? {}) as [StatKey, { min?: number; max?: number }][]) {
      if (range.min !== undefined && ch.stats[key] < range.min) return { job, eligible: false, reason: `${STAT_LABEL[key]} zu niedrig.` };
    }
    if (l.actionsThisYear.includes(`bewerbung:${job.id}`)) return { job, eligible: false, reason: 'Dieses Jahr schon beworben.' };
    return { job, eligible: true };
  });
}

export const EDUCATION_LABEL: Record<EducationLevel, string> = {
  none: 'keinen Abschluss',
  schulabschluss: 'Schulabschluss',
  ausbildung: 'abgeschlossene Ausbildung',
  studium: 'Studium',
};

export const STAT_LABEL: Record<StatKey, string> = {
  happiness: 'Glück',
  smarts: 'Intelligenz',
  looks: 'Aussehen',
  health: 'Gesundheit',
  fitness: 'Fitness',
};

export interface ActionResult {
  state: GameState;
  success: boolean;
  text: string;
}

function endJob(state: GameState, reason: CareerEntry['reason']) {
  const l = life(state);
  if (!l.job) return;
  l.career.push({
    id: l.job.id,
    title: l.job.title,
    fromAge: l.job.sinceAge,
    toAge: state.character.age,
    lastSalary: l.job.salary,
    reason,
  });
  l.job = null;
  setFlag(state, 'hasJob', false);
}

/** Bewerbung: Chance hängt von Intelligenz, Aussehen und Glück im Vorstellungsgespräch ab. */
export function applyForJob(state: GameState, content: LifeContent, jobId: string): ActionResult {
  const offer = jobOffers(state, content).find((o) => o.job.id === jobId);
  if (!offer) throw new Error(`Unbekannter Job "${jobId}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? 'Nicht möglich.' };

  const next = clone(state);
  const l = life(next);
  const s = next.character.stats;
  l.actionsThisYear.push(`bewerbung:${jobId}`);
  const chance = Math.min(0.9, 0.3 + s.smarts / 250 + s.looks / 400 + s.happiness / 500);
  const success = withRng(next, (rng) => rng.chance(chance));
  if (!success) {
    const text = `Absage als ${offer.job.title}.`;
    log(next, text);
    return { state: next, success, text };
  }
  if (l.job) endJob(next, 'gekündigt');
  const salary = localSalary(next, offer.job.salary);
  l.job = {
    id: offer.job.id,
    title: offer.job.title,
    salary,
    maxSalary: Math.round(salary * MAX_SALARY_FACTOR),
    performance: 50,
    sinceAge: next.character.age,
  };
  setFlag(next, 'hasJob', true);
  addStat(next, 'happiness', 5);
  const text = `Zusage! Du arbeitest jetzt als ${offer.job.title}.`;
  log(next, text);
  return { state: next, success, text };
}

export function quitJob(state: GameState): GameState {
  if (!life(state).job) throw new Error('Du hast keinen Job.');
  const next = clone(state);
  const title = life(next).job!.title;
  endJob(next, 'gekündigt');
  log(next, `Du hast als ${title} gekündigt.`);
  return next;
}

export function canRetire(state: GameState): boolean {
  const l = life(state);
  return state.character.alive && !l.retired && state.character.age >= EARLY_RETIREMENT_AGE;
}

function startRetirement(state: GameState) {
  const l = life(state);
  const lastSalary = l.job?.salary ?? l.career.at(-1)?.lastSalary ?? 0;
  if (l.job) endJob(state, 'rente');
  l.retired = true;
  l.pension = Math.round(lastSalary * SAVINGS_RATE * 0.4);
  setFlag(state, 'retired', true);
  log(state, l.pension > 0 ? `Du gehst in Rente. Pro Jahr bleiben dir ${formatLocalMoney(state, l.pension)}.` : 'Du gehst in Rente.');
}

export function retire(state: GameState): GameState {
  if (!canRetire(state)) throw new Error('Rente ist erst ab 60 möglich.');
  const next = clone(state);
  startRetirement(next);
  return next;
}

export function formatMoney(value: number): string {
  return `${value.toLocaleString('de-DE')} €`;
}

// ---------------------------------------------------------------------------
// Schnellaktionen (jede einmal pro Lebensjahr)

export interface QuickAction {
  id: string;
  label: string;
  hint: string;
  minAge: number;
  cost?: number;
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'lernen', label: 'Lernen', hint: 'Intelligenz und Noten', minAge: 5 },
  { id: 'sport', label: 'Sport treiben', hint: 'Fitness und Gesundheit', minAge: 4 },
  { id: 'entspannen', label: 'Entspannen', hint: 'Glück', minAge: 3 },
  { id: 'styling', label: 'Neuer Look', hint: 'Aussehen', minAge: 14, cost: 150 },
  { id: 'arzt', label: 'Zum Arzt', hint: 'Gesundheit', minAge: 18, cost: 80 },
];

export function quickActions(state: GameState) {
  const l = life(state);
  const ch = state.character;
  return QUICK_ACTIONS.filter((a) => ch.age >= a.minAge).map((a) => {
    // Kosten in QUICK_ACTIONS sind Euro auf deutschem Niveau und gelten vor Ort umgerechnet.
    const cost = a.cost ? localPrice(state, a.cost) : undefined;
    return {
    ...a,
    cost,
    hint: cost ? `${a.hint}, kostet ${formatLocalMoney(state, cost)}` : a.hint,
    used: l.actionsThisYear.includes(a.id),
    enabled: ch.alive && !l.actionsThisYear.includes(a.id) && !state.pendingEvent && (cost ?? 0) <= Math.max(0, ch.money),
    };
  });
}

export function doQuickAction(state: GameState, actionId: string): ActionResult {
  const action = quickActions(state).find((a) => a.id === actionId);
  if (!action) throw new Error(`Aktion "${actionId}" gibt es in diesem Alter nicht.`);
  if (!action.enabled) return { state, success: false, text: action.used ? 'Dieses Jahr schon gemacht.' : 'Gerade nicht möglich.' };

  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push(actionId);
  if (action.cost) next.character.money -= action.cost;

  const text = withRng(next, (rng) => {
    switch (actionId) {
      case 'lernen': {
        addStat(next, 'smarts', rng.int(1, 4));
        if (l.stage) l.grades = clampStat(l.grades + rng.int(2, 6));
        return 'Du hast viel gelernt.';
      }
      case 'sport': {
        addStat(next, 'fitness', rng.int(2, 5));
        addStat(next, 'health', rng.int(0, 2));
        return 'Du warst regelmäßig beim Sport.';
      }
      case 'entspannen': {
        addStat(next, 'happiness', rng.int(2, 6));
        return 'Du hast dir Zeit für dich genommen.';
      }
      case 'styling': {
        addStat(next, 'looks', rng.int(2, 5));
        return 'Neue Frisur, neue Kleidung. Steht dir.';
      }
      case 'arzt': {
        addStat(next, 'health', rng.int(2, 6));
        return 'Die Ärztin hat dich gründlich durchgecheckt.';
      }
      default:
        throw new Error(`Unbekannte Aktion "${actionId}".`);
    }
  });
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Jahreswechsel

/** Was vor dem Altern passiert, für das neue Lebensjahr `age`. */
function yearStart(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const l = life(state);
  const ch = state.character;
  l.actionsThisYear = [];
  if (age <= 25) addStat(state, 'health', rng.int(0, 2));

  // Bildung (Einschulung, Noten, Abschlüsse, Ausbildungsvergütung, Studiengebühren)
  educationYear(state, rng, age);

  // Arbeit und Rente
  if (l.job) {
    const def = content.jobs.find((j) => j.id === l.job!.id);
    const stress = def?.stress ?? 5;
    ch.money += yearlySavings(state, l.job.salary);
    l.job.salary = Math.min(l.job.maxSalary ?? Infinity, Math.round(l.job.salary * YEARLY_RAISE));
    l.job.performance = clampStat(l.job.performance + rng.int(-6, 6) + (ch.stats.smarts - 50) / 25);
    addStat(state, 'happiness', -Math.round(stress / 4));
    if (stress >= 7) addStat(state, 'health', -1);
    if (l.job.performance < 15 && rng.chance(0.5)) {
      const title = l.job.title;
      endJob(state, 'entlassen');
      addStat(state, 'happiness', -10);
      log(state, `Du wurdest als ${title} entlassen.`, age);
    }
  }
  if (!l.retired && age >= RETIREMENT_AGE) startRetirement(state);
  if (l.retired) ch.money += l.pension;

  const idle = age >= ADULT_AGE && !l.job && !l.stage && !l.retired;
  if (idle) {
    ch.money -= localPrice(state, LIVING_COST_WITHOUT_INCOME, 'living');
    addStat(state, 'happiness', -2);
  }
}

/**
 * Ein Lebensjahr: zuerst Schule, Job und Geld für das neue Alter, dann altert der Spielkern
 * und zieht ein Ereignis. So passen Ereignisbedingungen wie inSchool schon im ersten Schuljahr.
 */
export function lifeAgeUp(state: GameState, catalog: EventCatalog, content: LifeContent): TurnResult {
  if (life(state).decision) throw new Error('Erst entscheiden, wie es nach der Schule weitergeht.');
  if (!state.character.alive) throw new Error('Die Figur ist bereits tot.');
  if (state.pendingEvent) throw new Error('Erst die offene Entscheidung treffen.');

  const next = clone(state);
  withRng(next, (rng) => yearStart(next, content, rng, next.character.age + 1));
  const result = ageUp(next, catalog);
  finishYear(result.state);
  return result;
}

/** Nach jedem Schritt aufrufen, der die Figur sterben lassen kann. Verändert state direkt. */
export function finishYear(state: GameState) {
  const l = life(state);
  l.peakMoney = Math.max(l.peakMoney, state.character.money);
  if (!state.character.alive && l.job) endJob(state, 'tod');
}
