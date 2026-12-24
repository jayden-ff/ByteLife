import { Rng, type GameState } from '../core';
import { MARKET_MEAN, MARKET_SD, peekMarket } from './market';
import type { MarketPrompt } from './prompts';
import { blurFuture, demandNoise, demandUnits, ensureMarket, offerDef, niceUnits, planSlop, shareOf, stepMarket, type CompanyMarket, type OfferDef, type Product, type YearReport } from './business-market';
import { gauss, percent } from './random';
import type { LifeContent } from './types';
import { clamp, formatMoney, hasFlag, life, log } from './util';
import { jobDef } from './career';
import { meetsQualification, world } from './world';
import { BIG_PROJECTS, FOREIGN, maxReachOf, STAGES, modsOf, saleShare, type BuildStage, type ClauseId, type Grown, type Week, type Works } from './business-data';
import { buildYear, stepProject } from './business-build';
import { foundBlock, founderRep, mixOptions } from './business-capital';
import type { FundingTalks } from './business-funding';
import { oneDot, tr } from '../i18n';

/*
 * Eigene Firma: Kern-Modell. Daten: content/de/business.json (Firmenarten, Runden, Rollen), Beträge in deutschen Euro.
 * Weitere Teile: business-team.ts (Personal, Schlüsselpersonen), business-finance.ts (Kredit, Investoren, Börse, Verkauf),
 * business-events.ts (Ereignisse je Branche), business-year.ts (Jahreslauf), business-data.ts (Ausbau und dauerhafte Wirkungen),
 * business-build.ts (Bauphase, Großprojekte), business-capital.ts (Gründerruf, großes Kapital, mehrere Firmen),
 * business-funding.ts (Investoren), business-grind.ts (Gründeralltag), business-strategy.ts (Weichen, Ausland).
 *
 * Modell pro Geschäftsjahr (simulateYear):
 * - Grundnachfrage = Markt · Reichweite^0,95 · Marke (0,5 + Marke/100) · Qualität (0,6 + Qualität/125)
 *   · Konjunktur (1 + beta · (Börsenjahr − Schnitt)) · Vertrieb. Sie verteilt sich auf die Angebote (business-market.ts: Trend,
 *   Frische, Preis, Rivalen).
 * - Der Jahresplan nennt je Angebot Preis und Menge. Mit "Personal automatisch" stellt die Firma dafür zu Jahresbeginn Leute ein
 *   (kostet) oder entlässt sie (Abfindung, Stimmung). Ohne Plan schätzt das Team die Mengen selbst (autoPlan).
 * - Kapazität = Köpfe (Personal + du, wenn du mitarbeitest) · Umsatz je Kopf · Produktivität (0,8 + Stimmung/250 + Schlüsselpersonen
 *   − Trubel). Hergestellt wird höchstens, was das Team schafft. Verkauft wird min(Nachfrage, hergestellt).
 * - Kosten: Wareneinsatz (1 − Marge) für alles Hergestellte, Reste zum Teil verloren (waste), Gehälter, Schlüsselpersonen,
 *   Fixkosten je Standort, Marketing (Anteil vom Umsatz), dein Gehalt, Zinsen. Gewinnsteuer 30 % mit Verlustvortrag.
 * - Danach bewegen sich Qualität, Marke, Stimmung, (bei skalierbaren Firmen) die Reichweite und der Markt samt Rivalen.
 * - Ist die Firmenkasse im Minus, springt zuerst der Kreditrahmen ein, dann (wenn erlaubt) dein privates Geld. Sonst Insolvenz.
 * - Firmenwert = max(Umsatz · Branchenmultiplikator · Wachstum, Gewinn · 4 (skalierbar 10)) + Kasse − Kredit; an der Börse mal Stimmung.
 *   Dein Anteil daran ist businessValue() und zählt zum Vermögen und zum Erbe.
 *
 * Alle angezeigten Chancen (Gewinn nächstes Jahr, Überleben) werden mit genau diesem Modell simuliert, sind also echt.
 */

export type Focus = 'ausgewogen' | 'wachstum' | 'qualitaet' | 'effizienz';
export type Price = 'guenstig' | 'normal' | 'premium';
export type OwnerPay = 'keins' | 'wenig' | 'normal' | 'hoch';
export type RoleId = 'technik' | 'vertrieb' | 'marketing' | 'finanzen' | 'betrieb' | 'ceo';

export interface BusinessDef {
  id: string;
  name: string;
  emoji: string;
  /** Branche wie bei den Jobs (jobs.json → sector). */
  sector: string;
  desc?: string;
  /** Kosten für Einrichtung und Start (Ausstattung, Kaution, Ware). Mindestkapital. */
  startCost: number;
  startStaff: number;
  /** Umsatz, den eine Vollzeitkraft bei voller Auslastung schafft. */
  revenuePerHead: number;
  /** Rohmarge (Anteil vom Umsatz nach Wareneinsatz). */
  margin: number;
  /** Jahresbrutto einer normalen Kraft. */
  wage: number;
  /** Fixkosten pro Jahr am ersten Standort. */
  fixed: number;
  /** Fixkosten je weiterer Reichweite relativ zu fixed (Standorte 1, digitale Firmen wenig). */
  fixedPerReach?: number;
  /** Nachfrage in Euro bei Reichweite 1, Marke 50 und mittlerer Qualität. */
  market: number;
  /** Skalierbar: Reichweite wächst von selbst (Kundschaft, Nutzer), statt über neue Standorte. */
  scalable?: boolean;
  virality?: number;
  maxReach: number;
  /** Kosten eines neuen Standorts (nur nicht skalierbare Firmen). */
  expandCost?: number;
  /** Schwankung der Nachfrage (lognormal). */
  sd: number;
  /** Konjunkturabhängigkeit. */
  beta: number;
  /** Umsatzmultiplikator für den Firmenwert. */
  multiple: number;
  /** Risikokapital möglich (Seed bis Serie C). */
  vc?: boolean;
  /** Mindestbewertung vor Umsatz (nur vc). */
  preMoney?: number;
  minSmarts?: number;
  qualificationsAny?: string[];
  flagsAll?: string[];
  names?: string[];
  unit?: string;
  /** Anteil der Warenkosten, der bei Resten verloren ist (0 bis 1). */
  waste?: number;
  /** Mögliche Angebote (business.json → offers, beim Laden zugeordnet). */
  offers?: OfferDef[];
  /** Namen möglicher Rivalen. */
  rivals?: string[];
  /** Bauphase: Etappen bis zur Eröffnung. Kosten in deutschen Euro, erst danach gibt es Umsatz. */
  build?: BuildStage[];
  /** Großes Kapital: Gründung mit Partnern, Bank und Staat (founderRep), langsame Tilgung. */
  heavy?: boolean;
  /** Um wie viel jede geschaffte Etappe die Bewertung hebt (nur vc, Standard 1,8). */
  leap?: number;
}

export interface RoundDef {
  id: string;
  name: string;
  emoji: string;
  /** Anteil, den die Investoren bekommen. */
  share: number;
  vc?: boolean;
  minRevenue?: number;
  minGrowth?: number;
  minProfit?: number;
  minValuation?: number;
  maxValuation?: number;
  minQuality?: number;
  minYears?: number;
  /** Vorher nötige Runde. */
  after?: string;
  /** Grundchance auf einen Deal bei mittelmäßigem Pitch. */
  base: number;
  who: string[];
}

export interface RoleDef {
  id: RoleId;
  name: string;
  emoji: string;
  effect: string;
  /** Gehalt relativ zum Branchengehalt. */
  pay: number;
}

export interface BusinessContent {
  types: BusinessDef[];
  rounds: RoundDef[];
  roles: RoleDef[];
  events: import('./business-events').BizEventDef[];
}

export interface KeyPerson {
  id: string;
  role: RoleId;
  name: string;
  /** 0 bis 100. */
  skill: number;
  /** Jahresgehalt in Landeswährung. */
  salary: number;
  /** 0 bis 100: Unter 35 droht Kündigung. */
  loyalty: number;
  sinceAge: number;
  /** Anteil an der Firma (Mitarbeiterbeteiligung). */
  equity?: number;
}

export interface Investor {
  name: string;
  round: string;
  share: number;
  invested: number;
  age: number;
  /** Fonds und vereinbarte Klauseln (business-data.ts). */
  fund?: string;
  clauses?: ClauseId[];
}

export interface BusinessPlan {
  focus: Focus;
  price: Price;
  /** Marketing als Anteil vom Umsatz. */
  marketing: number;
  /** Gehaltsniveau relativ zum Markt. */
  wageLevel: number;
  ownerPay: OwnerPay;
  /** Anteil des Gewinns nach Steuern, der ausgeschüttet wird. */
  payout: number;
  /** Personal automatisch an die Nachfrage anpassen. */
  autoStaff: boolean;
  /** Fehlt Geld, aus deinem privaten Konto nachschießen. */
  backstop: boolean;
}

/** [Alter, Umsatz, Gewinn, Firmenwert, Personal, Kasse] */
export type BizYear = [number, number, number, number, number, number];

export interface Business {
  id: string;
  /** Branche (wie bei den Jobs). */
  sector?: string;
  name: string;
  emoji: string;
  foundedAge: number;
  /** Selbst hineingestecktes Geld (Einstand deines Anteils, für Steuer auf Gewinne). */
  invested: number;
  quality: number;
  brand: number;
  morale: number;
  /** Angestellte (ohne dich und ohne Schlüsselpersonen). */
  staff: number;
  /** Standorte oder Marktgröße. */
  reach: number;
  /**
   * Wie gut Idee und Standort ankommen (Marktresonanz), bei der Gründung gewürfelt. Lokale Firmen: Nachfrage mal fit.
   * Skalierbare Firmen (Produkt-Markt-Passung): Nachfrage mal fit^0,5, Wachstum mal fit^1,5. Nach dem ersten Jahr sichtbar.
   */
  fit?: number;
  cash: number;
  debt: number;
  rate: number;
  /** Dein Anteil 0 bis 1. */
  ownership: number;
  investors: Investor[];
  team: KeyPerson[];
  plan: BusinessPlan;
  lastRevenue: number;
  /** Geglättetes Umsatzwachstum. */
  growth: number;
  /** Gewinn letztes Jahr (vor Steuern, nach deinem Gehalt). */
  lastProfit: number;
  avgProfit: number;
  /** Gewinne je Jahr seit Gründung, für den Graphen. */
  profits: [number, number][];
  years: BizYear[];
  valuation: number;
  /** Nachfrage / Kapazität im letzten Jahr. */
  utilization: number;
  lossCarry: number;
  rounds: string[];
  lastRoundAge?: number;
  /** An der Börse. */
  listed?: { ipoAge: number; sentiment: number };
  /** Du führst die Firma nicht mehr selbst (Beirat oder freiwillig). */
  ousted?: boolean;
  /** Offene Firmen-Entscheidung. */
  prompt?: MarketPrompt | null;
  promptAges?: Record<string, number>;
  peakValue?: number;
  peakStaff?: number;
  // Markt und Planung (business-market.ts). Fehlt bei alten Ständen, withMarket() legt es an.
  lineup?: Product[];
  market?: CompanyMarket;
  /** Du hast den Plan fürs nächste Geschäftsjahr selbst gemacht. */
  planned?: boolean;
  /** Trubel 0 bis 100: steigt mit jedem Zug, drückt über CALM Tempo und Qualität und sorgt für Zwischenfälle. */
  strain?: number;
  goal?: { id: string; target: number; rival?: string };
  goalsMet?: number;
  report?: YearReport;
  peakShare?: number;
  rivalsBeaten?: number;
  /** Umsatz je Angebot über alle Jahre. */
  sales?: Record<string, number>;
  /** Name des Angebots mit dem meisten Umsatz. */
  best?: string;
  /** Folge-Ereignis fürs nächste Jahr. */
  queued?: string;
  /** Laufende Nummer für Ids. */
  nextId?: number;
  // Ausbau (business-data.ts, business-strategy.ts)
  /** Höchste erreichte Größenstufe. */
  stage?: number;
  /** Getroffene Weichen: Id der Weiche → gewählter Weg. */
  choices?: Record<string, string>;
  /** Laufendes und abgeschlossene Großprojekte. */
  project?: Works & { id: string };
  done?: string[];
  regions?: string[];
  /** Bauphase: Solange sie läuft, gibt es keinen Umsatz. */
  build?: Works;
  /** Geschaffte Bauetappen und das Geld, das in Anlagen steckt. */
  built?: number;
  sunk?: number;
  /** Baujahre in Folge ohne Fortschritt: Bei Startups verfliegt der Glaube an die Idee. */
  stall?: number;
  // Gründeralltag (business-grind.ts)
  week?: Week;
  /** Du führst nebenher (Job): Die Woche zählt dann als Zusatz. */
  side?: boolean;
  /** Wie gut du die Kundschaft kennst, 0 bis 100. */
  insight?: number;
  pivots?: number;
  // Investoren (business-funding.ts)
  board?: { trust: number; missed: number };
  talks?: FundingTalks;
  /** Offene Wandeldarlehen. */
  notes?: { amount: number; age: number }[];
  /** Geliehenes Geld von Freunden und Familie. */
  friends?: number;
  used?: string[];
  /** Läuft nebenher in der Holding, ohne dich. */
  passive?: boolean;
  /** Altdaten (vor Version 2). */
  scale?: number;
  traction?: number;
  v?: number;
}

export interface BusinessRecord {
  id: string;
  name: string;
  emoji: string;
  sector: string;
  fromAge: number;
  toAge: number;
  outcome: 'verkauft' | 'pleite' | 'geschlossen' | 'vererbt' | 'uebergeben';
  peakValue: number;
  peakStaff: number;
  /** Was du am Ende bekommen hast. */
  payout?: number;
  // Für die Lebensbilanz (summary.ts). Fehlt bei alten Einträgen.
  invested?: number;
  /** Dein Anteil am Ende, 0 bis 1. */
  ownership?: number;
  /** Alle Geschäftsjahre. */
  years?: BizYear[];
  ipoAge?: number;
  /** Geld von Investoren insgesamt. */
  raised?: number;
  /** Schlüsselpersonen am Ende, die treuesten zuerst. */
  team?: { name: string; role: RoleId }[];
  /** Fertige kurze Sätze über Besonderes (Auszeichnungen, Rivalen, Produkte), erscheinen in der Lebensbilanz. */
  highlights?: string[];
}

// ---------------------------------------------------------------------------
// Zugriff

export function businessTypes(content: LifeContent): BusinessDef[] {
  return content.business?.types ?? (content.assets.businesses as BusinessDef[]);
}

export function businessDef(content: LifeContent, id: string): BusinessDef | undefined {
  return businessTypes(content).find((b) => b.id === id);
}

export function currentBusiness(state: GameState): Business | null {
  return (state.extra.life as { business?: Business | null } | undefined)?.business ?? null;
}

export function businessHistory(state: GameState): BusinessRecord[] {
  return (state.extra.life as { businessHistory?: BusinessRecord[] } | undefined)?.businessHistory ?? [];
}

/** Preise (Miete, Ware) und Löhne in Landeswährung je deutschem Euro. */
export function localFactors(state: GameState): { k: number; kw: number } {
  return { k: world.localPrice(state, 1_000_000) / 1_000_000, kw: world.localWage(state, 1_000_000) / 1_000_000 };
}

export const FOCUS: Record<Focus, { label: string; emoji: string; hint: string; quality: number; growth: number; morale: number; cost: number; brand: number }> = {
  ausgewogen: { label: tr`Ausgewogen`, emoji: '⚖️', hint: tr`Von allem etwas.`, quality: 1, growth: 1, morale: 0, cost: 1, brand: 0 },
  wachstum: { label: tr`Wachstum`, emoji: '🚀', hint: tr`Mehr Kundschaft, mehr Personal vorab. Qualität leidet etwas.`, quality: -1.5, growth: 1.5, morale: -3, cost: 1.04, brand: 2 },
  qualitaet: { label: tr`Qualität`, emoji: '💎', hint: tr`Besseres Angebot, kostet etwas mehr.`, quality: 4, growth: 0.8, morale: 4, cost: 1.04, brand: 0 },
  effizienz: { label: tr`Sparen`, emoji: '✂️', hint: tr`Weniger Kosten, das Team murrt.`, quality: -2, growth: 0.5, morale: -8, cost: 0.92, brand: -1 },
};

export const PRICE: Record<Price, { label: string; emoji: string; factor: number }> = {
  guenstig: { label: tr`Günstig`, emoji: '🏷️', factor: 0.85 },
  normal: { label: tr`Normal`, emoji: '🙂', factor: 1 },
  premium: { label: tr`Premium`, emoji: '💎', factor: 1.22 },
};

export const OWNER_PAY: Record<OwnerPay, { label: string; factor: number }> = {
  keins: { label: tr`Kein Gehalt`, factor: 0 },
  wenig: { label: tr`Wenig`, factor: 0.6 },
  normal: { label: tr`Normal`, factor: 1.2 },
  hoch: { label: tr`Hoch`, factor: 2.2 },
};

export const MARKETING_STEPS = [0, 0.03, 0.08, 0.15];
export const WAGE_STEPS = [0.85, 1, 1.15, 1.3];
export const PAYOUT_STEPS = [0, 0.3, 0.6, 1];
export const PROFIT_TAX = 0.3;
export const GAIN_TAX = 0.25;

export function defaultPlan(def: BusinessDef): BusinessPlan {
  return {
    focus: def.vc ? 'wachstum' : 'ausgewogen',
    price: 'normal',
    marketing: def.scalable ? 0.08 : 0.03,
    wageLevel: 1,
    ownerPay: def.vc ? 'wenig' : 'normal',
    payout: def.vc ? 0 : 0.3,
    autoStaff: true,
    backstop: true,
  };
}

/** Effekt der Schlüsselpersonen je Rolle, 0 bis 1 (Können / 100). */
export function teamBonus(b: Pick<Business, 'team'>): Record<RoleId, number> {
  const out: Record<RoleId, number> = { technik: 0, vertrieb: 0, marketing: 0, finanzen: 0, betrieb: 0, ceo: 0 };
  for (const p of b.team) out[p.role] = Math.max(out[p.role], p.skill / 100);
  return out;
}

/** Arbeitest du selbst in der Firma mit? Nicht mit Job, nicht in Haft, nicht nach Ablösung. */
export function ownerWorks(state: GameState, b: Business): boolean {
  return !b.passive && !b.ousted && !life(state).job && !hasFlag(state, 'inHaft') && !life(state).retired;
}

export function ownerSalary(def: BusinessDef, b: Pick<Business, 'plan' | 'staff'>, kw: number): number {
  const size = 1 + Math.min(3, Math.sqrt(b.staff) / 5);
  return Math.round(def.wage * kw * OWNER_PAY[b.plan.ownerPay].factor * size);
}

// ---------------------------------------------------------------------------
// Ein Geschäftsjahr (rein rechnerisch, ohne Spielstand)

export interface YearEnv {
  def: BusinessDef;
  k: number;
  kw: number;
  /** Börsenrendite des Jahres (Konjunktur). */
  m: number;
  /** Du arbeitest mit (zählt als Kopf). */
  works: boolean;
  /** Du bist nebenher beschäftigt (Job, Haft): Qualität leidet, außer es gibt eine Geschäftsführung. */
  absent: boolean;
  /** Deine Intelligenz 0 bis 100. */
  smarts: number;
}

export interface YearResult {
  demand: number;
  capacity: number;
  revenue: number;
  costs: { goods: number; staff: number; team: number; fixed: number; marketing: number; owner: number; interest: number; hiring: number };
  profit: number;
  tax: number;
  /** An alle Eigentümer ausgeschüttet. */
  dividend: number;
  /** Dein Gehalt (brutto). */
  ownerPay: number;
  hired: number;
  fired: number;
  quit: number;
  report: YearReport;
}

/** Bis hier steckt eine Firma Trubel ohne Folgen weg. */
export const CALM = 25;

/** Wie stark der Trubel über der ruhigen Zone schadet, 0 bis 1. */
export function chaos(b: Pick<Business, 'strain'>): number {
  return clamp(((b.strain ?? 0) - CALM) / (100 - CALM), 0, 1);
}

export function productivity(b: Pick<Business, 'morale' | 'team' | 'strain'>): number {
  const t = teamBonus(b);
  return (0.8 + b.morale / 250 + t.betrieb * 0.15 + t.technik * 0.1) * (1 - chaos(b) * 0.25) * (1 + modsOf(b as Grown).prod);
}

/** Köpfe neben den Angestellten: du, eine Geschäftsführung und die halbe Kraft jeder Schlüsselperson. */
export function extraHeads(b: Pick<Business, 'team'>, works: boolean): number {
  return (works ? 1 : 0) + b.team.filter((p) => p.role !== 'finanzen' && p.role !== 'ceo').length * 0.5;
}

export function capacityOf(def: BusinessDef, b: Pick<Business, 'staff' | 'morale' | 'team' | 'strain'>, works: boolean): number {
  const heads = b.staff + extraHeads(b, works);
  return Math.max(0.3, heads) * def.revenuePerHead * productivity(b);
}

/** Grundnachfrage ohne Zufall und bei normaler Konjunktur, in deutschen Euro. */
export function baseDemand(def: BusinessDef, b: Pick<Business, 'reach' | 'brand' | 'quality' | 'team'>): number {
  const t = teamBonus(b);
  return def.market * Math.pow(b.reach, 0.95) * (0.5 + b.brand / 100) * (0.6 + b.quality / 125) * (1 + t.vertrieb * 0.3) * (1 + modsOf(b as Grown).demand);
}

const fitFactor = (def: BusinessDef, b: Business) => (def.scalable ? Math.sqrt(b.fit ?? 1) : b.fit ?? 1);

/** Erwartete Nachfrage je Angebot in Stück, so wie der Marktbericht sie sieht. Die Resonanz kennt man erst nach dem ersten Jahr. */
export function expectedUnits(def: BusinessDef, b: Business, k: number): number[] {
  const base = baseDemand(def, b) * k * (b.profits.length ? fitFactor(def, b) : 1);
  return demandUnits(def, b, k, base, (id) => b.market!.trends[id].est);
}

/** Leute, die der Plan braucht (ohne dich und Schlüsselpersonen). */
export function staffNeeded(def: BusinessDef, b: Business, units: number[], works: boolean): number {
  const value = b.lineup!.reduce((s, p, i) => s + units[i] * offerDef(def, p.id).price, 0);
  return Math.max(0, Math.round(value / Math.max(1, def.revenuePerHead * productivity(b)) - extraHeads(b, works) - 0.1));
}

/** So viele Leute kommen oder gehen zu Jahresbeginn, wenn sich das Personal selbst anpasst. */
export function staffShift(b: Business, target: number): number {
  if (target > b.staff) return Math.min(target - b.staff, Math.max(2, Math.ceil(b.staff * 0.6)));
  if (target < b.staff - 1) return -Math.min(b.staff - target, Math.max(1, Math.floor(b.staff * 0.25)));
  return 0;
}

export function fixedCost(def: BusinessDef, b: Pick<Business, 'reach' | 'plan' | 'team'>, k: number): number {
  const t = teamBonus(b);
  return def.fixed * k * (1 + (b.reach - 1) * (def.fixedPerReach ?? 1)) * FOCUS[b.plan.focus].cost * (1 - t.finanzen * 0.1) * (1 + modsOf(b as Grown).fixed);
}

export function staffWage(def: BusinessDef, b: Pick<Business, 'plan'>, kw: number): number {
  return def.wage * kw * b.plan.wageLevel * (1 + modsOf(b as Grown).wage);
}

/** Anteil der Ware am üblichen Preis, nach eigener Fertigung, Logistik und Weichen. */
export const goodsShare = (def: BusinessDef, b: Business): number => (1 - def.margin) * (1 + modsOf(b).goods);

/** Verändert b. Gibt die Jahreszahlen zurück. */
export function simulateYear(b: Business, env: YearEnv, rng: Rng): YearResult {
  const { def, k, kw } = env;
  if (b.build && def.build) return buildYear(b, env, rng);
  const t = teamBonus(b);
  const mods = modsOf(b);
  const plan = b.plan;
  const ceo = t.ceo > 0;
  const absent = env.absent && !ceo;

  ensureMarket(def, b, rng);
  const lineup = b.lineup!.slice(0, 5);
  b.lineup = lineup;
  const market = b.market!;
  const planned = !!b.planned;
  const works = env.works || ceo;
  const wage = staffWage(def, b, kw);

  // Ohne eigenen Plan schätzt das Team die Mengen, mal gut, mal daneben.
  if (!planned) {
    const exp = expectedUnits(def, b, k);
    const slop = planSlop(b);
    lineup.forEach((p, i) => { p.units = niceUnits(exp[i] * Math.exp(slop * gauss(rng))); });
  }
  const units = lineup.map((p) => Math.max(0, p.units ?? 0));

  // Personal zu Jahresbeginn an den Plan anpassen.
  let hired = 0;
  let fired = 0;
  let hiring = 0;
  if (plan.autoStaff) {
    const d = staffShift(b, staffNeeded(def, b, units, works));
    hired = Math.max(0, d);
    fired = Math.max(0, -d);
    b.staff += d;
    hiring = hired * wage * 0.15 + fired * wage * 0.3;
  }

  const price = lineup.map((p) => offerDef(def, p.id).price * k);
  const cycle = Math.max(0.3, 1 + def.beta * (env.m - MARKET_MEAN));
  const fit = b.fit ?? 1;
  const noise = demandNoise(def, lineup.length, rng);
  const wanted = demandUnits(def, b, k, baseDemand(def, b) * k * cycle * fitFactor(def, b), (id) => market.trends[id].next).map((d, i) => d * noise[i]);
  const demand = wanted.reduce((s, d, i) => s + d * price[i], 0);
  const capacity = capacityOf(def, b, works) * k;
  const need = units.reduce((s, u, i) => s + u * price[i], 0);
  const scale = need > capacity ? capacity / need : 1;
  const util = capacity > 0 ? demand / capacity : 2;

  let revenue = 0;
  let goods = 0;
  let wasted = 0;
  let missed = 0;
  let madeValue = 0;
  const products = lineup.map((p, i) => {
    const made = Math.floor(units[i] * scale);
    const want = Math.max(0, Math.round(wanted[i]));
    const sold = Math.min(want, made);
    const unitCost = price[i] * goodsShare(def, b);
    const rest = (made - sold) * unitCost;
    const r = Math.round(sold * price[i] * p.price);
    goods += sold * unitCost + rest * (def.waste ?? 0.5);
    wasted += rest * (def.waste ?? 0.5);
    missed += (want - sold) * price[i] * p.price;
    madeValue += made * price[i];
    revenue += r;
    p.last = { demand: want, made, sold, revenue: r };
    (b.sales ??= {})[p.id] = (b.sales[p.id] ?? 0) + r;
    return { id: p.id, ...p.last };
  });

  const top = Object.entries(b.sales ?? {}).sort((x, y) => y[1] - x[1])[0];
  if (top) b.best = offerDef(def, top[0]).name;

  const staffCost = b.staff * wage;
  const teamCost = b.team.reduce((s, p) => s + p.salary, 0);
  // Jedes weitere Angebot macht den Betrieb etwas teurer.
  const fixed = fixedCost(def, b, k) * (1 + 0.08 * (lineup.length - 1));
  const marketing = revenue * plan.marketing;
  const owner = env.works ? ownerSalary(def, b, kw) : 0;
  const interest = b.debt * b.rate;

  const profit = Math.round(revenue - goods - staffCost - teamCost - fixed - marketing - owner - interest - hiring);
  let taxable = profit;
  if (profit > 0 && b.lossCarry > 0) {
    const use = Math.min(b.lossCarry, profit);
    taxable -= use;
    b.lossCarry -= use;
  } else if (profit < 0) b.lossCarry += -profit;
  const tax = Math.round(Math.max(0, taxable) * PROFIT_TAX);
  b.cash += profit - tax;

  // Tilgung: 15 % im Jahr, wenn die Kasse es hergibt.
  if (b.debt > 0) {
    const pay = Math.min(b.debt, Math.max(b.debt * (def.heavy ? 0.06 : 0.15), Math.min(b.debt, k * 1000)));
    if (b.cash >= pay) {
      b.cash -= pay;
      b.debt = Math.round(b.debt - pay);
    }
  }

  // Ausschüttung
  let dividend = 0;
  const after = profit - tax;
  if (plan.payout > 0 && after > 0) {
    const reserve = (staffCost + teamCost + fixed) * 0.25;
    dividend = Math.round(Math.max(0, Math.min(after * plan.payout, b.cash - reserve)));
    b.cash -= dividend;
  }

  // Entwicklung
  const f = FOCUS[plan.focus];
  const overload = util > 1.15;
  const soldOut = demand > 0 && madeValue < demand * 0.75;
  const avgPrice = lineup.reduce((s, p) => s + p.price, 0) / lineup.length;
  // Qualität und Bekanntheit bewegen sich auf einen Zielwert zu (30 % pro Jahr), plus Zufall.
  const qTarget = 48 + (env.smarts - 50) * 0.3 + f.quality * 3 + t.technik * 20 + (b.morale - 50) * 0.2 - (absent ? 20 : 0) - (overload ? 10 : 0) - chaos(b) * 14 + mods.quality;
  b.quality = clamp(b.quality + (qTarget - b.quality) * 0.3 + rng.int(-4, 4), 0, 100);
  const bTarget = 20 + b.quality * 0.45 + plan.marketing * 300 * (1 + t.marketing * 0.6) + clamp((1 - avgPrice) * 25, -8, 8) + f.brand * 3 - (overload || soldOut ? 8 : 0) + mods.brand;
  b.brand = clamp(b.brand + (bTarget - b.brand) * 0.3 + rng.int(-3, 3), 0, 100);
  const targetMorale = 55 + (plan.wageLevel - 1) * 100 + f.morale + t.betrieb * 15 - (util > 1.1 ? 12 : 0) + (profit > 0 ? 3 : -5) - (fired > 0 ? 8 : 0) + mods.morale;
  b.morale = clamp(b.morale + (targetMorale - b.morale) * 0.5 + rng.int(-4, 4), 0, 100);

  if (def.scalable) {
    const g = 0.62 * (def.virality ?? 0.2) * Math.pow(fit, 1.5) * Math.pow(Math.max(0, b.quality) / 55, 1.5) * f.growth * (0.6 + plan.marketing * 5) * (1 + t.marketing * 0.3) * (util > 1.2 ? 0.7 : 1) * Math.exp(0.45 * gauss(rng) - 0.1) * (1 + mods.growth);
    const churn = b.quality < 35 ? (35 - b.quality) / 60 : 0.03;
    b.reach = clamp(b.reach * (1 + g - churn), 1, maxReachOf(def, b));
  }

  let quit = 0;
  if (b.morale < 30 && b.staff > 0) {
    quit = Math.max(1, Math.round(b.staff * 0.12));
    b.staff -= quit;
  }

  b.utilization = Math.round(util * 100) / 100;
  const growth = b.lastRevenue > 0 ? revenue / b.lastRevenue - 1 : 0;
  b.growth = clamp(b.lastRevenue > 0 ? b.growth * 0.4 + growth * 0.6 : 0, -0.9, 5);
  b.lastRevenue = revenue;
  b.lastProfit = profit;
  b.avgProfit = Math.round(b.profits.length ? b.avgProfit * 0.6 + profit * 0.4 : profit);

  const shareBefore = market.share;
  b.strain = Math.round((b.strain ?? 0) * 0.55);
  const moves = stepMarket(def, b, rng);
  market.share = shareOf(b);
  const site = b.project ? stepProject(b, k, rng) : undefined;
  b.valuation = valuationOf(def, b, k);
  b.planned = false;
  if (b.insight) b.insight = Math.max(0, b.insight - 10);
  const report: YearReport = { ...(site ? { works: [site] } : {}), products, wasted: Math.round(wasted), missed: Math.round(missed), shareBefore, share: market.share, moves, planned };
  b.report = report;

  return {
    demand: Math.round(demand),
    capacity: Math.round(capacity),
    revenue,
    costs: { goods: Math.round(goods), staff: Math.round(staffCost), team: Math.round(teamCost), fixed: Math.round(fixed), marketing: Math.round(marketing), owner, interest: Math.round(interest), hiring: Math.round(hiring) },
    profit,
    tax,
    dividend,
    ownerPay: owner,
    hired,
    fired,
    quit,
    report,
  };
}

/** Firmenwert (100 %) in Landeswährung. */
export function valuationOf(def: BusinessDef, b: Pick<Business, 'lastRevenue' | 'growth' | 'avgProfit' | 'cash' | 'debt' | 'quality' | 'reach' | 'listed' | 'built' | 'sunk' | 'stall'>, k: number): number {
  const growthAdj = clamp(1 + 1.5 * b.growth, 0.5, 3);
  // Kleine Firmen werden für etwa 4 Jahresgewinne verkauft, skalierbare für mehr.
  let op = Math.max(b.lastRevenue * def.multiple * growthAdj * (0.7 + b.quality / 170), b.avgProfit * (def.scalable ? 10 : 4), 0);
  // Vor dem großen Umsatz bewerten Investoren die Idee und das Team (Mindestbewertung), mit wachsendem Umsatz zählen die Zahlen.
  if (def.vc && !b.listed) {
    // Jede geschaffte Bauetappe macht die Idee glaubwürdiger.
    const pre = (def.preMoney ?? 1_000_000) * k * Math.pow(def.leap ?? 1.8, b.built ?? 0) * Math.pow(0.88, b.stall ?? 0);
    const fade = clamp(1 - b.lastRevenue / (pre * 0.5), 0, 1);
    op = Math.max(op, pre * Math.pow(Math.max(0.1, b.quality / 50), 1.5) * Math.min(2, Math.sqrt(b.reach)) * 0.8 * fade);
  }
  op *= 1 + modsOf(b as Grown).value;
  // Gebäude, Schiffe und Maschinen sind auch ohne Gewinn etwas wert.
  if (b.sunk) op = Math.max(op, b.sunk * 0.65);
  const equity = Math.max(0, op + b.cash - b.debt);
  return Math.round(equity * (b.listed?.sentiment ?? 1));
}

/** Was ohne die Fantasie der Investoren da ist: Kasse, Gebäude, Maschinen. */
const solid = (b: Business) => Math.max(0, b.cash - b.debt + (b.sunk ?? 0) * 0.65);

/** Was Käufer zahlen. Vor der Eröffnung und vor dem ersten Geschäftsjahr zählt fast nur, was wirklich da ist. */
export function saleValue(def: BusinessDef, b: Business, k: number): number {
  if (b.build) return Math.round(solid(b) + Math.max(0, b.valuation - b.cash + b.debt) * 0.3 * ((b.built ?? 0) / def.build!.length));
  if (def.vc && !b.years.length && !b.rounds.length) return Math.round(solid(b) + def.startCost * k * 0.5);
  return b.valuation;
}

/** Zählt zum Vermögen: die Bewertung, sobald Investoren sie bezahlt haben oder die Firma verkauft. */
const paperValue = (b: Business) => (b.build && !b.rounds.length ? solid(b) : b.valuation);

/** Dein Anteil am Firmenwert (zählt zum Vermögen und zum Erbe). */
export function businessValue(state: GameState): number {
  const b = currentBusiness(state);
  if (!b) return (life(state).firms ?? []).reduce((s, x) => s + saleShare(x, paperValue(x)), 0);
  if (b.v !== 2) return Math.max(0, Math.round(b.avgProfit * 3));
  return saleShare(b, paperValue(b)) + (life(state).firms ?? []).reduce((s, x) => s + saleShare(x, paperValue(x)), 0);
}

/** Kreditrahmen der Firma (insgesamt, inklusive schon genutzt). */
export function creditLimit(def: BusinessDef, b: Business, k: number): number {
  const t = teamBonus(b);
  const base = Math.max(def.startCost * k * (def.heavy ? 0.5 : 1), b.lastRevenue * 0.35 + Math.max(0, b.avgProfit) * 3, (b.sunk ?? 0) * 0.5);
  return Math.round(base * (1 + t.finanzen * 0.3) * (b.quality < 25 ? 0.5 : 1));
}

export function loanRate(b: Business): number {
  const t = teamBonus(b);
  return Math.round((0.055 + (b.quality < 40 ? 0.025 : 0) + (b.debt > b.lastRevenue * 0.6 ? 0.02 : 0) - t.finanzen * 0.01) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Prognosen (Monte Carlo mit genau dem Modell oben)

function envFor(state: GameState, def: BusinessDef, b: Business): Omit<YearEnv, 'm'> {
  const { k, kw } = localFactors(state);
  const works = ownerWorks(state, b);
  return { def, k, kw, works, absent: !works && !b.ousted, smarts: state.character.stats.smarts };
}

function seedFor(state: GameState, salt: string): number {
  let seed = (state.seed ^ (state.character.age * 7919)) >>> 0;
  for (const ch of salt) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return seed;
}

export interface BusinessForecast {
  /** Chance auf Gewinn nächstes Jahr (Prozent). */
  profitChance: number;
  /** Umsatz und Gewinn: schlechtes (1 von 10), mittleres und gutes Jahr. */
  revenue: [number, number, number];
  profit: [number, number, number];
  /** Chance, die nächsten drei Jahre ohne Insolvenz zu überstehen (Prozent). */
  survive3: number;
  /** Wie lange die Kasse bei mittlerem Verlauf reicht (Jahre, Infinity bei Gewinn). */
  runway: number;
}

function quant(v: number[], q: number) {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

/** Kann die Firma ein Minus decken? (Kreditrahmen, dann dein Geld.) Verändert b und gibt das verbrauchte Privatgeld zurück. */
export function coverCash(def: BusinessDef, b: Business, k: number, privateMoney: number): { ok: boolean; borrowed: number; fromOwner: number } {
  let borrowed = 0;
  let fromOwner = 0;
  if (b.cash < 0) {
    const room = Math.max(0, creditLimit(def, b, k) - b.debt);
    borrowed = Math.min(room, -b.cash);
    if (borrowed > 0) {
      if (b.debt === 0) b.rate = loanRate(b) + 0.02;
      b.debt += borrowed;
      b.cash += borrowed;
    }
  }
  if (b.cash < 0 && b.plan.backstop && privateMoney > 0) {
    fromOwner = Math.min(privateMoney, -b.cash);
    b.cash += fromOwner;
  }
  return { ok: b.cash >= 0, borrowed, fromOwner };
}

export function forecast(state: GameState, content: LifeContent, b: Business, runs = 250): BusinessForecast {
  const def = businessDef(content, b.id)!;
  b = withMarket(state, def, b);
  const env = envFor(state, def, b);
  const rng = new Rng(seedFor(state, b.id + 'f'));
  const revs: number[] = [];
  const profs: number[] = [];
  let alive = 0;
  for (let r = 0; r < runs; r++) {
    const x = structuredClone(b);
    blurFuture(x, rng);
    let money = Math.max(0, state.character.money);
    let ok = true;
    for (let y = 0; y < 3 && ok; y++) {
      const res = simulateYear(x, { ...env, m: MARKET_MEAN + MARKET_SD * gauss(rng) }, rng);
      if (y === 0) {
        revs.push(res.revenue);
        profs.push(res.profit);
      }
      const c = coverCash(def, x, env.k, money);
      money -= c.fromOwner;
      ok = c.ok;
    }
    if (ok && !b.build) alive++;
  }
  const mid = quant(profs, 0.5);
  return {
    profitChance: percent(profs.filter((p) => p > 0).length / runs),
    revenue: [quant(revs, 0.1), quant(revs, 0.5), quant(revs, 0.9)],
    profit: [quant(profs, 0.1), mid, quant(profs, 0.9)],
    survive3: percent(alive / runs),
    runway: mid >= 0 ? Infinity : Math.max(0, Math.round(((b.cash + Math.max(0, creditLimit(def, b, env.k) - b.debt)) / -mid) * 10) / 10),
  };
}

// ---------------------------------------------------------------------------
// Gründung

export interface CapitalOption {
  id: string;
  label: string;
  /** Großes Kapital: Geld von Partnern und vom Staat, dein Anteil danach, nötiger Gründerruf. */
  partner?: number;
  grant?: number;
  share?: number;
  rep?: number;
  fund?: string;
  /** Eigenes Geld. */
  own: number;
  /** Gründerkredit. */
  loan: number;
}

export interface BusinessOffer {
  def: BusinessDef;
  cost: number;
  eligible: boolean;
  reason?: string;
  /** Chance, nach fünf Jahren noch im Geschäft zu sein (Prozent), mit der kleinsten möglichen Kapitalausstattung. */
  survival: number;
  options: (CapitalOption & { survival: number; affordable: boolean })[];
}

export function startQuality(state: GameState, def: BusinessDef, content?: LifeContent): number {
  const st = state.character.stats;
  const skill = def.qualificationsAny ? 8 : 0;
  // Wer in der Branche gearbeitet oder schon gegründet hat, startet besser (bis +12).
  const exp = content ? Math.min(12, sectorYears(state, content, def.sector) * 1.2) : 0;
  return clamp(22 + st.smarts * 0.28 + st.happiness * 0.08 + st.looks * 0.04 + skill + exp, 10, 80);
}

/** Jahre in einer Branche: Jobs zählen voll, eigene Firmen auch. */
export function sectorYears(state: GameState, content: LifeContent, sector: string): number {
  const l = life(state);
  let years = 0;
  for (const e of l.career) if (jobDef(content, e.id)?.sector === sector) years += e.toAge - e.fromAge;
  if (l.job && jobDef(content, l.job.id)?.sector === sector) years += state.character.age - l.job.sinceAge;
  for (const r of businessHistory(state)) if (r.sector === sector) years += r.toAge - r.fromAge;
  const b = currentBusiness(state);
  if (b && b.sector === sector) years += state.character.age - b.foundedAge;
  return years;
}

export function newBusiness(state: GameState, def: BusinessDef, cash: number, loan: number, name?: string, content?: LifeContent, fit?: number, starter?: string): Business {
  const { k } = localFactors(state);
  const q = Math.round(startQuality(state, def, content));
  const b: Business = {
    id: def.id,
    sector: def.sector,
    name: name?.trim() || def.name,
    emoji: def.emoji,
    foundedAge: state.character.age,
    invested: cash - loan + def.startCost * k,
    quality: q,
    brand: 18,
    morale: 62,
    staff: def.build ? Math.min(def.startStaff, Math.max(1, Math.round(def.startStaff * 0.1))) : def.startStaff,
    reach: 1,
    fit: fit ?? 1,
    cash,
    debt: loan,
    rate: loan > 0 ? 0.05 : 0,
    ownership: 1,
    investors: [],
    team: [],
    plan: defaultPlan(def),
    lastRevenue: 0,
    growth: 0,
    lastProfit: 0,
    avgProfit: 0,
    profits: [],
    years: [],
    valuation: 0,
    utilization: 1,
    lossCarry: 0,
    rounds: [],
    v: 2,
  };
  if (def.build) {
    b.build = { step: 0, mode: 'normal', slips: 0 };
    b.sunk = Math.round(def.startCost * k);
  } else if (def.heavy) b.sunk = Math.round(def.startCost * k);
  ensureMarket(def, b, new Rng(seedFor(state, def.id + 'm')), starter);
  b.valuation = valuationOf(def, b, k);
  return b;
}

/** Marktresonanz würfeln: lokal um 0,9 (sd 0,35), skalierbar meist schwach, selten ein Volltreffer (Median 0,6, über 1 bei etwa jeder fünften). */
export function rollFit(def: BusinessDef, rng: Rng): number {
  const g = gauss(rng);
  return Math.round(clamp(def.scalable ? Math.exp(0.65 * g - 0.5) : Math.exp(0.35 * g - 0.1), 0.2, 4) * 100) / 100;
}

export function fitLabel(fit: number, scalable?: boolean): { label: string; emoji: string } {
  const f = scalable ? fit / 0.6 : fit;
  if (f < 0.75) return { label: tr`Schwach`, emoji: '🥶' };
  if (f < 1.1) return { label: tr`Ordentlich`, emoji: '🙂' };
  if (f < 1.5) return { label: tr`Gut`, emoji: '😃' };
  return { label: tr`Begeistert`, emoji: '🤩' };
}

/**
 * Chance, nach `years` Jahren noch im Geschäft zu sein, mit Standardplan. Simuliert mit simulateYear().
 * Mit Bauphase: Chance, dass es überhaupt zur Eröffnung kommt. Bei Startups zahlen Runden die Etappen, geschätzt mit 60 % im Jahr.
 */
export function survivalChance(state: GameState, def: BusinessDef, years = 5, runs = 200, own?: number, loan = 0, content?: LifeContent, extra = 0): number {
  const { k, kw } = localFactors(state);
  const cost = def.startCost * k;
  const ownMoney = own ?? cost;
  const works = !life(state).job;
  const rng = new Rng(seedFor(state, def.id + 's'));
  let alive = 0;
  for (let r = 0; r < runs; r++) {
    const b = newBusiness(state, def, ownMoney + loan + extra - cost, loan, undefined, content, rollFit(def, rng));
    blurFuture(b, rng);
    let money = Math.max(0, state.character.money - ownMoney);
    let ok = true;
    const span = def.build ? def.build.length + 3 : years;
    for (let y = 0; y < span && ok && (y === 0 || !def.build || b.build); y++) {
      const next = def.vc && b.build ? def.build?.[b.build.step] : undefined;
      if (next && y && b.cash < next.cost * k * 1.2 && rng.chance(0.6)) b.cash += next.cost * k * 1.5;
      simulateYear(b, { def, k, kw, works, absent: !works, smarts: state.character.stats.smarts, m: MARKET_MEAN + MARKET_SD * gauss(rng) }, rng);
      b.profits.push([y, b.lastProfit]);
      const c = coverCash(def, b, k, money);
      money -= c.fromOwner;
      ok = c.ok;
    }
    if (ok && !b.build) alive++;
  }
  return percent(alive / runs);
}

export function capitalOptions(state: GameState, def: BusinessDef): CapitalOption[] {
  const { k } = localFactors(state);
  const cost = Math.round(def.startCost * k);
  const money = Math.max(0, state.character.money);
  if (def.heavy || def.build) return mixOptions(state, def);
  const loanMax = cost;
  return [
    { id: 'knapp', label: tr`Knapp`, own: cost, loan: 0 },
    { id: 'solide', label: tr`Solide`, own: Math.round(cost * 1.6), loan: 0 },
    { id: 'gross', label: tr`Mit Polster`, own: Math.round(cost * 2.5), loan: 0 },
    // Mit Gründerkredit: Wer nicht genug hat, leiht bis zu den Startkosten.
    ...(money < cost && money >= cost * 0.3 ? [{ id: 'knapp' as const, label: tr`Mit Gründerkredit`, own: Math.round(money), loan: Math.min(loanMax, Math.round(cost * 1.3 - money)) }] : []),
  ];
}

/** Chancen je Spielstand. Sie werden erst gerechnet, wenn eine Ansicht sie zeigt: Alle auf einmal dauern spürbar lange. */
const chances = new WeakMap<GameState, Map<string, number>>();
function offerChance(state: GameState, def: BusinessDef, o: Pick<CapitalOption, 'own' | 'loan' | 'partner' | 'grant'>, content: LifeContent): number {
  let known = chances.get(state);
  if (!known) chances.set(state, (known = new Map()));
  const extra = (o.partner ?? 0) + (o.grant ?? 0);
  const key = `${def.id}:${o.own}:${o.loan}:${extra}`;
  let c = known.get(key);
  if (c === undefined) known.set(key, (c = survivalChance(state, def, 5, 120, o.own, o.loan, content, extra)));
  return c;
}

export function businessOffers(state: GameState, content: LifeContent): BusinessOffer[] {
  const ch = state.character;
  const own = currentBusiness(state);
  const { k } = localFactors(state);
  return businessTypes(content).map((def) => {
    const cost = Math.round(def.startCost * k);
    const rep = def.heavy || def.build ? founderRep(state) : 0;
    let reason: string | undefined;
    if (ch.age < 18) reason = tr`Ab 18.`;
    else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
    else if (own) reason = foundBlock(state);
    else if (def.minSmarts && ch.stats.smarts < def.minSmarts) reason = tr`Braucht mehr Köpfchen (Intelligenz ${def.minSmarts}).`;
    else if (def.qualificationsAny && !meetsQualification(state, { qualificationsAny: def.qualificationsAny })) reason = tr`Braucht einen passenden Abschluss.`;
    else if (def.flagsAll && !def.flagsAll.every((f) => ch.flags.includes(f))) reason = def.flagsAll.includes('fuehrerschein') ? tr`Braucht einen Führerschein.` : tr`Voraussetzung fehlt.`;
    const raw = capitalOptions(state, def).map((o) => ({ ...o, affordable: ch.money >= o.own && rep >= (o.rep ?? 0), survival: 0 }));
    const minOwn = Math.min(...raw.map((o) => o.own));
    const needsRep = raw.some((o) => ch.money >= o.own) ? tr` und einem besseren Gründerruf` : '';
    if (!reason && !raw.some((o) => o.affordable)) reason = def.heavy || def.build ? tr`Ab ${formatMoney(minOwn, state)} eigenem Geld${needsRep}.` : tr`Du brauchst ${formatMoney(cost, state)} Startkapital (oder ein Drittel davon für einen Gründerkredit).`;
    const options = raw.map((o) => ({ ...o, get survival() { return reason || !o.affordable ? 0 : offerChance(state, def, o, content); } }));
    return {
      def, cost, eligible: !reason, reason, options,
      get survival() {
        const first = options.find((o) => o.affordable && o.survival > 0) ?? options[0];
        return first.survival || offerChance(state, def, first, content);
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Altdaten und Lebensalter

/** Bringt eine Firma aus älteren Spielständen auf das neue Modell. Verändert b. */
export function migrateBusiness(state: GameState, def: BusinessDef, b: Business) {
  if (b.v === 2) return;
  const { k } = localFactors(state);
  const scale = b.scale ?? 1;
  b.sector ??= def.sector;
  b.brand ??= clamp(Math.round(b.quality * 0.6), 5, 80);
  b.morale ??= 60;
  b.fit ??= 1;
  b.staff ??= Math.round(def.startStaff * scale);
  b.reach ??= def.scalable ? 1 + (b.traction ?? 0) / 8 : Math.max(1, Math.round(scale));
  b.cash ??= Math.max(0, Math.round(b.avgProfit * 0.5));
  b.debt ??= 0;
  b.rate ??= 0;
  b.ownership ??= 1;
  b.investors ??= [];
  b.team ??= [];
  b.plan ??= defaultPlan(def);
  b.lastRevenue ??= Math.round(baseDemand(def, b) * k);
  b.growth ??= 0;
  b.years ??= [];
  b.utilization ??= 1;
  b.lossCarry ??= 0;
  b.rounds ??= [];
  b.v = 2;
  b.valuation = valuationOf(def, b, k);
}

/** Firma samt Markt. Alte Stände bekommen ihn hier, ohne den Spielstand zu verändern. */
export function withMarket(state: GameState, def: BusinessDef, b: Business): Business {
  if (b.market && b.lineup?.length) return b;
  const x = structuredClone(b);
  initMarket(state, def, x);
  return x;
}

/** Legt einen fehlenden Markt an, immer gleich bei gleichem Alter. Verändert b. */
export function initMarket(state: GameState, def: BusinessDef, b: Business) {
  if (!b.market || !b.lineup?.length) ensureMarket(def, b, new Rng(seedFor(state, `${b.id}${b.foundedAge}m`)));
}

/** Alle Altersangaben verschieben (z. B. beim Erben auf das Alter des Kindes). */
export function shiftBusinessAges(b: Business, delta: number) {
  b.foundedAge += delta;
  b.profits = b.profits.map(([a, p]) => [a + delta, p]);
  b.years = (b.years ?? []).map(([a, ...rest]) => [a + delta, ...rest] as BizYear);
  for (const i of b.investors ?? []) i.age += delta;
  for (const p of b.team ?? []) p.sinceAge += delta;
  if (b.lastRoundAge !== undefined) b.lastRoundAge += delta;
  if (b.listed) b.listed.ipoAge += delta;
  if (b.talks) b.talks.age += delta;
  for (const n of b.notes ?? []) n.age += delta;
  if (b.promptAges) for (const key of Object.keys(b.promptAges)) b.promptAges[key] += delta;
}

/** Besonderes aus der Firmengeschichte für die Lebensbilanz. */
function highlightsOf(b: Business): string[] {
  const out: string[] = [];
  if (b.best) out.push(tr`Bestseller: ${b.best}`);
  if ((b.peakShare ?? 0) >= 0.3) out.push(tr`Bis zu ${Math.round(b.peakShare! * 100)} % Marktanteil`);
  if (b.rivalsBeaten) out.push(b.rivalsBeaten === 1 ? tr`Einen Rivalen vom Markt gedrängt` : tr`${b.rivalsBeaten} Rivalen vom Markt gedrängt`);
  if (b.stage && b.stage >= 2) out.push(tr`Größe: ${STAGES[b.stage].name}`);
  const deeds = (b.done ?? []).map((id) => BIG_PROJECTS.find((p) => p.id === id)?.name).filter(Boolean);
  if (deeds.length) out.push(tr`Großprojekte: ${deeds.join(', ')}`);
  if (b.regions?.length) out.push(tr`Im Ausland: ${b.regions.map((id) => FOREIGN.find((r) => r.id === id)?.name ?? id).join(', ')}`);
  if (b.pivots) out.push(b.pivots === 1 ? tr`Einmal alles umgeworfen` : tr`${b.pivots}-mal alles umgeworfen`);
  if (b.goalsMet) out.push(b.goalsMet === 1 ? tr`Ein Jahresziel erreicht` : tr`${b.goalsMet} Jahresziele erreicht`);
  return out;
}

/** Rückblick auf eine Firma: für die Firmengeschichte und, solange sie läuft, für die Lebensbilanz. */
export function businessRecordOf(state: GameState, b: Business): Omit<BusinessRecord, 'outcome' | 'payout'> {
  return {
    id: b.id,
    name: b.name,
    emoji: b.emoji,
    sector: b.sector ?? '',
    fromAge: b.foundedAge,
    toAge: state.character.age,
    peakValue: Math.round(Math.max(b.peakValue ?? 0, b.valuation * b.ownership)),
    peakStaff: Math.max(b.peakStaff ?? 0, b.staff + b.team.length),
    invested: Math.round(b.invested),
    ownership: b.ownership,
    years: (b.years ?? []).map((y) => y.map(Math.round) as BizYear),
    ...(b.listed ? { ipoAge: b.listed.ipoAge } : {}),
    ...(b.investors?.length ? { raised: Math.round(b.investors.reduce((s, i) => s + i.invested, 0)) } : {}),
    ...(highlightsOf(b).length ? { highlights: highlightsOf(b) } : {}),
    ...(b.team.length ? { team: [...b.team].sort((x, y) => x.sinceAge - y.sinceAge).slice(0, 4).map(({ name, role }) => ({ name, role })) } : {}),
  };
}

/** Firma beenden und in der Firmengeschichte vermerken. Verändert state. */
export function endBusiness(state: GameState, outcome: BusinessRecord['outcome'], payout?: number) {
  const l = life(state) as { business?: Business | null; businessHistory?: BusinessRecord[] };
  const b = l.business;
  if (!b) return;
  (l.businessHistory ??= []).push({ ...businessRecordOf(state, b), outcome, ...(payout !== undefined ? { payout: Math.round(payout) } : {}) });
  l.business = null;
  // In der Holding rückt die nächste Firma nach.
  const rest = life(state).firms;
  if (rest?.length) {
    l.business = rest.shift()!;
    l.business.passive = false;
  }
}

export function businessLog(state: GameState, b: Business, text: string, age?: number) {
  log(state, oneDot(text.replace(/\{firma\}/g, b.name)), age);
}

export function marketReturn(state: GameState): number {
  return peekMarket(state)?.lastMarket ?? MARKET_MEAN;
}
