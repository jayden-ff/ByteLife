import type { GameState, Rng } from '../core';
import { getCity, hasWorld, world as worldState } from '../world';
import museumRaw from '../content/de/projects-museum.json';
import { book, registerFameSource, registerWealth, registerYearHook } from './hooks';
import { openCase } from './justice';
import { niceAmount, payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { cityFactor } from './zoo';
import { localize, tr } from '../i18n';

/*
 * Sammlung, Schwarzmarkt und Privatmuseum (Reiter ✨ Projekte → 🏺 Sammlung). Daten: content/de/projects-museum.json.
 *
 * - Jedes Jahr gibt es neue Angebote: Flohmarkt (billig, selten echt), Auktionshaus (fair, geprüft, 15 % Aufgeld),
 *   Schwarzmarkt (weit unter Wert, oft gefälscht oder gestohlen, viel aus dem Ausland). Der Schwarzmarkt braucht einen
 *   Kontakt: Ruf in der Unterwelt ab 15, das Flag unterwelt oder einen Moment.
 * - Ob ein Stück echt ist, zeigt erst ein Gutachten (1,5 % des geschätzten Werts, mindestens 300 €). Bei gestohlenen
 *   Stücken meldet der Gutachter das in 20 % der Fälle.
 * - Ware aus dem Ausland: verzollen (20 % Aufschlag, der Zoll prüft die Herkunft) oder schmuggeln (18 % Risiko,
 *   erwischt zu werden: Stück weg, Ermittlung wegen Schmuggels).
 * - Echte Stücke gewinnen im Schnitt 2 % im Jahr (± 8 %). Ins Vermögen zählt der Kaufpreis, nach dem Gutachten der Wert.
 * - Verkaufen: Auktion (Wert ± 20 %, minus 12 %; gestohlene Stücke fallen zu 40 % auf, unklare zu 15 %), Händler
 *   (50 % des Werts, keine Fragen), Spenden an ein öffentliches Museum (25 % des Werts als Steuerersparnis).
 * - Eigenes Museum: Besucher = Bezug × (Bekanntheit der ausgestellten Stücke / Bezug)^0,7 (max. 1,4) × Ruf × Stadt.
 *   Kosten: Betrieb, Versicherung 0,6 % des ausgestellten Werts, Sicherheit. Diebstahl 4 % im Jahr × Sicherheit.
 */

const MUS = localize(museumRaw);
export type ItemTemplate = (typeof MUS.items)[number] & { rare?: boolean };
export type Source = (typeof MUS.sources)[number] & { fee?: number; fakePrice?: number[]; abroad?: number; cheap?: boolean };
export type MuseumSize = (typeof MUS.museums)[number];
export const MUSEUM_DATA = MUS;
export const BLACK_MARKET_REP = 15;

export type Provenance = 'sauber' | 'unklar' | 'gestohlen';

export interface Piece {
  uid: string;
  tpl: string;
  /** Wert, wenn echt (sonst Wert der Fälschung). In Landeswährung. */
  value: number;
  genuine: boolean;
  prov: Provenance;
  paid: number;
  /** Was der Verkäufer behauptet (Schätzwert). */
  claimed: number;
  appraised: boolean;
  shown: boolean;
  boughtAge: number;
  /** Beschädigt (0 bis 1, mindert den Wert). */
  damage?: number;
}

export interface Offer extends Piece {
  source: string;
  price: number;
  abroad: boolean;
  dealer?: string;
}

export interface MuseumData {
  name: string;
  size: number;
  since: number;
  rep: number;
  security: string;
  boost: number;
  /** [Alter, Besucher, Umsatz, Gewinn] */
  years: [number, number, number, number][];
  visitorsTotal: number;
}

export interface CollectionData {
  pieces: Piece[];
  offers: Offer[];
  offersAge: number;
  nextId: number;
  blackMarket: boolean;
  museum: MuseumData | null;
  sold: number;
  bestFind: number;
  smuggled: number;
  appraisals: number;
}

export function peekCollection(state: GameState): CollectionData | null {
  return ((state.extra.life as { sammlung?: CollectionData } | undefined)?.sammlung ?? null) as CollectionData | null;
}
export function collection(state: GameState): CollectionData {
  const l = life(state) as { sammlung?: CollectionData };
  l.sammlung ??= { pieces: [], offers: [], offersAge: -1, nextId: 1, blackMarket: false, museum: null, sold: 0, bestFind: 0, smuggled: 0, appraisals: 0 };
  return l.sammlung;
}

export function itemTemplate(id: string): ItemTemplate | undefined {
  return MUS.items.find((i) => i.id === id) as ItemTemplate | undefined;
}
export function pieceName(p: Pick<Piece, 'tpl'>): string {
  return itemTemplate(p.tpl)?.name ?? '?';
}
export function pieceEmoji(p: Pick<Piece, 'tpl'>): string {
  return itemTemplate(p.tpl)?.emoji ?? '🏺';
}
function sourceDef(id: string): Source {
  return (MUS.sources.find((s) => s.id === id) ?? MUS.sources[0]) as Source;
}
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

/** Echter Wert unter Berücksichtigung von Schäden. */
export function trueValue(p: Piece): number {
  return Math.round(p.value * (1 - (p.damage ?? 0)));
}
/** Was fürs Vermögen zählt: nach Gutachten der Wert, sonst der Kaufpreis. */
export function bookValue(p: Piece): number {
  return p.appraised ? trueValue(p) : p.paid;
}
/** Bekanntheit eines Stücks 1 bis 10 aus seinem Wert in Euro. */
export function pieceFame(state: GameState, p: Piece): number {
  const eur = trueValue(p) / Math.max(0.01, world.localPrice(state, 1));
  return clamp(Math.log10(Math.max(1000, eur) / 1000) * 2.5, 1, 10);
}

export function hasBlackMarket(state: GameState): boolean {
  const c = peekCollection(state);
  const rep = (state.extra.life as { justice?: { underworld?: number } } | undefined)?.justice?.underworld ?? 0;
  return !!c?.blackMarket || rep >= BLACK_MARKET_REP || hasFlag(state, 'unterwelt');
}

// ---------------------------------------------------------------------------
// Angebote

function makePiece(state: GameState, rng: Rng, src: Source, c: CollectionData): Offer {
  const pool = (MUS.items as ItemTemplate[]).filter((t) => !t.rare || rng.chance(src.id === 'schwarzmarkt' ? 0.5 : 0.15));
  const tpl = rng.pick(pool);
  const v = tpl.value[0] * Math.pow(tpl.value[1] / tpl.value[0], Math.pow(rng.next(), 1.6));
  const realValue = price(state, v);
  const genuine = rng.chance(src.genuine);
  const value = genuine ? realValue : Math.round(realValue * MUS.fakeShare);
  const stolenRoll = rng.next();
  const prov: Provenance = stolenRoll < src.stolen * 0.55 ? 'gestohlen' : stolenRoll < src.stolen ? 'unklar' : 'sauber';
  const [lo, hi] = genuine ? src.price : (src.fakePrice ?? src.price);
  // Flohmarkt: Preis am Kram orientiert (ein paar Euro bis ein paar Hundert), nicht am möglichen Wert.
  let p = src.cheap ? price(state, rng.int(5, 400)) : Math.round(realValue * (lo + (hi - lo) * rng.next()));
  if (src.cheap && genuine) p = Math.round(Math.min(p * 3, realValue * 0.05));
  p = Math.max(price(state, 5), niceAmount(p));
  const claimed = src.cheap ? 0 : niceAmount(realValue);
  return {
    uid: `p${c.nextId++}`,
    tpl: tpl.id,
    value,
    genuine,
    prov: src.id === 'auktion' ? (prov === 'gestohlen' ? 'unklar' : 'sauber') : prov,
    paid: 0,
    claimed,
    appraised: false,
    shown: false,
    boughtAge: state.character.age,
    source: src.id,
    price: Math.round(p * (1 + (src.fee ?? 0))),
    abroad: !!src.abroad && rng.chance(src.abroad),
    ...(src.id === 'schwarzmarkt' ? { dealer: rng.pick(MUS.dealers) } : {}),
  };
}

function refreshOffers(state: GameState, rng: Rng) {
  const c = collection(state);
  if (c.offersAge === state.character.age) return;
  c.offersAge = state.character.age;
  c.offers = [];
  for (const src of MUS.sources as Source[]) {
    if (state.character.age < src.minAge) continue;
    if (src.id === 'schwarzmarkt' && !hasBlackMarket(state)) continue;
    for (let i = 0; i < 3; i++) c.offers.push(makePiece(state, rng, src, c));
  }
}

/** Angebote dieses Jahres (würfelt sie beim ersten Ansehen). */
export function collectionOffers(state: GameState): { state: GameState; offers: Offer[] } {
  const c = peekCollection(state);
  if (c && c.offersAge === state.character.age) return { state, offers: c.offers };
  const next = clone(state);
  withRng(next, (rng) => refreshOffers(next, rng));
  return { state: next, offers: collection(next).offers };
}

export type Route = 'zoll' | 'schmuggel';

export function buyPiece(state: GameState, content: LifeContent, uid: string, route: Route = 'zoll') {
  const c0 = peekCollection(state);
  const offer = c0?.offers.find((o) => o.uid === uid);
  if (!offer) throw new Error('Dieses Angebot gibt es nicht mehr.');
  if (hasFlag(state, 'inHaft')) return { state, success: false, text: tr`Nicht aus der Haft.` };
  const duty = offer.abroad && route === 'zoll' ? Math.round(offer.price * 0.2) : 0;
  const cost = offer.price + duty;
  if (state.character.money < cost) return { state, success: false, text: tr`So viel Geld hast du nicht.` };
  const next = clone(state);
  const c = collection(next);
  spend(next, 'museum', cost);
  c.offers = c.offers.filter((o) => o.uid !== uid);
  const { source: _s, price: _p, abroad, dealer: _d, ...rest } = offer;
  const piece: Piece = { ...rest, paid: cost, boughtAge: next.character.age };
  const name = pieceName(piece);
  const text = withRng(next, (rng) => {
    if (abroad && route === 'schmuggel') {
      c.smuggled += 1;
      setFlag(next, 'schmuggler', true);
      if (rng.chance(0.18)) {
        openCase(next, content, rng, { crimeId: 'schmuggel', title: tr`Schmuggel`, emoji: '🛃', severity: 3, evidence: rng.int(40, 70) });
        return tr`🛃 Am Grenzübergang öffnet der Zoll die Kiste. ${name} ist weg, die Ermittlung läuft.`;
      }
      c.pieces.push(piece);
      return tr`🧳 ${pieceEmoji(piece)} ${name} kommt im doppelten Boden eines Wohnmobils über die Grenze.`;
    }
    if (abroad && route === 'zoll' && piece.prov !== 'sauber' && rng.chance(piece.prov === 'gestohlen' ? 0.5 : 0.2)) {
      if (piece.prov === 'gestohlen') openCase(next, content, rng, { crimeId: 'raubkunst', title: tr`Handel mit gestohlenem Kulturgut`, emoji: '🏺', severity: 3, evidence: rng.int(30, 55) });
      return tr`🛃 Der Zoll prüft die Papiere von ${name} und behält das Stück ein. Herkunft ungeklärt.`;
    }
    if (piece.prov === 'gestohlen' && rng.chance(0.06)) openCase(next, content, rng, { crimeId: 'hehlerei', title: tr`Hehlerei`, emoji: '📦', severity: 2, evidence: rng.int(20, 40) });
    c.pieces.push(piece);
    return tr`${pieceEmoji(piece)} ${name} gehört jetzt dir (${formatMoney(cost, next)}${duty ? tr`, davon Zoll ${formatMoney(duty, next)}` : ''}).`;
  });
  setFlag(next, 'sammler', true);
  log(next, text);
  return { state: next, success: true, text };
}

export function appraisalCost(state: GameState, p: Piece): number {
  return Math.max(price(state, 300), niceAmount(Math.max(p.claimed, p.paid) * 0.015));
}

export function appraisePiece(state: GameState, content: LifeContent, uid: string) {
  const p0 = peekCollection(state)?.pieces.find((p) => p.uid === uid);
  if (!p0) throw new Error('Dieses Stück hast du nicht.');
  if (p0.appraised) return { state, success: false, text: tr`Schon begutachtet.` };
  const cost = appraisalCost(state, p0);
  if (state.character.money < cost) return { state, success: false, text: tr`So viel Geld hast du nicht.` };
  const next = clone(state);
  const c = collection(next);
  const p = c.pieces.find((x) => x.uid === uid)!;
  spend(next, 'museum', cost);
  c.appraisals += 1;
  const text = withRng(next, (rng) => appraise(next, content, rng, p));
  log(next, text);
  return { state: next, success: true, text };
}

function appraise(state: GameState, content: LifeContent, rng: Rng, p: Piece): string {
  const c = collection(state);
  p.appraised = true;
  const name = pieceName(p);
  let text: string;
  if (!p.genuine) text = tr`🔬 Gutachten zu ${name}: eine Fälschung. Wert ${formatMoney(trueValue(p), state)}.`;
  else {
    text = tr`🔬 Gutachten zu ${name}: echt! Wert ${formatMoney(trueValue(p), state)}.`;
    if (trueValue(p) > p.paid * 10 && trueValue(p) > price(state, 10_000)) {
      setFlag(state, 'flohmarkt_schatz', true);
      addStat(state, 'happiness', 10);
      text += tr` Ein echter Glücksfund!`;
    }
    c.bestFind = Math.max(c.bestFind, trueValue(p) - p.paid);
  }
  if (p.prov === 'gestohlen' && rng.chance(0.2)) {
    openCase(state, content, rng, { crimeId: 'raubkunst', title: tr`Handel mit gestohlenem Kulturgut`, emoji: '🏺', severity: 3, evidence: rng.int(30, 55) });
    c.pieces = c.pieces.filter((x) => x.uid !== p.uid);
    text += tr` Der Gutachter erkennt das Stück aus einer Datenbank gestohlener Kunst und meldet es. Beschlagnahmt.`;
  } else if (p.prov !== 'sauber') text += p.prov === 'gestohlen' ? tr` Die Herkunft ist heikel.` : tr` Die Herkunft ist unklar.`;
  return text;
}

export type SaleWay = 'auktion' | 'haendler' | 'spende';

export function saleQuotePiece(_state: GameState, p: Piece, way: SaleWay): number {
  const v = trueValue(p);
  if (way === 'haendler') return Math.round(v * 0.5);
  if (way === 'spende') return Math.round(v * 0.25);
  return Math.round(v * 0.88);
}

export function sellPiece(state: GameState, content: LifeContent, uid: string, way: SaleWay) {
  const p0 = peekCollection(state)?.pieces.find((p) => p.uid === uid);
  if (!p0) throw new Error('Dieses Stück hast du nicht.');
  const next = clone(state);
  const c = collection(next);
  const p = c.pieces.find((x) => x.uid === uid)!;
  c.pieces = c.pieces.filter((x) => x.uid !== uid);
  const name = pieceName(p);
  const text = withRng(next, (rng) => {
    if (way === 'spende') {
      setFlag(next, 'maezen', true);
      addStat(next, 'happiness', 5);
      const relief = Math.round(trueValue(p) * 0.25);
      next.character.money += relief;
      book(next, 'steuerberater', relief);
      return tr`🎁 Du schenkst ${name} einem öffentlichen Museum. Steuerersparnis ${formatMoney(relief, next)} und ein Platz auf der Ehrentafel.`;
    }
    if (way === 'haendler') {
      const got = saleQuotePiece(next, p, 'haendler');
      next.character.money += got;
      book(next, 'museum', got);
      c.sold += 1;
      return tr`🕶️ Ein Händler nimmt ${name} ohne Fragen. Du bekommst ${formatMoney(got, next)}.`;
    }
    // Auktion: Wert schwankt, Herkunft wird geprüft, Fälschungen fallen auf.
    const caught = p.prov === 'gestohlen' ? 0.4 : p.prov === 'unklar' ? 0.15 : 0;
    if (rng.chance(caught)) {
      if (p.prov === 'gestohlen') openCase(next, content, rng, { crimeId: 'raubkunst', title: tr`Handel mit gestohlenem Kulturgut`, emoji: '🏺', severity: 3, evidence: rng.int(35, 60) });
      return tr`🔨 Das Auktionshaus prüft die Herkunft von ${name} und schaltet die Behörden ein. Das Stück ist weg.`;
    }
    const got = Math.round(trueValue(p) * (0.8 + 0.4 * rng.next()) * 0.88);
    next.character.money += got;
    book(next, 'museum', got);
    c.sold += 1;
    if (got >= price(next, 1_000_000)) setFlag(next, 'auktion_million', true);
    return p.genuine ? tr`🔨 Zum Ersten, zum Zweiten, zum Dritten: ${name} geht für ${formatMoney(got, next)} weg.` : tr`🔨 Das Auktionshaus erkennt bei ${name} die Fälschung. Mehr als ${formatMoney(got, next)} gibt es nicht.`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Museum

export function museumNameOptions(state: GameState): string[] {
  const city = hasWorld(state) ? getCity(worldState(state).cityId).name : tr`Stadt`;
  const last = state.character.lastName;
  return [tr`Sammlung ${last}`, tr`Museum ${city}`, tr`Haus der Schätze`, tr`Kabinett der Kuriositäten`, tr`Galerie am Markt`];
}

export function museumSizeOptions(state: GameState) {
  const m = peekCollection(state)?.museum;
  return MUS.museums.map((size, index) => {
    const full = price(state, size.cost);
    const cost = m ? Math.max(0, full - Math.round(price(state, MUS.museums[m.size].cost) * 0.85)) : full;
    let reason: string | undefined;
    if (state.character.age < 21) reason = tr`ab 21`;
    else if (m && index <= m.size) reason = tr`hast du schon`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { size, index, price: cost, eligible: !reason, reason };
  });
}

export function openMuseum(state: GameState, sizeIndex: number, name: string) {
  const opt = museumSizeOptions(state)[sizeIndex];
  if (!opt) throw new Error('Diese Größe gibt es nicht.');
  if (peekCollection(state)?.museum) return upgradeMuseum(state, sizeIndex);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const c = collection(next);
  spend(next, 'museum', opt.price);
  c.museum = { name: name.trim() || museumNameOptions(state)[0], size: sizeIndex, since: next.character.age, rep: 35, security: 'solide', boost: 0, years: [], visitorsTotal: 0 };
  setFlag(next, 'museum_gruender', true);
  addStat(next, 'happiness', 6);
  const text = tr`${opt.size.emoji} ${c.museum.name} öffnet die Türen (${formatMoney(opt.price, next)}). Jetzt fehlen Stücke in den Vitrinen.`;
  log(next, text);
  return { state: next, success: true, text };
}

function upgradeMuseum(state: GameState, sizeIndex: number) {
  const opt = museumSizeOptions(state)[sizeIndex];
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const m = collection(next).museum!;
  spend(next, 'museum', opt.price);
  m.size = sizeIndex;
  const text = tr`${opt.size.emoji} ${m.name} zieht um: jetzt ${opt.size.name} (${formatMoney(opt.price, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function museumSlots(state: GameState): number {
  const m = peekCollection(state)?.museum;
  return m ? MUS.museums[m.size].slots : 0;
}

export function togglePieceShown(state: GameState, uid: string) {
  const c0 = peekCollection(state);
  const p0 = c0?.pieces.find((p) => p.uid === uid);
  if (!c0?.museum || !p0) throw new Error('Kein Museum oder unbekanntes Stück.');
  const shown = c0.pieces.filter((p) => p.shown).length;
  if (!p0.shown && shown >= museumSlots(state)) return { state, success: false, text: tr`Alle Vitrinen sind voll.` };
  const next = clone(state);
  const p = collection(next).pieces.find((x) => x.uid === uid)!;
  p.shown = !p.shown;
  return { state: next, success: true, text: p.shown ? tr`${pieceEmoji(p)} ${pieceName(p)} steht jetzt in der Ausstellung.` : tr`${pieceName(p)} kommt ins Depot.` };
}

export function setMuseumSecurity(state: GameState, id: string) {
  const next = clone(state);
  const m = collection(next).museum;
  if (!m) throw new Error('Kein Museum.');
  m.security = id;
  const def = MUS.security.find((x) => x.id === id);
  return { state: next, success: true, text: `${def?.emoji ?? ''} ${def?.name ?? ''}.` };
}

export function closeMuseum(state: GameState) {
  const m0 = peekCollection(state)?.museum;
  if (!m0) throw new Error('Kein Museum.');
  const next = clone(state);
  const c = collection(next);
  const back = Math.round(price(next, MUS.museums[m0.size].cost) * 0.6);
  next.character.money += back;
  c.museum = null;
  for (const p of c.pieces) p.shown = false;
  const text = tr`🔑 ${m0.name} schließt. Das Gebäude bringt ${formatMoney(back, next)}, die Stücke kommen ins Lager.`;
  log(next, text);
  return { state: next, success: true, text };
}

export interface MuseumForecast {
  visitors: number;
  revenue: number;
  costs: number;
  profit: number;
  fill: number;
}

export function museumForecast(state: GameState, noise = 1): MuseumForecast | null {
  const c = peekCollection(state);
  const m = c?.museum;
  if (!c || !m) return null;
  const size = MUS.museums[m.size];
  const shown = c.pieces.filter((p) => p.shown);
  const fame = shown.reduce((s, p) => s + pieceFame(state, p), 0);
  const fill = fame / size.ref;
  const visitors = Math.round(size.visitors * Math.pow(Math.min(1.4, fill), 0.7) * (0.6 + m.rep / 125) * cityFactor(state) * (1 + m.boost) * noise);
  const revenue = Math.round(visitors * price(state, size.ticket) * 1.15);
  const sec = MUS.security.find((x) => x.id === m.security) ?? MUS.security[1];
  const shownValue = shown.reduce((s, p) => s + trueValue(p), 0);
  const costs = Math.round(price(state, size.fixed) + shownValue * (0.006 + sec.cost));
  return { visitors, revenue, costs, profit: revenue - costs, fill };
}

// ---------------------------------------------------------------------------
// Jahreslauf

export function yearCollection(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const c = peekCollection(state);
  if (!c || !state.character.alive) return;
  for (const p of c.pieces) if (p.genuine) p.value = Math.max(1, Math.round(p.value * (1 + 0.02 + 0.08 * gauss(rng))));
  c.offersAge = -1;
  const m = c.museum;
  if (m) {
    const f = museumForecast(state, Math.exp(0.08 * gauss(rng)))!;
    m.years.push([age, f.visitors, f.revenue, f.profit]);
    if (m.years.length > 60) m.years.shift();
    m.visitorsTotal += f.visitors;
    payProject(state, 'museum', f.profit);
    const shown = c.pieces.filter((p) => p.shown);
    const target = clamp(30 + Math.min(30, shown.length * 1.5) + Math.min(25, shown.reduce((s, p) => s + pieceFame(state, p), 0) / 8) - (shown.length ? 0 : 25), 0, 100);
    m.rep = clamp(Math.round(m.rep + (target - m.rep) * 0.3), 0, 100);
    m.boost = Math.round(m.boost * 0.4 * 100) / 100;
    log(state, tr`🏛️ ${m.name}: ${f.visitors} Besucher, ${f.profit >= 0 ? tr`Gewinn ${formatMoney(f.profit, state)}` : tr`Verlust ${formatMoney(-f.profit, state)}`}.`, age);
    // Diebstahl
    const sec = MUS.security.find((x) => x.id === m.security) ?? MUS.security[1];
    if (shown.length && rng.chance(0.04 * sec.theft)) {
      const best = [...shown].sort((a, b) => trueValue(b) - trueValue(a))[0];
      const paid = Math.round(trueValue(best) * (m.security === 'wenig' ? 0.3 : 0.8));
      c.pieces = c.pieces.filter((p) => p !== best);
      state.character.money += paid;
      log(state, tr`🦹 Einbruch in ${m.name}! ${pieceName(best)} ist gestohlen. Die Versicherung zahlt ${formatMoney(paid, state)}.`, age);
    }
    if (shown.length >= 25 && m.rep >= 70) setFlag(state, 'museum_beruehmt', true);
  }
}

// ---------------------------------------------------------------------------
// Anmeldung

function ctxPiece(c: CollectionData, rng: Rng, filter: (p: Piece) => boolean): Piece | undefined {
  const list = c.pieces.filter(filter);
  return list.length ? rng.pick(list) : undefined;
}

registerProjectKind({
  id: 'sammlung',
  emoji: '🏺',
  name: tr`Sammlung und Museum`,
  pitch: tr`Flohmarkt, Auktion, Schwarzmarkt, eigenes Museum.`,
  minAge: 10,
  order: 60,
  status: (s) => {
    const c = peekCollection(s);
    if (!c || (!c.pieces.length && !c.museum)) return null;
    const pieces = c.pieces.length === 1 ? tr`1 Stück` : tr`${c.pieces.length} Stücke`;
    return c.museum ? `${c.museum.name} · ${pieces}` : pieces;
  },
  active: (s) => {
    const c = peekCollection(s);
    return !!c && (c.pieces.length >= 2 || !!c.museum);
  },
  amount: (s) => {
    const c = peekCollection(s);
    if (!c) return 0;
    const best = c.pieces.reduce((m, p) => Math.max(m, bookValue(p)), 0);
    const last = c.museum?.years[c.museum.years.length - 1];
    return Math.max(price(s, 8_000), best * 0.5, (last?.[2] ?? 0) * 0.1);
  },
  when: (s, key, v) => {
    const c = peekCollection(s);
    if (!c) return false;
    switch (key) {
      case 'museum': return !!c.museum === !!v;
      case 'shownDubious': return c.pieces.some((p) => p.shown && p.prov !== 'sauber') === !!v;
      case 'shownUnchecked': return c.pieces.some((p) => p.shown && !p.appraised) === !!v;
      case 'ownsDubious': return c.pieces.some((p) => p.prov !== 'sauber') === !!v;
      case 'pieceValue': return c.pieces.some((p) => bookValue(p) >= world.localPrice(s, Number(v)));
      case 'blackMarket': return hasBlackMarket(s) === !!v;
      case 'noBlackMarket': return !hasBlackMarket(s) === !!v;
      case 'pieces': return c.pieces.length >= Number(v);
      case 'minRep': return (c.museum?.rep ?? 0) >= Number(v);
      case 'maxSecurity': return !!c.museum && MUS.security.findIndex((x) => x.id === c.museum!.security) <= MUS.security.findIndex((x) => x.id === v);
      default: return undefined;
    }
  },
  context: (s, def: ProjectMomentDef, rng): Record<string, string> => {
    const c = peekCollection(s);
    if (!c) return {};
    const w = def.when ?? {};
    let p: Piece | undefined;
    if (w.shownDubious) p = ctxPiece(c, rng, (x) => x.shown && x.prov !== 'sauber');
    else if (w.shownUnchecked) p = ctxPiece(c, rng, (x) => x.shown && !x.appraised);
    else if (w.ownsDubious) p = ctxPiece(c, rng, (x) => x.prov !== 'sauber');
    else if (w.pieceValue) p = ctxPiece(c, rng, (x) => bookValue(x) >= world.localPrice(s, Number(w.pieceValue)));
    else if (w.museum) p = ctxPiece(c, rng, (x) => x.shown) ?? ctxPiece(c, rng, () => true);
    p ??= ctxPiece(c, rng, () => true);
    return { stueck: p?.uid ?? '', haendler: rng.pick(MUS.dealers) };
  },
  fill: (s, text, data) => {
    const p = peekCollection(s)?.pieces.find((x) => x.uid === data.stueck);
    return text
      .replace(/\{stueck\}/g, p ? `${pieceEmoji(p)} ${pieceName(p)}` : tr`ein Stück`)
      .replace(/\{haendler\}/g, String(data.haendler ?? ''))
      .replace(/\{projekt\}/g, peekCollection(s)?.museum?.name ?? tr`deiner Sammlung`);
  },
  fx: (s, key, v, rng, amount, data) => {
    const c = collection(s);
    const p = c.pieces.find((x) => x.uid === data.stueck);
    const m = c.museum;
    switch (key) {
      case 'rep': if (m) m.rep = clamp(m.rep + Number(v), 0, 100); return;
      case 'museumBoost': if (m) m.boost = clamp(m.boost + Number(v), -0.3, 0.4); return;
      case 'setSecurity': if (m) m.security = String(v); return;
      case 'returnPiece':
      case 'losePieceContext':
        if (p) c.pieces = c.pieces.filter((x) => x !== p);
        return;
      case 'losePiece': {
        const shown = c.pieces.filter((x) => x.shown);
        const best = [...shown].sort((a, b) => trueValue(b) - trueValue(a))[0];
        if (best) c.pieces = c.pieces.filter((x) => x !== best);
        return best ? tr`Verloren: ${pieceName(best)}.` : undefined;
      }
      case 'hideContext': if (p) p.shown = false; return;
      case 'damageContext': if (p) p.damage = clamp((p.damage ?? 0) + Number(v), 0, 0.9); return;
      case 'appraiseContext': {
        if (!p) return;
        if (p.appraised) return;
        p.appraised = true;
        return p.genuine ? tr`Ergebnis: ${pieceName(p)} ist echt. Die Kritikerin entschuldigt sich.` : tr`Ergebnis: ${pieceName(p)} ist eine Fälschung. Peinlich, aber ehrlich.`;
      }
      case 'gift':
      case 'treasure':
      case 'fakeTreasure': {
        const n = Number(v);
        for (let i = 0; i < n; i++) {
          const src = sourceDef(key === 'gift' ? 'auktion' : 'schwarzmarkt');
          const o = makePiece(s, rng, src, c);
          const { source: _s, price: _p, abroad: _a, dealer: _d, ...rest } = o;
          const piece: Piece = { ...rest, paid: key === 'gift' ? 0 : amount, boughtAge: s.character.age };
          if (key === 'treasure') {
            const big = (MUS.items as ItemTemplate[]).filter((t) => t.rare);
            const tpl = rng.pick(big);
            piece.tpl = tpl.id;
            piece.value = price(s, tpl.value[0] * (1 + rng.next()));
            piece.genuine = true;
            piece.prov = 'gestohlen';
            setFlag(s, 'schatz', true);
          }
          if (key === 'fakeTreasure') {
            const big = (MUS.items as ItemTemplate[]).filter((t) => t.rare);
            piece.tpl = rng.pick(big).id;
            piece.genuine = false;
            piece.value = Math.round(amount * 0.02);
            piece.prov = 'unklar';
          }
          if (key === 'gift') piece.prov = 'sauber';
          c.pieces.push(piece);
        }
        return;
      }
      case 'unlockBlackMarket': c.blackMarket = true; return;
      default:
    }
  },
  moments: MUS.moments as unknown as ProjectMomentDef[],
});

registerYearHook(yearCollection);
registerWealth((s) => {
  const c = peekCollection(s);
  if (!c) return 0;
  const building = c.museum ? Math.round(price(s, MUS.museums[c.museum.size].cost) * 0.6) : 0;
  return c.pieces.reduce((sum, p) => sum + bookValue(p), 0) + building;
}, 'sammlung');
registerFameSource((s) => {
  const m = peekCollection(s)?.museum;
  return m ? Math.round(m.size * 8 + m.rep / 10) : 0;
});
registerLifeCondition('sammlung', (s, v) => {
  const c = peekCollection(s);
  if (typeof v === 'boolean') return (!!c && c.pieces.length > 0) === v;
  const w = v as { minPieces?: number; museum?: boolean };
  if (!c) return false;
  if (w.minPieces !== undefined && c.pieces.length < w.minPieces) return false;
  if (w.museum !== undefined && !!c.museum !== w.museum) return false;
  return true;
});

export function collectionYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearCollection(next, content, rng, next.character.age));
  return next;
}
