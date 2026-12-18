import type { GameState } from '../core';

/*
 * Register für Erfolge, Challenges, Kategorien, Ränge und Sammelalben.
 *
 * Absichtlich ohne Importe aus src/life: Jedes Modul (auch eines in src/life) kann hier eigene Zahlenwerte (Metriken),
 * Prüfungen und Erfolge anmelden, ohne Kreisimporte zu erzeugen.
 *
 * Erfolge und Challenges sind Daten (src/content/de/achievements*.json, challenges*.json). Ihre Bedingung `when`
 * ist ein Objekt, dessen Schlüssel alle zutreffen müssen (siehe src/meta/README.md und conditions.ts):
 *   { "peakMoneyEur": 1000000, "byAge": 30 }          → Vermögen ab 1 Mio. € erreicht, spätestens mit 30
 *   { "flag": "lottogewinn" }                          → Flag gesetzt
 *   { "any": [{ "qual": ["doktor"] }, { "children": 5 }] }
 * Eine Zahl hinter einer Metrik heißt „mindestens“, { "max": n } „höchstens“, { "min": a, "max": b } ein Bereich.
 */

export type Rarity = 'bronze' | 'silber' | 'gold' | 'platin';
export const RARITIES: Rarity[] = ['bronze', 'silber', 'gold', 'platin'];
export const RARITY_POINTS: Record<Rarity, number> = { bronze: 10, silber: 25, gold: 50, platin: 100 };

export type ChallengeLevel = 'leicht' | 'mittel' | 'schwer';
export const CHALLENGE_LEVELS: ChallengeLevel[] = ['leicht', 'mittel', 'schwer'];
export const CHALLENGE_POINTS: Record<ChallengeLevel, number> = { leicht: 30, mittel: 60, schwer: 120 };
/** Alle drei Challenges einer Woche geschafft. */
export const PERFECT_WEEK_POINTS = 50;
/** Jeder neue Eintrag in einem Sammelalbum. */
export const ALBUM_ITEM_POINTS = 2;

/** Bedingung als Daten: alle Schlüssel müssen zutreffen. */
export type Condition = Record<string, unknown>;

export interface AchievementDef {
  id: string;
  emoji: string;
  title: string;
  description: string;
  category: string;
  rarity: Rarity;
  /** Bis zur Freischaltung verborgen. */
  secret?: boolean;
  when: Condition;
}

export interface ChallengeDef {
  id: string;
  emoji: string;
  title: string;
  description: string;
  level: ChallengeLevel;
  when: Condition;
}

export interface CategoryDef {
  id: string;
  emoji: string;
  title: string;
  /** Sortierung in der Übersicht (klein zuerst). */
  order: number;
}

export interface RankDef {
  id: string;
  emoji: string;
  title: string;
  /** Punkte, ab denen der Rang gilt. */
  points: number;
}

/** Gedächtnis eines Lebens: Werte, die nur kurz gelten (Höchstwerte, überstandene Krankheiten, Länder …). */
export interface MetaMemory {
  /** Höchstwerte der fünf Werte. */
  max: Record<string, number>;
  /** Tiefster Glückswert. */
  minHappiness: number;
  /** Glück war einmal 15 oder weniger und danach 80 oder mehr. */
  rebound?: boolean;
  /** Tiefster Kontostand in Euro (Schulden negativ). */
  minMoneyEur: number;
  /** Länder, in denen die Figur gelebt hat. */
  countries: string[];
  /** Krankheiten, die gerade bestehen (Ids), und solche, die überstanden sind. */
  ill: string[];
  survived: string[];
  /** Hobbys, die je ausgeübt wurden. */
  hobbies: string[];
  /** Straftaten (Ids), die je begangen wurden. */
  crimes: string[];
  /** Ehepartner (Person-Id) → Alter der Figur beim ersten Mal als Ehepartner gesehen. */
  spouses: Record<string, number>;
  /** Partner (Person-Ids), mit denen die Figur je zusammen war. */
  partners: string[];
  /** Flags, die je gesetzt waren. */
  flags: string[];
  /** Jahre mit Lebensstil Luxus bzw. sparsam (gezählt beim Jahreswechsel). */
  luxusYears: number;
  lastAge: number;
}

export interface MetaContext {
  state: GameState;
  /** Inhalte des Lebensmoduls (LifeContent); als unknown, damit das Register nichts aus src/life importiert. */
  content: unknown;
  mem: MetaMemory;
  /** Zwischenspeicher für Metriken während einer Prüfung. */
  cache: Map<string, number>;
}

export type MetricUnit = 'eur' | 'count' | 'years' | 'stat' | 'percent';
export type MetricFn = (ctx: MetaContext) => number;
export type CheckFn = (ctx: MetaContext, arg: any) => boolean;

export interface AlbumItem {
  id: string;
  emoji: string;
  title: string;
}

export interface AlbumDef {
  id: string;
  emoji: string;
  title: string;
  order: number;
  /** Alle Einträge des Albums (aus den Inhalten). */
  items: (content: unknown) => AlbumItem[];
  /** Einträge, die die Figur in diesem Leben gesammelt hat. */
  collect: (ctx: MetaContext) => string[];
}

const metrics = new Map<string, { fn: MetricFn; unit: MetricUnit }>();
const checks = new Map<string, CheckFn>();
const achievementList: AchievementDef[] = [];
const achievementIds = new Set<string>();
const challengeList: ChallengeDef[] = [];
const challengeIds = new Set<string>();
const categoryList: CategoryDef[] = [];
let rankList: RankDef[] = [];
const albumList: AlbumDef[] = [];

/** Zahlenwert für Bedingungen, z. B. registerMetric('followers', (c) => …, 'count'). */
export function registerMetric(id: string, fn: MetricFn, unit: MetricUnit = 'count') {
  metrics.set(id, { fn, unit });
}

/** Ja/Nein-Prüfung mit Argument, z. B. registerCheck('office', (c, ids: string[]) => …). */
export function registerCheck(id: string, fn: CheckFn) {
  checks.set(id, fn);
}

export function registerAchievements(defs: AchievementDef[]) {
  for (const d of defs) {
    if (achievementIds.has(d.id)) throw new Error(`Erfolg "${d.id}" ist doppelt angelegt.`);
    achievementIds.add(d.id);
    achievementList.push(d);
  }
}

export function registerChallenges(defs: ChallengeDef[]) {
  for (const d of defs) {
    if (challengeIds.has(d.id)) throw new Error(`Challenge "${d.id}" ist doppelt angelegt.`);
    challengeIds.add(d.id);
    challengeList.push(d);
  }
}

export function registerCategories(defs: CategoryDef[]) {
  for (const d of defs) if (!categoryList.some((c) => c.id === d.id)) categoryList.push(d);
  categoryList.sort((a, b) => a.order - b.order);
}

export function registerRanks(defs: RankDef[]) {
  rankList = [...defs].sort((a, b) => a.points - b.points);
}

export function registerAlbum(def: AlbumDef) {
  if (albumList.some((a) => a.id === def.id)) return;
  albumList.push(def);
  albumList.sort((a, b) => a.order - b.order);
}

export const getMetric = (id: string) => metrics.get(id);
export const getCheck = (id: string) => checks.get(id);
export const metricIds = () => [...metrics.keys()];
export const checkIds = () => [...checks.keys()];
export const allAchievements = (): readonly AchievementDef[] => achievementList;
export const allChallenges = (): readonly ChallengeDef[] => challengeList;
export const allCategories = (): readonly CategoryDef[] => categoryList;
export const allRanks = (): readonly RankDef[] => rankList;
export const allAlbums = (): readonly AlbumDef[] => albumList;
export const achievementById = (id: string) => achievementList.find((a) => a.id === id);
export const challengeById = (id: string) => challengeList.find((c) => c.id === id);
