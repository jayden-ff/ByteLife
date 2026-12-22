import type { GameState, Rng } from '../core';
import { CITY_SIZE_LABEL, WORLD, availableCars, findCarModel, hasWorld, world as worldState } from '../world';
import type { CarModelDef } from '../world';
import { assets, type OwnedCar } from './assets';
import { book, registerCommitment, registerHouseholdCost } from './hooks';
import type { LifeContent } from './types';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Autos: erfundene Modelle aus content/world/cars.json (Marke, Klasse, Antrieb), neu oder gebraucht,
 * bar, auf Kredit oder geleast. Besitz hat Vor- und Nachteile:
 * - Kosten: Unterhalt je Klasse (Versicherung, Steuer, Sprit/Strom, Wartung), Elektro günstiger im Betrieb,
 *   Vollkasko kostet extra, Kredit- und Leasingraten, Wertverlust.
 * - Nutzen: Außerhalb der Metropolen spart ein Auto das Monatsticket und Zeit beim Pendeln (Glück).
 *   Ohne Auto pendelt man auf dem Land mühsam. Neue und schöne Autos machen ein paar Jahre Freude,
 *   Sport- und Luxusautos bringen Ansehen. Alte Sport- und Luxuswagen werden als Oldtimer wieder wertvoller.
 * - Risiken: Pannen (häufiger bei alten Autos), Unfälle (Vollkasko zahlt bis auf die Selbstbeteiligung),
 *   Diebstahl teurer Autos in Großstädten, Verschrottung sehr alter Autos.
 * Beträge in cars.json sind Euro in Deutschland und werden mit carPrice/localPrice umgerechnet.
 */

export const USED_YEARS = 4;
export const CAR_LOAN_RATE = 0.069;
export const CAR_LOAN_YEARS = 5;
export const CAR_DOWN = 0.2;
/** Leasing: Rate pro Jahr als Anteil des Neupreises, Laufzeit in Jahren. */
export const LEASE_SHARE = 0.11;
export const LEASE_YEARS = 3;
/** Vollkasko pro Jahr als Anteil des Neuwerts (mindestens 300 €), Selbstbeteiligung 500 €. */
export const FULL_COVER_SHARE = 0.018;
export const DEDUCTIBLE = 500;
/** Monatsticket für Bus und Bahn pro Jahr (deutsche Euro). Steckt im Grundbedarf. */
export const TRANSIT_TICKET = 700;
const FUEL_FACTOR: Record<string, number> = { elektro: 0.75, hybrid: 0.9, diesel: 1, benzin: 1 };
const DEPRECIATION: Record<string, number> = { luxus: 0.17, sport: 0.12, ober: 0.16, elektro: 0.17 };
const STATUS: Record<string, number> = { mittel: 1, ober: 2, suv: 1, sport: 3, luxus: 3 };
const CLASSIC_CLASSES = ['sport', 'luxus'];
export const CLASSIC_AGE = 25;

export type CarFinancing = 'bar' | 'kredit' | 'leasing';
export type CarInsurance = 'haft' | 'voll';

export interface CarOffer {
  model: CarModelDef;
  brand: string;
  emoji: string;
  used: boolean;
  /** Alter des Autos beim Kauf in Jahren. */
  carAge: number;
  price: number;
  /** Unterhalt pro Jahr mit Haftpflicht. */
  running: number;
  /** Aufpreis Vollkasko pro Jahr. */
  fullCover: number;
  /** Wertverlust im ersten Jahr. */
  depreciation: number;
  financing: { id: CarFinancing; eligible: boolean; reason?: string; down: number; payment: number; years: number }[];
}

function canBuy(state: GameState): string | undefined {
  const ch = state.character;
  if (ch.age < 18) return tr`Ab 18.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht in Haft.`;
  if (!hasFlag(state, 'fuehrerschein')) return tr`Erst den Führerschein machen (🙋 Ich).`;
  return undefined;
}

/** Annuität: Rate pro Jahr, um loan in years Jahren zum Zins rate abzuzahlen. */
export function carAnnuity(loan: number, rate: number, years: number): number {
  if (loan <= 0) return 0;
  return Math.round((loan * rate) / (1 - (1 + rate) ** -years));
}

export function classEmoji(cls: string): string {
  return WORLD.cars.classes[cls]?.emoji ?? '🚗';
}

export function className(cls: string): string {
  return WORLD.cars.classes[cls]?.name ?? cls;
}

/** Unterhalt eines Modells pro Jahr in Landeswährung (Haftpflicht), mit Antrieb. */
export function modelRunning(state: GameState, model: CarModelDef): number {
  const base = WORLD.cars.classes[model.class]?.running ?? 3000;
  return world.localPrice(state, base * (FUEL_FACTOR[model.fuel] ?? 1));
}

function fullCoverCost(state: GameState, newPrice: number): number {
  return Math.max(world.localPrice(state, 300), Math.round(newPrice * FULL_COVER_SHARE));
}

function depreciationRate(model: { class: string; fuel?: string } | undefined, carAge: number): number {
  if (!model) return 0.15;
  if (CLASSIC_CLASSES.includes(model.class) && carAge >= CLASSIC_AGE) return -0.03;
  const r = DEPRECIATION[model.class] ?? (model.fuel === 'elektro' ? DEPRECIATION.elektro : 0.15);
  return carAge > 10 ? Math.min(r, 0.1) : r;
}

function localCarPrice(state: GameState, model: CarModelDef, ageYears: number): number {
  const value = model.price * (1 - 0.15) ** ageYears;
  return Math.round(world.localPrice(state, value, 'car') / 100) * 100;
}

/** Alle Modelle im Land, neu und gebraucht, mit Kosten und Finanzierung. */
export function carShop(state: GameState): CarOffer[] {
  const reason = canBuy(state);
  const models = hasWorld(state) ? availableCars(state).map((c) => ({ brand: c.brand, model: c.model })) : WORLD.cars.brands.flatMap((b) => b.models.map((m) => ({ brand: b.name, model: m })));
  const money = state.character.money;
  const hasIncome = !!life(state).job || (life(state).retired && life(state).pension > 0);
  const out: CarOffer[] = [];
  for (const { brand, model } of models) {
    for (const used of [false, true]) {
      const carAge = used ? USED_YEARS : 0;
      const price = localCarPrice(state, model, carAge);
      const newPrice = localCarPrice(state, model, 0);
      const running = modelRunning(state, model);
      const down = Math.round(price * CAR_DOWN);
      const loanPay = carAnnuity(price - down, CAR_LOAN_RATE, CAR_LOAN_YEARS);
      const lease = Math.round(newPrice * LEASE_SHARE);
      const financing: CarOffer['financing'] = [
        { id: 'bar', eligible: !reason && money >= price, reason: reason ?? (money < price ? tr`Zu wenig Geld auf dem Konto.` : undefined), down: price, payment: 0, years: 0 },
        {
          id: 'kredit',
          eligible: !reason && money >= down && hasIncome,
          reason: reason ?? (!hasIncome ? tr`Die Bank will ein Einkommen sehen.` : money < down ? tr`Anzahlung ${formatMoney(down, state)} fehlt.` : undefined),
          down,
          payment: loanPay,
          years: CAR_LOAN_YEARS,
        },
      ];
      if (!used)
        financing.push({
          id: 'leasing',
          eligible: !reason && hasIncome && money >= lease / 4,
          reason: reason ?? (!hasIncome ? tr`Leasing nur mit Einkommen.` : money < lease / 4 ? tr`Erste Rate fehlt.` : undefined),
          down: 0,
          payment: lease,
          years: LEASE_YEARS,
        });
      out.push({
        model,
        brand,
        emoji: classEmoji(model.class),
        used,
        carAge,
        price,
        running,
        fullCover: fullCoverCost(state, newPrice),
        depreciation: Math.round(price * Math.max(0, depreciationRate(model, carAge))),
        financing,
      });
    }
  }
  return out.sort((a, b) => a.price - b.price);
}

export interface BuyCarOptions {
  used?: boolean;
  financing?: CarFinancing;
  insurance?: CarInsurance;
}

/** Auto kaufen oder leasen. */
export function buyCarModel(state: GameState, modelId: string, opts: BuyCarOptions = {}) {
  const used = !!opts.used;
  const offer = carShop(state).find((o) => o.model.id === modelId && o.used === used);
  if (!offer) return { state, success: false, text: tr`Dieses Auto gibt es hier nicht.` };
  const fin = offer.financing.find((f) => f.id === (opts.financing ?? 'bar'));
  if (!fin || !fin.eligible) return { state, success: false, text: fin?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const a = assets(next);
  const ch = next.character;
  const insurance = opts.insurance ?? (used ? 'haft' : 'voll');
  const newPrice = localCarPrice(next, offer.model, 0);
  const car: OwnedCar = {
    uid: `c${a.nextId++}`,
    id: offer.model.class,
    name: `${offer.brand} ${offer.model.name}`,
    value: offer.price,
    upkeep: offer.running,
    boughtAge: ch.age,
    loan: 0,
    modelId: offer.model.id,
    cls: offer.model.class,
    fuel: offer.model.fuel,
    carAge: offer.carAge,
    newPrice,
    insurance,
    paid: offer.price,
  };
  let text: string;
  if (fin.id === 'leasing') {
    car.lease = { yearsLeft: LEASE_YEARS, payment: fin.payment };
    car.value = 0;
    text = tr`${offer.emoji} ${car.name} geleast: ${formatMoney(fin.payment, next)} im Jahr für ${LEASE_YEARS} Jahre. Danach geht er zurück.`;
  } else {
    ch.money -= fin.down;
    car.loan = offer.price - fin.down;
    car.loanPayment = fin.payment;
    text =
      fin.id === 'bar'
        ? tr`${offer.emoji} Gekauft: ${car.name}${used ? tr` (gebraucht)` : ''} für ${formatMoney(offer.price, next)}.`
        : tr`${offer.emoji} ${car.name} auf Kredit gekauft. Anzahlung ${formatMoney(fin.down, next)}, Rate ${formatMoney(fin.payment, next)} im Jahr.`;
  }
  a.cars.push(car);
  addStat(next, 'happiness', used ? 3 : 5 + (STATUS[offer.model.class] ?? 0));
  if ((STATUS[offer.model.class] ?? 0) >= 2) addStat(next, 'looks', 2);
  syncCarFlags(next);
  setFlag(next, 'autoGekauft', true);
  log(next, text);
  return { state: next, success: true, text };
}

/** Was ein Verkauf bringt (oder was das vorzeitige Ende eines Leasings kostet). */
export function carSaleQuote(state: GameState, car: OwnedCar): { payout: number; text: string } {
  if (car.lease) {
    const fee = Math.round(car.lease.payment * car.lease.yearsLeft * 0.5);
    return { payout: -fee, text: tr`Leasing vorzeitig beenden kostet ${formatMoney(fee, state)}.` };
  }
  return { payout: car.value - car.loan, text: car.loan > 0 ? tr`Erlös ${formatMoney(car.value, state)}, davon gehen ${formatMoney(car.loan, state)} an die Bank.` : tr`Erlös ${formatMoney(car.value, state)}.` };
}

export function sellCar(state: GameState, uid: string) {
  const next = clone(state);
  const a = assets(next);
  const car = a.cars.find((c) => c.uid === uid);
  if (!car) throw new Error('Dieses Auto hast du nicht.');
  const q = carSaleQuote(next, car);
  a.cars = a.cars.filter((c) => c !== car);
  next.character.money += q.payout;
  const text = car.lease ? tr`Leasing für ${car.name} beendet. ${q.text}` : tr`Du verkaufst ${car.name} für ${formatMoney(car.value, next)}.`;
  syncCarFlags(next);
  log(next, text);
  return { state: next, success: true, text };
}

export function setCarInsurance(state: GameState, uid: string, insurance: CarInsurance) {
  const next = clone(state);
  const car = assets(next).cars.find((c) => c.uid === uid);
  if (!car) throw new Error('Dieses Auto hast du nicht.');
  car.insurance = insurance;
  const text = insurance === 'voll' ? tr`🛡️ ${car.name} ist jetzt vollkaskoversichert.` : tr`${car.name} nur noch mit Haftpflicht versichert.`;
  return { state: next, success: true, text };
}

function citySize(state: GameState): string {
  if (!hasWorld(state)) return 'grossstadt';
  const f = state.character.flags.find((x) => x.startsWith('citysize:'));
  return f ? f.slice('citysize:'.length) : 'grossstadt';
}

/** Wie nützlich ein Auto am Wohnort ist: 0 (Metropole) bis 1 (Dorf). */
export function carUsefulness(state: GameState): number {
  return ({ metropole: 0, grossstadt: 0.4, mittelstadt: 0.7, kleinstadt: 1, dorf: 1 } as Record<string, number>)[citySize(state)] ?? 0.5;
}

/** Laufende Kosten eines Autos pro Jahr (Unterhalt plus Vollkasko), ohne Raten. */
export function carRunning(state: GameState, car: OwnedCar): number {
  const cover = car.insurance === 'voll' ? fullCoverCost(state, car.newPrice ?? car.value) : 0;
  return car.upkeep + cover;
}

/** Gespartes Monatsticket: außerhalb der Metropolen, für ein Auto, mit Job oder Ausbildung. */
export function transitSaving(state: GameState): number {
  const cars = (life(state).assets?.cars ?? []).length;
  if (!cars || state.character.age < 18) return 0;
  return Math.round(world.localPrice(state, TRANSIT_TICKET) * Math.min(1, carUsefulness(state) + 0.3));
}

/** Kurzinfo für die Anzeige: Ort und wie sinnvoll ein Auto dort ist. */
export function carPlaceHint(state: GameState): string {
  const u = carUsefulness(state);
  const size = CITY_SIZE_LABEL[citySize(state) as keyof typeof CITY_SIZE_LABEL] ?? '';
  if (u === 0) return tr`${size}: Bus und Bahn sind schnell, Parkplätze teuer. Ein Auto ist hier Luxus.`;
  if (u < 0.6) return tr`${size}: Ein Auto ist praktisch, aber nicht nötig.`;
  return tr`${size}: Ohne Auto ist Pendeln mühsam. Ein Auto spart Zeit und das Monatsticket.`;
}

export function syncCarFlags(state: GameState) {
  const cars = life(state).assets?.cars ?? [];
  state.character.flags = state.character.flags.filter((f) => f !== 'auto' && !f.startsWith('auto:'));
  if (cars.length) setFlag(state, 'auto', true);
  for (const c of cars) if (c.cls) setFlag(state, `auto:${c.cls}`, true);
}

/** Jährlich (vor der Jahresbilanz): Wertverlust, Raten, Leasingende, Pannen, Unfälle, Diebstahl, Freude am Auto. */
export function yearCars(state: GameState, rng: Rng) {
  const l = life(state);
  const a = l.assets;
  const ch = state.character;
  const age = ch.age;
  const useful = carUsefulness(state);
  const working = !!l.job || !!l.stage;
  if (!a?.cars.length) {
    // Ohne Auto auf dem Land: Pendeln mit dem Bus kostet Zeit und Nerven.
    if (working && age >= 18 && useful >= 1 && !hasFlag(state, 'inHaft') && rng.chance(0.5)) addStat(state, 'happiness', -1);
    return;
  }
  for (const car of [...a.cars]) {
    normalizeCar(car);
    const model = car.modelId ? safeModel(car.modelId) : undefined;
    car.carAge = (car.carAge ?? 0) + 1;
    const carAge = car.carAge;
    if (!car.lease) {
      const rate = depreciationRate(model ?? { class: car.cls ?? 'kompakt', fuel: car.fuel }, carAge);
      const wasClassic = carAge - 1 >= CLASSIC_AGE && rate < 0;
      car.value = Math.max(world.localPrice(state, 300), Math.round(car.value * (1 - rate)));
      if (rate < 0 && !wasClassic) log(state, tr`🏁 Dein ${car.name} ist jetzt ein Liebhaberstück. Sein Wert steigt wieder.`, age);
    }
    // Kredit
    if (car.loan > 0) {
      const interest = Math.round(car.loan * CAR_LOAN_RATE);
      const pay = Math.min(car.loanPayment ?? Math.round(car.loan / 3) + 1, car.loan + interest);
      car.loan = Math.max(0, car.loan + interest - pay);
      ch.money -= pay;
      book(state, 'autokredit', -pay);
      if (car.loan === 0) car.loanPayment = 0;
    }
    // Leasing
    if (car.lease) {
      ch.money -= car.lease.payment;
      book(state, 'leasing', -car.lease.payment);
      car.lease.yearsLeft -= 1;
      if (car.lease.yearsLeft <= 0) {
        a.cars = a.cars.filter((c) => c !== car);
        log(state, tr`🔑 Das Leasing für ${car.name} ist vorbei. Du gibst ihn zurück.`, age);
        continue;
      }
    }
    if (hasFlag(state, 'inHaft')) continue;
    // Freude am Auto: neu und schön macht ein paar Jahre Spaß, Status bleibt.
    const owned = age - car.boughtAge;
    const status = STATUS[car.cls ?? ''] ?? 0;
    const joy = (owned <= 3 ? 1 : 0) + (status >= 2 ? 1 : 0) + (working && useful >= 0.7 ? 1 : 0);
    if (joy > 0 && rng.chance(0.6)) addStat(state, 'happiness', joy);
    // Panne
    if (rng.chance(0.03 + 0.012 * carAge)) {
      const cost = Math.round(car.upkeep * (0.2 + 0.8 * rng.next()));
      ch.money -= cost;
      book(state, 'reparaturen', -cost);
      log(state, rng.pick([tr`🛠️ ${car.name} springt nicht an. Werkstatt: ${formatMoney(cost, state)}.`, tr`🛠️ Panne auf der Autobahn mit dem ${car.name}. Abschleppen und Reparatur: ${formatMoney(cost, state)}.`, tr`🛠️ Der ${car.name} braucht neue Bremsen und Reifen: ${formatMoney(cost, state)}.`]), age);
    }
    // Unfall
    if (rng.chance(0.025 + (ch.stats.happiness < 25 ? 0.01 : 0))) {
      const damage = Math.round(Math.max(car.value, (car.newPrice ?? car.value) * 0.3) * (0.1 + 0.5 * rng.next()));
      if (car.insurance === 'voll') {
        const pay = Math.min(damage, world.localPrice(state, DEDUCTIBLE));
        ch.money -= pay;
        book(state, 'reparaturen', -pay);
        log(state, tr`💥 Unfall mit dem ${car.name}. Schaden ${formatMoney(damage, state)}, die Vollkasko zahlt. Du trägst ${formatMoney(pay, state)}.`, age);
      } else if (!car.lease && damage >= car.value * 0.8) {
        a.cars = a.cars.filter((c) => c !== car);
        if (car.loan > 0) {
          ch.money -= car.loan;
          book(state, 'autokredit', -car.loan);
        }
        log(state, tr`💥 Totalschaden am ${car.name}. Ohne Vollkasko ist er einfach weg.${car.loan > 0 ? tr` Den Kredit (${formatMoney(car.loan, state)}) musst du trotzdem ablösen.` : ''}`, age);
        addStat(state, 'happiness', -6);
        continue;
      } else {
        ch.money -= damage;
        book(state, 'reparaturen', -damage);
        log(state, tr`💥 Unfall mit dem ${car.name}. Ohne Vollkasko zahlst du die Reparatur selbst: ${formatMoney(damage, state)}.`, age);
      }
      addStat(state, 'happiness', -3);
      addStat(state, 'health', -rng.int(0, 4));
    }
    // Diebstahl teurer Autos in Großstädten
    if (status >= 2 && useful <= 0.4 && rng.chance(0.015)) {
      a.cars = a.cars.filter((c) => c !== car);
      if (car.insurance === 'voll' || car.lease) {
        const payout = car.lease ? 0 : Math.max(0, car.value - car.loan);
        ch.money += payout;
        book(state, 'versicherung', payout);
        log(state, tr`🚨 Dein ${car.name} wurde gestohlen. Die Versicherung ersetzt den Wert.`, age);
      } else {
        if (car.loan > 0) {
          ch.money -= car.loan;
          book(state, 'autokredit', -car.loan);
        }
        log(state, tr`🚨 Dein ${car.name} wurde gestohlen. Ohne Vollkasko bekommst du nichts.`, age);
      }
      addStat(state, 'happiness', -8);
      continue;
    }
    // Sehr alte Alltagsautos: Hauptuntersuchung nicht bestanden.
    if (carAge > 15 && !CLASSIC_CLASSES.includes(car.cls ?? '') && rng.chance(0.15)) {
      a.cars = a.cars.filter((c) => c !== car);
      const scrap = world.localPrice(state, 300);
      ch.money += scrap;
      log(state, tr`🪦 Der ${car.name} kommt nicht mehr durch die Hauptuntersuchung. Der Schrotthändler zahlt ${formatMoney(scrap, state)}.`, age);
    }
  }
  syncCarFlags(state);
}

function safeModel(id: string): CarModelDef | undefined {
  try {
    return findCarModel(id).model;
  } catch {
    return undefined;
  }
}

/** Beim Laden: gespeicherte Auto- und Arbeitgebernamen aus den Daten auffrischen (früher hießen sie wie echte Marken). */
export function refreshNames(state: GameState, content: LifeContent): GameState {
  const next = clone(state);
  const l = life(next);
  for (const car of l.assets?.cars ?? []) {
    for (const b of WORLD.cars.brands) {
      const m = b.models.find((x) => x.id === car.modelId);
      if (m) car.name = `${b.name} ${m.name}`;
    }
  }
  const employer = content.employers.find((e) => e.id === l.job?.employerId);
  if (l.job && employer) l.job.employer = employer.name;
  return next;
}

/** Alte Spielstände: Autos ohne Modell bekommen Klasse und Alter aus den Daten. */
export function normalizeCar(car: OwnedCar, content?: LifeContent) {
  car.cls ??= ({ gebraucht: 'klein', kleinwagen: 'klein', kompakt: 'kompakt', elektro: 'kompakt', suv: 'suv', sportwagen: 'sport', luxus: 'luxus' } as Record<string, string>)[car.id] ?? 'kompakt';
  car.carAge ??= car.id === 'gebraucht' ? 6 : 0;
  car.newPrice ??= car.value;
  car.insurance ??= 'haft';
  if (content && !content.assets.cars.find((d) => d.id === car.id) && !car.modelId) car.id = car.cls;
}

registerHouseholdCost((state) => {
  const cars = (state.extra.life as { assets?: { cars: OwnedCar[] } } | undefined)?.assets?.cars ?? [];
  if (!cars.length) return 0;
  return Math.max(0, cars.reduce((s, c) => s + carRunning(state, c), 0) - transitSaving(state));
}, 'auto');

// Raten und Unterhalt schmälern den Lebensstil: Wer ein Auto hat, gibt anderswo weniger aus (finance.ts rechnet 80 %).
// Ein Auto ist trotzdem nicht umsonst: Wertverlust, Reparaturen und ein Fünftel des Unterhalts bleiben.
registerCommitment((state) => {
  const cars = (state.extra.life as { assets?: { cars: OwnedCar[] } } | undefined)?.assets?.cars ?? [];
  if (!cars.length || state.character.age < 18) return 0;
  const payments = cars.reduce((s, c) => s + (c.loan > 0 ? (c.loanPayment ?? 0) : 0) + (c.lease?.payment ?? 0), 0);
  const running = Math.max(0, cars.reduce((s, c) => s + carRunning(state, c), 0) - transitSaving(state));
  return payments + running;
});

/** Für die Anzeige: Ort, Gesamtkosten im Jahr. */
export function carSummary(state: GameState) {
  const cars = life(state).assets?.cars ?? [];
  const running = cars.reduce((s, c) => s + carRunning(state, c), 0);
  const payments = cars.reduce((s, c) => s + (c.loan > 0 ? (c.loanPayment ?? 0) : 0) + (c.lease?.payment ?? 0), 0);
  return { running, payments, saving: transitSaving(state), hint: carPlaceHint(state), country: hasWorld(state) ? worldState(state).countryId : 'DE' };
}
