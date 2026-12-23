import { Rng } from '../core';
import { allChallenges, CHALLENGE_LEVELS, type ChallengeDef, type ChallengeLevel } from './registry';

/*
 * Wöchentliche Challenges: Jede Kalenderwoche (Montag bis Sonntag, Ortszeit) gibt es je eine leichte, mittlere und
 * schwere Challenge. Die Auswahl hängt nur von der Woche ab (Seed), ist also auf jedem Gerät gleich.
 * Innerhalb eines Durchlaufs durch den Pool wiederholt sich keine Challenge.
 */

const DAY = 86_400_000;
/** Montag, 5. Januar 1970: Woche 0. */
const EPOCH_MONDAY = Date.UTC(1970, 0, 5);

/** Tage seit 1970 nach Ortszeit (Datum ohne Uhrzeit). */
export function localDay(now: Date): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY);
}

export interface WeekInfo {
  /** Laufende Nummer der Woche seit 1970 (Montag als Wochenbeginn). */
  index: number;
  /** Schlüssel für die Sammlung, z. B. "w2919". */
  key: string;
  /** Kalenderwoche nach ISO 8601. */
  isoWeek: number;
  /** Montag der Woche (Ortszeit, 0 Uhr). */
  start: Date;
  /** Ganze Tage bis zur nächsten Woche (1 bis 7). */
  daysLeft: number;
}

export function weekInfo(now: Date = new Date()): WeekInfo {
  const day = localDay(now);
  const index = Math.floor((day * DAY - EPOCH_MONDAY) / (7 * DAY));
  const mondayDay = Math.floor(EPOCH_MONDAY / DAY) + index * 7;
  const monday = new Date(mondayDay * DAY);
  const start = new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate());
  // ISO-Woche: Woche mit dem Donnerstag.
  const thursday = new Date((mondayDay + 3) * DAY);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const isoWeek = Math.floor((thursday.getTime() - yearStart) / DAY / 7) + 1;
  return { index, key: `w${index}`, isoWeek, start, daysLeft: mondayDay + 7 - day };
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function shuffled<T>(items: T[], seed: number): T[] {
  const rng = new Rng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Die Challenge einer Stufe für eine Woche. */
export function challengeFor(level: ChallengeLevel, weekIndex: number): ChallengeDef | undefined {
  const pool = allChallenges().filter((c) => c.level === level).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (pool.length === 0) return undefined;
  const cycle = Math.floor(weekIndex / pool.length);
  return shuffled(pool, hash(`${level}:${cycle}`))[((weekIndex % pool.length) + pool.length) % pool.length];
}

/** Die drei Challenges der Woche (leicht, mittel, schwer). */
export function weeklyChallenges(now: Date = new Date()): ChallengeDef[] {
  const { index } = weekInfo(now);
  return CHALLENGE_LEVELS.map((lvl) => challengeFor(lvl, index)).filter((c): c is ChallengeDef => !!c);
}
