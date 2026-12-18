import { clampStat, type GameState, type StatKey } from '../core';
import fameRaw from '../content/de/fame.json';
import { book, fameSourceFloor } from './hooks';
import { living, partnerOf, people } from './people';
import { genderTitle } from './gender';
import type { MarketPrompt } from './prompts';
import { addStat, clamp, life, setFlag } from './util';
import { world } from './world';
import { localize, numberLocale, tr } from '../i18n';

/*
 * Ruhm und Social Media: Zustand, Inhalte und gemeinsame Rechnungen (Bekanntheit, Ansehen, Folgen von Entscheidungen).
 * Posten, Werbeverträge und der Jahreslauf liegen in fame.ts, die Momente (Shitstorm, Paparazzi …) in fame-moments.ts.
 *
 * Drei Werte:
 * - Follower je Plattform (Pixly, Klipp, Streamhaus, Plauder), dazu gekaufte Fake-Follower und die Bindung der Community.
 * - Bekanntheit 0 bis 100: das Maximum aus Followern (logarithmisch: 1.000 ≈ 15, 100.000 ≈ 45, 1 Mio. ≈ 60, 10 Mio. ≈ 75),
 *   bekanntem Beruf (jobFame je Stufe), Politik, Flags anderer Module (flagFame, z. B. sport_star) und registerFameSource.
 *   Sie steigt sofort und verblasst langsam (15 % der Lücke pro Jahr).
 * - Ansehen 0 bis 100 (Start 60): Skandale senken es, gute Taten heben es. Es kehrt langsam zu 60 zurück.
 *
 * Flags für andere Module (Erfolge): creator, viral, follower_100k, follower_1m, promi, superstar, sponsor, skandal, verifiziert, ruhm_preis.
 */

export interface PlatformDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  skills: Partial<Record<StatKey, number>>;
  discovery: number;
  virality: number;
  decay: number;
  sponsor: number;
  ads: number;
  risk: number;
  market: number;
}

export type PostNeed = 'partner' | 'kids' | 'hobby' | 'famousJob' | 'musik';

export interface PostDef {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  skills?: Partial<Record<StatKey, number>>;
  fit: Record<string, number>;
  virality: number;
  risk: number;
  image?: number;
  engagement?: number;
  cost?: number;
  costPct?: number;
  needs?: PostNeed;
  minFollowers?: number;
  growth?: number;
  stats?: Partial<Record<StatKey, number>>;
  health?: number;
  bond?: [number, number];
  texts: string[];
  viral: string[];
  flop: string[];
}

export interface TierDef {
  min: number;
  name: string;
  emoji: string;
}

export interface BrandDef {
  id: string;
  name: string;
  emoji: string;
  category: string;
  pay: number;
  years: [number, number];
  pitch: string;
  dubious?: boolean;
  minFame?: number;
  minImage?: number;
  minAge?: number;
}

/** Folgen einer Antwort in einem Ruhm-Moment. */
export interface FameFx {
  followersPct?: number;
  fame?: number;
  image?: number;
  engagement?: number;
  /** Vielfaches von {betrag}: positiv Einnahme, negativ Ausgabe. */
  money?: number;
  happiness?: number;
  health?: number;
  looks?: number;
  /** Bindung zum Partner. */
  bond?: number;
  endDeal?: 'one' | 'dubious' | 'all';
  security?: number;
  management?: boolean;
  fakeClear?: boolean;
  scandal?: boolean;
  award?: boolean;
  jobPerformance?: number;
  /** Ein Jahr Social-Media-Pause (keine Posts). */
  detox?: boolean;
  sucht?: number;
}

export interface MomentOption {
  label: string;
  hint?: string;
  chance?: number;
  check?: { stat: StatKey; min: number };
  /** Nur mit diesem angestellten Berater (advisors.ts). Höhere Stufe, bessere Chance. */
  adv?: string;
  ok: FameFx;
  fail?: FameFx;
  reply: string;
  replyFail?: string;
}

export interface MomentWhen {
  minFame?: number;
  maxFame?: number;
  minFollowers?: number;
  minImage?: number;
  maxImage?: number;
  minAge?: number;
  maxAge?: number;
  partner?: boolean;
  kids?: boolean;
  deal?: boolean;
  dubiousDeal?: boolean;
  fake?: boolean;
  maxSecurity?: number;
  managed?: boolean;
  minPeakFame?: number;
  creatorJob?: boolean;
}

export interface MomentDef {
  id: string;
  emoji: string;
  title: string;
  weight?: number;
  when?: MomentWhen;
  text: string[];
  options: MomentOption[];
  amount?: { min: number };
  defaultIndex: number;
}

interface FameContent {
  platforms: PlatformDef[];
  tiers: TierDef[];
  posts: PostDef[];
  brands: BrandDef[];
  jobFame: Record<string, number[]>;
  flagFame: Record<string, number>;
  creatorJobs: string[];
  moments: MomentDef[];
  convicted: MomentDef;
}

export const FAME = localize(fameRaw) as unknown as FameContent;
export const PLATFORMS = FAME.platforms;

export function platformDef(id: string): PlatformDef {
  const p = PLATFORMS.find((x) => x.id === id);
  if (!p) throw new Error(`Unbekannte Plattform "${id}".`);
  return p;
}

export function postDef(id: string): PostDef {
  const p = FAME.posts.find((x) => x.id === id);
  if (!p) throw new Error(`Unbekannte Post-Art "${id}".`);
  return p;
}

export function brandDef(id: string): BrandDef | undefined {
  return FAME.brands.find((b) => b.id === id);
}

// ---------------------------------------------------------------------------
// Zustand

export interface Account {
  /** Echte Follower. */
  followers: number;
  /** Gekaufte Follower (Bots). Zählen für Reichweite und Werbegeld, bis es auffliegt. */
  fake: number;
  /** Bindung der Community 0 bis 100. */
  engagement: number;
  since: number;
  posts: number;
  /** Alter beim letzten Post. */
  lastPost?: number;
  /** Veränderung über die letzten zwölf Monate, Posts in diesem Jahr kommen dazu. */
  lastChange?: number;
  /** Follower beim letzten Jahreswechsel (Bezug für lastChange). */
  mark?: number;
  peak: number;
}

export interface Deal {
  brandId: string;
  /** Jahresgage in Landeswährung (brutto). */
  pay: number;
  yearsLeft: number;
  since: number;
}

export interface DealOffer {
  brandId: string;
  pay: number;
  years: number;
}

export interface FeedItem {
  age: number;
  platform: string;
  post: string;
  likes: number;
  gained: number;
  text: string;
  viral?: boolean;
  flop?: boolean;
  storm?: boolean;
}

export interface FameData {
  accounts: Record<string, Account>;
  /** Bekanntheit 0 bis 100. */
  fame: number;
  /** Ansehen 0 bis 100. */
  image: number;
  peakFame: number;
  peakFollowers: number;
  /** Bekanntheit aus früheren Berufen, verblasst langsam. */
  legacy: number;
  /** Posts, die dieses Lebensjahr noch gehen, und für welches Alter das gilt. */
  postsLeft: number;
  postsAge: number;
  /** Posts im laufenden Lebensjahr (für Werbeverträge und Werbegeld beim Jahreswechsel). */
  postsThisYear: number;
  posts: number;
  viral: number;
  scandals: number;
  awards: number;
  deals: Deal[];
  offers: DealOffer[];
  offersAge?: number;
  /** Je Marke: Alter, bis zu dem sie nicht mehr anfragt (abgelehnt oder gekündigt). */
  brandBlock?: Record<string, number>;
  dealsTotal: number;
  /** Einnahmen über das Leben (brutto, Landeswährung). */
  earned: number;
  lastIncome: number;
  management: boolean;
  /** 0 keiner, 1 Bodyguard, 2 Sicherheitsteam. */
  security: number;
  feed: FeedItem[];
  prompt: MarketPrompt | null;
  momentAges: Record<string, number>;
  momentCounts: Record<string, number>;
  /** Lebensjahr mit Social-Media-Pause. */
  detox?: number;
  /** Bereits gemeldete Verurteilungen (Justiz). */
  seenConvictions?: number;
  /** Jahr, in dem die Fan-Aktion oder die Spendengala schon lief. */
  usedAge?: Record<string, number>;
  /** Fake-Follower im Leben gekauft. */
  fakeBought?: number;
  /** Laune des Algorithmus je Plattform in diesem Jahr (1 = normal, höher = Rückenwind). */
  trend?: Record<string, number>;
}

export function peekFame(state: GameState): FameData | undefined {
  return (state.extra.life as { fame?: FameData } | undefined)?.fame;
}

export function fame(state: GameState): FameData {
  const l = life(state);
  l.fame ??= {
    accounts: {},
    fame: 0,
    image: 60,
    peakFame: 0,
    peakFollowers: 0,
    legacy: 0,
    postsLeft: 0,
    postsAge: -1,
    postsThisYear: 0,
    posts: 0,
    viral: 0,
    scandals: 0,
    awards: 0,
    deals: [],
    offers: [],
    dealsTotal: 0,
    earned: 0,
    lastIncome: 0,
    management: false,
    security: 0,
    feed: [],
    prompt: null,
    momentAges: {},
    momentCounts: {},
  };
  return l.fame;
}

// ---------------------------------------------------------------------------
// Follower und Bekanntheit

export function accountFollowers(a: Account): number {
  return a.followers + a.fake;
}

export function totalFollowers(f: FameData | undefined): number {
  if (!f) return 0;
  return Object.values(f.accounts).reduce((s, a) => s + accountFollowers(a), 0);
}

export function realFollowers(f: FameData | undefined): number {
  if (!f) return 0;
  return Object.values(f.accounts).reduce((s, a) => s + a.followers, 0);
}

export function fakeFollowers(f: FameData | undefined): number {
  if (!f) return 0;
  return Object.values(f.accounts).reduce((s, a) => s + a.fake, 0);
}

/** Bekanntheit aus Followern: 1.000 ≈ 15, 100.000 ≈ 45, 1 Mio. ≈ 60, 10 Mio. ≈ 75. */
export function followerFame(followers: number): number {
  return followers <= 100 ? 0 : clamp((Math.log10(followers) - 2) * 15, 0, 100);
}

/** Wie viele Follower zu einer Bekanntheit passen (Umkehrung von followerFame). */
export function followersForFame(f: number): number {
  return f <= 0 ? 0 : Math.round(Math.pow(10, f / 15 + 2));
}

export function isCreatorJob(state: GameState): boolean {
  const j = life(state).job;
  return !!j && FAME.creatorJobs.includes(j.id);
}

/** Bekanntheit aus dem aktuellen Beruf (jobFame je Stufe). */
export function jobFame(state: GameState): number {
  const j = (state.extra.life as { job?: { id: string; level?: number } | null } | undefined)?.job;
  if (!j) return 0;
  const table = FAME.jobFame[j.id];
  if (!table) return 0;
  return table[clamp(j.level ?? 0, 0, table.length - 1)] ?? 0;
}

/** Bekanntheit aus Beruf, Politik, Flags anderer Module und registrierten Quellen (ohne Follower und ohne Nachhall). */
export function careerFame(state: GameState): number {
  let v = jobFame(state);
  const p = (state.extra.life as { politics?: { fame?: number } } | undefined)?.politics;
  if (p?.fame) v = Math.max(v, p.fame * 0.8);
  for (const [flag, value] of Object.entries(FAME.flagFame)) if (state.character.flags.includes(flag)) v = Math.max(v, value);
  return Math.max(v, fameSourceFloor(state));
}

/** Zielwert der Bekanntheit: stärkste Quelle, dazu ein kleiner Bonus, wenn mehrere zusammenkommen. */
export function fameTarget(state: GameState, f: FameData): number {
  const sources = [followerFame(totalFollowers(f)), careerFame(state), f.legacy].sort((a, b) => b - a);
  return clamp(sources[0] + Math.min(8, 0.15 * (sources[1] ?? 0)), 0, 100);
}

/** Nach jeder Änderung: Bekanntheit steigt sofort mit, Rekorde und Flags. */
export function refreshFame(state: GameState, f: FameData) {
  const t = fameTarget(state, f);
  if (t > f.fame) f.fame = t;
  f.fame = Math.round(clamp(f.fame, 0, 100) * 10) / 10;
  f.peakFame = Math.max(f.peakFame, f.fame);
  const followers = totalFollowers(f);
  f.peakFollowers = Math.max(f.peakFollowers, followers);
  if (followers >= 100_000) setFlag(state, 'follower_100k', true);
  if (followers >= 1_000_000) setFlag(state, 'follower_1m', true);
  if (f.fame >= 60) setFlag(state, 'promi', true);
  if (f.fame >= 85) setFlag(state, 'superstar', true);
  if (f.fame >= 40 && Object.keys(f.accounts).length) setFlag(state, 'verifiziert', true);
}

export function fameTierOf(value: number): TierDef {
  return [...FAME.tiers].reverse().find((t) => value >= t.min) ?? FAME.tiers[0];
}

/** Stufe der Bekanntheit mit passender Form („Aufsteigerin“). */
export function fameTier(state: GameState, value = peekFame(state)?.fame ?? 0): TierDef {
  const t = fameTierOf(value);
  return { ...t, name: genderTitle(t.name, people(state).playerGender) };
}

/** Kurze Zahl: 950, 12.400, 1,2 Mio. */
export function compactNumber(n: number): string {
  const v = Math.round(n);
  if (Math.abs(v) >= 1_000_000) return tr`${(v / 1_000_000).toLocaleString(numberLocale(), { maximumFractionDigits: v >= 10_000_000 ? 0 : 1 })} Mio.`;
  if (Math.abs(v) >= 10_000) return tr`${Math.round(v / 1000).toLocaleString(numberLocale())} Tsd.`;
  return v.toLocaleString(numberLocale());
}

/** Gerundeter Betrag mit zwei gültigen Stellen. */
export function roundNice(v: number): number {
  if (v <= 0) return 0;
  const mag = Math.pow(10, Math.max(1, Math.floor(Math.log10(v)) - 1));
  return Math.round(v / mag) * mag;
}

// ---------------------------------------------------------------------------
// Folgen anwenden

export function changeFollowers(f: FameData, pct: number) {
  for (const a of Object.values(f.accounts)) a.followers = Math.max(0, Math.round(a.followers * (1 + pct / 100)));
}

export function changeEngagement(f: FameData, delta: number) {
  for (const a of Object.values(f.accounts)) a.engagement = clamp(Math.round(a.engagement + delta), 0, 100);
}

export function changeImage(f: FameData, delta: number) {
  f.image = clamp(Math.round(f.image + delta), 0, 100);
}

/** Werbevertrag beenden (ohne Texte; die schreibt der Aufrufer). Gibt die beendeten Marken zurück. */
export function endDeals(state: GameState, f: FameData, which: 'one' | 'dubious' | 'all'): BrandDef[] {
  let ended: Deal[] = [];
  if (which === 'all') ended = f.deals;
  else if (which === 'dubious') ended = f.deals.filter((d) => brandDef(d.brandId)?.dubious);
  else if (f.deals.length) ended = [[...f.deals].sort((a, b) => b.pay - a.pay)[0]];
  f.deals = f.deals.filter((d) => !ended.includes(d));
  const block = (f.brandBlock ??= {});
  for (const d of ended) block[d.brandId] = state.character.age + 6;
  return ended.map((d) => brandDef(d.brandId)).filter((b): b is BrandDef => !!b);
}

/** Wendet die Folgen einer Entscheidung an. amount = {betrag} in Landeswährung. Gibt Zusatztexte zurück. */
export function applyFameFx(state: GameState, f: FameData, fx: FameFx, amount = 0): string[] {
  const extra: string[] = [];
  if (fx.followersPct) changeFollowers(f, fx.followersPct);
  if (fx.engagement) changeEngagement(f, fx.engagement);
  if (fx.image) changeImage(f, fx.image);
  if (fx.fame) f.fame = clamp(f.fame + fx.fame, 0, 100);
  if (fx.money) {
    const v = Math.round(amount * fx.money);
    state.character.money += v;
    book(state, 'ruhm', v);
  }
  for (const k of ['happiness', 'health', 'looks'] as const) if (fx[k]) addStat(state, k, fx[k]!);
  if (fx.bond) {
    const p = partnerOf(state);
    if (p) p.bond = clampStat(p.bond + fx.bond);
  }
  if (fx.endDeal) {
    const ended = endDeals(state, f, fx.endDeal);
    if (ended.length) extra.push(tr`Vertrag beendet: ${ended.map((b) => `${b.emoji} ${b.name}`).join(', ')}.`);
  }
  if (fx.security !== undefined) f.security = Math.max(f.security, clamp(fx.security, 0, 2));
  if (fx.management !== undefined) f.management = fx.management;
  if (fx.fakeClear) for (const a of Object.values(f.accounts)) a.fake = 0;
  if (fx.scandal) {
    f.scandals += 1;
    setFlag(state, 'skandal', true);
  }
  if (fx.award) {
    f.awards += 1;
    setFlag(state, 'ruhm_preis', true);
  }
  if (fx.jobPerformance) {
    const j = life(state).job;
    if (j) j.performance = clampStat(j.performance + fx.jobPerformance);
  }
  if (fx.detox) {
    f.detox = state.character.age;
    f.postsLeft = 0;
  }
  if (fx.sucht) {
    const l = life(state);
    l.vars ??= {};
    l.vars.sucht = (l.vars.sucht ?? 0) + fx.sucht;
  }
  refreshFame(state, f);
  return extra;
}

/** {betrag} eines Moments: Mindestbetrag, wächst mit der Bekanntheit (bei 60 etwa das Zehnfache). */
export function momentAmount(state: GameState, f: FameData, min: number): number {
  const scale = clamp(Math.pow(10, (f.fame - 30) / 30), 1, 30);
  return roundNice(world.localPrice(state, min * scale));
}

export function hasKids(state: GameState): boolean {
  return living(state, 'kind').length > 0;
}
