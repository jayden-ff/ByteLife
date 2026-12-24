import type { GameState } from '../core';
import { tr } from '../i18n';
import { metaContext, peekAchievements, safeTest } from './achievements';
import { weekInfo, weeklyChallenges } from './challenges';
import {
  achievementById,
  ALBUM_ITEM_POINTS,
  allAlbums,
  allRanks,
  CHALLENGE_POINTS,
  challengeById,
  getMetric,
  PERFECT_WEEK_POINTS,
  RARITY_POINTS,
  type ChallengeLevel,
  type MetaContext,
  type MetricUnit,
  type RankDef,
  type Rarity,
} from './registry';

/*
 * Sammlung über alle Leben: freigeschaltete Erfolge, Sammelalben, geschaffte Wochen-Challenges, Rekorde und Rang.
 * Reines JSON, gespeichert in src/app/collection-storage.ts. syncCollection gleicht sie nach jedem Schritt mit dem
 * laufenden Leben ab und meldet, was neu ist (für Hinweise in der Oberfläche).
 */

export interface CollectedAchievement {
  /** Datum der ersten Freischaltung (JJJJ-MM-TT). */
  first: string;
  /** In wie vielen Leben freigeschaltet. */
  times: number;
  /** Name der Figur beim ersten Mal und ihr Alter. */
  name: string;
  age: number;
}

export interface RecordEntry {
  value: number;
  name: string;
  date: string;
}

export interface Collection {
  version: 1;
  achievements: Record<string, CollectedAchievement>;
  albums: Record<string, string[]>;
  /** Wochen-Schlüssel (z. B. "w2919") → geschaffte Challenge-Ids. */
  challenges: Record<string, string[]>;
  records: Record<string, RecordEntry>;
  /** Beendete Leben. */
  lives: number;
  /** Laufendes Leben: schon übernommene Erfolge und ob sein Ende schon gezählt ist. */
  current?: { key: string; ids: string[]; ended?: boolean };
  /** Leben, die gerade pausieren (Duell zu zweit, Leben des Tages): Geht es weiter, zählt nichts doppelt. */
  paused?: { key: string; ids: string[]; ended?: boolean }[];
}

export type MetaEvent =
  | { kind: 'achievement'; id: string; emoji: string; title: string; rarity: Rarity; points: number; isNew: boolean }
  | { kind: 'challenge'; id: string; emoji: string; title: string; level: ChallengeLevel; points: number }
  | { kind: 'perfectWeek'; points: number }
  | { kind: 'rank'; emoji: string; title: string }
  | { kind: 'record'; id: string; emoji: string; title: string; value: number; unit: MetricUnit }
  /** Viele Erfolge auf einmal (nur für die Anzeige zusammengefasst). */
  | { kind: 'bulk'; count: number; points: number; emojis: string[] };

export function emptyCollection(): Collection {
  return { version: 1, achievements: {}, albums: {}, challenges: {}, records: {}, lives: 0 };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Zwei Sammlungen vereinen (Import): alles Freigeschaltete bleibt, bei Rekorden zählt der bessere. null = unbrauchbar. */
export function mergeCollection(own: Collection, incoming: unknown): Collection | null {
  if (!isObj(incoming) || incoming.version !== 1) return null;
  const out: Collection = structuredClone(own);
  for (const [id, raw] of Object.entries(isObj(incoming.achievements) ? incoming.achievements : {})) {
    if (!isObj(raw) || typeof raw.first !== 'string' || typeof raw.name !== 'string' || !Number.isFinite(raw.age) || !Number.isFinite(raw.times)) continue;
    const a = raw as unknown as CollectedAchievement;
    const mine = out.achievements[id];
    const first = mine && mine.first <= a.first ? mine : a;
    out.achievements[id] = { first: first.first, name: first.name, age: first.age, times: Math.max(mine?.times ?? 0, a.times) };
  }
  for (const key of ['albums', 'challenges'] as const) {
    for (const [id, list] of Object.entries(isObj(incoming[key]) ? incoming[key] : {})) {
      out[key][id] = [...new Set([...(out[key][id] ?? []), ...texts(list)])];
    }
  }
  for (const [id, raw] of Object.entries(isObj(incoming.records) ? incoming.records : {})) {
    if (!isObj(raw) || !Number.isFinite(raw.value) || typeof raw.name !== 'string' || typeof raw.date !== 'string') continue;
    const r = raw as unknown as RecordEntry;
    if (!out.records[id] || r.value > out.records[id].value) out.records[id] = { value: r.value, name: r.name, date: r.date };
  }
  if (Number.isFinite(incoming.lives)) out.lives = Math.max(out.lives, incoming.lives as number);
  // Das laufende Leben kommt aus derselben Datei: schon gezählte Erfolge nicht doppelt zählen.
  const cur = incoming.current;
  if (isObj(cur) && typeof cur.key === 'string') out.current = { key: cur.key, ids: texts(cur.ids), ...(cur.ended === true ? { ended: true } : {}) };
  return out;
}

/** Ein Leben eindeutig erkennen (auch beim Weiterspielen als Kind). */
export function lifeKey(state: GameState): string {
  const gen = (state.extra.dynasty as { generation?: number } | undefined)?.generation ?? 1;
  return `${state.seed}:${gen}:${state.character.firstName}`;
}

const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------------------------------------------------------------------------
// Rekorde

export interface RecordDef {
  id: string;
  emoji: string;
  title: string;
  unit: MetricUnit;
  value: (ctx: MetaContext) => number;
}

const metricOf = (id: string) => (ctx: MetaContext) => getMetric(id)?.fn(ctx) ?? 0;

export const RECORDS: RecordDef[] = [
  { id: 'alter', emoji: '🧓', title: tr`Ältestes Leben`, unit: 'years', value: metricOf('age') },
  { id: 'vermoegen', emoji: '💰', title: tr`Größtes Vermögen`, unit: 'eur', value: metricOf('peakMoneyEur') },
  { id: 'verdienst', emoji: '💼', title: tr`Höchster Lebensverdienst`, unit: 'eur', value: metricOf('lifetimeEarningsEur') },
  { id: 'kinder', emoji: '👶', title: tr`Meiste Kinder`, unit: 'count', value: metricOf('children') },
  { id: 'erfolge', emoji: '🏆', title: tr`Meiste Erfolge in einem Leben`, unit: 'count', value: (c) => Object.keys(peekAchievements(c.state)?.unlocked ?? {}).length },
  { id: 'generation', emoji: '🌳', title: tr`Längste Dynastie`, unit: 'count', value: metricOf('generation') },
];

// ---------------------------------------------------------------------------
// Punkte und Rang

export interface Points {
  total: number;
  achievements: number;
  challenges: number;
  albums: number;
}

export function collectionPoints(c: Collection): Points {
  let achievements = 0;
  for (const id of Object.keys(c.achievements)) {
    const def = achievementById(id);
    if (def) achievements += RARITY_POINTS[def.rarity];
  }
  let challenges = 0;
  for (const ids of Object.values(c.challenges)) {
    for (const id of ids) challenges += CHALLENGE_POINTS[challengeById(id)?.level ?? 'mittel'];
    if (ids.length >= 3) challenges += PERFECT_WEEK_POINTS;
  }
  const albums = Object.values(c.albums).reduce((s, list) => s + list.length, 0) * ALBUM_ITEM_POINTS;
  return { total: achievements + challenges + albums, achievements, challenges, albums };
}

export interface RankInfo {
  rank: RankDef;
  next: RankDef | null;
  /** Anteil bis zum nächsten Rang (0 bis 1). */
  share: number;
  points: number;
  /** 1 = erster Rang. */
  level: number;
}

export function rankFor(points: number): RankInfo {
  const ranks = allRanks();
  if (ranks.length === 0) return { rank: { id: 'none', emoji: '🌱', title: '', points: 0 }, next: null, share: 0, points, level: 1 };
  let i = 0;
  while (i + 1 < ranks.length && points >= ranks[i + 1].points) i++;
  const rank = ranks[i];
  const next = ranks[i + 1] ?? null;
  const share = next ? (points - rank.points) / (next.points - rank.points) : 1;
  return { rank, next, share: Math.max(0, Math.min(1, share)), points, level: i + 1 };
}

// ---------------------------------------------------------------------------
// Abgleich mit dem laufenden Leben

/**
 * Übernimmt neue Erfolge, Albumeinträge, geschaffte Challenges und (am Lebensende) Rekorde in die Sammlung.
 * Gibt die alte Sammlung unverändert zurück, wenn sich nichts geändert hat.
 */
export function syncCollection(prev: Collection, state: GameState, content: unknown, now: Date = new Date()): { collection: Collection; events: MetaEvent[] } {
  if (!state.extra.life) return { collection: prev, events: [] };
  const events: MetaEvent[] = [];
  const next: Collection = structuredClone(prev);
  let changed = false;
  const key = lifeKey(state);
  if (next.current?.key !== key) {
    const known = [...(next.current ? [next.current] : []), ...(next.paused ?? [])];
    next.current = known.find((x) => x.key === key) ?? { key, ids: [] };
    next.paused = known.filter((x) => x.key !== key).slice(0, 4);
    changed = true;
  }
  const cur = next.current!;
  const ch = state.character;
  const today = isoDate(now);
  const rankBefore = rankFor(collectionPoints(prev).total);

  // Erfolge
  const unlocked = peekAchievements(state)?.unlocked ?? {};
  for (const [id, age] of Object.entries(unlocked)) {
    if (cur.ids.includes(id)) continue;
    cur.ids.push(id);
    changed = true;
    const def = achievementById(id);
    if (!def) continue;
    const had = next.achievements[id];
    if (had) had.times += 1;
    else next.achievements[id] = { first: today, times: 1, name: `${ch.firstName} ${ch.lastName}`, age };
    events.push({ kind: 'achievement', id, emoji: def.emoji, title: def.title, rarity: def.rarity, points: RARITY_POINTS[def.rarity], isNew: !had });
  }

  // Alben
  const ctx = metaContext(state, content);
  for (const album of allAlbums()) {
    let got: string[] = [];
    try {
      got = album.collect(ctx);
    } catch {
      got = [];
    }
    const list = (next.albums[album.id] ??= []);
    for (const id of got) {
      if (!list.includes(id)) {
        list.push(id);
        changed = true;
      }
    }
  }

  // Wochen-Challenges
  const week = weekInfo(now);
  const done = next.challenges[week.key] ?? [];
  for (const c of weeklyChallenges(now)) {
    if (done.includes(c.id) || !safeTest(c, ctx)) continue;
    done.push(c.id);
    next.challenges[week.key] = done;
    changed = true;
    events.push({ kind: 'challenge', id: c.id, emoji: c.emoji, title: c.title, level: c.level, points: CHALLENGE_POINTS[c.level] });
    if (done.length === 3) events.push({ kind: 'perfectWeek', points: PERFECT_WEEK_POINTS });
  }

  // Lebensende: Leben zählen und Rekorde prüfen
  if (!ch.alive && !cur.ended) {
    cur.ended = true;
    next.lives += 1;
    changed = true;
    for (const r of RECORDS) {
      const value = r.value(ctx);
      const best = next.records[r.id];
      if (value > 0 && (!best || value > best.value)) {
        next.records[r.id] = { value, name: `${ch.firstName} ${ch.lastName}`, date: today };
        if (best) events.push({ kind: 'record', id: r.id, emoji: r.emoji, title: r.title, value, unit: r.unit });
      }
    }
  }

  if (!changed) return { collection: prev, events: [] };
  const rankAfter = rankFor(collectionPoints(next).total);
  if (rankAfter.level > rankBefore.level) events.push({ kind: 'rank', emoji: rankAfter.rank.emoji, title: rankAfter.rank.title });
  return { collection: next, events };
}

/** Geschaffte Challenges einer Woche. */
export function weekProgress(c: Collection, now: Date = new Date()): string[] {
  return c.challenges[weekInfo(now).key] ?? [];
}

/** Geschaffte Wochen insgesamt (mindestens eine Challenge) und perfekte Wochen. */
export function challengeStats(c: Collection): { weeks: number; perfect: number; total: number } {
  const weeks = Object.values(c.challenges).filter((l) => l.length > 0);
  return { weeks: weeks.length, perfect: weeks.filter((l) => l.length >= 3).length, total: weeks.reduce((s, l) => s + l.length, 0) };
}
