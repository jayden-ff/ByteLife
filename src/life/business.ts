import { Rng, type GameState } from '../core';
import type { BusinessDef } from './assets';
import { MARKET_MEAN, MARKET_SD, peekMarket } from './market';
import { gauss, normCdf, percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, useYearlySlot, withRng } from './util';
import { meetsQualification, world } from './world';

/*
 * Eigene Firma. Daten: content/de/assets.json → businesses (Beträge in deutschen Euro, regional umgerechnet).
 *
 * Modell:
 * - Qualität 0 bis 100 bestimmt den Gewinn: erwarteter Gewinn = profit * Größe * (0,2 + Qualität / 50 * 0,8 ...),
 *   siehe expectedProfit(). Bei Qualität 50 gibt es den typischen Gewinn, bei 20 meist Verlust.
 * - Der echte Gewinn schwankt (sd) und hängt an der Konjunktur (beta * Marktlage).
 * - Wer nebenbei noch einen Job hat, verliert jedes Jahr Qualität (keine Zeit), Vollzeit-Gründer gewinnen etwas.
 * - Verluste zahlt man selbst. Ist das Konto dadurch tiefer im Minus als die Startkosten, ist die Firma pleite.
 * - In echt gibt etwa die Hälfte kleiner Firmen in den ersten fünf Jahren auf. Die angezeigte Überlebenschance
 *   wird mit genau diesen Regeln simuliert (survivalChance).
 * - Startups verbrennen Geld, bauen aber "Traktion" auf. Mit Traktion kommen Kaufangebote (prompts.ts).
 * - Gewinne werden wie Einkommen versteuert (finance.ts), Verluste mindern das Konto direkt.
 * - Firmenwert = 3 Jahresgewinne (geglättet), bei Startups Traktion mal Startkosten.
 */

export interface Business {
  id: string;
  name: string;
  emoji: string;
  foundedAge: number;
  /** Selbst hineingestecktes Geld (Landeswährung). */
  invested: number;
  quality: number;
  /** Größe, 1 = Start; Expansion erhöht sie. */
  scale: number;
  /** Gewinn letztes Jahr (Landeswährung, vor Steuern). */
  lastProfit: number;
  /** Geglätteter Gewinn für den Firmenwert. */
  avgProfit: number;
  /** Gewinne je Jahr seit Gründung, für den Graphen. */
  profits: [number, number][];
  /** Nur Startups: 0 bis 100. */
  traction?: number;
}

export function businessDef(content: LifeContent, id: string): BusinessDef | undefined {
  return content.assets.businesses.find((b) => b.id === id);
}

export function currentBusiness(state: GameState): Business | null {
  return (state.extra.life as { business?: Business | null } | undefined)?.business ?? null;
}

function base(state: GameState, def: BusinessDef, b: Pick<Business, 'scale'>): number {
  return world.localPrice(state, def.profit) * b.scale;
}

/** Erwarteter Gewinn im nächsten Jahr bei aktueller Qualität (ohne Konjunktur). */
export function expectedProfit(state: GameState, def: BusinessDef, b: Pick<Business, 'quality' | 'traction' | 'scale'>): number {
  return expectedFor(def, b, base(state, def, b));
}

function expectedFor(def: BusinessDef, b: Pick<Business, 'quality' | 'traction'>, p: number): number {
  if (def.startup) return p * (1 - (b.traction ?? 0) / 60);
  // Qualität 50 → typischer Gewinn, 0 → etwa minus 60 %, 100 → plus 160 %.
  const factor = -0.6 + (b.quality / 50) * 1.6;
  return p >= 0 ? p * factor : p;
}

/** Ein Geschäftsjahr: Qualität driftet, Gewinn wird gewürfelt. Verändert b. Gibt den Gewinn zurück. */
function step(def: BusinessDef, b: Pick<Business, 'quality' | 'traction'>, p: number, sideline: boolean, m: number, rng: Rng): number {
  b.quality = clamp(b.quality + (sideline ? -4 : 1) + rng.int(-4, 4), 0, 100);
  let profit = expectedFor(def, b, p) + Math.abs(p) * (def.sd * gauss(rng) + def.beta * 2 * (m - MARKET_MEAN));
  if (sideline && profit > 0) profit *= 0.6;
  if (b.traction !== undefined) b.traction = clamp(b.traction + (b.quality - 45) / 8 + rng.int(-6, 8), 0, 100);
  return Math.round(profit);
}

/** Pleite, wenn das Konto tiefer im Minus ist als das Startkapital oder die Qualität am Boden ist und Verlust anfällt. */
function isBankrupt(money: number, cost: number, quality: number, profit: number): boolean {
  return money < -cost || (quality < 8 && profit < 0);
}

/**
 * Chance, nach fünf Jahren noch im Geschäft zu sein, ohne weitere Aktionen.
 * Wird mit genau den Regeln aus yearBusiness() simuliert (300 Durchläufe, fester Seed), ist also echt.
 */
export function survivalChance(state: GameState, def: BusinessDef, years = 5, runs = 300): number {
  const cost = world.localPrice(state, def.startCost);
  const p = world.localPrice(state, def.profit);
  const sideline = !!life(state).job;
  const q0 = startQuality(state, def);
  let seed = state.seed >>> 0;
  for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rng = new Rng(seed);
  let alive = 0;
  for (let r = 0; r < runs; r++) {
    const b = { quality: q0, traction: def.startup ? 5 : undefined };
    let money = Math.max(0, state.character.money - cost);
    let ok = true;
    for (let y = 0; y < years && ok; y++) {
      const profit = step(def, b, p, sideline, MARKET_MEAN + MARKET_SD * gauss(rng), rng);
      money += profit > 0 ? profit * 0.3 : profit;
      if (isBankrupt(money, cost, b.quality, profit)) ok = false;
    }
    if (ok) alive++;
  }
  return percent(alive / runs);
}

export function businessSpread(state: GameState, def: BusinessDef, b: Business): number {
  return Math.abs(base(state, def, b)) * Math.sqrt(def.sd ** 2 + (def.beta * MARKET_SD * 2) ** 2);
}

/** Chance auf Gewinn im nächsten Jahr (Prozent). */
export function profitChance(state: GameState, def: BusinessDef, b: Business): number {
  const sd = businessSpread(state, def, b);
  return percent(normCdf(expectedProfit(state, def, b) / Math.max(1, sd)));
}

export function businessValue(state: GameState): number {
  const b = currentBusiness(state);
  if (!b) return 0;
  if (b.traction !== undefined) return Math.round(b.invested * (b.traction / 25));
  return Math.max(0, Math.round(b.avgProfit * 3));
}

export interface BusinessOffer {
  def: BusinessDef;
  cost: number;
  eligible: boolean;
  reason?: string;
  /** Chance, nach fünf Jahren noch im Geschäft zu sein (Prozent), siehe survivalChance(). */
  survival: number;
}

/** Startqualität aus Werten, für Angebote und Gründung. */
function startQuality(state: GameState, def: BusinessDef): number {
  const st = state.character.stats;
  const skill = def.qualificationsAny ? 10 : 0;
  return clamp(20 + st.smarts * 0.3 + st.happiness * 0.1 + st.looks * 0.05 + skill, 10, 75);
}

export function businessOffers(state: GameState, content: LifeContent): BusinessOffer[] {
  const ch = state.character;
  const own = currentBusiness(state);
  return content.assets.businesses.map((def) => {
    const cost = world.localPrice(state, def.startCost);
    let reason: string | undefined;
    if (ch.age < 18) reason = 'Ab 18.';
    else if (hasFlag(state, 'inHaft')) reason = 'Nicht in Haft.';
    else if (own) reason = 'Du hast schon eine Firma.';
    else if (def.minSmarts && ch.stats.smarts < def.minSmarts) reason = `Braucht mehr Köpfchen (Intelligenz ${def.minSmarts}).`;
    else if (def.qualificationsAny && !meetsQualification(state, { qualificationsAny: def.qualificationsAny })) reason = 'Braucht eine abgeschlossene Ausbildung.';
    else if (ch.money < cost) reason = `Du brauchst ${formatMoney(cost, state)} Startkapital.`;
    const survival = survivalChance(state, def);
    return { def, cost, eligible: !reason, reason, survival };
  });
}

export function foundBusiness(state: GameState, content: LifeContent, id: string) {
  const offer = businessOffers(state, content).find((o) => o.def.id === id);
  if (!offer) throw new Error(`Unbekannte Firma "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? 'Nicht möglich.' };
  const next = clone(state);
  const def = offer.def;
  next.character.money -= offer.cost;
  (life(next) as { business?: Business | null }).business = {
    id: def.id,
    name: def.name,
    emoji: def.emoji,
    foundedAge: next.character.age,
    invested: offer.cost,
    quality: Math.round(startQuality(next, def)),
    scale: 1,
    lastProfit: 0,
    avgProfit: 0,
    profits: [],
    traction: def.startup ? 5 : undefined,
  };
  setFlag(next, 'gruender', true);
  addStat(next, 'happiness', 5);
  const text = `${def.emoji} Du gründest: ${def.name}! Startkapital ${formatMoney(offer.cost, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export type BusinessAction = 'einsatz' | 'werbung' | 'expandieren' | 'verkaufen' | 'schliessen';

export interface BusinessActionInfo {
  id: BusinessAction;
  label: string;
  hint: string;
  cost?: number;
  /** Erfolgschance in Prozent, wenn es eine gibt. */
  chance?: number;
  enabled: boolean;
}

export function businessActions(state: GameState, content: LifeContent): BusinessActionInfo[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const l = life(state);
  const done = (id: string) => l.actionsThisYear.includes(`firma:${id}`);
  const money = state.character.money;
  const ad = Math.round(world.localPrice(state, def.startCost) * 0.1 * b.scale);
  const grow = Math.round(world.localPrice(state, def.startCost) * 0.8 * b.scale);
  const value = businessValue(state);
  return [
    { id: 'einsatz', label: '💪 Voll reinhängen', hint: 'Qualität rauf, kostet Kraft', enabled: !done('einsatz') },
    { id: 'werbung', label: '📣 Werbung', hint: `Kostet ${formatMoney(ad, state)}`, cost: ad, chance: 65, enabled: !done('werbung') && money >= ad },
    { id: 'expandieren', label: '🏗️ Expandieren', hint: `Kostet ${formatMoney(grow, state)}, Gewinn und Risiko ×1,5`, cost: grow, chance: percent(clamp(b.quality / 100 + 0.1, 0.1, 0.9)), enabled: !done('expandieren') && money >= grow && b.lastProfit > 0 && !def.startup },
    { id: 'verkaufen', label: '🤝 Verkaufen', hint: value > 0 ? `Bringt etwa ${formatMoney(value, state)}` : 'Gerade will niemand kaufen', enabled: value > 0 },
    { id: 'schliessen', label: '🚪 Schließen', hint: 'Restwert etwa 10 % des Startkapitals', enabled: true },
  ];
}

export function businessAction(state: GameState, content: LifeContent, action: BusinessAction) {
  const info = businessActions(state, content).find((a) => a.id === action);
  if (!info) throw new Error('Du hast keine Firma.');
  if (!info.enabled) return { state, success: false, text: 'Gerade nicht möglich.' };
  const next = clone(state);
  const b = currentBusiness(next)!;
  const def = businessDef(content, b.id)!;
  const l = life(next) as { business?: Business | null };
  if (action !== 'verkaufen' && action !== 'schliessen' && !useYearlySlot(next, `firma:${action}`)) return { state, success: false, text: 'Dieses Jahr schon gemacht.' };
  let text = '';
  let success = true;
  switch (action) {
    case 'einsatz': {
      const gain = 4 + Math.round(next.character.stats.smarts / 20);
      b.quality = clamp(b.quality + gain, 0, 100);
      if (b.traction !== undefined) b.traction = clamp(b.traction + 3, 0, 100);
      addStat(next, 'health', -2);
      addStat(next, 'happiness', -1);
      text = `${b.emoji} Nächte durchgearbeitet. Qualität +${gain}.`;
      break;
    }
    case 'werbung': {
      next.character.money -= info.cost!;
      const hit = withRng(next, (x) => x.chance(0.65));
      const gain = hit ? 8 : 1;
      b.quality = clamp(b.quality + gain, 0, 100);
      if (b.traction !== undefined) b.traction = clamp(b.traction + (hit ? 6 : 1), 0, 100);
      success = hit;
      text = hit ? `📣 Die Kampagne zündet! Mehr Kundschaft (Qualität +${gain}).` : '📣 Die Werbung verpufft. Kaum jemand hat sie bemerkt.';
      break;
    }
    case 'expandieren': {
      next.character.money -= info.cost!;
      b.invested += info.cost!;
      const ok = withRng(next, (x) => x.chance((info.chance ?? 50) / 100));
      b.scale = Math.round((b.scale + 0.5) * 10) / 10;
      b.quality = clamp(b.quality + (ok ? 2 : -12), 0, 100);
      success = ok;
      text = ok ? `🏗️ Zweiter Standort eröffnet. Alles läuft rund.` : `🏗️ Expansion mit Wachstumsschmerzen: Personal fehlt, Qualität leidet.`;
      break;
    }
    case 'verkaufen': {
      const value = businessValue(next);
      const gain = Math.max(0, value - b.invested);
      const tax = Math.round(gain * 0.25);
      next.character.money += value - tax;
      l.business = null;
      addStat(next, 'happiness', value > b.invested ? 8 : 2);
      if (value >= world.localPrice(next, 1_000_000)) setFlag(next, 'firmaVerkauftMillion', true);
      text = `🤝 ${b.name} verkauft für ${formatMoney(value, next)}${tax > 0 ? ` (Steuer ${formatMoney(tax, next)})` : ''}.`;
      break;
    }
    case 'schliessen': {
      const rest = Math.round(world.localPrice(next, def.startCost) * 0.1);
      next.character.money += rest;
      l.business = null;
      addStat(next, 'happiness', -4);
      text = `🚪 Du schließt ${b.name}. Aus dem Inventar bleiben ${formatMoney(rest, next)}.`;
      break;
    }
  }
  log(next, text);
  return { state: next, success, text };
}

/**
 * Einmal im Jahr: Gewinn oder Verlust, Qualität driftet, Pleite möglich. Verändert state direkt.
 * Gibt den Gewinn zurück (positiv wird in finance.ts als Einkommen versteuert, negativ ist schon abgebucht).
 */
export function yearBusiness(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const l = life(state) as { business?: Business | null; job?: unknown };
  const b = l.business;
  if (!b) return 0;
  const def = businessDef(content, b.id);
  if (!def) return 0;
  if (hasFlag(state, 'inHaft')) {
    b.quality = clamp(b.quality - 15, 0, 100);
  }
  // Nebenher oder Vollzeit?
  const sideline = !!l.job;
  const m = peekMarket(state)?.lastMarket ?? MARKET_MEAN;
  const profit = step(def, b, base(state, def, b), sideline, m, rng);

  b.lastProfit = profit;
  b.avgProfit = Math.round(b.profits.length ? b.avgProfit * 0.6 + profit * 0.4 : profit);
  b.profits.push([age, profit]);
  if (b.profits.length > 80) b.profits.shift();

  addStat(state, 'happiness', profit > 0 ? 1 : -2);
  if (!sideline) addStat(state, 'health', -1);

  if (profit < 0) state.character.money += profit;

  // Pleite: tiefer im Minus als das Startkapital, oder Qualität am Boden und Verlust.
  const cost = world.localPrice(state, def.startCost);
  if (isBankrupt(state.character.money, cost, b.quality, profit)) {
    log(state, `💸 ${b.name} ist pleite. Du musst Insolvenz anmelden.`, age);
    l.business = null;
    setFlag(state, 'firmaPleite', true);
    addStat(state, 'happiness', -12);
    return 0;
  }
  if (profit > 0 && b.profits.length === 1) log(state, `${b.emoji} Erstes Geschäftsjahr mit Gewinn: ${formatMoney(profit, state)}.`, age);
  if (profit < 0 && b.profits.length === 1) log(state, `${b.emoji} Erstes Geschäftsjahr: ${formatMoney(-profit, state)} Verlust. Anfangen ist teuer.`, age);
  return Math.max(0, profit);
}
