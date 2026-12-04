import type { GameState, Rng } from '../core';
import { businessValue } from './business';
import { homeReturn, market, peekMarket } from './market';
import { registerHouseholdCost } from './hooks';
import type { LifeContent } from './types';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';

export const CAPITAL_TAX = 0.25;
export const TAX_ALLOWANCE = 1000;

/*
 * Besitz und Geldanlage. Daten: content/de/assets.json (Preise in deutschen Euro, regional umgerechnet).
 * - Autos verlieren jährlich an Wert (depreciation) und kosten Unterhalt (Versicherung, Steuer, Sprit).
 * - Immobilien: 20 % Eigenkapital, Rest Kredit über 25 Jahre zu 3,7 % (Annuität). Die Rate darf höchstens
 *   40 % des Nettoeinkommens sein. Die erste selbst genutzte Immobilie spart Miete. Wertentwicklung real
 *   im Schnitt +1 % pro Jahr mit Schwankung.
 * - Geldanlage: Rendite je Jahr aus dem Marktmodell (market.ts) mit Marktphasen und Crashs.
 *   Kauf kostet eine Gebühr (buyFee), Gewinne werden beim Verkauf mit 25 % besteuert, 1.000 € Freibetrag im Jahr
 *   (vereinfachte Abgeltungssteuer, gilt im Spiel für alle Länder).
 * Autos und Modelle mit Marken liefert später das Welt-Modul; bis dahin gibt es Fahrzeugklassen.
 */

export interface CarDef { id: string; name: string; emoji: string; price: number; upkeep: number; happiness: number; looks?: number; depreciation: number }
export interface HomeDef { id: string; name: string; emoji: string; price: number; rentSaved: number; rentIncome?: number; upkeep: number; happiness?: number }
export type InvestmentKind = 'cash' | 'bond' | 'fund' | 'stock' | 'gold' | 'crypto';
export interface InvestmentDef {
  id: string;
  name: string;
  emoji: string;
  kind: InvestmentKind;
  /** Erwartete reale Rendite pro Jahr. */
  mean: number;
  /** Wie stark die Anlage dem Markt folgt (1 = wie der Markt). */
  beta: number;
  /** Eigene Schwankung unabhängig vom Markt. */
  idio: number;
  /** Kaufgebühr als Anteil. */
  buyFee?: number;
  sector?: string;
  desc?: string;
}
export interface BusinessDef {
  id: string;
  name: string;
  emoji: string;
  startCost: number;
  /** Typischer Jahresgewinn bei mittlerer Qualität (deutsche Euro). */
  profit: number;
  /** Schwankung des Gewinns relativ zu |profit|. */
  sd: number;
  beta: number;
  minSmarts?: number;
  qualificationsAny?: string[];
  startup?: boolean;
  desc?: string;
}
export interface AssetContent { cars: CarDef[]; homes: HomeDef[]; investments: InvestmentDef[]; businesses: BusinessDef[]; mortgage: { downPayment: number; rate: number; years: number } }

export interface OwnedCar { uid: string; id: string; name: string; value: number; upkeep: number; boughtAge: number; loan: number }
export interface OwnedHome { uid: string; id: string; name: string; value: number; debt: number; payment: number; rentSaved: number; rentIncome: number; upkeep: number; boughtAge: number }
export interface Holding {
  id: string;
  value: number;
  /** Eingezahlt (Einstandswert), für Gewinn und Steuer. Fehlt bei alten Spielständen. */
  invested?: number;
  /** Alter beim ersten Kauf. */
  sinceAge?: number;
}
export interface Assets { cars: OwnedCar[]; homes: OwnedHome[]; investments: Holding[]; nextId: number }

export function assets(state: GameState): Assets {
  const l = life(state);
  l.assets ??= { cars: [], homes: [], investments: [], nextId: 1 };
  return l.assets;
}

export function netWorth(state: GameState): number {
  const a = (state.extra.life as { assets?: Assets } | undefined)?.assets;
  if (!a) return state.character.money;
  return (
    state.character.money +
    a.cars.reduce((s, c) => s + c.value - c.loan, 0) +
    a.homes.reduce((s, h) => s + h.value - h.debt, 0) +
    a.investments.reduce((s, i) => s + i.value, 0) +
    businessValue(state)
  );
}

function annuity(principal: number, rate: number, years: number): number {
  return Math.round((principal * rate) / (1 - Math.pow(1 + rate, -years)));
}

export function carOffers(state: GameState, content: LifeContent) {
  const ch = state.character;
  return content.assets.cars.map((car) => {
    const price = world.localPrice(state, car.price, 'car');
    let reason: string | undefined;
    if (ch.age < 18) reason = 'Ab 18.';
    else if (hasFlag(state, 'inHaft')) reason = 'Nicht in Haft.';
    else if (ch.money < price * 0.2) reason = 'Zu wenig Geld, auch für eine Anzahlung.';
    return { car, price, eligible: !reason, reason, cash: ch.money >= price };
  });
}

export function buyCar(state: GameState, content: LifeContent, id: string) {
  const offer = carOffers(state, content).find((o) => o.car.id === id);
  if (!offer) throw new Error(`Unbekanntes Auto "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? 'Nicht möglich.' };
  const next = clone(state);
  const a = assets(next);
  const down = offer.cash ? offer.price : Math.round(offer.price * 0.2);
  next.character.money -= down;
  a.cars.push({ uid: `c${a.nextId++}`, id, name: offer.car.name, value: offer.price, upkeep: world.localPrice(next, offer.car.upkeep, 'car'), boughtAge: next.character.age, loan: offer.price - down });
  addStat(next, 'happiness', offer.car.happiness);
  if (offer.car.looks) addStat(next, 'looks', offer.car.looks);
  const text = offer.cash ? `${offer.car.emoji} Gekauft: ${offer.car.name} für ${formatMoney(offer.price, next)}.` : `${offer.car.emoji} ${offer.car.name} auf Kredit gekauft. Anzahlung ${formatMoney(down, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function sellCar(state: GameState, uid: string) {
  const next = clone(state);
  const a = assets(next);
  const car = a.cars.find((c) => c.uid === uid);
  if (!car) throw new Error('Dieses Auto hast du nicht.');
  a.cars = a.cars.filter((c) => c !== car);
  next.character.money += car.value - car.loan;
  const text = `Du verkaufst ${car.name} für ${formatMoney(car.value, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function homeOffers(state: GameState, content: LifeContent) {
  const ch = state.character;
  const l = life(state);
  const m = content.assets.mortgage;
  const netIncome = l.job ? world.netIncome(state, l.job.salary) : 0;
  return content.assets.homes.map((home) => {
    const price = world.localPrice(state, home.price, 'property');
    const down = Math.round(price * m.downPayment);
    const payment = annuity(price - down, m.rate, m.years);
    let reason: string | undefined;
    const cash = ch.money >= price;
    if (ch.age < 18) reason = 'Ab 18.';
    else if (hasFlag(state, 'inHaft')) reason = 'Nicht in Haft.';
    else if (!cash && ch.money < down) reason = `Du brauchst ${formatMoney(down, state)} Eigenkapital.`;
    else if (!cash && payment > netIncome * 0.4) reason = 'Die Bank hält die Rate für zu hoch für dein Einkommen.';
    return { home, price, down, payment, cash, eligible: !reason, reason };
  });
}

export function buyHome(state: GameState, content: LifeContent, id: string) {
  const offer = homeOffers(state, content).find((o) => o.home.id === id);
  if (!offer) throw new Error(`Unbekannte Immobilie "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? 'Nicht möglich.' };
  const next = clone(state);
  const a = assets(next);
  const selfUse = !a.homes.some((h) => h.rentSaved > 0);
  const paid = offer.cash ? offer.price : offer.down;
  next.character.money -= paid;
  a.homes.push({
    uid: `h${a.nextId++}`,
    id,
    name: offer.home.name,
    value: offer.price,
    debt: offer.price - paid,
    payment: offer.cash ? 0 : offer.payment,
    rentSaved: selfUse ? world.localPrice(next, offer.home.rentSaved, 'rent') : 0,
    rentIncome: world.localPrice(next, offer.home.rentIncome ?? (selfUse ? 0 : offer.home.rentSaved * 0.8), 'rent'),
    upkeep: world.localPrice(next, offer.home.upkeep),
    boughtAge: next.character.age,
  });
  if (a.homes.at(-1)!.rentIncome > 0) setFlag(next, 'vermieter', true);
  setFlag(next, 'immobilieGekauft', true);
  addStat(next, 'happiness', 6 + (offer.home.happiness ?? 0));
  const text = `${offer.home.emoji} ${offer.home.name} gekauft für ${formatMoney(offer.price, next)}${offer.cash ? '' : `, Rate ${formatMoney(offer.payment, next)} im Jahr`}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function sellHome(state: GameState, uid: string) {
  const next = clone(state);
  const a = assets(next);
  const home = a.homes.find((h) => h.uid === uid);
  if (!home) throw new Error('Diese Immobilie hast du nicht.');
  a.homes = a.homes.filter((h) => h !== home);
  const fees = Math.round(home.value * 0.06);
  next.character.money += home.value - home.debt - fees;
  const text = `Verkauft: ${home.name} für ${formatMoney(home.value, next)} (Makler und Notar: ${formatMoney(fees, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function investmentDef(content: LifeContent, id: string): InvestmentDef | undefined {
  return content.assets.investments.find((i) => i.id === id);
}

/** Bucht einen Kauf direkt in state (ohne Kopie). Gibt die Gebühr zurück. */
export function buyInto(state: GameState, def: InvestmentDef, amount: number): number {
  const a = assets(state);
  const fee = Math.round(amount * (def.buyFee ?? 0));
  let h = a.investments.find((x) => x.id === def.id);
  if (!h) {
    h = { id: def.id, value: 0, invested: 0, sinceAge: state.character.age };
    a.investments.push(h);
  }
  h.invested = (h.invested ?? h.value) + amount;
  h.value += amount - fee;
  state.character.money -= amount;
  return fee;
}

export function invest(state: GameState, content: LifeContent, id: string, amount: number) {
  const def = investmentDef(content, id);
  if (!def) throw new Error(`Unbekannte Anlage "${id}".`);
  amount = Math.round(amount);
  if (amount <= 0 || state.character.money < amount) return { state, success: false, text: 'So viel Geld hast du nicht.' };
  if (state.character.age < 18) return { state, success: false, text: 'Ab 18.' };
  const next = clone(state);
  const fee = buyInto(next, def, amount);
  const text = `${def.emoji} ${formatMoney(amount, next)} angelegt in ${def.name}${fee > 0 ? ` (Gebühr ${formatMoney(fee, next)})` : ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Was ein Verkauf bringt: Gewinnanteil, Steuer, Auszahlung. Rechnet nur, ändert nichts. */
export function saleQuote(state: GameState, h: Holding, amount = h.value) {
  const take = Math.max(0, Math.min(h.value, Math.round(amount)));
  const invested = h.invested ?? h.value;
  const basis = h.value > 0 ? (invested * take) / h.value : 0;
  const gain = take - basis;
  const allowance = Math.max(0, world.localPrice(state, TAX_ALLOWANCE) - (peekMarket(state)?.allowanceUsed ?? 0));
  const taxable = Math.max(0, gain - allowance);
  const tax = Math.round(taxable * CAPITAL_TAX);
  return { take, basis: Math.round(basis), gain: Math.round(gain), tax, payout: take - tax, allowanceUsed: Math.min(allowance, Math.max(0, gain)) };
}

/** Bucht einen Verkauf direkt in state. Gibt das Ergebnis zurück. */
export function sellFrom(state: GameState, id: string, amount?: number) {
  const a = assets(state);
  const h = a.investments.find((x) => x.id === id);
  if (!h) throw new Error('Diese Anlage hast du nicht.');
  const q = saleQuote(state, h, amount ?? h.value);
  const invested = h.invested ?? h.value;
  h.invested = Math.max(0, invested - q.basis);
  h.value -= q.take;
  state.character.money += q.payout;
  market(state).allowanceUsed += q.allowanceUsed;
  a.investments = a.investments.filter((x) => x.value > 0);
  return q;
}

export function withdraw(state: GameState, content: LifeContent, id: string, amount?: number) {
  const next = clone(state);
  const q = sellFrom(next, id, amount);
  const def = investmentDef(content, id);
  const result = q.gain >= 0 ? `Gewinn ${formatMoney(q.gain, next)}` : `Verlust ${formatMoney(-q.gain, next)}`;
  const text = `${def?.emoji ?? '💶'} ${formatMoney(q.take, next)} aus ${def?.name ?? id} verkauft. ${result}${q.tax > 0 ? `, Steuer ${formatMoney(q.tax, next)}` : ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Sparplan setzen (Betrag pro Jahr, 0 beendet ihn). */
export function setSavingsPlan(state: GameState, content: LifeContent, id: string, amount: number) {
  const def = investmentDef(content, id);
  if (!def) throw new Error(`Unbekannte Anlage "${id}".`);
  const next = clone(state);
  market(next).plan = amount > 0 ? { id, amount: Math.round(amount) } : null;
  const text = amount > 0 ? `🔁 Sparplan: jedes Jahr ${formatMoney(amount, next)} in ${def.name}.` : '🔁 Sparplan beendet.';
  return { state: next, success: true, text };
}

/** Jährlich: Wertverlust, Wertentwicklung, Raten. Geld fließt direkt, Unterhalt über householdCosts. */
export function yearAssets(state: GameState, content: LifeContent, rng: Rng) {
  const a = (state.extra.life as { assets?: Assets } | undefined)?.assets;
  if (!a) return;
  const ch = state.character;
  for (const car of a.cars) {
    const def = content.assets.cars.find((c) => c.id === car.id);
    car.value = Math.round(car.value * (1 - (def?.depreciation ?? 0.15)));
    if (car.loan > 0) {
      const pay = Math.min(car.loan, Math.round(car.loan / 3) + 1);
      car.loan -= pay;
      ch.money -= Math.round(pay * 1.06);
    }
  }
  for (const home of a.homes) {
    home.value = Math.round(home.value * (1 + homeReturn(state, rng)));
    if (home.debt > 0) {
      const interest = Math.round(home.debt * content.assets.mortgage.rate);
      const pay = Math.min(home.payment, home.debt + interest);
      ch.money -= pay;
      home.debt = Math.max(0, home.debt + interest - pay);
      if (home.debt === 0) log(state, `${home.name} ist abbezahlt!`);
    }
    ch.money += home.rentIncome;
  }
  const returns = peekMarket(state)?.lastReturns ?? {};
  for (const h of a.investments) {
    h.invested ??= h.value;
    // Unbekannte (alte) Anlagen laufen mit dem Markt.
    const r = returns[h.id] ?? peekMarket(state)?.lastMarket;
    if (r === undefined) continue;
    h.value = Math.max(0, Math.round(h.value * (1 + r)));
  }
  a.investments = a.investments.filter((h) => h.value > 0);

}

/** Sparplan: nach der Wertentwicklung einzahlen, wenn genug Geld da ist. */
export function yearSavingsPlan(state: GameState, content: LifeContent) {
  const plan = peekMarket(state)?.plan;
  const def = plan && content.assets.investments.find((i) => i.id === plan.id);
  if (plan && def && state.character.age >= 18 && state.character.money >= plan.amount && !hasFlag(state, 'inHaft')) buyInto(state, def, plan.amount);
}

registerHouseholdCost((state) => {
  const a = (state.extra.life as { assets?: Assets } | undefined)?.assets;
  if (!a) return 0;
  return a.cars.reduce((s, c) => s + c.upkeep, 0) + a.homes.reduce((s, h) => s + h.upkeep - h.rentSaved, 0);
});

