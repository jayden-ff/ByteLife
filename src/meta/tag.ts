/*
 * Leben des Tages: Alle starten am selben Tag mit derselben Figur (Seed, Land, Familie). Ohne Server: Am Ende gibt es
 * Punkte, und das Ergebnis samt Jahresringen steckt in einem kurzen Code, den man als Link verschickt.
 */
import { Rng, type GameState } from '../core';
import { randomJahrgang, statSeries, type FamilyWealth, type StartOptions } from '../life';
import { tr } from '../i18n';
import { WORLD } from '../world';
import { metaContext, peekAchievements } from './achievements';
import { hash, localDay, shuffled } from './challenges';
import { metricValue } from './conditions';

/** 23. Dezember 2026 ist Tag 1. */
const FIRST_DAY = Date.UTC(2026, 11, 23) / 86_400_000;
const PART_MAX = 200;
const MAX_NAME = 20;
const MAX_RINGS = 140;

/** Nummer des heutigen Lebens. */
export const dailyNr = (now: Date = new Date()): number => localDay(now) - FIRST_DAY + 1;

export const dailyDate = (nr: number): Date => {
  const d = new Date((FIRST_DAY + nr - 1) * 86_400_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/** Startbedingungen eines Tages. Hängt nur von der Nummer ab, ist also auf jedem Gerät gleich. */
export function dailyStart(nr: number): StartOptions & { seed: number; countryId: string; wealth: FamilyWealth } {
  const seed = hash(`tag:${nr}`);
  const ids = WORLD.countries.map((c) => c.id).sort();
  const at = nr - 1;
  const cycle = Math.floor(at / ids.length);
  const countryId = shuffled(ids, hash(`tagesland164:${cycle}`))[((at % ids.length) + ids.length) % ids.length];
  const wealth = (['arm', 'mittel', 'wohlhabend', 'reich'] as const)[new Rng(hash(`tagesgeld164:${nr}`)).weightedIndex([50, 20, 12, 18])];
  return { seed, countryId, wealth, royal: false, jahrgang: randomJahrgang(hash(`tagesjahr:${nr}`)) };
}

export const WEALTH_LABEL: Record<FamilyWealth, string> = { arm: tr`arm`, mittel: tr`ganz normal`, wohlhabend: tr`wohlhabend`, reich: tr`steinreich` };

/** Nummer des Tages, falls dieses Leben ein Leben des Tages ist. */
export const dailyOf = (state: GameState): number | null => (typeof state.extra.tag === 'number' ? state.extra.tag : null);

export const DAILY_PARTS = [tr`Alter`, tr`Geld`, tr`Glück`, tr`Menschen`, tr`Erfolge`];

/** Glück (0 bis 9) und Zahl der Erlebnisse (0 bis 5) je Lebensjahr. */
export type DailyRing = [mood: number, count: number];

export interface DailyResult {
  nr: number;
  /** Name der Person am Gerät, nicht der Figur. */
  name: string;
  /** Punkte je Teil in der Reihenfolge von DAILY_PARTS, je 0 bis 200. */
  parts: number[];
  /** Höchstes Vermögen in Euro. */
  eur: number;
  rings: DailyRing[];
}

export const dailyScore = (r: DailyResult): number => r.parts.reduce((a, b) => a + b, 0);

/** Stimmung und Erlebnisse je Jahr, Grundlage der Lebensscheibe. */
export function lifeYears(state: GameState): { mood: number; count: number }[] {
  const { character } = state;
  const s = statSeries(state, 'happiness');
  const mood = new Map(s.ages.map((a, i) => [a, s.values[i]]));
  const count = new Map<number, number>();
  for (const e of character.log) count.set(e.age, (count.get(e.age) ?? 0) + 1);
  let last = 60;
  return Array.from({ length: character.age + 1 }, (_, age) => {
    last = age === character.age ? character.stats.happiness : mood.get(age) ?? last;
    return { mood: last, count: Math.min(5, count.get(age) ?? 0) };
  });
}

/** Ergebnis eines beendeten Lebens: fünf Teile zu je höchstens 200 Punkten. */
export function dailyResult(state: GameState, content: unknown, nr: number): DailyResult {
  const ctx = metaContext(state, content);
  const m = (id: string) => metricValue(ctx, id);
  const years = lifeYears(state);
  const eur = Math.max(0, Math.round(m('peakMoneyEur')));
  const clamp = (n: number) => Math.round(Math.max(0, Math.min(PART_MAX, n)));
  return {
    nr,
    name: '',
    parts: [
      clamp(state.character.age * 2),
      // Je Verzehnfachung ab 1.000 Euro 40 Punkte: 1 Million sind 120, 100 Millionen 200.
      clamp((Math.log10(Math.max(1, eur)) - 3) * 40),
      // Die meisten Leben liegen im Schnitt zwischen 60 und 95, der Abstand soll zählen.
      clamp((years.reduce((sum, y) => sum + y.mood, 0) / years.length - 50) * 4),
      clamp(m('children') * 25 + m('marriageYears') + m('closeFriends') * 15 + m('familyBond') / 4),
      clamp(Object.keys(peekAchievements(state)?.unlocked ?? {}).length * 2),
    ],
    eur,
    rings: years.map((y) => [Math.min(9, Math.floor(y.mood / 10)), y.count]),
  };
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Ergebnis als kurzer Text für den Link: Nummer, Punkte, Vermögen, Ringe, Name. */
export function encodeDaily(r: DailyResult): string {
  const rings = r.rings.slice(0, MAX_RINGS).map(([mood, count]) => CHARS[mood * 6 + count]).join('');
  return [r.nr.toString(36), r.parts.map((p) => p.toString(36)).join('-'), r.eur.toString(36), rings, encodeURIComponent([...r.name].slice(0, MAX_NAME).join('')).replace(/\./g, '%2E')].join('.');
}

/** Liest einen Code oder einen ganzen Text mit Link. null, wenn nichts Brauchbares drinsteht. */
export function decodeDaily(text: string): DailyResult | null {
  const m = /([0-9a-z]{1,6})\.([0-9a-z]{1,2}(?:-[0-9a-z]{1,2}){4})\.([0-9a-z]{1,11})\.([A-Za-z0-9]{1,140})\.([^\s.]*)/.exec(text);
  if (!m) return null;
  const nr = parseInt(m[1], 36);
  const parts = m[2].split('-').map((p) => parseInt(p, 36));
  const eur = parseInt(m[3], 36);
  if (nr < 1 || nr > 100_000 || parts.some((p) => p > PART_MAX) || !Number.isSafeInteger(eur)) return null;
  const rings: DailyRing[] = [];
  for (const c of m[4]) {
    const n = CHARS.indexOf(c);
    if (n > 59) return null;
    rings.push([Math.floor(n / 6), n % 6]);
  }
  let name = '';
  try {
    name = [...decodeURIComponent(m[5])].slice(0, MAX_NAME).join('').trim();
  } catch { /* unlesbarer Name: ohne weiter */ }
  return { nr, name: name || tr`Jemand`, parts, eur, rings };
}
