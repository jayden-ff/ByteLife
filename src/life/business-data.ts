import raw from '../content/de/firma.json';
import type { Business, BusinessDef } from './business';
import type { BizEffects } from './business-events';
import { clamp, niceMoney } from './util';
import { localize, numberLocale, tr } from '../i18n';

/*
 * Ausbau der Firma: Größenstufen, Weichen, Großprojekte, Auslandsmärkte, Fonds und Klauseln (content/de/firma.json),
 * dazu die dauerhaften Wirkungen (modsOf) und die Gründerwoche. Rein rechnerisch, ohne Spielstand.
 *
 * Alles, was eine Firma dauerhaft verändert, steht als `fx` (Mods) an Weiche, Projekt oder Markt und wird hier addiert.
 * Das Jahresmodell (simulateYear) fragt nur modsOf(b). Ohne Ausbau ist alles 0, dann rechnet es wie früher.
 */

/** Dauerhafte Wirkung. Faktoren als Zuschlag (0,1 = +10 %), Zielwerte in Punkten. */
export interface Mods {
  demand: number;
  /** Wachstum der Reichweite bei skalierbaren Firmen. */
  growth: number;
  /** Warenkosten. */
  goods: number;
  fixed: number;
  wage: number;
  /** Tempo der Leute. */
  prod: number;
  quality: number;
  brand: number;
  morale: number;
  /** Chance auf Volltreffer bei neuen Angeboten. */
  launch: number;
  /** Trubel je Zug (negativ: ruhiger). */
  calm: number;
  /** Vertrauen im Beirat, je Jahr. */
  trust: number;
  /** Wie groß die Firma werden kann. */
  reach: number;
  /** Firmenwert. */
  value: number;
}

export interface StageLevel { id: string; name: string; emoji: string; staff: number; value: number; text: string }
export interface PathOption { id: string; emoji: string; name: string; text: string; fx: Partial<Mods> }
export interface Crossroad { id: string; emoji: string; name: string; frage: string; stufe: number; wege: PathOption[] }
export interface BigProject {
  id: string; emoji: string; name: string; text: string; stufe: number; nur?: 'lokal' | 'digital';
  etappen: string[];
  /** Kosten je Etappe: Anteil vom Umsatz, mindestens `min` (deutsche Euro). */
  kosten: number; min: number; chance: number; fx: Partial<Mods>; flag?: string;
}
export interface ForeignMarket { id: string; emoji: string; name: string; text: string; groesse: number; huerde: number; heim: string[]; fx: Partial<Mods> }
export interface Clause { id: ClauseId; emoji: string; name: string; text: string; schwer: number }
export type ClauseId = 'pref' | 'pref2' | 'veto' | 'tempo' | 'schutz' | 'vorkauf' | 'gehalt';
export interface Fund {
  id: string; emoji: string; name: string; text: string; runden: string[];
  /** Bewertung und Anteil im Vergleich zum Üblichen, Geduld beim Verhandeln. */
  wert: number; anteil: number; geduld: number;
  klauseln: ClauseId[]; hilfe: string; macke?: string; fx: BizEffects;
}

const F = localize(raw) as unknown as { stufen: StageLevel[]; weichen: Crossroad[]; projekte: BigProject[]; maerkte: ForeignMarket[]; klauseln: Clause[]; fonds: Fund[] };
export const STAGES = F.stufen;
export const CROSSROADS = F.weichen;
export const BIG_PROJECTS = F.projekte;
export const FOREIGN = F.maerkte;
export const CLAUSES = F.klauseln;
export const FUNDS = F.fonds;
export const clause = (id: string): Clause => CLAUSES.find((c) => c.id === id) ?? CLAUSES[0];

// ---------------------------------------------------------------------------
// Gründerwoche: Wohin gehen deine Stunden? Ein Block sind zehn Stunden.

export type WeekArea = 'produkt' | 'kunden' | 'team' | 'geld';
export type Week = Record<WeekArea, number>;
/** Ohne eigene Einteilung: 50 Stunden, gleichmäßig genug, dass nichts leidet. */
export const BASE_WEEK: Week = { produkt: 2, kunden: 1, team: 1, geld: 1 };
export const WEEK_MAX = 10;
/** So viel geht neben einem Job. */
export const WEEK_SIDE = 3;

export const WEEK_AREAS: { id: WeekArea; emoji: string; label: string; hint: string; fx: Partial<Mods> }[] = [
  { id: 'produkt', emoji: '🛠️', label: tr`Produkt`, hint: tr`Qualität und bessere neue Angebote`, fx: { quality: 4, launch: 0.015, growth: 0.03 } },
  { id: 'kunden', emoji: '📞', label: tr`Kundschaft`, hint: tr`Bekanntheit und Nachfrage`, fx: { brand: 4, demand: 0.03 } },
  { id: 'team', emoji: '🫂', label: tr`Team`, hint: tr`Stimmung, weniger Trubel`, fx: { morale: 5, calm: -0.06 } },
  { id: 'geld', emoji: '🧮', label: tr`Geld`, hint: tr`Niedrige Kosten, bessere Chancen bei Investoren`, fx: { fixed: -0.025, trust: 1.5 } },
];

export const weekHours = (w: Week): number => WEEK_AREAS.reduce((s, a) => s + w[a.id], 0) * 10;

// ---------------------------------------------------------------------------
// Wirkungen zusammenzählen

const NONE: Mods = { demand: 0, growth: 0, goods: 0, fixed: 0, wage: 0, prod: 0, quality: 0, brand: 0, morale: 0, launch: 0, calm: 0, trust: 0, reach: 0, value: 0 };

export type Grown = Partial<Pick<Business, 'choices' | 'done' | 'regions' | 'week' | 'side'>>;

export function modsOf(b: Grown): Mods {
  if (!b.choices && !b.done && !b.regions && !b.week) return NONE;
  const m = { ...NONE };
  const add = (fx: Partial<Mods> | undefined, f = 1) => { for (const key in fx) m[key as keyof Mods] += fx[key as keyof Mods]! * f; };
  for (const c of CROSSROADS) if (b.choices?.[c.id]) add(c.wege.find((w) => w.id === b.choices![c.id])?.fx);
  for (const id of b.done ?? []) add(BIG_PROJECTS.find((p) => p.id === id)?.fx);
  for (const id of b.regions ?? []) {
    const r = FOREIGN.find((x) => x.id === id);
    add(r?.fx);
    add({ demand: r?.groesse ?? 0, reach: (r?.groesse ?? 0) * 0.6 });
  }
  // Neben einem Job zählt jede Stunde obendrauf, sonst nur der Unterschied zur normalen Woche.
  if (b.week) for (const a of WEEK_AREAS) add(a.fx, b.side ? b.week[a.id] * 0.7 : b.week[a.id] - BASE_WEEK[a.id]);
  return m;
}

/** Wie viele Standorte oder wie viel Reichweite möglich sind. */
export const maxReachOf = (def: BusinessDef, b: Grown): number => {
  const x = def.maxReach * (1 + modsOf(b).reach);
  return def.scalable ? x : Math.max(def.maxReach, Math.round(x));
};

const LABEL: Record<keyof Mods, [string, 'pct' | 'punkt', boolean]> = {
  demand: [tr`Nachfrage`, 'pct', true],
  growth: [tr`Wachstum`, 'pct', true],
  goods: [tr`Warenkosten`, 'pct', false],
  fixed: [tr`Fixkosten`, 'pct', false],
  wage: [tr`Löhne`, 'pct', false],
  prod: [tr`Tempo`, 'pct', true],
  quality: [tr`Qualität`, 'punkt', true],
  brand: [tr`Bekanntheit`, 'punkt', true],
  morale: [tr`Stimmung`, 'punkt', true],
  launch: [tr`Volltreffer`, 'pct', true],
  calm: [tr`Trubel`, 'pct', false],
  trust: [tr`Vertrauen im Beirat`, 'punkt', true],
  reach: [tr`mögliche Größe`, 'pct', true],
  value: [tr`Firmenwert`, 'pct', true],
};

/** Wirkungen als kurze Schilder: „+10 % Tempo“, gut oder schlecht. */
export function fxTags(fx: Partial<Mods>): { text: string; good: boolean }[] {
  return (Object.keys(LABEL) as (keyof Mods)[]).filter((k) => fx[k]).map((k) => {
    const v = fx[k]!;
    const [label, unit, up] = LABEL[k];
    const n = Math.abs(unit === 'pct' ? v * 100 : v).toLocaleString(numberLocale(), { maximumFractionDigits: 0 });
    return { text: `${v > 0 ? '+' : '−'}${n}${unit === 'pct' ? ' %' : ''} ${label}`, good: v > 0 === up };
  });
}

// ---------------------------------------------------------------------------
// Größe

/** Größenstufe 0 bis 5, nach Leuten oder Firmenwert. Vor der Eröffnung zählen nur die Leute. */
export function stageIndex(b: Pick<Business, 'staff' | 'team' | 'valuation' | 'build'>, k: number): number {
  const heads = b.staff + b.team.length;
  let i = 0;
  STAGES.forEach((s, n) => { if (n && (heads >= s.staff || (!b.build && b.valuation >= s.value * k))) i = n; });
  return i;
}
/** Erreichte Stufe. Einmal erreicht bleibt sie, auch wenn die Firma wieder schrumpft. */
export const stageOf = (b: Pick<Business, 'stage' | 'staff' | 'team' | 'valuation' | 'build'>, k: number): number => Math.max(b.stage ?? 0, stageIndex(b, k));

/** Weichen, die offen sind (Stufe erreicht, noch nichts gewählt). */
export const openCrossroads = (b: Business, k: number): Crossroad[] => CROSSROADS.filter((c) => c.stufe <= stageOf(b, k) && !b.choices?.[c.id]);

// ---------------------------------------------------------------------------
// Bauphase: Große Firmen verdienen erst, wenn alle Etappen geschafft sind.

export interface BuildStage { name: string; emoji: string; cost: number; chance: number }
export type BuildMode = 'schnell' | 'normal' | 'gruendlich';
export const BUILD_MODES: Record<BuildMode, { label: string; emoji: string; hint: string; chance: number; cost: number }> = {
  schnell: { label: tr`Schnell`, emoji: '🐇', hint: tr`Bis zu zwei Etappen im Jahr, teurer und riskanter`, chance: -0.12, cost: 1.2 },
  normal: { label: tr`Normal`, emoji: '🚶', hint: tr`Eine Etappe im Jahr`, chance: 0, cost: 1 },
  gruendlich: { label: tr`Gründlich`, emoji: '🐢', hint: tr`Klappt viel öfter, kostet ein Viertel mehr`, chance: 0.14, cost: 1.25 },
};
export interface Works {
  /** Nummer der laufenden Etappe. */
  step: number;
  mode: BuildMode;
  /** Rückschläge in dieser Etappe: Jeder macht den nächsten Versuch leichter. */
  slips: number;
}

/** Chance, dass die laufende Etappe dieses Jahr gelingt. */
export function worksChance(base: number, b: Business, w: Works): number {
  const tech = Math.max(0, ...b.team.filter((p) => p.role === 'technik' || p.role === 'betrieb').map((p) => p.skill / 100));
  const stress = clamp(((b.strain ?? 0) - 25) / 75, 0, 1);
  return clamp(base + BUILD_MODES[w.mode].chance + (b.quality - 50) / 280 + tech * 0.1 + w.slips * 0.1 - stress * 0.2, 0.08, 0.96);
}
/** Kosten der laufenden Etappe (gleiche Währung wie `cost`). */
export const worksCost = (cost: number, w: Works): number => niceMoney(cost * BUILD_MODES[w.mode].cost);

/** Geld bis zur Eröffnung: Start, alle Etappen und die laufenden Kosten der Bauzeit (eine Extrarunde für Rückschläge), in deutschen Euro. */
export const capitalNeed = (def: BusinessDef): number =>
  def.startCost + (def.build ?? []).reduce((s, x) => s + x.cost + def.startStaff * 0.1 * def.wage + def.startCost * 0.3, def.startStaff * 0.1 * def.wage);

// ---------------------------------------------------------------------------
// Wem gehört der Verkaufspreis?

/** Dein Geld bei einem Verkauf für `price`. Investoren mit „Geld zuerst zurück“ bekommen mindestens ihren Einsatz. */
export function saleShare(b: Pick<Business, 'ownership' | 'investors'>, price: number): number {
  let rest = price;
  let shares = 1;
  for (const i of b.investors) {
    const f = i.clauses?.includes('pref2') ? 2 : i.clauses?.includes('pref') ? 1 : 0;
    if (f && i.invested * f > price * i.share) {
      rest -= i.invested * f;
      shares -= i.share;
    }
  }
  return Math.max(0, Math.round(rest * (b.ownership / Math.max(b.ownership, shares))));
}
export const hasClause = (b: Pick<Business, 'investors'>, id: ClauseId): boolean => b.investors.some((i) => i.clauses?.includes(id));
