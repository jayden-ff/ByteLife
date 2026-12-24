import { ageUp, clampStat, createCatalog, Rng, type EventCatalog, type GameEvent, type GameState, type TurnResult } from '../core';
import { formatLocalMoney, localPrice } from '../world';
import { endJob, RETIREMENT_AGE, startRetirement, workYear, type ActionResult } from './career';
import { createCharacter, migrateWorld, type CharacterOptions } from './character';
import { canLeaveEducation, educationOptions, educationYear, leaveEducation, skipEducation, startEducation } from './education';
import { formatLifeText, initFamily, makeSubjectResolver, yearPeople, type FamilyWealth } from './people';
import { netWorth } from './assets';
import { yearGambling } from './casino';
import { yearJustice } from './justice';
import { recordHistory } from './history';
import { yearInvesting } from './investing';
import { closeLedger, openLedger } from './finance';
import { yearHeadhunter } from './branch';
import { yearHealth } from './health';
import { hobbyIncome, yearHobbies } from './hobbies';
import { yearAdvisors } from './advisors';
import { fameIncome, yearFame } from './fame';
import { yearWellbeing } from './wellbeing';
import { HEUTE, jahr } from './zeit';
import { lifeConditionHandlers, lifeEffectHandlers } from './rules';
import type { EducationLevel, LifeContent } from './types';
import { addStat, clone, life, log, withRng } from './util';
import { autoScene } from './scenes';
import { inselAbschluss } from './insel';
import { autoInsel } from './insel-heim';
import { yearDynasty } from './dynasty';
import { yearHome } from './relocation';
import { housing } from './housing';
import { yearPolitics } from './politics';
import { extraIncome, runYearHooks } from './hooks';
import { checkAdultEvents } from './volljaehrig';
import { yearProjects } from './projects';
import { royalBirth } from './krone';
import { chaosChoose, chaosGuard, chaosMortality, chaosNewYear, chaosYear, startChaos } from './chaos';
import { migrateMusic } from './musik';
import { migrateSport } from './sport';
import { migrateMilitary } from './military';
import { tr } from '../i18n';

/*
 * Lebensmodul: Charakter, Bildung (education.ts), Schnellaktionen und der Jahreslauf.
 * Es liegt über dem Spielkern und speichert alles in state.extra.life, die Welt in state.extra.world.
 * Jobs und Rente liegen in career.ts, Geld in finance.ts, Menschen in people.ts.
 * Alle Funktionen geben einen neuen Zustand zurück.
 *
 * Annahme: Kinder und junge Erwachsene erholen sich leicht (Gesundheit +0 bis 2 pro Jahr bis 25).
 */


export { life };

export const EDUCATION_LABEL: Record<EducationLevel, string> = {
  none: tr`keinen Abschluss`,
  schulabschluss: tr`Schulabschluss`,
  ausbildung: tr`abgeschlossene Ausbildung`,
  studium: tr`Studium`,
};

/** In Haft kommen nur Ereignisse, die ausdrücklich für die Haft gedacht sind (inHaft in flagsAll oder flagsAny). */
function prisonFilter(state: GameState, event: GameEvent): boolean {
  if (!state.character.flags.includes('inHaft')) return !(event.conditions?.flagsAll ?? []).includes('inHaft');
  const c = event.conditions;
  return !!c && ((c.flagsAll ?? []).includes('inHaft') || (c.flagsAny ?? []).includes('inHaft'));
}

/** Ereigniskatalog mit den Zusatzeffekten und -bedingungen der Lebensmodule. */
export function createLifeCatalog(events: unknown, content: LifeContent): EventCatalog {
  checkAdultEvents(events);
  return createCatalog(events, {
    effectHandlers: lifeEffectHandlers(content),
    conditionHandlers: lifeConditionHandlers(content),
    subjectResolver: makeSubjectResolver(content),
    formatText: formatLifeText,
    eventFilter: prisonFilter,
    year: (state) => jahr(state),
    mortality: chaosMortality,
  });
}

export interface StartOptions extends CharacterOptions {
  /** Wohlstand der Familie. Ohne Angabe entscheidet der Zufall. */
  wealth?: FamilyWealth;
}

/** Neues Leben. Ohne Angaben werden Name, Aussehen und Geburtsort gewürfelt. Familie kommt aus people.ts. */
export function startLife(content: LifeContent, options: StartOptions = {}): GameState {
  const state = createCharacter(options);
  const g = (state.extra.world as { appearance?: { gender?: string } } | undefined)?.appearance?.gender;
  // Aussehen speichert female/male/diverse; Beziehungen kennen f/m. Divers wird gewürfelt.
  const pg = g === 'female' || g === 'f' ? 'f' : g === 'male' || g === 'm' ? 'm' : undefined;
  withRng(state, (rng) => initFamily(state, content, rng, pg ?? (rng.chance(0.5) ? 'f' : 'm'), options.wealth));
  royalBirth(state, content, options.royal);
  if (options.chaos) startChaos(state, options.chaos.id, options.chaos.zufall ? 'zufall' : 'wahl', content);
  return state;
}

/** Spielstand auf den aktuellen Stand bringen (z. B. Weltzustand für alte Stände). */
export function migrateState(state: GameState): GameState {
  let next = migrateWorld(state);
  // Wohnen und Immobilien (housing.ts) ab 18: Zustand anlegen, alte Immobilien ergänzen.
  if (next.extra.life && next.character.age >= 18) {
    const copy = next === state ? structuredClone(next) : next;
    housing(copy);
    next = copy;
  }
  // Alte Profisportler- und Soldaten-Jobs auf die eigenen Karrieren umstellen.
  if (next.extra.life) next = migrateMusic(migrateMilitary(migrateSport(next)));
  // Leben aus der Zeit vor dem Kalender: Heute ist HEUTE, der Jahrgang folgt aus dem Alter.
  if (next.extra.life && life(next).jahrgang === undefined) {
    if (next === state) next = structuredClone(next);
    life(next).jahrgang = HEUTE - next.character.age;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Bildung (Logik in ./education.ts, Daten in content/world/schools.json und universities.json)

/** Nach der Schule: ein Bildungsweg (Stufen-Id) oder direkt arbeiten. */
export type AfterSchoolChoice = string;

/** Optionen nach der Schule: alle Bildungswege des Landes plus direkt arbeiten. */
export function afterSchoolOptions(state: GameState, _content?: LifeContent) {
  return [
    ...educationOptions(state).map((o) => ({ id: o.stage.id, label: o.stage.name, emoji: o.stage.emoji, enabled: o.eligible, hint: o.eligible ? o.hint : (o.reason ?? ''), pick: o.stage.pick })),
    { id: 'arbeiten', label: tr`Direkt arbeiten`, emoji: '💼', enabled: true, hint: tr`Jobs ohne weiteren Abschluss`, pick: undefined },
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
// Schnellaktionen (jede einmal pro Lebensjahr)

export interface QuickAction {
  id: string;
  label: string;
  hint: string;
  minAge: number;
  cost?: number;
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'lernen', label: tr`Lernen`, hint: tr`Intelligenz und Noten`, minAge: 5 },
  { id: 'sport', label: tr`Sport treiben`, hint: tr`Fitness und Gesundheit`, minAge: 4 },
  { id: 'entspannen', label: tr`Entspannen`, hint: tr`Glück`, minAge: 3 },
  { id: 'styling', label: tr`Neuer Look`, hint: tr`Aussehen`, minAge: 14, cost: 150 },
  { id: 'arzt', label: tr`Zum Arzt`, hint: tr`Gesundheit`, minAge: 18, cost: 80 },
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
    hint: cost ? tr`${a.hint}, kostet ${formatLocalMoney(state, cost)}` : a.hint,
    used: l.actionsThisYear.includes(a.id),
    enabled: ch.alive && !l.actionsThisYear.includes(a.id) && !state.pendingEvent && (cost ?? 0) <= Math.max(0, ch.money),
    };
  });
}

export function doQuickAction(state: GameState, actionId: string): ActionResult {
  const action = quickActions(state).find((a) => a.id === actionId);
  if (!action) throw new Error(`Aktion "${actionId}" gibt es in diesem Alter nicht.`);
  if (!action.enabled) return { state, success: false, text: action.used ? tr`Dieses Jahr schon gemacht.` : tr`Gerade nicht möglich.` };

  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push(actionId);
  if (action.cost) next.character.money -= action.cost;

  const text = withRng(next, (rng) => {
    switch (actionId) {
      case 'lernen': {
        addStat(next, 'smarts', rng.int(1, 4));
        if (l.stage) l.grades = clampStat(l.grades + rng.int(2, 6));
        return tr`Du hast viel gelernt.`;
      }
      case 'sport': {
        addStat(next, 'fitness', rng.int(2, 5));
        addStat(next, 'health', rng.int(0, 2));
        return tr`Du warst regelmäßig beim Sport.`;
      }
      case 'entspannen': {
        addStat(next, 'happiness', rng.int(2, 6));
        return tr`Du hast dir Zeit für dich genommen.`;
      }
      case 'styling': {
        addStat(next, 'looks', rng.int(2, 5));
        return tr`Neue Frisur, neue Kleidung. Steht dir.`;
      }
      case 'arzt': {
        addStat(next, 'health', rng.int(2, 6));
        return tr`Die Ärztin hat dich gründlich durchgecheckt.`;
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
  l.actionsThisYear = [];
  openLedger(state);
  if (age <= 25) addStat(state, 'health', rng.int(0, 2));

  // Bildung (Einschulung, Noten, Abschlüsse, Ausbildungsvergütung, Studiengebühren)
  educationYear(state, rng, age);

  // Haft, Arbeit, Rente und Geld
  yearJustice(state, content, rng, age);
  // Nebeneinkommen aus Hobbys sowie Werbeverträge und Werbegeld (fame.ts) zählen wie Lohn (versteuert, Lebensstil).
  const gross = workYear(state, content, rng, age) + yearPolitics(state, content, rng, age) + hobbyIncome(state, content, rng, age) + fameIncome(state, content, rng, age) + extraIncome(state, rng, age);
  if (!l.retired && age >= RETIREMENT_AGE) startRetirement(state);
  yearInvesting(state, content, rng, age, gross);
  yearAdvisors(state, content, rng, age);
  yearHome(state, content, rng, age);
  yearHeadhunter(state, content, rng, age);
  yearPeople(state, content, rng, age);
  yearDynasty(state, age);
  // Grundzufriedenheit vor den Hobbys, damit das Üben im Vorjahr zählt.
  yearWellbeing(state, content, age);
  yearHobbies(state, content, rng);
  // Eigene Lebenswege anderer Module (Jugendsport, Wehrdienst …), registriert in hooks.ts.
  runYearHooks(state, content, rng, age);
  yearGambling(state, rng);
  yearHealth(state, content, rng, age);
  // Ruhm zuletzt: Job, Politik und Justiz des Jahres stehen dann fest.
  yearFame(state, content, rng, age);
  // Projekt-Momente (Zoo, Casino, Film …): offene Entscheidung auflösen, vielleicht eine neue.
  yearProjects(state, content, rng, age);
}

/**
 * Ein Lebensjahr: zuerst Schule, Job und Geld für das neue Alter, dann altert der Spielkern
 * und zieht ein Ereignis. So passen Ereignisbedingungen wie inSchool schon im ersten Schuljahr.
 */
export function lifeAgeUp(state: GameState, catalog: EventCatalog, content: LifeContent): TurnResult {
  if (life(state).decision) throw new Error('Erst entscheiden, wie es nach der Schule weitergeht.');
  if (!state.character.alive) throw new Error('Die Figur ist bereits tot.');
  if (state.pendingEvent) throw new Error('Erst die offene Entscheidung treffen.');
  // Eine offene Szene läuft ohne Spieler zu Ende (die UI lässt das nicht zu, Tests und Simulation schon).
  for (let i = 0; i < 3 && life(state).scene; i++) state = autoScene(state, content, 'first');

  // Ein offener Aufenthalt auf der Insel ebenso.
  for (let i = 0; i < 25 && life(state).insel; i++) {
    state = clone(autoInsel(state, catalog));
    if (!state.character.alive) finishYear(state);
    if (!state.character.alive) return { state, event: null, outcome: null };
  }

  const next = clone(state);
  chaosNewYear(next, catalog, content);
  withRng(next, (rng) => yearStart(next, content, rng, next.character.age + 1));
  if (!next.character.alive) {
    // Im Jahreslauf gestorben (z. B. an einer Krankheit): Das neue Lebensjahr wird noch erreicht.
    next.character.age += 1;
    next.character.log.push({ age: next.character.age, text: tr`Du bist gestorben (${next.character.causeOfDeath}).` });
    finishYear(next);
    return { state: next, event: null, outcome: null };
  }
  const result = ageUp(next, catalog);
  chaosYear(result.state, catalog);
  finishYear(result.state);
  return result;
}

/** Antwort auf die offene Frage. text: Hinweis, falls eine Sonderregel (chaos.ts) eingegriffen hat. */
export function lifeChoose(state: GameState, catalog: EventCatalog, index: number): { state: GameState; text: string | null } {
  const r = chaosChoose(state, catalog, index);
  if (r.state !== state) finishYear(r.state);
  return r;
}

/** Konto rutscht ins Minus: einmal deutlich im Lebenslauf sagen, warum das teuer ist und was hilft. */
function warnDebt(state: GameState) {
  const ch = state.character;
  if (!ch.alive || ch.age < 16) return;
  const flagged = ch.flags.includes('kontoMinus');
  if (ch.money < 0 && !flagged) {
    ch.flags.push('kontoMinus');
    log(state, tr`⚠️ Dein Konto ist im Minus (${formatLocalMoney(state, ch.money)}). Schulden kosten 9 % Zinsen. Tipp: Lebensstil senken, Anlagen verkaufen oder mehr verdienen.`);
  } else if (ch.money >= 0 && flagged) {
    ch.flags = ch.flags.filter((f) => f !== 'kontoMinus');
  }
}

/** Nach jedem Schritt aufrufen, der die Figur sterben lassen kann. Verändert state direkt. */
export function finishYear(state: GameState) {
  chaosGuard(state);
  inselAbschluss(state);
  const l = life(state);
  l.peakMoney = Math.max(l.peakMoney, netWorth(state));
  closeLedger(state);
  if (!state.character.alive && l.job) endJob(state, 'tod');
  warnDebt(state);
  recordHistory(state);
}


