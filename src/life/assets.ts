import type { GameState, Rng } from '../core';
import { registerHouseholdCost } from './hooks';
import type { LifeContent } from './types';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';

/*
 * Besitz und Geldanlage. Daten: content/de/assets.json (Preise in deutschen Euro, regional umgerechnet).
 * - Autos verlieren jährlich an Wert (depreciation) und kosten Unterhalt (Versicherung, Steuer, Sprit).
 * - Immobilien: 20 % Eigenkapital, Rest Kredit über 25 Jahre zu 3,7 % (Annuität). Die Rate darf höchstens
 *   40 % des Nettoeinkommens sein. Die erste selbst genutzte Immobilie spart Miete. Wertentwicklung real
 *   im Schnitt +1 % pro Jahr mit Schwankung.
 * - Geldanlage: reale Rendite pro Jahr normalverteilt (ETF im Schnitt 5 %, Schwankung 16 %).
 * Autos und Modelle mit Marken liefert später das Welt-Modul; bis dahin gibt es Fahrzeugklassen.
 */

export interface CarDef { id: string; name: string; emoji: string; price: number; upkeep: number; happiness: number; looks?: number; depreciation: number }
export interface HomeDef { id: string; name: string; emoji: string; price: number; rentSaved: number; rentIncome?: number; upkeep: number; happiness?: number }
export interface InvestmentDef { id: string; name: string; emoji: string; mean: number; sd: number }
export interface AssetContent { cars: CarDef[]; homes: HomeDef[]; investments: InvestmentDef[]; mortgage: { downPayment: number; rate: number; years: number } }

export interface OwnedCar { uid: string; id: string; name: string; value: number; upkeep: number; boughtAge: number; loan: number }
export interface OwnedHome { uid: string; id: string; name: string; value: number; debt: number; payment: number; rentSaved: number; rentIncome: number; upkeep: number; boughtAge: number }
export interface Holding { id: string; value: number }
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
    a.investments.reduce((s, i) => s + i.value, 0)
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

export function invest(state: GameState, content: LifeContent, id: string, amount: number) {
  if (!content.assets.investments.some((i) => i.id === id)) throw new Error(`Unbekannte Anlage "${id}".`);
  if (amount <= 0 || state.character.money < amount) return { state, success: false, text: 'So viel Geld hast du nicht.' };
  if (state.character.age < 18) return { state, success: false, text: 'Ab 18.' };
  const next = clone(state);
  const a = assets(next);
  const h = a.investments.find((x) => x.id === id) ?? (a.investments.push({ id, value: 0 }), a.investments.at(-1)!);
  h.value += Math.round(amount);
  next.character.money -= Math.round(amount);
  const def = content.assets.investments.find((i) => i.id === id)!;
  const text = `${def.emoji} ${formatMoney(amount, next)} angelegt in ${def.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function withdraw(state: GameState, content: LifeContent, id: string, amount?: number) {
  const next = clone(state);
  const a = assets(next);
  const h = a.investments.find((x) => x.id === id);
  if (!h) throw new Error('Diese Anlage hast du nicht.');
  const take = Math.min(h.value, Math.round(amount ?? h.value));
  h.value -= take;
  next.character.money += take;
  a.investments = a.investments.filter((x) => x.value > 0);
  const def = content.assets.investments.find((i) => i.id === id);
  const text = `${formatMoney(take, next)} aus ${def?.name ?? id} abgezogen.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Normalverteilte Zufallszahl (Box-Muller). */
function gauss(rng: Rng): number {
  const u = Math.max(1e-9, rng.next());
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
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
    home.value = Math.round(home.value * (1 + 0.01 + 0.05 * gauss(rng)));
    if (home.debt > 0) {
      const interest = Math.round(home.debt * content.assets.mortgage.rate);
      const pay = Math.min(home.payment, home.debt + interest);
      ch.money -= pay;
      home.debt = Math.max(0, home.debt + interest - pay);
      if (home.debt === 0) log(state, `${home.name} ist abbezahlt!`);
    }
    ch.money += home.rentIncome;
  }
  for (const h of a.investments) {
    const def = content.assets.investments.find((i) => i.id === h.id);
    if (!def) continue;
    h.value = Math.max(0, Math.round(h.value * (1 + def.mean + def.sd * gauss(rng))));
  }
}

registerHouseholdCost((state) => {
  const a = (state.extra.life as { assets?: Assets } | undefined)?.assets;
  if (!a) return 0;
  return a.cars.reduce((s, c) => s + c.upkeep, 0) + a.homes.reduce((s, h) => s + h.upkeep - h.rentSaved, 0);
});

