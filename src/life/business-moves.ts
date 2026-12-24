import { Rng, type GameState } from '../core';
import {
  businessDef,
  businessLog,
  currentBusiness,
  expectedUnits,
  goodsShare,
  initMarket,
  localFactors,
  ownerWorks,
  productivity,
  staffShift,
  staffNeeded,
  staffWage,
  teamBonus,
  withMarket,
  type Business,
  type BusinessDef,
} from './business';
import {
  expectedSales,
  maxOffers,
  niceUnits,
  offerDef,
  offersOf,
  ownPower,
  planSigma,
  shareOf,
  soldOutChance,
  PRICE_MAX,
  PRICE_MIN,
  type OfferDef,
  type Product,
  type Rival,
  type Trend,
} from './business-market';
import { hasClause, maxReachOf, modsOf } from './business-data';
import { rollIncident } from './business-events';
import { MARKET_SD } from './market';
import { gauss, percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, setFlag, withRng } from './util';
import { tr } from '../i18n';

/*
 * Was du als Chef entscheidest: Jahresplan (Preis und Menge je Angebot), neue Angebote, Marktforschung, Züge gegen Rivalen
 * und ein Jahresziel.
 *
 * Trubel statt Aktionslimit: Du darfst jederzeit alles, so oft du willst. Aber jeder Zug bringt Trubel (`strain`), und je mehr
 * los ist, desto eher gibt es sofort einen Zwischenfall. Über CALM leiden auch Tempo und Qualität. Zum Jahreswechsel legt er sich.
 */

type Result = { state: GameState; success: boolean; text: string };

function need(state: GameState, content: LifeContent) {
  const raw = currentBusiness(state);
  if (!raw) throw new Error('Du hast keine Firma.');
  const def = businessDef(content, raw.id);
  if (!def) throw new Error('Unbekannte Firma.');
  return { def, b: withMarket(state, def, raw) };
}

/** Kopie des Spielstands mit fertig angelegtem Markt. */
function edit(state: GameState, def: BusinessDef) {
  const next = clone(state);
  const b = currentBusiness(next)!;
  initMarket(next, def, b);
  return { next, b };
}

// ---------------------------------------------------------------------------
// Trubel

/** So viel Trubel bringt ein Zug. Ein Job nebenher macht es hektischer, gute Führungsleute nehmen dir Hektik ab. */
export function troubleOf(state: GameState, b: Business, base: number): number {
  if (base <= 0) return base;
  const has = (r: string) => b.team.some((p) => p.role === r);
  return Math.round(base * (has('ceo') ? 0.75 : life(state).job ? 1.4 : 1) * (has('betrieb') ? 0.75 : 1) * Math.max(0.35, 1 + modsOf(b).calm));
}

/** Chance auf einen Zwischenfall (0 bis 0,7), wenn zum jetzigen Trubel noch `load` dazukommt. */
export function incidentRisk(b: Business, load = 0): number {
  return clamp(((b.strain ?? 0) + load - 30) / 100, 0, 0.7);
}

/** Warum du gerade nichts entscheiden kannst. */
export function leadBlock(state: GameState, b: Business): string | undefined {
  return b.ousted ? tr`Du führst die Firma nicht mehr.` : hasFlag(state, 'inHaft') ? tr`Aus der Zelle geht das nicht.` : b.prompt ? tr`Erst die offene Frage klären.` : undefined;
}

/** Wie oft dieser Zug dieses Jahr schon dran war. Jede Wiederholung wirkt nur noch halb so stark. */
export const timesDone = (state: GameState, key: string) => life(state).actionsThisYear.filter((x) => x === `firma:${key}`).length;
export const fade = (n: number) => 0.5 ** n;
export const fadeHint = (n: number) => (n ? tr`Zum ${n + 1}. Mal, wirkt nur noch zu ${percent(fade(n))} %` : null);

/** Investoren mit Vetorecht stoppen große Schritte, solange das Vertrauen fehlt. */
export function vetoBlock(b: Business): string | undefined {
  return b.board && b.board.trust < 45 && hasClause(b, 'veto') ? tr`Der Beirat legt sein Veto ein (Vertrauen unter 45).` : undefined;
}

/** Einen Zug verbuchen: Trubel steigt, danach kann sofort etwas schiefgehen. */
export function stir(state: GameState, content: LifeContent, b: Business, key: string, load: number) {
  life(state).actionsThisYear.push(`firma:${key}`);
  b.strain = clamp((b.strain ?? 0) + load, 0, 100);
  if (load > 0) withRng(state, (rng) => rollIncident(state, content, b, incidentRisk(b), rng));
}

/** Ein Zug, wie ihn die Oberfläche zeigt: Kosten, Chance, Trubel und warum er vielleicht nicht geht. */
export interface FirmMove {
  id: string;
  target?: string;
  label: string;
  emoji: string;
  hint: string;
  load: number;
  cost: number;
  chance?: number;
  dirty?: boolean;
  enabled: boolean;
  reason?: string;
}

/** Baut einen Zug: prüft Führung, Sperren und Kasse. `again`: Wiederholungen im selben Jahr wirken schwächer. */
export function firmMove(state: GameState, b: Business, x: Omit<FirmMove, 'enabled' | 'reason' | 'cost' | 'load'> & { cost?: number; load?: number; block?: string | false; again?: boolean }): FirmMove {
  const { block, again, ...rest } = x;
  const cost = Math.round(rest.cost ?? 0);
  const key = x.target ? `${x.id}:${x.target}` : x.id;
  const reason = leadBlock(state, b) ?? (block ? block : cost > 0 && cost > b.cash ? tr`Kasse reicht nicht (${formatMoney(cost, state)}).` : undefined);
  return { ...rest, hint: (again ? fadeHint(timesDone(state, key)) : null) ?? rest.hint, load: troubleOf(state, b, rest.load ?? 0), cost, enabled: !reason, reason };
}

/** Führt einen Zug aus: Geld, Würfel, Eintrag im Lebenslauf, Trubel. `act` verändert b und gibt den Text zurück. f = Wirkung nach Wiederholung. */
export function runMove(state: GameState, content: LifeContent, m: FirmMove, act: (x: { next: GameState; b: Business; def: BusinessDef; rng: Rng; win: boolean; f: number; bump: (key: 'quality' | 'brand' | 'morale', d: number) => void }) => string): Result {
  if (!m.enabled) return { state, success: false, text: m.reason ?? tr`Gerade nicht möglich.` };
  const def = businessDef(content, currentBusiness(state)!.id)!;
  const { next, b } = edit(state, def);
  const key = m.target ? `${m.id}:${m.target}` : m.id;
  const f = fade(timesDone(state, key));
  b.cash -= m.cost;
  let win = true;
  const text = withRng(next, (rng) => {
    win = m.chance === undefined || rng.chance(m.chance / 100);
    return act({ next, b, def, rng, win, f, bump: (k, d) => { b[k] = clamp(b[k] + d, 0, 100); } });
  });
  businessLog(next, b, text);
  // Verkauft oder geschlossen: Dann gibt es nichts mehr aufzuwirbeln.
  if (currentBusiness(next) === b) {
    if (b.market) b.market.share = shareOf(b);
    stir(next, content, b, key, m.load);
  }
  return { state: next, success: win, text: text.replace(/\{firma\}/g, b.name) };
}

// ---------------------------------------------------------------------------
// Jahresplan

export interface PlanLine {
  product: Product;
  offer: OfferDef;
  trend: Trend;
  /** Geplante Menge (eigener Plan oder Schätzung des Teams). */
  units: number;
  /** Mittlere erwartete Nachfrage und ihre Streuung (log). */
  demand: number;
  sigma: number;
  soldOut: number;
  /** Erwarteter Umsatz und was davon nach Ware, Resten und Löhnen bleibt, in Landeswährung. */
  revenue: number;
  gross: number;
}

export interface PlanView {
  lines: PlanLine[];
  planned: boolean;
  /** Leute, die der Plan braucht, und wie viele du nächstes Jahr haben wirst. */
  staffNeeded: number;
  staffNext: number;
  maxOffers: number;
}

export function planLine(state: GameState, def: BusinessDef, b: Business, i: number, demand: number, units: number): PlanLine {
  const { k, kw } = localFactors(state);
  const p = b.lineup![i];
  const o = offerDef(def, p.id);
  const sigma = planSigma(def, b, p.id, MARKET_SD);
  const sold = expectedSales(demand, sigma, units);
  const unitCost = o.price * k * goodsShare(def, b);
  const revenue = sold * o.price * k * p.price;
  const wages = ((units * o.price) / (def.revenuePerHead * productivity(b))) * staffWage(def, b, kw);
  return {
    product: p, offer: o, trend: b.market!.trends[p.id], units, demand, sigma,
    soldOut: percent(soldOutChance(demand, sigma, units)),
    revenue: Math.round(revenue),
    gross: Math.round(revenue - sold * unitCost - (units - sold) * unitCost * (def.waste ?? 0.5) - wages),
  };
}

/** Der Plan fürs nächste Geschäftsjahr. Mit `draft` lässt sich eine Änderung ausprobieren, ohne sie zu speichern. */
export function planView(state: GameState, content: LifeContent, draft?: { id: string; price?: number; units?: number }): PlanView {
  const { def, b: b0 } = need(state, content);
  const { k } = localFactors(state);
  const b = draft?.price !== undefined ? { ...b0, lineup: b0.lineup!.map((p) => (p.id === draft.id ? { ...p, price: draft.price! } : p)) } : b0;
  const demand = expectedUnits(def, b, k);
  const units = b.lineup!.map((p, i) => (draft?.id === p.id && draft.units !== undefined ? draft.units : b.planned && p.units !== undefined ? p.units : niceUnits(demand[i])));
  const works = ownerWorks(state, b) || b.team.some((p) => p.role === 'ceo');
  const needed = staffNeeded(def, b, units, works);
  return {
    lines: b.lineup!.map((_, i) => planLine(state, def, b, i, demand[i], units[i])),
    planned: !!b.planned,
    staffNeeded: needed,
    staffNext: b.plan.autoStaff ? b.staff + staffShift(b, needed) : b.staff,
    maxOffers: maxOffers(b),
  };
}

/** Preis oder Menge eines Angebots festlegen. Alles andere bleibt beim Vorschlag des Teams. */
export function setPlan(state: GameState, content: LifeContent, id: string, patch: { price?: number; units?: number }): GameState {
  const { def, b: old } = need(state, content);
  const view = planView(state, content);
  const { next, b } = edit(state, def);
  if (!old.planned) b.lineup!.forEach((p, i) => { p.units = view.lines[i].units; });
  b.planned = true;
  const p = b.lineup!.find((x) => x.id === id);
  if (!p) return state;
  if (patch.price !== undefined) p.price = Math.round(clamp(patch.price, PRICE_MIN, PRICE_MAX) * 100) / 100;
  if (patch.units !== undefined) p.units = Math.max(0, Math.round(patch.units));
  return next;
}

/** Den Vorschlag (erwartete Nachfrage) für alle Angebote übernehmen. */
export function acceptPlan(state: GameState, content: LifeContent): GameState {
  const { def } = need(state, content);
  const { next, b } = edit(state, def);
  expectedUnits(def, b, localFactors(next).k).forEach((d, i) => { b.lineup![i].units = niceUnits(d); });
  b.planned = true;
  return next;
}

// ---------------------------------------------------------------------------
// Angebote und Züge

export type MoveId = 'entwickeln' | 'auffrischen' | 'streichen' | 'forschung' | 'aufraeumen' | 'kampfpreise' | 'abwerben' | 'uebernehmen' | 'frieden' | 'absprache' | 'spion' | 'fake';

export interface CompanyMoveInfo {
  id: MoveId;
  label: string;
  emoji: string;
  hint: string;
  /** Trubel, den der Zug bringt (negativ: beruhigt). */
  load: number;
  cost: number;
  chance?: number;
  /** Verboten oder unfair. */
  dirty?: boolean;
  enabled: boolean;
  reason?: string;
}

const slotKey = (id: MoveId, target?: string) => (target ? `${id}:${target}` : id);

function devCost(def: BusinessDef, b: Business, k: number) {
  return Math.round(Math.max(def.startCost * k * 0.15, b.lastRevenue * 0.05));
}

/** Chance, dass ein neues Angebot ein Volltreffer oder ein Flop wird (Prozent). */
export function launchOdds(b: Business, o: OfferDef): { hit: number; flop: number } {
  const t = teamBonus(b);
  const hit = clamp(0.12 + modsOf(b).launch + b.quality / 280 + t.technik * 0.2 + (o.minQuality && b.quality < o.minQuality ? -0.12 : 0), 0.05, 0.6);
  const flop = clamp(0.42 - b.quality / 260 - t.technik * 0.12 + o.swing * 0.25 + (o.minQuality && b.quality < o.minQuality ? 0.15 : 0), 0.05, 0.6);
  return { hit: percent(hit), flop: percent(Math.min(flop, 0.95 - hit)) };
}

function info(state: GameState, content: LifeContent, id: MoveId, target?: string): CompanyMoveInfo {
  const { def, b } = need(state, content);
  const { k, kw } = localFactors(state);
  const m = b.market!;
  const rival = m.rivals.find((r) => String(r.id) === target);
  const fmt = (v: number) => formatMoney(v, state);
  const base = Math.max(def.startCost * k * 0.08, b.lastRevenue * 0.03);
  const own = ownPower(b);
  const edge = rival ? (own - rival.power) / 100 : 0;
  const n = timesDone(state, slotKey(id, target));
  const x = ((): Omit<CompanyMoveInfo, 'id' | 'enabled' | 'cost'> & { cost?: number; block?: string | false } => {
    switch (id) {
      case 'entwickeln': {
        const o = offerDef(def, target ?? '');
        const odds = launchOdds(b, o);
        return { emoji: o.emoji, label: o.name, load: 20, cost: devCost(def, b, k), hint: tr`Volltreffer ${odds.hit} %, Flop ${odds.flop} %`, block: b.lineup!.some((p) => p.id === o.id) ? tr`Hast du schon.` : b.lineup!.length >= maxOffers(b) && tr`Kein Platz im Sortiment.` };
      }
      case 'auffrischen': return { emoji: '✨', label: tr`Auffrischen`, load: 9, cost: Math.round(devCost(def, b, k) * 0.45), hint: tr`Wirkt wieder neu`, block: (b.lineup!.find((p) => p.id === target)?.fresh ?? 0) > 80 && tr`Noch ganz frisch.` };
      case 'streichen': return { emoji: '🗑️', label: tr`Streichen`, load: 0, hint: tr`Macht Platz für Neues`, block: b.lineup!.length < 2 && tr`Ein Angebot muss bleiben.` };
      case 'forschung': return { emoji: '🔬', label: tr`Marktforschung`, load: 7, cost: Math.round(Math.max(def.startCost * k * 0.04, b.lastRevenue * 0.012)), hint: tr`Die Prognose fürs nächste Jahr wird fast genau`, block: Object.values(m.trends).every((t) => t.err <= 0.05) && tr`Du kennst den Markt schon genau.` };
      case 'aufraeumen': return { emoji: '🧹', label: tr`Ordnung schaffen`, load: -Math.round(30 * fade(n)), cost: Math.round(Math.max(600 * k, (b.staff + b.team.length) * staffWage(def, b, kw) * 0.025)), hint: tr`Trubel sinkt, Stimmung steigt`, block: (b.strain ?? 0) < 10 && tr`Läuft doch alles.` };
      case 'kampfpreise': return { emoji: '🥊', label: tr`Angreifen`, load: 13, cost: Math.round(base * 1.4), chance: percent(clamp(0.5 + edge + b.brand / 500, 0.12, 0.88)), hint: tr`Rabatte und Werbung direkt gegen sie` };
      case 'abwerben': return { emoji: '🎣', label: tr`Leute abwerben`, load: 11, cost: Math.round(staffWage(def, b, kw) * 0.6 + base * 0.3), chance: percent(clamp(0.35 + (b.plan.wageLevel - 1) * 0.9 + b.morale / 300 + edge / 2, 0.1, 0.9)), hint: tr`Qualität rauf, Rivale schwächer` };
      case 'uebernehmen': {
        const price = Math.round(Math.max(def.startCost * k * 1.2, b.lastRevenue * def.multiple * 0.55 * Math.exp(((rival?.power ?? 0) - own) / 28)));
        return { emoji: '🤝', label: tr`Aufkaufen`, load: 35, cost: price, hint: tr`Kundschaft, Leute und Marktanteil gehören dir`, block: (rival?.power ?? 0) > own + 12 ? tr`Zu stark, sie lachen nur.` : b.reach >= maxReachOf(def, b) - 0.01 ? tr`Mehr geht in dieser Branche nicht.` : vetoBlock(b) };
      }
      case 'frieden': return { emoji: '🍷', label: tr`Beim Abendessen vertragen`, load: 5, chance: percent(clamp(0.35 + state.character.stats.smarts / 300 + state.character.stats.looks / 500, 0.2, 0.85)), hint: tr`Beendet den Preiskampf`, block: !rival?.war && tr`Gerade herrscht Ruhe.` };
      case 'absprache': return { emoji: '🤫', label: tr`Preise absprechen`, load: 10, dirty: true, hint: tr`3 Jahre gute Geschäfte, jedes Jahr 16 % Risiko auf Strafe`, block: m.pact ? tr`Läuft schon.` : !m.rivals.length && tr`Mit wem denn?` };
      case 'spion': return { emoji: '🕵️', label: tr`Spion einschleusen`, load: 13, dirty: true, cost: Math.round(base * 0.6), chance: 55, hint: tr`Ihre Ideen werden deine Ideen`, block: !m.rivals.length && tr`Keine Rivalen mehr da.` };
      case 'fake': return { emoji: '🎭', label: tr`Fake-Bewertungen kaufen`, load: 8, dirty: true, cost: Math.round(base * 0.3), chance: 68, hint: tr`Bekanntheit rauf, solange es niemand merkt` };
    }
  })();
  const { block, ...rest } = x;
  const cost = rest.cost ?? 0;
  const reason = leadBlock(state, b)
    ?? (block ? block
    : cost > b.cash ? tr`Kasse reicht nicht (${fmt(cost)}).`
    : undefined);
  const again = ['kampfpreise', 'abwerben', 'aufraeumen', 'spion', 'fake'].includes(id) ? fadeHint(n) : null;
  return { ...rest, hint: again ?? rest.hint, load: troubleOf(state, b, rest.load), id, cost, enabled: !reason, reason };
}

export const moveInfo = info;

export function rivalMoves(state: GameState, content: LifeContent, r: Rival): CompanyMoveInfo[] {
  const ids: MoveId[] = r.war ? ['frieden', 'kampfpreise', 'abwerben', 'uebernehmen'] : ['kampfpreise', 'abwerben', 'uebernehmen'];
  return ids.map((id) => info(state, content, id, String(r.id)));
}

export function dirtyMoves(state: GameState, content: LifeContent): CompanyMoveInfo[] {
  return (['fake', 'spion', 'absprache'] as MoveId[]).map((id) => info(state, content, id));
}

/** Angebote, die es noch nicht im Sortiment gibt. */
export function newOffers(state: GameState, content: LifeContent): { offer: OfferDef; trend: Trend; info: CompanyMoveInfo }[] {
  const { def, b } = need(state, content);
  return offersOf(def)
    .filter((o) => !b.lineup!.some((p) => p.id === o.id))
    .map((offer) => ({ offer, trend: b.market!.trends[offer.id], info: info(state, content, 'entwickeln', offer.id) }))
    .sort((x, y) => y.trend.est * y.offer.weight - x.trend.est * x.offer.weight);
}

export function companyMove(state: GameState, content: LifeContent, id: MoveId, target?: string): Result {
  const i = info(state, content, id, target);
  if (!i.enabled) return { state, success: false, text: i.reason ?? tr`Gerade nicht möglich.` };
  const def = businessDef(content, currentBusiness(state)!.id)!;
  const { next, b } = edit(state, def);
  const m = b.market!;
  const f = fade(timesDone(state, slotKey(id, target)));
  b.cash -= i.cost;
  const rival = m.rivals.find((r) => String(r.id) === target);
  const fmt = (v: number) => formatMoney(v, next);
  const bump = (key: 'quality' | 'brand' | 'morale', d: number) => { b[key] = clamp(b[key] + d, 0, 100); };
  let success = true;
  const text = withRng(next, (rng) => {
    const win = i.chance === undefined || rng.chance(i.chance / 100);
    success = win;
    switch (id) {
      case 'entwickeln': {
        const o = offerDef(def, target!);
        const odds = launchOdds(b, o);
        const roll = rng.next() * 100;
        const hit = roll < odds.hit ? 1.3 : roll > 100 - odds.flop ? 0.7 : 1;
        // Ein laufender Plan bleibt gültig, das neue Angebot startet mit der erwarteten Menge.
        b.lineup!.push({ id: o.id, price: 1, fresh: 100, hit });
        if (b.planned) {
          const n = b.lineup!.length - 1;
          b.lineup![n].units = niceUnits(expectedUnits(def, b, localFactors(next).k)[n]);
        }
        success = hit >= 1;
        return hit > 1 ? tr`${o.emoji} Volltreffer! „${o.name}“ begeistert schon beim Test.` : hit < 1 ? tr`${o.emoji} „${o.name}“ ist da, aber der Testlauf war mau. Vielleicht wird es noch.` : tr`${o.emoji} Neu im Angebot: ${o.name}.`;
      }
      case 'auffrischen': {
        const p = b.lineup!.find((x) => x.id === target)!;
        p.fresh = Math.min(100, p.fresh + 50);
        if (p.hit && p.hit < 1) p.hit = 0.9;
        return tr`✨ ${offerDef(def, p.id).name} bekommt einen neuen Anstrich.`;
      }
      case 'streichen': {
        b.lineup = b.lineup!.filter((p) => p.id !== target);
        return tr`🗑️ ${offerDef(def, target!).name} fliegt aus dem Angebot.`;
      }
      case 'forschung':
        for (const t of Object.values(m.trends)) {
          t.err = 0.05;
          t.est = clamp(t.next * Math.exp(0.05 * gauss(rng)), 0.3, 2.6);
        }
        return tr`🔬 Die Marktforschung liegt vor. Du siehst jetzt, was nächstes Jahr läuft.`;
      case 'aufraeumen':
        bump('morale', 5 * f);
        return tr`🧹 Klare Zuständigkeiten, funktionierender Drucker. Das Team atmet auf.`;
      case 'kampfpreise':
        if (win) {
          rival!.power = clamp(rival!.power - 15 * f, 5, 95);
          bump('brand', 4 * f);
          return tr`🥊 Treffer! ${rival!.name} verliert Kundschaft, ein Teil landet bei dir.`;
        }
        rival!.war = !m.pact;
        bump('brand', -2);
        return tr`🥊 Der Angriff verpufft, und ${rival!.name} schlägt zurück: Preiskampf!`;
      case 'abwerben':
        if (win) {
          rival!.power = clamp(rival!.power - 8 * f, 5, 95);
          b.staff += 1;
          bump('quality', 6 * f);
          return tr`🎣 Die beste Kraft von ${rival!.name} fängt bei dir an. Und bringt das Rezeptbuch mit.`;
        }
        bump('morale', -4);
        return tr`🎣 Abgeblitzt. Dein Team fragt sich, warum Fremde mehr bekommen sollten.`;
      case 'uebernehmen': {
        m.rivals = m.rivals.filter((r) => r !== rival);
        b.reach = def.scalable ? Math.min(maxReachOf(def, b), b.reach * 1.25) : Math.min(maxReachOf(def, b), Math.round(b.reach) + Math.max(1, Math.round(b.reach * 0.2)));
        b.staff += Math.max(1, Math.round(b.staff * 0.25));
        b.rivalsBeaten = (b.rivalsBeaten ?? 0) + 1;
        bump('brand', 5);
        setFlag(next, 'rivaleGeschluckt', true);
        return tr`🤝 ${rival!.name} gehört jetzt dir! Für ${fmt(i.cost)} kommen Leute, Kundschaft und viel Durcheinander.`;
      }
      case 'frieden':
        if (win) {
          delete rival!.war;
          return tr`🍷 Drei Gänge und zwei Flaschen später: ${rival!.name} bläst den Preiskampf ab.`;
        }
        return tr`🍷 Das Abendessen endet mit einem Glas Wein in deinem Gesicht.`;
      case 'absprache':
        m.pact = 3;
        for (const r of m.rivals) delete r.war;
        setFlag(next, 'kartell', true);
        return tr`🤫 Im Hinterzimmer einigt ihr euch auf Preise. Niemand schreibt mit. Hoffentlich.`;
      case 'spion': {
        const r = [...m.rivals].sort((x, y) => y.power - x.power)[0];
        if (win) {
          for (const p of b.lineup!) p.fresh = Math.min(100, p.fresh + 25 * f);
          bump('quality', 4 * f);
          r.power = clamp(r.power - 5 * f, 5, 95);
          return tr`🕵️ Dein Spion bei ${r.name} liefert. Verdächtig ähnliche Ideen, nur besser.`;
        }
        const fine = Math.round(Math.max(def.startCost * localFactors(next).k * 0.1, b.lastRevenue * 0.04));
        b.cash -= fine;
        bump('brand', -8);
        r.power = clamp(r.power + 5, 5, 95);
        return tr`🕵️ Aufgeflogen! Dein Spion trug euer Firmenshirt. ${fmt(fine)} Schadenersatz an ${r.name}.`;
      }
      case 'fake':
        if (win) {
          bump('brand', 9 * f);
          return tr`🎭 Plötzlich 4,9 Sterne. „Hat mein Leben verändert“, schreibt Oma_Gerda_47.`;
        }
        bump('brand', -12);
        return tr`🎭 Alle 200 Bewertungen kommen aus demselben Keller. Das Netz lacht über euch.`;
    }
  });
  m.share = shareOf(b);
  businessLog(next, b, text);
  stir(next, content, b, slotKey(id, target), i.load);
  return { state: next, success, text };
}

// ---------------------------------------------------------------------------
// Jahresziel

export interface GoalOption {
  id: string;
  target: number;
  rival?: string;
  emoji: string;
  text: string;
}

const GOALS: Record<string, { emoji: string; pick: (b: Business, state: GameState) => { target: number; rival?: string } | null; text: (g: { target: number; rival?: string }, state: GameState) => string; ok: (b: Business, g: { target: number; rival?: string }) => boolean }> = {
  gewinn: {
    emoji: '💰',
    pick: (b) => (b.profits.length && b.lastRevenue ? { target: niceUnits(Math.max(b.lastProfit * 1.2, b.lastRevenue * 0.06)) } : null),
    text: (g, s) => tr`Mindestens ${formatMoney(g.target, s)} Gewinn`,
    ok: (b, g) => b.lastProfit >= g.target,
  },
  umsatz: {
    emoji: '📈',
    pick: (b) => (b.lastRevenue ? { target: niceUnits(b.lastRevenue * 1.2) } : null),
    text: (g, s) => tr`Umsatz über ${formatMoney(g.target, s)}`,
    ok: (b, g) => b.lastRevenue >= g.target,
  },
  punkt: {
    emoji: '🎯',
    pick: () => ({ target: 12 }),
    text: (g) => tr`Punktlandung: höchstens ${g.target} % daneben geplant`,
    ok: (b, g) => {
      const p = b.report?.products ?? [];
      const d = p.reduce((s, x) => s + x.demand, 0);
      return !!b.report?.planned && d > 0 && p.every((x) => Math.abs(x.made - x.demand) <= Math.max(1, x.demand * (g.target / 100)));
    },
  },
  anteil: {
    emoji: '🥧',
    pick: (b) => (b.market!.share < 0.8 ? { target: Math.round(b.market!.share * 100) + 4 } : null),
    text: (g) => tr`Marktanteil auf ${g.target} % heben`,
    ok: (b, g) => b.market!.share * 100 >= g.target - 0.5,
  },
  rivale: {
    emoji: '🏁',
    pick: (b) => {
      const own = ownPower(b);
      const r = b.market!.rivals.filter((x) => x.power > own).sort((x, y) => x.power - y.power)[0];
      return r ? { target: r.id, rival: r.name } : null;
    },
    text: (g) => tr`${g.rival ?? ''} überholen`,
    ok: (b, g) => (b.market!.rivals.find((r) => r.id === g.target)?.power ?? 0) < ownPower(b),
  },
  qualitaet: { emoji: '💎', pick: (b) => (b.quality < 88 ? { target: Math.round(b.quality) + 5 } : null), text: (g) => tr`Qualität auf ${g.target}`, ok: (b, g) => b.quality >= g.target - 0.5 },
  marke: { emoji: '📣', pick: (b) => (b.brand < 88 ? { target: Math.round(b.brand) + 7 } : null), text: (g) => tr`Bekanntheit auf ${g.target}`, ok: (b, g) => b.brand >= g.target - 0.5 },
  stimmung: { emoji: '😊', pick: (b) => (b.staff > 0 && b.morale < 85 ? { target: Math.round(b.morale) + 7 } : null), text: (g) => tr`Stimmung im Team auf ${g.target}`, ok: (b, g) => b.morale >= g.target - 0.5 },
  schulden: { emoji: '🏦', pick: (b) => (b.debt > 0 ? { target: 0 } : null), text: () => tr`Schuldenfrei werden`, ok: (b) => b.debt <= 0 },
};

export function goalText(g: { id: string; target: number; rival?: string }, state: GameState): { emoji: string; text: string } {
  const def = GOALS[g.id];
  return { emoji: def?.emoji ?? '🎯', text: def?.text(g, state) ?? '' };
}

/** Drei Vorschläge fürs Jahresziel, fest für dieses Lebensjahr. */
export function goalOptions(state: GameState, content: LifeContent): GoalOption[] {
  const { b } = need(state, content);
  const rng = new Rng((state.seed ^ (state.character.age * 104729) ^ (b.foundedAge * 31)) >>> 0);
  const all = Object.keys(GOALS).map((id) => ({ id, r: rng.next() })).sort((x, y) => x.r - y.r);
  const out: GoalOption[] = [];
  for (const { id } of all) {
    const g = GOALS[id].pick(b, state);
    if (g) out.push({ id, ...g, ...goalText({ id, ...g }, state) });
    if (out.length === 3) break;
  }
  return out;
}

export function setGoal(state: GameState, content: LifeContent, g: GoalOption): GameState {
  const { def } = need(state, content);
  const { next, b } = edit(state, def);
  b.goal = { id: g.id, target: g.target, ...(g.rival ? { rival: g.rival } : {}) };
  return next;
}

/** Nach dem Geschäftsjahr: Ziel prüfen. Verändert state und b. */
export function settleGoal(state: GameState, b: Business, age: number) {
  const g = b.goal;
  if (!g) return;
  delete b.goal;
  const ok = !!GOALS[g.id]?.ok(b, g);
  const { emoji, text } = goalText(g, state);
  if (b.report) b.report.goal = { text, ok };
  if (ok) {
    b.goalsMet = (b.goalsMet ?? 0) + 1;
    b.strain = Math.max(0, (b.strain ?? 0) - 20);
    b.morale = clamp(b.morale + 7, 0, 100);
    b.brand = clamp(b.brand + 2, 0, 100);
    addStat(state, 'happiness', 3);
    businessLog(state, b, tr`${emoji} Jahresziel geschafft: ${text}. Das Team feiert.`, age);
  } else b.morale = clamp(b.morale - 3, 0, 100);
}
