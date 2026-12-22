import type { Rng } from '../core';
import type { Business, BusinessDef } from './business';
import { gauss, normCdf } from './random';
import { clamp } from './util';
import { tr } from '../i18n';

/*
 * Markt der eigenen Firma: Angebote, Nachfrage, Jahresplan und Rivalen. Rein rechnerisch, ohne Spielstand.
 *
 * - Jede Firmenart hat fünf Angebote (business.json → offers). Eine Firma führt bis zu fünf davon (Platz wächst mit dem Team).
 * - Je Angebot läuft ein Trend um 1 herum (Schwung `swing`). Der Wert fürs nächste Jahr steht schon fest (`next`), zu sehen ist
 *   nur eine Schätzung (`est`) mit Fehler `err`. Marktforschung macht sie genau.
 * - Nachfrage je Angebot = Grundnachfrage der Firma · Gewicht · Trend · Frische · Treffer · Preis^−Elastizität · Rang im Sortiment
 *   (das zweite Angebot bringt weniger Zusatz als das erste) · Druck der Rivalen.
 * - Der Plan legt Preis und Menge je Angebot fest. Zu wenig geplant: entgangener Umsatz und genervte Kundschaft.
 *   Zu viel: Ware verdirbt (`waste` der Firmenart) und das Team steht herum.
 * - Ohne eigenen Plan schätzt das Team selbst, mit Fehler `slop`.
 * - Drei Rivalen mit Stärke 0 bis 100 machen jedes Jahr Züge (Preiskampf, Kopie, Abwerbung …) und wachsen mit, wenn du groß wirst.
 */

export interface OfferDef {
  id: string;
  type: string;
  name: string;
  emoji: string;
  /** Üblicher Preis je Stück in deutschen Euro. */
  price: number;
  /** Einheit in der Mehrzahl, z. B. "Tassen". */
  per: string;
  /** Wie stark die Nachfrage schwankt (0,05 ruhig, 0,45 wild). */
  swing: number;
  weight: number;
  desc?: string;
  minQuality?: number;
}

export interface ProductYear {
  demand: number;
  made: number;
  sold: number;
  revenue: number;
}

export interface Product {
  /** Id des Angebots. */
  id: string;
  /** Preis relativ zum üblichen Preis. */
  price: number;
  /** Geplante Menge fürs nächste Jahr (nur gültig, wenn b.planned). */
  units?: number;
  /** Frische 0 bis 100, altert jedes Jahr. */
  fresh: number;
  /** Wie gut die Neuheit gelungen ist (0,75 Flop, 1 ordentlich, 1,3 Volltreffer). */
  hit?: number;
  last?: ProductYear;
}

export interface Trend {
  now: number;
  next: number;
  est: number;
  err: number;
  mom: number;
  hist: number[];
}

export type RivalStyle = 'billig' | 'platzhirsch' | 'edel' | 'wild';

export interface Rival {
  id: number;
  name: string;
  style: RivalStyle;
  /** 0 bis 100, vergleichbar mit ownPower(). */
  power: number;
  /** Führt nächstes Jahr einen Preiskampf gegen dich. */
  war?: boolean;
}

export type RivalMoveId = 'preiskampf' | 'werbung' | 'kopie' | 'abwerben' | 'skandal' | 'pleite' | 'expansion' | 'neu' | 'kartell' | 'frieden';

export interface RivalMove {
  id: RivalMoveId;
  name: string;
  /** Betroffenes Angebot (Kopie). */
  offer?: string;
  /** Strafe (Kartell) in Landeswährung. */
  amount?: number;
}

export interface CompanyMarket {
  trends: Record<string, Trend>;
  rivals: Rival[];
  /** Marktanteil 0 bis 1. */
  share: number;
  /** Verbotene Preisabsprache läuft noch so viele Jahre. */
  pact?: number;
  nextRival: number;
}

export interface YearReport {
  products: (ProductYear & { id: string })[];
  /** Verlust durch Reste in Landeswährung. */
  wasted: number;
  /** Entgangener Umsatz in Landeswährung. */
  missed: number;
  shareBefore: number;
  share: number;
  moves: RivalMove[];
  planned: boolean;
  goal?: { text: string; ok: boolean };
}

/** Eicht die Nachfrage so, dass Firmen ohne eigenen Plan etwa so gut laufen wie ein solider Betrieb (./bl sim firma). */
const DEMAND_SCALE = 1.15;
/** Anteil der alten Jahresschwankung, der neben dem Trend als reiner Zufall bleibt. */
const NOISE = 0.7;
/** Zusätzliche Angebote bringen immer weniger neue Kundschaft. */
const RANK = [1, 0.42, 0.28, 0.2, 0.15];
export const PRICE_MIN = 0.7;
export const PRICE_MAX = 1.6;

// ---------------------------------------------------------------------------
// Angebote

export function offersOf(def: BusinessDef): OfferDef[] {
  return def.offers?.length ? def.offers : [{ id: `${def.id}_1`, type: def.id, name: def.name, emoji: def.emoji, price: 100, per: tr`Aufträge`/*orders*/, swing: 0.15, weight: 1 }];
}

export function offerDef(def: BusinessDef, id: string): OfferDef {
  const all = offersOf(def);
  return all.find((o) => o.id === id) ?? all[0];
}

/** So viele Angebote kann die Firma gleichzeitig führen. */
export function maxOffers(b: Pick<Business, 'staff' | 'team'>): number {
  const n = b.staff + b.team.length;
  return n >= 100 ? 5 : n >= 25 ? 4 : n >= 8 ? 3 : 2;
}

/** Ab so vielen Leuten gibt es den nächsten Platz im Sortiment (null = alle offen). */
export function nextOfferAt(b: Pick<Business, 'staff' | 'team'>): number | null {
  return [8, 25, 100][maxOffers(b) - 2] ?? null;
}

// ---------------------------------------------------------------------------
// Trends

function firstTrend(o: OfferDef, rng: Rng): Trend {
  let now = clamp(1 + o.swing * 1.1 * gauss(rng), 0.45, 1.9);
  let mom = o.swing * 0.5 * gauss(rng);
  const hist: number[] = [];
  for (let i = 0; i < 4; i++) {
    hist.push(round2(now));
    [now, mom] = stepIndex(o, now, mom, rng);
  }
  const t: Trend = { now, next: now, est: now, err: 0.2, mom, hist };
  rollNext(o, t, 0.2, rng);
  return t;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

function stepIndex(o: OfferDef, now: number, mom: number, rng: Rng): [number, number] {
  const m = mom * 0.45 + o.swing * 0.48 * gauss(rng);
  return [clamp(1 + (now - 1) * 0.68 + m, 0.4, 2.1), m];
}

function rollNext(o: OfferDef, t: Trend, err: number, rng: Rng) {
  [t.next, t.mom] = stepIndex(o, t.now, t.mom, rng);
  t.err = err;
  t.est = clamp(t.next * Math.exp(err * gauss(rng)), 0.3, 2.6);
}

/** Fehler der Schätzung: Marketing und Vertrieb kennen den Markt besser. */
export function estimateError(b: Pick<Business, 'team'>): number {
  const skill = (r: string) => Math.max(0, ...b.team.filter((p) => p.role === r).map((p) => p.skill / 100));
  return 0.2 - skill('marketing') * 0.06 - skill('vertrieb') * 0.05;
}

export type TrendMood = 'boom' | 'steigt' | 'stabil' | 'faellt' | 'flaute';

/** Was der Marktbericht übers nächste Jahr sagt (aus der Schätzung, nicht aus der Wahrheit). */
export function trendMood(t: Trend): TrendMood {
  if (t.est >= 1.35) return 'boom';
  if (t.est <= 0.68) return 'flaute';
  const d = t.est / t.now - 1;
  return d > 0.09 ? 'steigt' : d < -0.09 ? 'faellt' : 'stabil';
}

export const MOODS: Record<TrendMood, { label: string; emoji: string; tone: 'good' | 'mid' | 'bad' }> = {
  boom: { label: tr`Boom`/*Boom*/, emoji: '🔥', tone: 'good' },
  steigt: { label: tr`Im Kommen`/*On the rise*/, emoji: '📈', tone: 'good' },
  stabil: { label: tr`Stabil`/*Stable*/, emoji: '⚖️', tone: 'mid' },
  faellt: { label: tr`Kühlt ab`/*Cooling off*/, emoji: '📉', tone: 'mid' },
  flaute: { label: tr`Flaute`/*Slump*/, emoji: '🥶', tone: 'bad' },
};

// ---------------------------------------------------------------------------
// Rivalen

export const STYLES: Record<RivalStyle, { label: string; emoji: string; base: number }> = {
  billig: { label: tr`Billigheimer`/*Cut-price rival*/, emoji: '🏷️', base: 40 },
  platzhirsch: { label: tr`Platzhirsch`/*Top dog*/, emoji: '🦌', base: 55 },
  edel: { label: tr`Edelmarke`/*Luxury brand*/, emoji: '💎', base: 48 },
  wild: { label: tr`Junge Wilde`/*Young upstarts*/, emoji: '🚀', base: 38 },
};
const STYLE_IDS = Object.keys(STYLES) as RivalStyle[];

function newRival(def: BusinessDef, m: CompanyMarket, rng: Rng): Rival {
  const pool = (def.rivals?.length ? def.rivals : ['Konkurrenz & Co', 'Nebenan GmbH', 'Die Anderen']).filter((n) => !m.rivals.some((r) => r.name === n));
  const style = rng.pick(STYLE_IDS.filter((s) => !m.rivals.some((r) => r.style === s)));
  const name = pool.length ? rng.pick(pool) : `${def.name} ${m.nextRival}`;
  return { id: m.nextRival++, name, style, power: clamp(STYLES[style].base - 6 + 7 * gauss(rng), 20, 75) };
}

/** Eigene Stärke am Markt, 0 bis etwa 110. */
export function ownPower(b: Pick<Business, 'quality' | 'brand' | 'reach'>): number {
  return b.quality * 0.55 + b.brand * 0.45 + Math.min(12, Math.log2(Math.max(1, b.reach)) * 3);
}

export function shareOf(b: Business): number {
  const m = b.market;
  if (!m) return 0;
  const w = (p: number) => Math.exp(p / 22);
  const own = w(ownPower(b));
  return own / (own + m.rivals.reduce((s, r) => s + w(r.power), 0) + w(12));
}

/** Druck der Rivalen auf die Nachfrage: unter 1 nehmen sie dir Kundschaft weg, über 1 läuft sie dir zu. */
export function pressure(b: Business): number {
  const m = b.market;
  if (!m) return 1;
  const avg = m.rivals.length ? m.rivals.reduce((s, r) => s + r.power, 0) / 3 : 0;
  const war = m.pact ? 0 : m.rivals.filter((r) => r.war).length;
  return clamp(1 + (ownPower(b) - avg) / 130, 0.7, 1.25) * Math.pow(0.88, war) * (m.pact ? 1.12 : 1);
}

// ---------------------------------------------------------------------------
// Nachfrage

/** Legt Markt, Rivalen und das erste Angebot an, falls sie fehlen. Verändert b. */
export function ensureMarket(def: BusinessDef, b: Business, rng: Rng, starter?: string) {
  if (!b.market) {
    const m: CompanyMarket = { trends: {}, rivals: [], share: 0, nextRival: 1 };
    for (const o of offersOf(def)) m.trends[o.id] = firstTrend(o, rng);
    for (let i = 0; i < 3; i++) m.rivals.push(newRival(def, m, rng));
    b.market = m;
  }
  for (const o of offersOf(def)) b.market.trends[o.id] ??= firstTrend(o, rng);
  if (!b.lineup?.length) {
    const best = [...offersOf(def)].filter((o) => (o.minQuality ?? 0) <= b.quality).sort((x, y) => b.market!.trends[y.id].est * y.weight - b.market!.trends[x.id].est * x.weight)[0] ?? offersOf(def)[0];
    const id = starter && offersOf(def).some((o) => o.id === starter) ? starter : best.id;
    b.lineup = [{ id, price: b.plan.price === 'premium' ? 1.2 : b.plan.price === 'guenstig' ? 0.9 : 1, fresh: 85 }];
  }
  b.market.share = shareOf(b);
}

/** Wie empfindlich die Kundschaft auf Preise reagiert. Gute und bekannte Firmen dürfen mehr verlangen. */
export function elasticity(b: Pick<Business, 'quality' | 'brand'>): number {
  return clamp(3.3 - b.quality * 0.011 - b.brand * 0.007, 1.4, 3.3);
}

const freshFactor = (f: number) => 0.82 + f / 280;

/** Nachfrage je Angebot in Stück. `base` ist die Grundnachfrage der Firma in Landeswährung (baseDemand · k · Konjunktur · Resonanz). */
export function demandUnits(def: BusinessDef, b: Business, k: number, base: number, idx: (id: string) => number): number[] {
  const e = elasticity(b);
  const pull = b.lineup!.map((p) => {
    const o = offerDef(def, p.id);
    const fit = o.minQuality && b.quality < o.minQuality ? Math.max(0.35, 1 - (o.minQuality - b.quality) / 45) : 1;
    return o.weight * idx(p.id) * freshFactor(p.fresh) * (p.hit ?? 1) * Math.pow(p.price, -e) * fit;
  });
  const order = pull.map((_, i) => i).sort((x, y) => pull[y] - pull[x]);
  const out: number[] = [];
  const total = base * pressure(b) * DEMAND_SCALE;
  order.forEach((i, rank) => { out[i] = (total * pull[i] * (RANK[rank] ?? 0.1)) / (offerDef(def, b.lineup![i].id).price * k); });
  return out;
}

/** Streuung der Nachfrage (log), wie sie in der Planung zu sehen ist: Schätzfehler, Zufall, Konjunktur und im ersten Jahr die unbekannte Resonanz. */
export function planSigma(def: BusinessDef, b: Business, id: string, cycleSd: number): number {
  const t = b.market!.trends[id];
  const unknown = b.profits.length ? 0 : def.scalable ? 0.3 : 0.32;
  return Math.sqrt(t.err ** 2 + (def.sd * NOISE) ** 2 + (def.beta * cycleSd) ** 2 + unknown ** 2);
}

/** Zufallsfaktoren der Nachfrage: ein gemeinsamer und je Angebot ein eigener. */
export function demandNoise(def: BusinessDef, n: number, rng: Rng): number[] {
  const sd = def.sd * NOISE;
  const common = 0.8 * sd * gauss(rng);
  return Array.from({ length: n }, () => Math.exp(common + 0.6 * sd * gauss(rng) - (sd * sd) / 2));
}

/** Mittlerer Absatz bei lognormaler Nachfrage mit Median m und Streuung s, wenn q Stück da sind. */
export function expectedSales(m: number, s: number, q: number): number {
  if (q <= 0) return 0;
  const z = Math.log(q / Math.max(1e-9, m)) / s;
  return m * Math.exp((s * s) / 2) * normCdf(z - s) + q * (1 - normCdf(z));
}

/** Chance, dass mehr gefragt ist als q Stück. */
export function soldOutChance(m: number, s: number, q: number): number {
  return q <= 0 ? 1 : 1 - normCdf(Math.log(q / Math.max(1e-9, m)) / s);
}

export function niceUnits(x: number): number {
  if (x < 20) return Math.max(0, Math.round(x));
  const mag = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(x / mag) * mag;
}

/** Fehler, wenn du nicht selbst planst: mit guten Leuten kleiner. */
export function planSlop(b: Pick<Business, 'team'>): number {
  const good = b.team.some((p) => p.role === 'ceo') ? 0.07 : b.team.some((p) => p.role === 'betrieb' || p.role === 'vertrieb') ? 0.1 : 0.14;
  return good;
}

/** Verändert b: Frische, Trends und Rivalen für das nächste Jahr. Gibt die Züge der Rivalen zurück. */
export function stepMarket(def: BusinessDef, b: Business, rng: Rng): RivalMove[] {
  const m = b.market!;
  const moves: RivalMove[] = [];
  for (const p of b.lineup!) p.fresh = Math.max(35, p.fresh - 9 - offerDef(def, p.id).swing * 20 + rng.int(-2, 2));
  const err = estimateError(b);
  for (const o of offersOf(def)) {
    const t = m.trends[o.id];
    t.now = t.next;
    t.hist.push(round2(t.now));
    if (t.hist.length > 10) t.hist.shift();
    rollNext(o, t, err, rng);
  }

  // Verbotene Absprache: ruhiges Leben, bis jemand plaudert.
  if (m.pact) {
    m.pact -= 1;
    if (rng.chance(0.16)) {
      const amount = Math.round(b.lastRevenue * 0.12);
      b.cash -= amount;
      b.brand = clamp(b.brand - 14, 0, 100);
      m.pact = 0;
      moves.push({ id: 'kartell', name: m.rivals[0]?.name ?? '', amount });
    }
    if (!m.pact) delete m.pact;
  }

  const own = ownPower(b);
  for (const r of m.rivals) {
    if (r.war) {
      delete r.war;
      moves.push({ id: 'frieden', name: r.name });
    }
    // Wächst du ihnen davon, strengen sie sich an.
    const target = STYLES[r.style].base + 0.45 * Math.max(0, own - 45);
    r.power = clamp(r.power + (target - r.power) * 0.18 + 4 * gauss(rng), 5, 95);
  }
  for (const r of m.rivals.filter((x) => x.power < 17)) if (rng.chance(0.5)) {
    m.rivals = m.rivals.filter((x) => x !== r);
    b.brand = clamp(b.brand + 3, 0, 100);
    moves.push({ id: 'pleite', name: r.name });
  }
  if (m.rivals.length && rng.chance(shareOf(b) > 0.4 ? 0.8 : 0.6)) {
    const r = m.rivals[rng.weightedIndex(m.rivals.map((x) => x.power))];
    const W: Record<RivalStyle, [RivalMoveId, number][]> = {
      billig: [['preiskampf', 5], ['werbung', 1], ['kopie', 2], ['abwerben', 1], ['skandal', 2]],
      platzhirsch: [['preiskampf', 2], ['werbung', 3], ['kopie', 1], ['abwerben', 2], ['skandal', 1], ['expansion', 3]],
      edel: [['werbung', 3], ['abwerben', 4], ['skandal', 1.5], ['expansion', 1]],
      wild: [['preiskampf', 1], ['werbung', 3], ['kopie', 4], ['abwerben', 1], ['skandal', 3], ['expansion', 1]],
    };
    const list = W[r.style].filter(([id]) => !(m.pact && id === 'preiskampf'));
    const id = list[rng.weightedIndex(list.map((x) => x[1]))][0];
    const move: RivalMove = { id, name: r.name };
    if (id === 'preiskampf') r.war = true;
    else if (id === 'werbung') r.power = clamp(r.power + 6, 5, 95);
    else if (id === 'expansion') r.power = clamp(r.power + 9, 5, 95);
    else if (id === 'skandal') r.power = clamp(r.power - 14, 5, 95);
    else if (id === 'abwerben') {
      b.morale = clamp(b.morale - 6, 0, 100);
      const key = b.team.length ? rng.pick(b.team) : null;
      if (key) key.loyalty = clamp(key.loyalty - 12, 0, 100);
      if (b.staff >= 4) b.staff -= Math.max(1, Math.round(b.staff * 0.05));
    } else if (id === 'kopie') {
      const best = [...b.lineup!].sort((x, y) => (y.last?.revenue ?? 0) - (x.last?.revenue ?? 0))[0];
      best.fresh = Math.max(15, best.fresh - 25);
      move.offer = best.id;
    }
    moves.push(move);
  }
  if (m.rivals.length < 3 && rng.chance(m.rivals.length < 2 ? 0.5 : 0.3)) {
    const r = newRival(def, m, rng);
    m.rivals.push(r);
    moves.push({ id: 'neu', name: r.name });
  }
  return moves;
}

/** Für Prognosen: Die Zukunft neu aus der Schätzung würfeln, damit sie nichts verrät. Verändert b. */
export function blurFuture(b: Business, rng: Rng) {
  for (const t of Object.values(b.market?.trends ?? {})) t.next = clamp(t.est * Math.exp(t.err * gauss(rng)), 0.3, 2.4);
}

export function moveText(def: BusinessDef, m: RivalMove, money: (v: number) => string): { emoji: string; text: string; good: boolean } {
  switch (m.id) {
    case 'preiskampf': return { emoji: '🏷️', good: false, text: tr`${m.name} kündigt einen Preiskampf an. Nächstes Jahr laufen dir Leute weg.`/*{0} announces a price war. Next year you'll lose customers.*/ };
    case 'werbung': return { emoji: '📣', good: false, text: tr`${m.name} wirbt an jeder Ecke und wird stärker.`/*{0} is advertising on every corner and getting stronger.*/ };
    case 'kopie': return { emoji: '🐒', good: false, text: tr`${m.name} kopiert dein Angebot „${offerDef(def, m.offer ?? '').name}“. Es wirkt plötzlich alt.`/*{0} copies your product "{1}". Suddenly it feels old.*/ };
    case 'abwerben': return { emoji: '🎣', good: false, text: tr`${m.name} wirbt bei dir Leute ab. Die Stimmung sinkt.`/*{0} is poaching your people. Morale drops.*/ };
    case 'skandal': return { emoji: '🤭', good: true, text: tr`Skandal bei ${m.name}! Jetzt wäre ein guter Moment zum Angreifen.`/*Scandal at {0}! Now would be a good moment to attack.*/ };
    case 'pleite': return { emoji: '⚰️', good: true, text: tr`${m.name} ist pleite. Ein Teil der Kundschaft kommt zu dir.`/*{0} is bankrupt. Some of their customers come to you.*/ };
    case 'expansion': return { emoji: '🏗️', good: false, text: tr`${m.name} baut kräftig aus.`/*{0} is expanding fast.*/ };
    case 'neu': return { emoji: '👋', good: false, text: tr`Neu am Markt: ${m.name}.`/*New on the market: {0}.*/ };
    case 'frieden': return { emoji: '🕊️', good: true, text: tr`Der Preiskampf mit ${m.name} ist vorbei.`/*The price war with {0} is over.*/ };
    case 'kartell': return { emoji: '🚔', good: false, text: tr`Die Preisabsprache fliegt auf! ${money(m.amount ?? 0)} Strafe und ein mieser Ruf.`/*The price fixing is exposed! {0} in fines and a terrible reputation.*/ };
  }
}
