/* Ereigniskatalog: prüfen, passende Ereignisse finden, ziehen, Wiederholungen dämpfen. */
import { checkConditions, CORE_CONDITION_KEYS, type ConditionContext, type ConditionHandlers } from './conditions';
import { pickPool } from './pool';
import type { Rng } from './rng';
import { CORE_EFFECT_KEYS, type EffectHandlers } from './effects';
import { STAT_KEYS, type Amount, type Character, type Choice, type GameEvent, type GameState, type Outcome } from './types';

/**
 * Findet die beteiligte Person eines Ereignisses (siehe GameEvent.subject) und gibt ihre Id zurück.
 * null heißt: niemand passt, das Ereignis fällt aus. Darf state verändern (z. B. eine neue Person anlegen).
 */
export type SubjectResolver = (state: GameState, spec: unknown, rng: Rng) => string | null;
/** Ersetzt Platzhalter wie {partner} in Texten. */
export type TextFormatter = (state: GameState, text: string) => string;

export interface EventCatalog {
  list: readonly GameEvent[];
  byId: ReadonlyMap<string, GameEvent>;
  effectHandlers: EffectHandlers;
  conditionHandlers: ConditionHandlers;
  subjectResolver?: SubjectResolver;
  formatText?: TextFormatter;
  eventFilter?: EventFilter;
  year?: (state: GameState) => number;
  mortality?: (state: GameState, chance: number) => number;
}

/** Zusätzlicher Filter für die Zufallsziehung (z. B. in Haft nur Haft-Ereignisse). */
export type EventFilter = (state: GameState, event: GameEvent) => boolean;

export interface CatalogOptions {
  /** Zusatzeffekte, z. B. { grades: (state, value) => ... }. Nur registrierte Schlüssel sind in effects erlaubt. */
  effectHandlers?: EffectHandlers;
  /** Zusatzbedingungen, z. B. { job: (state, value) => ... }. Nur registrierte Schlüssel sind in conditions erlaubt. */
  conditionHandlers?: ConditionHandlers;
  subjectResolver?: SubjectResolver;
  formatText?: TextFormatter;
  eventFilter?: EventFilter;
  /** Kalenderjahr des Spiels, damit Ereignisse und Antworten mit ab nicht zu früh kommen. */
  year?: (state: GameState) => number;
  /** Verändert die Chance auf einen natürlichen Tod, z. B. durch eine Sonderregel. */
  mortality?: (state: GameState, chance: number) => number;
}

/** Prüft die Ereignisdaten und baut einen Katalog. Wirft bei Fehlern mit allen Meldungen auf einmal. */
export function createCatalog(data: unknown, options: CatalogOptions = {}): EventCatalog {
  const effectHandlers = options.effectHandlers ?? {};
  const conditionHandlers = options.conditionHandlers ?? {};
  const errors = validateEvents(data, {
    extraEffectKeys: Object.keys(effectHandlers),
    extraConditionKeys: Object.keys(conditionHandlers),
    allowSubject: !!options.subjectResolver,
  });
  if (errors.length > 0) throw new Error(`Ungültige Ereignisdaten:\n- ${errors.join('\n- ')}`);
  const list = data as GameEvent[];
  return {
    list,
    byId: new Map(list.map((e) => [e.id, e])),
    effectHandlers,
    conditionHandlers,
    subjectResolver: options.subjectResolver,
    formatText: options.formatText,
    eventFilter: options.eventFilter,
    year: options.year,
    mortality: options.mortality,
  };
}

export function conditionContext(catalog: EventCatalog, state: GameState): ConditionContext {
  return { state, handlers: catalog.conditionHandlers, year: catalog.year?.(state) };
}

/** Darf das Ereignis für diese Figur gezogen werden? ctx wird für Zusatzbedingungen gebraucht. */
export function isEligible(event: GameEvent, ch: Character, seen: readonly string[], ctx?: ConditionContext): boolean {
  if (event.once && seen.includes(event.id)) return false;
  if (event.cooldown && ctx) {
    const last = ctx.state.eventAges?.[event.id];
    if (last !== undefined && ch.age - last < event.cooldown) return false;
  }
  if (!checkConditions(event.conditions, ch, ctx)) return false;
  // Ein Auswahlereignis ohne eine einzige erlaubte Wahl wäre eine Sackgasse.
  if (event.choices && availableChoiceIndexes(event, ch, ctx).length === 0) return false;
  return true;
}

/** Alle erlaubten Antworten eines Ereignisses. Welche davon zu sehen sind, bestimmt pickChoices. */
export function availableChoiceIndexes(event: GameEvent, ch: Character, ctx?: ConditionContext): number[] {
  const open = (event.choices ?? []).flatMap((c, i) => (checkConditions(c.conditions, ch, ctx) ? [i] : []));
  const year = ctx?.year;
  if (year === undefined) return open;
  // Antworten aus einer späteren Zeit fallen weg, solange genug andere übrig sind.
  const fitting = open.filter((i) => (event.choices![i].ab ?? 0) <= year);
  return fitting.length >= Math.min(3, open.length) ? fitting : open;
}

/** Wirkungen, die eine Geschichte weiterführen. Führen Antworten verschieden weiter, bleibt jeder Weg wählbar. */
const STORY = new Set(['followUp', 'setFlags', 'clearFlags', 'subjectRole', 'breakUp', 'scene', 'jobOffer', 'adopt', 'joinOrg', 'leaveOrg', 'promote', 'pet', 'petGone', 'testament', 'custody', 'elternStop', 'arrest', 'jail', 'subjectLeaves', 'klassenrolle', 'legalCase', 'militaer']);

function branchOf(c: Choice): string {
  const parts = new Set<string>();
  for (const o of c.outcomes) {
    for (const [k, v] of Object.entries(o.effects ?? {})) {
      if (!STORY.has(k)) continue;
      const ids = k === 'followUp' ? [v].flat().map((f) => (f as { event: string }).event) : Array.isArray(v) ? v : [typeof v === 'string' ? v : ''];
      for (const id of ids) parts.add(`${k}:${id}`);
    }
  }
  return [...parts].sort().join();
}

const branchCache = new WeakMap<GameEvent, (string | undefined)[]>();

/** Zweig je Antwort. Zusatzantworten zählen nur mit, wenn sie einen ursprünglichen Weg weiterführen. */
function branches(event: GameEvent): (string | undefined)[] {
  let list = branchCache.get(event);
  if (!list) {
    const all = (event.choices ?? []).map(branchOf);
    const own = new Set(all.slice(0, event.extraFrom ?? all.length));
    list = own.size > 1 ? all.map((z) => (own.has(z) ? z : undefined)) : all.map(() => undefined);
    branchCache.set(event, list);
  }
  return list;
}

/** Die sichtbaren Antworten für ein Ereignis, das jetzt offen ist (merkt sie sich in state). */
export function pickChoices(event: GameEvent, state: GameState, ctx: ConditionContext): number[] {
  const zweig = branches(event);
  const from = event.extraFrom ?? Infinity;
  return pickPool(state, `e:${event.id}`, availableChoiceIndexes(event, state.character, ctx).map((i) => ({ i, zweig: zweig[i], neu: i >= from, besonders: !!event.choices![i].conditions })));
}

/**
 * Zieht gewichtet ein passendes Ereignis, oder null wenn keins passt. Mit state werden Zusatzbedingungen,
 * cooldown und beteiligte Personen berücksichtigt (state.subjectId wird dann gesetzt).
 */
export function drawEvent(catalog: EventCatalog, ch: Character, seen: readonly string[], rng: Rng, state?: GameState): GameEvent | null {
  const ctx = state ? conditionContext(catalog, state) : undefined;
  const filter = state && catalog.eventFilter;
  const year = ctx?.year ?? Infinity;
  let candidates = catalog.list.filter((e) => (e.weight ?? 1) > 0 && (e.ab ?? 0) <= year && (!filter || filter(state, e)) && isEligible(e, ch, seen, ctx));
  // Ereignisse mit Person: findet sich niemand, wird ohne dieses Ereignis neu gezogen.
  for (let tries = 0; tries < 8; tries++) {
    const idx = rng.weightedIndex(candidates.map((e) => (e.weight ?? 1) * repeatFactor(state, e)));
    if (idx < 0) return null;
    const event = candidates[idx];
    if (event.subject === undefined || !state) {
      if (state) state.subjectId = null;
      return event;
    }
    const subjectId = catalog.subjectResolver?.(state, event.subject, rng) ?? null;
    if (subjectId) {
      state.subjectId = subjectId;
      // Wahlbedingungen können von der Person abhängen, also erneut prüfen.
      if (!event.choices || availableChoiceIndexes(event, ch, ctx).length > 0) return event;
    }
    candidates = candidates.filter((e) => e !== event);
  }
  return null;
}

/**
 * Wiederholungsschutz: Jedes erlebte Mal senkt das Gewicht eines Ereignisses deutlich,
 * damit über ein ganzes Leben nicht dieselben Szenen immer wiederkommen.
 * Ereignisse mit sehr hohem Gewicht (Pflicht-Momente) sind ausgenommen.
 */
export const REPEAT_DAMPING = 0.35;
/** Höchstens so oft im Leben (wie bei den Geld-Entscheidungen), Pflicht-Momente ausgenommen. */
export const MAX_EVENT_REPEATS = 3;
export function repeatFactor(state: GameState | undefined, event: GameEvent): number {
  if (!state) return 1;
  // Alte Spielstände ohne Zähler: schon gesehen zählt als einmal.
  const n = state.eventCounts?.[event.id] ?? (state.seenEvents.includes(event.id) ? 1 : 0);
  if (n === 0 || (event.weight ?? 1) >= 50) return 1;
  if (n >= MAX_EVENT_REPEATS) return 0;
  return Math.pow(REPEAT_DAMPING, n);
}

export function formatText(catalog: EventCatalog, state: GameState, text: string): string {
  return catalog.formatText ? catalog.formatText(state, text) : text;
}

export function pickOutcome(outcomes: readonly Outcome[], rng: Rng): Outcome | null {
  const idx = rng.weightedIndex(outcomes.map((o) => o.chance ?? 1));
  return idx < 0 ? null : outcomes[idx];
}

// ---------- Validierung ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrArr = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

function checkKeys(obj: Record<string, unknown>, allowed: string[], where: string, errors: string[]) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(`${where}: unbekannter Schlüssel "${k}"`);
}

function validateAmount(v: unknown, where: string, errors: string[]) {
  const ok = isNum(v) || (Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) && v[0] <= v[1]);
  if (!ok) errors.push(`${where}: erwartet Zahl oder [min, max]`);
}

function validateRange(v: unknown, where: string, errors: string[]) {
  if (!isObj(v)) return void errors.push(`${where}: erwartet { min, max }`);
  checkKeys(v, ['min', 'max'], where, errors);
  if (v.min !== undefined && !isNum(v.min)) errors.push(`${where}.min: keine Zahl`);
  if (v.max !== undefined && !isNum(v.max)) errors.push(`${where}.max: keine Zahl`);
  if (isNum(v.min) && isNum(v.max) && v.min > v.max) errors.push(`${where}: min ist größer als max`);
}

function validateConditions(c: unknown, where: string, errors: string[], extraKeys: readonly string[]) {
  if (c === undefined) return;
  if (!isObj(c)) return void errors.push(`${where}: erwartet ein Objekt`);
  checkKeys(c, [...CORE_CONDITION_KEYS, ...extraKeys], where, errors);
  for (const k of ['minAge', 'maxAge'] as const) if (c[k] !== undefined && !isNum(c[k])) errors.push(`${where}.${k}: keine Zahl`);
  if (isNum(c.minAge) && isNum(c.maxAge) && c.minAge > c.maxAge) errors.push(`${where}: minAge ist größer als maxAge`);
  if (c.stats !== undefined) {
    if (!isObj(c.stats)) errors.push(`${where}.stats: erwartet ein Objekt`);
    else {
      checkKeys(c.stats, [...STAT_KEYS], `${where}.stats`, errors);
      for (const [k, r] of Object.entries(c.stats)) validateRange(r, `${where}.stats.${k}`, errors);
    }
  }
  if (c.money !== undefined) validateRange(c.money, `${where}.money`, errors);
  for (const k of ['flagsAll', 'flagsNone', 'flagsAny'] as const) if (c[k] !== undefined && !isStrArr(c[k])) errors.push(`${where}.${k}: erwartet string[]`);
  for (const k of ['inSchool', 'hasJob'] as const) if (c[k] !== undefined && typeof c[k] !== 'boolean') errors.push(`${where}.${k}: erwartet true/false`);
}

function validateEffects(e: unknown, where: string, errors: string[], extraKeys: readonly string[]) {
  if (e === undefined) return;
  if (!isObj(e)) return void errors.push(`${where}: erwartet ein Objekt`);
  checkKeys(e, [...CORE_EFFECT_KEYS, ...extraKeys], where, errors);
  if (e.stats !== undefined) {
    if (!isObj(e.stats)) errors.push(`${where}.stats: erwartet ein Objekt`);
    else {
      checkKeys(e.stats, [...STAT_KEYS], `${where}.stats`, errors);
      for (const [k, v] of Object.entries(e.stats)) validateAmount(v as Amount, `${where}.stats.${k}`, errors);
    }
  }
  if (e.money !== undefined) validateAmount(e.money, `${where}.money`, errors);
  for (const k of ['setFlags', 'clearFlags'] as const) if (e[k] !== undefined && !isStrArr(e[k])) errors.push(`${where}.${k}: erwartet string[]`);
  if (e.death !== undefined && typeof e.death !== 'string' && typeof e.death !== 'boolean') errors.push(`${where}.death: erwartet Text oder true/false`);
  if (e.followUp !== undefined) {
    const list = Array.isArray(e.followUp) ? e.followUp : [e.followUp];
    list.forEach((f, i) => {
      const w = `${where}.followUp[${i}]`;
      if (!isObj(f)) return void errors.push(`${w}: erwartet { event, inYears }`);
      checkKeys(f, ['event', 'inYears', 'keepSubject'], w, errors);
      if (typeof f.event !== 'string') errors.push(`${w}.event: fehlt`);
      else followUpRefs.push({ where: w, id: f.event });
      validateAmount(f.inYears, `${w}.inYears`, errors);
    });
  }
}

/** Sammelt Verweise auf Folgeereignisse während der Prüfung, damit unbekannte Ids auffallen. */
let followUpRefs: { where: string; id: string }[] = [];

function validateOutcomes(v: unknown, where: string, errors: string[], extraKeys: readonly string[]) {
  if (!Array.isArray(v) || v.length === 0) return void errors.push(`${where}: erwartet mindestens ein Ergebnis`);
  v.forEach((o, i) => {
    const w = `${where}[${i}]`;
    if (!isObj(o)) return void errors.push(`${w}: erwartet ein Objekt`);
    checkKeys(o, ['chance', 'text', 'effects'], w, errors);
    if (o.chance !== undefined && (!isNum(o.chance) || o.chance < 0)) errors.push(`${w}.chance: erwartet Zahl >= 0`);
    if (o.text !== undefined && typeof o.text !== 'string') errors.push(`${w}.text: kein Text`);
    validateEffects(o.effects, `${w}.effects`, errors, extraKeys);
  });
}

export interface ValidateOptions {
  /** Zusätzlich erlaubte Schlüssel in effects (Werte prüft dann das jeweilige Modul). */
  extraEffectKeys?: readonly string[];
  /** Zusätzlich erlaubte Schlüssel in conditions. */
  extraConditionKeys?: readonly string[];
  /** Ist ein SubjectResolver registriert, darf ein Ereignis subject haben. */
  allowSubject?: boolean;
}

/** Gibt eine Liste lesbarer Fehlermeldungen zurück (leer = alles gut). */
export function validateEvents(data: unknown, options: ValidateOptions = {}): string[] {
  const errors: string[] = [];
  const extraKeys = options.extraEffectKeys ?? [];
  const condKeys = options.extraConditionKeys ?? [];
  if (!Array.isArray(data)) return ['Ereignisdaten: erwartet ein Array'];
  followUpRefs = [];
  const ids = new Set<string>();
  data.forEach((ev, i) => {
    const where = isObj(ev) && typeof ev.id === 'string' ? `Ereignis "${ev.id}"` : `Ereignis [${i}]`;
    if (!isObj(ev)) return void errors.push(`${where}: erwartet ein Objekt`);
    checkKeys(ev, ['id', 'title', 'text', 'emoji', 'conditions', 'weight', 'once', 'cooldown', 'subject', 'choices', 'extraFrom', 'outcomes', 'ab'], where, errors);
    if (ev.cooldown !== undefined && (!isNum(ev.cooldown) || ev.cooldown < 0)) errors.push(`${where}.cooldown: erwartet Zahl >= 0`);
    if (ev.subject !== undefined && !options.allowSubject) errors.push(`${where}.subject: kein SubjectResolver registriert`);
    if (ev.emoji !== undefined && (typeof ev.emoji !== 'string' || ev.emoji === '')) errors.push(`${where}.emoji: erwartet ein Emoji`);
    if (typeof ev.id !== 'string' || ev.id === '') errors.push(`${where}: id fehlt`);
    else if (ids.has(ev.id)) errors.push(`${where}: id doppelt`);
    else ids.add(ev.id);
    if (typeof ev.title !== 'string') errors.push(`${where}: title fehlt`);
    if (typeof ev.text !== 'string') errors.push(`${where}: text fehlt`);
    if (ev.weight !== undefined && (!isNum(ev.weight) || ev.weight < 0)) errors.push(`${where}.weight: erwartet Zahl >= 0`);
    if (ev.once !== undefined && typeof ev.once !== 'boolean') errors.push(`${where}.once: erwartet true/false`);
    validateConditions(ev.conditions, `${where}.conditions`, errors, condKeys);
    const hasChoices = ev.choices !== undefined;
    const hasOutcomes = ev.outcomes !== undefined;
    if (hasChoices === hasOutcomes) errors.push(`${where}: braucht entweder choices oder outcomes (genau eins von beiden)`);
    if (hasOutcomes) validateOutcomes(ev.outcomes, `${where}.outcomes`, errors, extraKeys);
    if (hasChoices) {
      if (!Array.isArray(ev.choices) || ev.choices.length === 0) errors.push(`${where}.choices: erwartet mindestens eine Wahl`);
      else {
        const choiceIds = new Set<string>();
        ev.choices.forEach((c, j) => {
          const w = `${where}.choices[${j}]`;
          if (!isObj(c)) return void errors.push(`${w}: erwartet ein Objekt`);
          checkKeys(c, ['id', 'label', 'conditions', 'outcomes', 'ab'], w, errors);
          if (typeof c.label !== 'string') errors.push(`${w}: label fehlt`);
          if (c.id !== undefined) {
            if (typeof c.id !== 'string') errors.push(`${w}.id: kein Text`);
            else if (choiceIds.has(c.id)) errors.push(`${w}.id: doppelt`);
            else choiceIds.add(c.id);
          }
          validateConditions(c.conditions, `${w}.conditions`, errors, condKeys);
          validateOutcomes(c.outcomes, `${w}.outcomes`, errors, extraKeys);
        });
      }
    }
  });
  for (const ref of followUpRefs) if (!ids.has(ref.id)) errors.push(`${ref.where}: unbekanntes Ereignis "${ref.id}"`);
  followUpRefs = [];
  return errors;
}
