import {
  ageUp,
  clampStat,
  createCatalog,
  newLife,
  randomSeed,
  Rng,
  type EventCatalog,
  type GameEvent,
  type GameState,
  type TurnResult,
} from '../core';
import { endJob, RETIREMENT_AGE, startRetirement, workYear, type ActionResult } from './career';
import { formatLifeText, initFamily, makeSubjectResolver, yearPeople } from './people';
import { netWorth, yearAssets } from './assets';
import { yearGambling } from './casino';
import { yearPrison } from './crime';
import { yearFinance } from './finance';
import { yearHealth } from './health';
import { yearHobbies } from './hobbies';
import { lifeConditionHandlers, lifeEffectHandlers } from './rules';
import type { EducationLevel, LifeContent, LifeData } from './types';
import { addStat, clone, life, log, setFlag, withRng } from './util';

/*
 * Lebensmodul: Schule, Ausbildung, Studium und Schnellaktionen. Es liegt über dem Spielkern und
 * speichert alles in state.extra.life. Jobs und Rente liegen in career.ts, Geld in finance.ts.
 * Alle Funktionen geben einen neuen Zustand zurück.
 *
 * Annahme: Kinder und junge Erwachsene erholen sich leicht (Gesundheit +0 bis 2 pro Jahr bis 25).
 */

export const ADULT_AGE = 18;

export { life };

export const EDUCATION_LABEL: Record<EducationLevel, string> = {
  none: 'keinen Abschluss',
  schulabschluss: 'Schulabschluss',
  ausbildung: 'abgeschlossene Ausbildung',
  studium: 'Studium',
};

export function levelRank(content: LifeContent, level: EducationLevel): number {
  return content.levels.indexOf(level);
}

/** In Haft kommen nur Ereignisse, die ausdrücklich für die Haft gedacht sind (inHaft in flagsAll oder flagsAny). */
function prisonFilter(state: GameState, event: GameEvent): boolean {
  if (!state.character.flags.includes('inHaft')) return !(event.conditions?.flagsAll ?? []).includes('inHaft');
  const c = event.conditions;
  return !!c && ((c.flagsAll ?? []).includes('inHaft') || (c.flagsAny ?? []).includes('inHaft'));
}

/** Ereigniskatalog mit den Zusatzeffekten und -bedingungen der Lebensmodule. */
export function createLifeCatalog(events: unknown, content: LifeContent): EventCatalog {
  return createCatalog(events, {
    effectHandlers: lifeEffectHandlers(content),
    conditionHandlers: lifeConditionHandlers(content),
    subjectResolver: makeSubjectResolver(content),
    formatText: formatLifeText,
    eventFilter: prisonFilter,
  });
}

export interface StartOptions {
  seed?: number;
  firstName?: string;
  lastName?: string;
}

/** Neues Leben mit zufälligem Namen und Wohnort aus content/de/names.json. */
export function startLife(content: LifeContent, options: StartOptions = {}): GameState {
  const seed = (options.seed ?? randomSeed()) >>> 0;
  const nameRng = new Rng(seed ^ 0x9e3779b9);
  const gender = nameRng.chance(0.5) ? 'f' : 'm';
  const pool = gender === 'f' ? content.names.firstNames.female : content.names.firstNames.male;
  const firstName = options.firstName ?? nameRng.pick(pool);
  const lastName = options.lastName ?? nameRng.pick(content.names.lastNames);
  const city = nameRng.pick(content.names.cities);

  const state = newLife({ seed, firstName, lastName });
  const data: LifeData = {
    city,
    education: 'none',
    stage: null,
    grades: clampStat(state.character.stats.smarts),
    job: null,
    career: [],
    retired: false,
    pension: 0,
    decision: null,
    actionsThisYear: [],
    peakMoney: 0,
    completedStages: [],
  };
  state.extra.life = data;
  withRng(state, (rng) => initFamily(state, content, rng, gender));
  state.character.log[0] = { age: 0, text: `Du wurdest in ${city} geboren. Dein Name ist ${firstName} ${lastName}.` };
  return state;
}

// ---------------------------------------------------------------------------
// Bildung

function stageDef(content: LifeContent, id: string) {
  const def = content.stages.find((s) => s.id === id);
  if (!def) throw new Error(`Unbekannte Bildungsstufe "${id}".`);
  return def;
}

const STAGE_FLAG: Record<string, string> = {
  grundschule: 'inSchool',
  weiterfuehrend: 'inSchool',
  ausbildung: 'inAusbildung',
  studium: 'inStudium',
};

function enterStage(state: GameState, content: LifeContent, id: string, age: number) {
  const l = life(state);
  l.stage = { id, yearsDone: 0 };
  setFlag(state, STAGE_FLAG[id] ?? `in_${id}`, true);
  log(state, `Du beginnst: ${stageDef(content, id).title}.`, age);
}

function finishStage(state: GameState, content: LifeContent, age: number) {
  const l = life(state);
  if (!l.stage) return;
  const def = stageDef(content, l.stage.id);
  l.completedStages.push(def.id);
  setFlag(state, STAGE_FLAG[def.id] ?? `in_${def.id}`, false);
  l.stage = null;
  if (def.grants && levelRank(content, def.grants) > levelRank(content, l.education)) l.education = def.grants;

  if (def.id === 'grundschule') {
    enterStage(state, content, 'weiterfuehrend', age);
  } else if (def.id === 'weiterfuehrend') {
    log(state, `Du hast die Schule abgeschlossen (Notenschnitt ${gradeLabel(l.grades)}).`, age);
    l.decision = 'nachDerSchule';
  } else {
    log(state, `Abschluss geschafft: ${def.title}.`, age);
    addStat(state, 'happiness', 8);
  }
}

/** Schulnote 1 bis 6 aus dem Notenwert 0 bis 100 (für die Anzeige). */
export function gradeLabel(grades: number): string {
  const note = 1 + (100 - grades) / 20;
  return Math.min(6, Math.max(1, note)).toFixed(1).replace('.', ',');
}

export type AfterSchoolChoice = 'ausbildung' | 'studium' | 'arbeiten';

export function afterSchoolOptions(state: GameState, content: LifeContent) {
  const l = life(state);
  const studium = stageDef(content, 'studium');
  const minGrades = studium.requires?.minGrades ?? 0;
  return [
    { id: 'ausbildung' as const, label: 'Ausbildung beginnen', enabled: true, hint: '3 Jahre, mit Vergütung' },
    {
      id: 'studium' as const,
      label: 'Studieren',
      enabled: l.grades >= minGrades,
      hint: l.grades >= minGrades ? '5 Jahre, kostet Geld' : `Notenschnitt ${gradeLabel(minGrades)} oder besser nötig`,
    },
    { id: 'arbeiten' as const, label: 'Direkt arbeiten', enabled: true, hint: 'Jobs ohne Abschluss' },
  ];
}

export function decideAfterSchool(state: GameState, content: LifeContent, choice: AfterSchoolChoice): GameState {
  const next = clone(state);
  const l = life(next);
  if (l.decision !== 'nachDerSchule') throw new Error('Gerade steht keine Entscheidung nach der Schule an.');
  const option = afterSchoolOptions(next, content).find((o) => o.id === choice);
  if (!option?.enabled) throw new Error(`"${choice}" ist gerade nicht möglich.`);
  l.decision = null;
  if (choice === 'arbeiten') log(next, 'Du willst direkt Geld verdienen.');
  else enterStage(next, content, choice, next.character.age);
  return next;
}

/** Ab 16 darf man die weiterführende Schule verlassen, ohne Abschluss. */
export function canDropOut(state: GameState, content: LifeContent): boolean {
  const l = life(state);
  if (!l.stage || !state.character.alive) return false;
  const def = stageDef(content, l.stage.id);
  return def.dropoutFromAge !== undefined ? state.character.age >= def.dropoutFromAge : !def.automatic;
}

export function dropOut(state: GameState, content: LifeContent): GameState {
  if (!canDropOut(state, content)) throw new Error('Abbrechen ist gerade nicht möglich.');
  const next = clone(state);
  const l = life(next);
  const def = stageDef(content, l.stage!.id);
  setFlag(next, STAGE_FLAG[def.id] ?? `in_${def.id}`, false);
  l.stage = null;
  addStat(next, 'happiness', -3);
  log(next, `Du hast abgebrochen: ${def.title}.`);
  return next;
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
  { id: 'styling', label: 'Neuer Look', hint: 'Aussehen, kostet 150 €', minAge: 14, cost: 150 },
  { id: 'arzt', label: 'Zum Arzt', hint: 'Gesundheit, kostet 80 €', minAge: 18, cost: 80 },
];

export function quickActions(state: GameState) {
  const l = life(state);
  const ch = state.character;
  return QUICK_ACTIONS.filter((a) => ch.age >= a.minAge).map((a) => ({
    ...a,
    used: l.actionsThisYear.includes(a.id),
    enabled: ch.alive && !l.actionsThisYear.includes(a.id) && !state.pendingEvent && (a.cost ?? 0) <= Math.max(0, ch.money),
  }));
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

  // Bildung
  if (!l.stage && l.education === 'none' && age === 6 && !l.completedStages.includes('grundschule')) {
    enterStage(state, content, 'grundschule', age);
  } else if (l.stage) {
    const def = stageDef(content, l.stage.id);
    l.stage.yearsDone += 1;
    l.grades = clampStat(l.grades + (ch.stats.smarts - l.grades) * 0.2 + rng.int(-3, 3));
    if (def.yearlyMoney) ch.money += def.yearlyMoney;
    if (l.stage.yearsDone >= def.years) finishStage(state, content, age);
  }

  // Haft, Arbeit, Rente und Geld
  yearPrison(state, rng, age);
  const gross = workYear(state, content, rng, age);
  if (!l.retired && age >= RETIREMENT_AGE) startRetirement(state);
  yearAssets(state, content, rng);
  yearFinance(state, age, gross);
  yearPeople(state, content, rng, age);
  yearHobbies(state, content, rng);
  yearGambling(state, rng);
  yearHealth(state, content, rng, age);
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
  if (!next.character.alive) {
    // Im Jahreslauf gestorben (z. B. an einer Krankheit): Das neue Lebensjahr wird noch erreicht.
    next.character.age += 1;
    next.character.log.push({ age: next.character.age, text: `Du bist gestorben (${next.character.causeOfDeath}).` });
    finishYear(next);
    return { state: next, event: null, outcome: null };
  }
  const result = ageUp(next, catalog);
  finishYear(result.state);
  return result;
}

/** Nach jedem Schritt aufrufen, der die Figur sterben lassen kann. Verändert state direkt. */
export function finishYear(state: GameState) {
  const l = life(state);
  l.peakMoney = Math.max(l.peakMoney, netWorth(state));
  if (!state.character.alive && l.job) endJob(state, 'tod');
}


