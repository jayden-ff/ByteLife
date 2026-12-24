/* Runde des Spielkerns: neues Leben, altern, Entscheidung treffen, Sterblichkeit. */
import { applyEffects, clampStat, kill } from './effects';
import { conditionContext, drawEvent, formatText, isEligible, pickChoices, pickOutcome, type EventCatalog } from './events';
import { Rng, randomSeed } from './rng';
import { STAT_KEYS, type Character, type GameEvent, type GameState, type Outcome, type Stats } from './types';
import { tr } from '../i18n';

/** Höchstalter: wer es erreicht, stirbt sicher. Annahme, kann angepasst werden. */
export const MAX_AGE = 120;

export interface NewLifeOptions {
  seed?: number;
  firstName?: string;
  lastName?: string;
}

/** Startet ein neues Leben mit zufälligen Startwerten (reproduzierbar über den Seed). */
export function newLife(options: NewLifeOptions = {}): GameState {
  const seed = (options.seed ?? randomSeed()) >>> 0;
  const rng = new Rng(seed);
  // Annahme: Startwerte gleichverteilt 10 bis 90, Glück als Baby etwas höher.
  const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, rng.int(10, 90)])) as Stats;
  stats.happiness = rng.int(50, 100);
  const character: Character = {
    firstName: options.firstName ?? tr`Alex`,
    lastName: options.lastName ?? tr`Muster`,
    age: 0,
    alive: true,
    stats,
    money: 0,
    flags: [],
    log: [{ age: 0, text: tr`Du wurdest geboren.` }],
  };
  return { version: 1, seed, rngState: rng.state, character, seenEvents: [], pendingEvent: null, extra: {} };
}

export interface TurnResult {
  state: GameState;
  /** Das Ereignis dieses Jahres, falls eins gezogen wurde. */
  event: GameEvent | null;
  /** Bei informativen Ereignissen das eingetretene Ergebnis. */
  outcome: Outcome | null;
}

/**
 * Annahme zur Sterblichkeit: jährliche Wahrscheinlichkeit wächst exponentiell mit dem Alter
 * (Gompertz, an die deutsche Sterbetafel angelehnt: etwa 0,3 % mit 50, 2,2 % mit 70, 5,8 % mit 80, 15 % mit 90)
 * und wird mit der Gesundheit skaliert
 * (Gesundheit 100 halbiert sie, Gesundheit 1 macht sie etwa 1,5-fach, Gesundheit 0 ist sofort tödlich).
 */
export function deathChance(age: number, health: number): number {
  const base = 0.000028 * Math.exp(0.0956 * age);
  const healthFactor = 1.5 - health / 100;
  return Math.min(1, base * healthFactor);
}

/** Natürliche Veränderung pro Jahr, bevor Ereignisse greifen. Annahme, bewusst klein gehalten. */
function naturalDrift(ch: Character, rng: Rng): void {
  const s = ch.stats;
  if (ch.age > 30) s.fitness = clampStat(s.fitness - rng.int(0, 2));
  if (ch.age > 50) s.health = clampStat(s.health - rng.int(0, ch.age > 70 ? 3 : 2));
  if (ch.age > 60) s.looks = clampStat(s.looks - rng.int(0, 2));
  if (ch.age <= 18) s.smarts = clampStat(s.smarts + rng.int(0, 2));
  s.happiness = clampStat(s.happiness + rng.int(-2, 2));
}

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

function logOutcome(state: GameState, catalog: EventCatalog, event: GameEvent, outcome: Outcome | null) {
  const ch = state.character;
  const text = outcome?.text ? `${event.title}: ${outcome.text}` : event.title;
  ch.log.push({ age: ch.age, eventId: event.id, text: formatText(catalog, state, text) });
}

/** Fälliges Folgeereignis, falls eins ansteht und noch passt. Abgelaufene, unpassende werden verworfen. */
function takeScheduled(state: GameState, catalog: EventCatalog, rng: Rng): GameEvent | null {
  const ch = state.character;
  const list = state.scheduled;
  if (!list?.length) return null;
  const ctx = conditionContext(catalog, state);
  const dueIndex = list.findIndex((s) => s.atAge <= ch.age);
  if (dueIndex < 0) return null;
  const [due] = list.splice(dueIndex, 1);
  const event = catalog.byId.get(due.eventId);
  if (!event) return null;
  // Ohne mitgeführte Person sucht sich das Ereignis selbst eine, z. B. jemanden von früher.
  state.subjectId = due.subjectId ?? (event.subject === undefined ? null : catalog.subjectResolver?.(state, event.subject, rng) ?? null);
  if (event.subject !== undefined && !state.subjectId) return null;
  // Folgeereignisse ignorieren weight und cooldown, prüfen aber Bedingungen (z. B. Person lebt noch).
  if (!isEligible({ ...event, cooldown: undefined }, ch, state.seenEvents, ctx)) return null;
  return event;
}

/** Merkt ein Ereignis als erlebt und stellt seine Frage, falls es eine hat. Verändert state direkt. */
export function openEvent(state: GameState, catalog: EventCatalog, event: GameEvent): void {
  if (!state.seenEvents.includes(event.id)) state.seenEvents.push(event.id);
  state.eventAges = { ...state.eventAges, [event.id]: state.character.age };
  state.eventCounts = { ...state.eventCounts, [event.id]: (state.eventCounts?.[event.id] ?? 0) + 1 };
  if (!event.choices) return;
  state.pendingEvent = {
    eventId: event.id,
    choiceIndexes: pickChoices(event, state, conditionContext(catalog, state)),
    ...(state.subjectId ? { subjectId: state.subjectId } : {}),
  };
}

/**
 * Ein Jahr vergeht: Figur altert, Werte verändern sich natürlich, Tod wird geprüft,
 * dann wird höchstens ein Ereignis gezogen. Hat es Auswahlmöglichkeiten, wartet der
 * Zustand auf choose(), sonst wirkt es sofort. Der Eingabezustand wird nicht verändert.
 */
export function ageUp(state: GameState, catalog: EventCatalog): TurnResult {
  if (!state.character.alive) throw new Error('Die Figur ist bereits tot.');
  if (state.pendingEvent) throw new Error(`Erst eine Entscheidung zu "${state.pendingEvent.eventId}" treffen.`);

  const next = cloneState(state);
  const ch = next.character;
  const rng = new Rng(next.rngState);

  ch.age += 1;
  naturalDrift(ch, rng);

  if (ch.stats.health <= 0) kill(ch, tr`gesundheitliche Gründe`);
  else if (ch.age >= MAX_AGE) kill(ch, tr`Altersschwäche`);
  else {
    const chance = deathChance(ch.age, ch.stats.health);
    if (rng.chance(catalog.mortality?.(next, chance) ?? chance)) kill(ch, tr`natürliche Ursachen`);
  }

  let event: GameEvent | null = null;
  let outcome: Outcome | null = null;

  if (ch.alive) {
    event = takeScheduled(next, catalog, rng) ?? drawEvent(catalog, ch, next.seenEvents, rng, next);
    if (event) {
      openEvent(next, catalog, event);
      if (!event.choices) {
        outcome = pickOutcome(event.outcomes ?? [], rng);
        applyEffects(next, outcome?.effects, rng, catalog.effectHandlers);
        logOutcome(next, catalog, event, outcome);
      }
    }
  }

  if (!ch.alive) ch.log.push({ age: ch.age, text: tr`Du bist gestorben (${ch.causeOfDeath}).` });
  next.rngState = rng.state;
  return { state: next, event, outcome };
}

/** Beantwortet das offene Ereignis. choice ist die id der Wahl oder ihr Index in event.choices. */
export function choose(state: GameState, catalog: EventCatalog, choice: string | number): TurnResult {
  const pending = state.pendingEvent;
  if (!pending) throw new Error('Es gibt keine offene Entscheidung.');
  const event = catalog.byId.get(pending.eventId);
  if (!event?.choices) throw new Error(`Ereignis "${pending.eventId}" fehlt im Katalog oder hat keine Auswahl.`);

  const index = typeof choice === 'number' ? choice : event.choices.findIndex((c) => c.id === choice);
  if (!pending.choiceIndexes.includes(index)) throw new Error(`Wahl "${choice}" ist hier nicht möglich.`);

  const next = cloneState(state);
  const ch = next.character;
  const rng = new Rng(next.rngState);

  next.subjectId = pending.subjectId ?? null;
  const outcome = pickOutcome(event.choices[index].outcomes, rng);
  applyEffects(next, outcome?.effects, rng, catalog.effectHandlers);
  logOutcome(next, catalog, event, outcome);
  if (!ch.alive) ch.log.push({ age: ch.age, text: tr`Du bist gestorben (${ch.causeOfDeath}).` });

  next.pendingEvent = null;
  next.rngState = rng.state;
  return { state: next, event, outcome };
}

/** Die Wahlmöglichkeiten des offenen Ereignisses, für die Anzeige (Platzhalter bereits ersetzt). */
export function pendingChoices(state: GameState, catalog: EventCatalog) {
  const p = state.pendingEvent;
  if (!p) return null;
  const raw = catalog.byId.get(p.eventId)!;
  const view = { ...state, subjectId: p.subjectId ?? null };
  const fmt = (t: string) => formatText(catalog, view, t);
  const event = { ...raw, title: fmt(raw.title), text: fmt(raw.text) };
  return { event, choices: p.choiceIndexes.map((i) => ({ index: i, id: raw.choices![i].id, label: fmt(raw.choices![i].label) })) };
}
