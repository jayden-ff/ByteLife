import { numberLocale, tr } from '../i18n';
import { clampStat, Rng, type GameState, type StatKey } from '../core';
import { formatLocalMoney, hasWorld } from '../world';
import type { LifeData } from './types';

/** Gemeinsame Helfer der Lebensmodule. Alle verändern den übergebenen Zustand direkt. */

export const clone = (s: GameState): GameState => structuredClone(s);

export function life(state: GameState): LifeData {
  const data = state.extra.life as LifeData | undefined;
  if (!data) throw new Error('Kein Lebensmodul im Spielstand. Wurde startLife() benutzt?');
  return data;
}

export function hasFlag(state: GameState, flag: string): boolean {
  return state.character.flags.includes(flag);
}

export function setFlag(state: GameState, flag: string, on: boolean) {
  const flags = state.character.flags;
  const has = flags.includes(flag);
  if (on && !has) flags.push(flag);
  if (!on && has) state.character.flags = flags.filter((f) => f !== flag);
}

export function log(state: GameState, text: string, age = state.character.age) {
  state.character.log.push({ age, text });
}

export function addStat(state: GameState, key: StatKey, delta: number) {
  state.character.stats[key] = clampStat(state.character.stats[key] + delta);
}

/** Führt fn mit einem Rng aus, der am Spielstand hängt, und speichert dessen Zustand zurück. */
export function withRng<T>(state: GameState, fn: (rng: Rng) => T): T {
  const rng = new Rng(state.rngState);
  const result = fn(rng);
  state.rngState = rng.state;
  return result;
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Betrag in der Währung der Figur (mit Spielstand) oder in Euro. */
export function formatMoney(value: number, state?: GameState): string {
  if (state && hasWorld(state)) return formatLocalMoney(state, Math.round(value));
  return `${Math.round(value).toLocaleString(numberLocale())} €`;
}

/** Dauer mit richtiger Einzahl: „1 Jahr“, „3 Jahre“. */
export const jahre = (n: number): string => (n === 1 ? tr`1 Jahr` : tr`${n} Jahre`);
export const monate = (n: number): string => (n === 1 ? tr`1 Monat` : tr`${n} Monate`);

/** Aktion einmal pro Lebensjahr: true, wenn sie noch frei war (und markiert sie). */
export function useYearlySlot(state: GameState, key: string): boolean {
  const l = life(state);
  if (l.actionsThisYear.includes(key)) return false;
  l.actionsThisYear.push(key);
  return true;
}

/** Fester Streuwert aus Text, z. B. als Seed für einen eigenen Rng, der den Seed-Zufall des Lebens nicht verschiebt. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Runde Beträge für Angebote und Preise: drei gültige Stellen. */
export function niceMoney(v: number): number {
  const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(v)))) - 2);
  return Math.round(v / m) * m;
}
