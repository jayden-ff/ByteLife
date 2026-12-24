/*
 * Duell und Einzelleben nebeneinander: Es läuft immer nur eins im normalen Spielstand (storage.ts), das andere wartet
 * hier. Erst wird das neue Ziel geschrieben, dann das alte gelöscht, damit ein Abbruch nie ein Leben kostet.
 */
import type { GameState } from '../core';
import { duell, peekDuell } from '../life';
import { parseSave } from './storage';

/** Ein pausiertes Duell. */
const DUELL = 'bytelife.duell.v1';
/** Das Einzelleben, das während eines Duells wartet. */
const SOLO = 'bytelife.solo.v1';

export type Fach = 'duell' | 'solo';
const KEYS: Record<Fach, string> = { duell: DUELL, solo: SOLO };

/** false = passte nicht in den Speicher. */
export function weglegen(fach: Fach, state: GameState): boolean {
  try {
    localStorage.setItem(KEYS[fach], JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function wartend(fach: Fach): GameState | null {
  try {
    const raw = localStorage.getItem(KEYS[fach]);
    const r = raw ? parseSave(raw) : null;
    return r?.ok && !!peekDuell(r.state) === (fach === 'duell') ? r.state : null;
  } catch {
    return null;
  }
}

export function leeren(fach: Fach): void {
  try {
    localStorage.removeItem(KEYS[fach]);
  } catch { /* nichts zu tun */ }
}

/** „Greta und Paul“, für Menü und Start. */
export const duellNamen = (state: GameState): [string, string] => duell(state).brief.map((b) => b.firstName) as [string, string];
