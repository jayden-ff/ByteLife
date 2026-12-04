import { applyEffects, clampStat, kill } from './effects';
import { availableChoiceIndexes, drawEvent, pickOutcome, type EventCatalog } from './events';
import { Rng, randomSeed } from './rng';
import { STAT_KEYS, type Character, type GameEvent, type GameState, type Outcome, type Stats } from './types';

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
    firstName: options.firstName ?? 'Alex',
    lastName: options.lastName ?? 'Muster',
    age: 0,
    alive: true,
    stats,
    money: 0,
    flags: [],
    log: [{ age: 0, text: 'Du wurdest geboren.' }],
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
 * (etwa 0,6 % mit 50, 10 % mit 80, 26 % mit 90) und wird mit der Gesundheit skaliert
 * (Gesundheit 100 halbiert sie, Gesundheit 1 macht sie etwa 1,5-fach, Gesundheit 0 ist sofort tödlich).
 */
export function deathChance(age: number, health: number): number {
  const base = 0.00005 * Math.exp(0.095 * age);
  const healthFactor = 1.5 - health / 100;
  return Math.min(1, base * healthFactor);
}

/** Natürliche Veränderung pro Jahr, bevor Ereignisse greifen. Annahme, bewusst klein gehalten. */
function naturalDrift(ch: Character, rng: Rng): void {
  const s = ch.stats;
  if (ch.age > 30) s.fitness = clampStat(s.fitness - rng.int(0, 2));
  if (ch.age > 50) s.health = clampStat(s.health - rng.int(0, 3));
  if (ch.age > 60) s.looks = clampStat(s.looks - rng.int(0, 2));
  if (ch.age <= 18) s.smarts = clampStat(s.smarts + rng.int(0, 2));
  s.happiness = clampStat(s.happiness + rng.int(-2, 2));
}

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

function logOutcome(ch: Character, event: GameEvent, outcome: Outcome | null) {
  ch.log.push({ age: ch.age, eventId: event.id, text: outcome?.text ? `${event.title}: ${outcome.text}` : event.title });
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

  if (ch.stats.health <= 0) kill(ch, 'gesundheitliche Gründe');
  else if (ch.age >= MAX_AGE) kill(ch, 'Altersschwäche');
  else if (rng.chance(deathChance(ch.age, ch.stats.health))) kill(ch, 'natürliche Ursachen');

  let event: GameEvent | null = null;
  let outcome: Outcome | null = null;

  if (ch.alive) {
    event = drawEvent(catalog, ch, next.seenEvents, rng);
    if (event) {
      next.seenEvents.push(event.id);
      if (event.choices) {
        next.pendingEvent = { eventId: event.id, choiceIndexes: availableChoiceIndexes(event, ch) };
      } else {
        outcome = pickOutcome(event.outcomes ?? [], rng);
        applyEffects(next, outcome?.effects, rng, catalog.effectHandlers);
        logOutcome(ch, event, outcome);
      }
    }
  }

  if (!ch.alive) ch.log.push({ age: ch.age, text: `Du bist gestorben (${ch.causeOfDeath}).` });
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

  const outcome = pickOutcome(event.choices[index].outcomes, rng);
  applyEffects(next, outcome?.effects, rng, catalog.effectHandlers);
  logOutcome(ch, event, outcome);
  if (!ch.alive) ch.log.push({ age: ch.age, text: `Du bist gestorben (${ch.causeOfDeath}).` });

  next.pendingEvent = null;
  next.rngState = rng.state;
  return { state: next, event, outcome };
}

/** Die Wahlmöglichkeiten des offenen Ereignisses, für die Anzeige. */
export function pendingChoices(state: GameState, catalog: EventCatalog) {
  const p = state.pendingEvent;
  if (!p) return null;
  const event = catalog.byId.get(p.eventId)!;
  return { event, choices: p.choiceIndexes.map((i) => ({ index: i, id: event.choices![i].id, label: event.choices![i].label })) };
}
