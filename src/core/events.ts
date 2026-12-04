import { checkConditions } from './conditions';
import type { Rng } from './rng';
import { CORE_EFFECT_KEYS, type EffectHandlers } from './effects';
import { STAT_KEYS, type Amount, type Character, type Conditions, type GameEvent, type Outcome } from './types';

export interface EventCatalog {
  list: readonly GameEvent[];
  byId: ReadonlyMap<string, GameEvent>;
  effectHandlers: EffectHandlers;
}

export interface CatalogOptions {
  /** Zusatzeffekte, z. B. { grades: (state, value) => ... }. Nur registrierte Schlüssel sind in effects erlaubt. */
  effectHandlers?: EffectHandlers;
}

/** Prüft die Ereignisdaten und baut einen Katalog. Wirft bei Fehlern mit allen Meldungen auf einmal. */
export function createCatalog(data: unknown, options: CatalogOptions = {}): EventCatalog {
  const effectHandlers = options.effectHandlers ?? {};
  const errors = validateEvents(data, { extraEffectKeys: Object.keys(effectHandlers) });
  if (errors.length > 0) throw new Error(`Ungültige Ereignisdaten:\n- ${errors.join('\n- ')}`);
  const list = data as GameEvent[];
  return { list, byId: new Map(list.map((e) => [e.id, e])), effectHandlers };
}

/** Darf das Ereignis für diese Figur gezogen werden? */
export function isEligible(event: GameEvent, ch: Character, seen: readonly string[]): boolean {
  if (event.once && seen.includes(event.id)) return false;
  if (!checkConditions(event.conditions, ch)) return false;
  // Ein Auswahlereignis ohne eine einzige erlaubte Wahl wäre eine Sackgasse.
  if (event.choices && availableChoiceIndexes(event, ch).length === 0) return false;
  return true;
}

export function availableChoiceIndexes(event: GameEvent, ch: Character): number[] {
  return (event.choices ?? []).flatMap((c, i) => (checkConditions(c.conditions, ch) ? [i] : []));
}

/** Zieht gewichtet ein passendes Ereignis, oder null wenn keins passt. */
export function drawEvent(catalog: EventCatalog, ch: Character, seen: readonly string[], rng: Rng): GameEvent | null {
  const candidates = catalog.list.filter((e) => isEligible(e, ch, seen));
  const idx = rng.weightedIndex(candidates.map((e) => e.weight ?? 1));
  return idx < 0 ? null : candidates[idx];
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

function validateConditions(c: unknown, where: string, errors: string[]) {
  if (c === undefined) return;
  if (!isObj(c)) return void errors.push(`${where}: erwartet ein Objekt`);
  const keys: (keyof Conditions)[] = ['minAge', 'maxAge', 'stats', 'money', 'flagsAll', 'flagsNone', 'inSchool', 'hasJob'];
  checkKeys(c, keys, where, errors);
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
  for (const k of ['flagsAll', 'flagsNone'] as const) if (c[k] !== undefined && !isStrArr(c[k])) errors.push(`${where}.${k}: erwartet string[]`);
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
}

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
}

/** Gibt eine Liste lesbarer Fehlermeldungen zurück (leer = alles gut). */
export function validateEvents(data: unknown, options: ValidateOptions = {}): string[] {
  const errors: string[] = [];
  const extraKeys = options.extraEffectKeys ?? [];
  if (!Array.isArray(data)) return ['Ereignisdaten: erwartet ein Array'];
  const ids = new Set<string>();
  data.forEach((ev, i) => {
    const where = isObj(ev) && typeof ev.id === 'string' ? `Ereignis "${ev.id}"` : `Ereignis [${i}]`;
    if (!isObj(ev)) return void errors.push(`${where}: erwartet ein Objekt`);
    checkKeys(ev, ['id', 'title', 'text', 'emoji', 'conditions', 'weight', 'once', 'choices', 'outcomes'], where, errors);
    if (ev.emoji !== undefined && (typeof ev.emoji !== 'string' || ev.emoji === '')) errors.push(`${where}.emoji: erwartet ein Emoji`);
    if (typeof ev.id !== 'string' || ev.id === '') errors.push(`${where}: id fehlt`);
    else if (ids.has(ev.id)) errors.push(`${where}: id doppelt`);
    else ids.add(ev.id);
    if (typeof ev.title !== 'string') errors.push(`${where}: title fehlt`);
    if (typeof ev.text !== 'string') errors.push(`${where}: text fehlt`);
    if (ev.weight !== undefined && (!isNum(ev.weight) || ev.weight < 0)) errors.push(`${where}.weight: erwartet Zahl >= 0`);
    if (ev.once !== undefined && typeof ev.once !== 'boolean') errors.push(`${where}.once: erwartet true/false`);
    validateConditions(ev.conditions, `${where}.conditions`, errors);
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
          checkKeys(c, ['id', 'label', 'conditions', 'outcomes'], w, errors);
          if (typeof c.label !== 'string') errors.push(`${w}: label fehlt`);
          if (c.id !== undefined) {
            if (typeof c.id !== 'string') errors.push(`${w}.id: kein Text`);
            else if (choiceIds.has(c.id)) errors.push(`${w}.id: doppelt`);
            else choiceIds.add(c.id);
          }
          validateConditions(c.conditions, `${w}.conditions`, errors);
          validateOutcomes(c.outcomes, `${w}.outcomes`, errors, extraKeys);
        });
      }
    }
  });
  return errors;
}
