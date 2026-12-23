/* Leben des Tages: eigene Ergebnisse, Ergebnisse von anderen und das geparkte normale Leben. */
import type { GameState } from '../core';
import type { DailyResult } from '../meta';
import { parseSave } from './storage';

const KEY = 'bytelife.tag.v1';
const PARKED = 'bytelife.geparkt.v1';
/** So viele Tage bleiben Ergebnisse gespeichert. */
const KEEP = 60;

export interface DailyBook {
  /** Name der Person am Gerät. */
  name: string;
  /** Eigenes Ergebnis je Tag. Der erste Durchgang zählt. */
  own: DailyResult[];
  friends: DailyResult[];
}

export function loadDaily(): DailyBook {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DailyBook>;
    return { name: typeof d.name === 'string' ? d.name : '', own: Array.isArray(d.own) ? d.own : [], friends: Array.isArray(d.friends) ? d.friends : [] };
  } catch {
    return { name: '', own: [], friends: [] };
  }
}

export function saveDaily(book: DailyBook): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch { /* ohne Speicher gilt es nur bis zum Neuladen */ }
}

export const addOwn = (b: DailyBook, r: DailyResult): DailyBook => (b.own.some((x) => x.nr === r.nr) ? b : { ...b, own: [r, ...b.own].slice(0, KEEP) });

/** Ergebnis von jemand anderem eintragen. Dieselbe Person am selben Tag ersetzt ihr altes, der eigene Link zählt nicht. */
export const addFriend = (b: DailyBook, r: DailyResult): DailyBook =>
  b.own.some((x) => x.nr === r.nr && x.eur === r.eur && x.parts.join() === r.parts.join()) ? b : ({ ...b, friends: [r, ...b.friends.filter((x) => x.nr !== r.nr || x.name !== r.name)].slice(0, KEEP * 4) });

/** Das normale Leben wartet, solange ein Leben des Tages läuft. false = passte nicht in den Speicher. */
export function park(state: GameState): boolean {
  try {
    localStorage.setItem(PARKED, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function parked(): GameState | null {
  try {
    const raw = localStorage.getItem(PARKED);
    const r = raw ? parseSave(raw) : null;
    return r?.ok ? r.state : null;
  } catch {
    return null;
  }
}

export function clearParked(): void {
  try {
    localStorage.removeItem(PARKED);
  } catch { /* nichts zu tun */ }
}

/** Code aus einem geteilten Link (#tag=…) holen und die Adresse aufräumen. */
export function takeSharedCode(): string | null {
  if (typeof location === 'undefined') return null;
  const m = /^#tag=(.+)$/.exec(location.hash);
  if (!m) return null;
  window.history.replaceState(window.history.state, '', location.pathname + location.search);
  return m[1];
}
