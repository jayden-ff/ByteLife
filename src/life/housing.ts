import type { GameState, Rng } from '../core';
import { getCity, getCountry, hasWorld, world as worldState } from '../world';
import HOUSING_DATARaw from '../content/de/housing.json';
import type { Assets, OwnedHome } from './assets';
import { book, costFactor, registerCommitment, registerHouseholdCost } from './hooks';
import { MARKET_MEAN, peekMarket, type Phase } from './market';
import { gauss } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { rollTenant, tenantTrait } from './tenants';
import { localize, tr, numberLocale } from '../i18n';

const HOUSING_DATA = localize(HOUSING_DATARaw);

/*
 * Wohnen und Immobilien. Daten: content/de/housing.json (Beträge in deutschen Euro, vor Ort umgerechnet).
 *
 * Annahmen (gerundet, bitte prüfen):
 * - Im Grundbedarf (finance.ts) und in den Kinderkosten steckt schon die Miete einer passenden Wohnung
 *   (Single 1-Zimmer 6.000 €, zu zweit 3 Zimmer, Familie 4 Zimmer; deutsche Durchschnittsstadt). Mit Partner
 *   oder Partnerin zahlt man 55 % der Miete. Wer größer oder kleiner wohnt, zahlt die Differenz. Bei den Eltern
 *   oder in der eigenen Immobilie fällt die Miete weg. So kostet Kaufen gegenüber Mieten genau Kreditzinsen,
 *   Nebenkosten und Steuern und spart die Miete. Wächst oder schrumpft der Haushalt, zieht man von selbst in
 *   eine passende Wohnung, solange man die Wohnung nicht selbst ausgesucht hat.
 * - Kaufpreise: Basispreis × Mietniveau von Land und Stadt × Lage × Preisindex des Landes.
 *   Kaufnebenkosten (Grunderwerbsteuer, Notar, Makler) 8 % bar, Verkauf 6 %.
 * - Hypothek: Annuität, Zins = Basiszins 3,7 % + Marktphase + Land + Eigenkapital-Aufschlag, 10 Jahre fest,
 *   danach gilt der Zins von dann. Rate höchstens 40 % des Nettoeinkommens, Laufzeit endet spätestens mit 75.
 * - Preisindex je Land: jährlich +0,8 % real im Schnitt, folgt zu einem Viertel der Börse, dazu eigene Schwankung.
 * - Zustand 0–100 sinkt um 0–2 Punkte im Jahr. Jeder Punkt ist 0,2 % Wert. Schlechter Zustand macht Schäden
 *   wahrscheinlicher (4 % bis 16 % im Jahr). Die Gebäudeversicherung (0,12 % vom Wert) zahlt Wasser, Sturm und
 *   Feuer bis auf 1.000 € Selbstbehalt.
 * - Vermieten: Miete aus Vergleichsmiete × Lage × Zustand × Renovierungen. Gewinn (Miete − Unterhalt − Zinsen)
 *   wird pauschal mit 30 % versteuert. Verkauf vermieteter Immobilien innerhalb von 10 Jahren: 25 % Steuer auf
 *   den Gewinn (vereinfachte Spekulationsfrist, in allen Ländern gleich).
 * - Wer drei Jahre hintereinander trotz Verkauf der Anlagen mit mehr als einer halben Jahresrate im Minus ist,
 *   verliert die Immobilie mit der höchsten Schuld in einer Zwangsversteigerung (68–76 % des Werts, 4 % Kosten).
 * - Politik kann über life.politics.policy Faktoren setzen (rentFactor, propertyTaxFactor, buildFactor).
 */

export type HousingContent = typeof HOUSING_DATA;
export const HOUSING: HousingContent = HOUSING_DATA;

export type RentalDef = HousingContent['rentals'][number];
export type LocationDef = HousingContent['locations'][number];
export type FinancingDef = HousingContent['financing'][number];
export interface RenovationDef {
  id: string;
  name: string;
  emoji: string;
  perSqm?: number;
  fixed?: number;
  subsidy?: number;
  condition: number;
  value: number;
  upkeep?: number;
  upkeepAdd?: number;
  happiness: number;
  self: boolean;
  houseOnly?: boolean;
  permit?: number;
  space?: number;
  sqm?: number;
  rent?: number;
  desc: string;
}
export type ContractorDef = HousingContent['contractors'][number];
export type TenantLevel = 'fair' | 'markt' | 'hoch' | 'ferien';
export const RENOVATIONS = HOUSING.renovations as RenovationDef[];

export interface Tenant {
  quality: number;
  sinceAge: number;
  /** Name und Eigenschaft (landlord.json), fehlen bei alten Ständen. */
  name?: string;
  trait?: string;
  /** Mieterhöhung über die Stufe hinaus (0,05 = 5 %). */
  bump?: number;
  bumpAge?: number;
}

/** Liegt in state.extra.life.housing. Reines JSON. */
export interface HousingData {
  /** Mietwohnung (Id aus rentals), solange man nicht in einer eigenen Immobilie wohnt. */
  rental: string;
  /** Mietwohnung wurde automatisch gewählt (passt sich der Haushaltsgröße an). */
  auto?: boolean;
  /** Selbst bewohnte eigene Immobilie (uid) oder null. */
  homeUid: string | null;
  /** Seit diesem Alter in der jetzigen Wohnung. */
  sinceAge: number;
  /** Preisindex je Land (Start 100, real). */
  index: Record<string, number>;
  /** Letzte Jahresänderung je Land. */
  lastReturn: Record<string, number>;
  /** Alter, in dem der Index zuletzt fortgeschrieben wurde. */
  indexAge?: number;
  /** [Alter, Index] im Wohnland, für den Graphen. */
  indexHistory: [number, number][];
  /** Sprachkenntnisse 0–100 je Sprache. */
  languages: Record<string, number>;
  /** Heimweh 0–100. */
  homesick: number;
  moves: number;
  foreclosures: number;
  /** Jahre in Folge mit Zahlungsrückstand (mindestens eine halbe Jahresrate) bei laufender Hypothek. */
  arrears: number;
  /** Später auftretende Mängel (Pfusch). */
  pending: { atAge: number; uid: string }[];
}

// ---------------------------------------------------------------------------
// Zugriff und Migration

function lifeOf(state: GameState) {
  return state.extra.life as { housing?: HousingData; assets?: Assets; politics?: { policy?: Record<string, number> } } | undefined;
}

export function countryOf(state: GameState): string {
  return world.countryId(state);
}

function cityOf(state: GameState): string | undefined {
  return hasWorld(state) ? worldState(state).cityId : undefined;
}

function nativeLanguage(state: GameState): string {
  if (!hasWorld(state)) return 'de';
  const w = worldState(state);
  let birthCountry = w.countryId;
  try {
    birthCountry = getCity(w.birthCityId).country;
  } catch {
    /* alte Stände */
  }
  return (HOUSING.countryLanguage as Record<string, string>)[birthCountry] ?? 'de';
}

/** Wohnzustand. Legt ihn bei Bedarf an (auch für alte Spielstände) und bringt alte Immobilien auf den neuen Stand. */
export function housing(state: GameState): HousingData {
  const l = life(state) as ReturnType<typeof lifeOf> & object;
  if (!l.housing) {
    const native = nativeLanguage(state);
    const langs: Record<string, number> = { [native]: 100 };
    l.housing = {
      rental: 'klein',
      auto: true,
      homeUid: null,
      sinceAge: Math.max(18, state.character.age),
      index: {},
      lastReturn: {},
      indexHistory: [],
      languages: langs,
      homesick: 0,
      moves: 0,
      foreclosures: 0,
      arrears: 0,
      pending: [],
    };
    // Alte Spielstände: Die Immobilie mit eingesparter Miete war die selbst bewohnte.
    const old = l.assets?.homes.find((h) => h.condition === undefined && h.rentSaved > 0);
    if (old) l.housing.homeUid = old.uid;
  }
  if (l.assets) for (const h of l.assets.homes) normalizeHome(state, h);
  return l.housing;
}

export function peekHousing(state: GameState): HousingData | undefined {
  return lifeOf(state)?.housing;
}

function homesOf(state: GameState): OwnedHome[] {
  return lifeOf(state)?.assets?.homes ?? [];
}

/** Fehlende Felder alter oder geerbter Immobilien ergänzen. Verändert h direkt. */
export function normalizeHome(state: GameState, h: OwnedHome) {
  if (h.condition !== undefined && h.cityId) return;
  const hd = lifeOf(state)?.housing;
  h.countryId ??= countryOf(state);
  h.cityId ??= cityOf(state) ?? 'berlin';
  h.lage ??= 'normal';
  h.condition ??= 70;
  h.sqm ??= (HOUSING.homeSqm as Record<string, number>)[h.id] ?? 90;
  h.space ??= (HOUSING.homeSpace as Record<string, number>)[h.id] ?? 3;
  h.rate ??= 0.037;
  h.fixedUntil ??= h.boughtAge + HOUSING.fixedYears;
  h.termEnd ??= h.boughtAge + 25;
  h.insured ??= true;
  h.price ??= h.value;
  h.renovations ??= {};
  h.rentBonus ??= 0;
  const selfUsed = hd?.homeUid === h.uid;
  // Vergleichsmiete: alte selbst bewohnte Stände hatten sie in rentSaved, vermietete in rentIncome (80 %).
  if (!h.rentSaved) h.rentSaved = h.rentIncome > 0 ? Math.round(h.rentIncome / 0.8) : Math.round(h.value * 0.035);
  if (h.letting === undefined) h.letting = selfUsed ? null : 'markt';
  if (h.tenant === undefined) h.tenant = !selfUsed && h.rentIncome > 0 ? { quality: 60, sinceAge: h.boughtAge } : null;
  h.selfUsed ??= selfUsed;
}

// ---------------------------------------------------------------------------
// Preise vor Ort

function eurRate(countryId: string): number {
  try {
    return getCountry(countryId).eurRate;
  } catch {
    return 1;
  }
}

/** Preisfaktor eines Orts in der Währung der Figur (rent: Mieten und Kaufpreise, goods: Handwerk). */
export function placeFactor(state: GameState, cityId: string | undefined, kind: 'rent' | 'goods'): number {
  if (!hasWorld(state) || !cityId) return 1;
  try {
    const city = getCity(cityId);
    const country = getCountry(city.country);
    const rate = eurRate(countryOf(state));
    return kind === 'rent' ? country.rentIndex * city.cost * rate : country.priceIndex * (1 + (city.cost - 1) * 0.4) * rate;
  } catch {
    return 1;
  }
}

function policy(state: GameState, key: 'rentFactor' | 'propertyTaxFactor' | 'buildFactor', cityId?: string): number {
  if (cityId && cityId !== cityOf(state)) return 1;
  return lifeOf(state)?.politics?.policy?.[key] ?? 1;
}

export function priceIndex(state: GameState, countryId = countryOf(state)): number {
  return (peekHousing(state)?.index[countryId] ?? 100) / 100;
}

/** Standardmiete, die schon im Grundbedarf steckt. */
export function standardRent(state: GameState): number {
  // Folgt dem Preisindex wie die Mieten, damit der Normalfall (1-Zimmer-Wohnung) neutral bleibt.
  return Math.round(world.localPrice(state, HOUSING.standardRent, 'rent') * (1 + 0.5 * (priceIndex(state) - 1)));
}

export function rentalDef(id: string): RentalDef {
  return HOUSING.rentals.find((r) => r.id === id) ?? HOUSING.rentals.find((r) => r.id === 'klein')!;
}

/** Jahresmiete einer Mietwohnung am Wohnort. */
export function rentalRent(state: GameState, id: string): number {
  const def = rentalDef(id);
  if (def.rent === 0) return 0;
  const idx = 1 + 0.5 * (priceIndex(state) - 1);
  return Math.round(world.localPrice(state, def.rent, 'rent') * idx * policy(state, 'rentFactor', cityOf(state)));
}

function hasPartner(state: GameState): boolean {
  return (life(state).people?.list ?? []).some((p) => p.alive && (p.role === 'partner' || p.role === 'ehepartner'));
}

/** Dein Anteil an der Miete: Mit Partner oder Partnerin zahlt ihr gemeinsam (du 55 %). */
export function payableRent(state: GameState, id: string): number {
  return Math.round(rentalRent(state, id) * (hasPartner(state) ? PARTNER_SHARE : 1));
}

export const PARTNER_SHARE = 0.55;

/** Mietwohnung, die zur Haushaltsgröße passt (1-Zimmer bis Haus). */
export function fittingRental(state: GameState): string {
  const size = householdSize(state);
  return ['klein', 'mittel', 'familie', 'haus'].find((id) => rentalDef(id).space >= size) ?? 'haus';
}

/** Was im Grundbedarf schon fürs Wohnen steckt: dein Anteil an der passenden Mietwohnung. */
export function baselineRent(state: GameState): number {
  return payableRent(state, fittingRental(state));
}

export function locationDef(id: string | undefined): LocationDef {
  return HOUSING.locations.find((x) => x.id === id) ?? HOUSING.locations[1];
}

/** Marktmiete einer eigenen Immobilie pro Jahr (Vergleichsmiete × Lage × Zustand × Renovierungen × Index). */
export function marketRent(state: GameState, h: OwnedHome): number {
  const cond = 0.85 + 0.15 * ((h.condition ?? 70) / 100);
  const idx = 1 + 0.5 * (priceIndex(state, h.countryId) - 1);
  return Math.round(h.rentSaved * cond * idx * (1 + (h.rentBonus ?? 0)) * policy(state, 'rentFactor', h.cityId));
}

// ---------------------------------------------------------------------------
// Wohnen: Mietwohnung wählen, einziehen, ausziehen

export function householdSize(state: GameState): number {
  const list = (life(state).people?.list ?? []).filter((p) => p.alive);
  const partner = list.some((p) => p.role === 'partner' || p.role === 'ehepartner') ? 1 : 0;
  const kids = list.filter((p) => p.role === 'kind' && state.character.age + p.ageOffset < 18 && state.character.age + p.ageOffset >= 0).length;
  return 1 + partner + kids;
}

export function currentHome(state: GameState): OwnedHome | undefined {
  const hd = peekHousing(state);
  return hd?.homeUid ? homesOf(state).find((h) => h.uid === hd.homeUid) : undefined;
}

function parentsNearby(state: GameState): boolean {
  const list = life(state).people?.list ?? [];
  const parents = list.some((p) => p.alive && (p.role === 'mutter' || p.role === 'vater'));
  return parents && (!hasWorld(state) || worldState(state).cityId === worldState(state).birthCityId);
}

export interface RentalOffer {
  def: RentalDef;
  rent: number;
  /** Mehrkosten gegenüber jetzt pro Jahr. */
  delta: number;
  current: boolean;
  eligible: boolean;
  reason?: string;
}

/** Was man im Jahr fürs Wohnen zahlt (Miete oder Eigentum ohne Kredit), ohne Unterhalt der Immobilien. */
export function currentRent(state: GameState): number {
  if (currentHome(state)) return 0;
  return payableRent(state, peekHousing(state)?.rental ?? 'klein');
}

export function rentalOffers(state: GameState): RentalOffer[] {
  const hd = housing(state);
  const now = currentRent(state);
  const size = householdSize(state);
  const partner = size > 1 && (life(state).people?.list ?? []).some((p) => p.alive && (p.role === 'partner' || p.role === 'ehepartner'));
  return HOUSING.rentals.map((def) => {
    const rent = payableRent(state, def.id);
    const current = !hd.homeUid && hd.rental === def.id;
    let reason: string | undefined;
    if (state.character.age < 18) reason = tr`Ab 18.`;
    else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
    else if (def.id === 'eltern' && !parentsNearby(state)) reason = tr`Deine Eltern wohnen nicht hier.`;
    else if (def.id === 'wg' && size > 1) reason = partner ? tr`Nicht mit Familie.` : tr`Nicht mit Kindern.`;
    else if (!current && rent > 0 && state.character.money < rent / 4) reason = tr`Zu wenig Geld für Kaution und Umzug.`;
    return { def, rent, delta: rent - now, current, eligible: !current && !reason, reason };
  });
}

export function sameCityMoveCost(state: GameState): number {
  return world.localPrice(state, HOUSING.moving.sameCity * (1 + HOUSING.moving.perPerson * (householdSize(state) - 1)));
}

function leaveOwnHome(state: GameState, hd: HousingData) {
  const h = currentHome(state);
  hd.homeUid = null;
  if (h && h.letting === null) {
    h.letting = 'markt';
    log(state, tr`🔑 Dein ${h.name} steht jetzt leer. Du suchst Mieter zur Marktmiete.`);
  }
}

/** In eine Mietwohnung am Wohnort ziehen. */
export function chooseRental(state: GameState, id: string) {
  const offer = rentalOffers(state).find((o) => o.def.id === id);
  if (!offer) throw new Error(`Unbekannte Wohnung "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.current ? tr`Da wohnst du schon.` : offer.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const hd = housing(next);
  const cost = id === 'eltern' ? 0 : sameCityMoveCost(next);
  next.character.money -= cost;
  leaveOwnHome(next, hd);
  hd.rental = id;
  hd.auto = false;
  hd.sinceAge = next.character.age;
  hd.moves++;
  const text = id === 'eltern' ? tr`👨‍👩‍👧 Du ziehst wieder bei deinen Eltern ein.` : tr`${offer.def.emoji} Du ziehst in eine ${offer.def.name} für ${formatMoney(offer.rent, next)} im Jahr${cost ? tr` (Umzug ${formatMoney(cost, next)})` : ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** In eine eigene Immobilie am Wohnort einziehen. Mieter ziehen aus. */
export function moveIntoHome(state: GameState, uid: string) {
  const next = clone(state);
  const hd = housing(next);
  const h = homesOf(next).find((x) => x.uid === uid);
  if (!h) throw new Error('Diese Immobilie hast du nicht.');
  if (hd.homeUid === uid) return { state, success: false, text: tr`Da wohnst du schon.` };
  if (h.cityId !== cityOf(next)) return { state, success: false, text: tr`Die Immobilie liegt in einer anderen Stadt. Zieh erst dorthin.` };
  if (hasFlag(next, 'inHaft')) return { state, success: false, text: tr`Nicht in Haft.` };
  const cost = sameCityMoveCost(next);
  next.character.money -= cost;
  leaveOwnHome(next, hd);
  const hadTenant = !!h.tenant;
  h.tenant = null;
  h.letting = null;
  h.rentIncome = 0;
  h.selfUsed = true;
  hd.homeUid = uid;
  hd.sinceAge = next.character.age;
  hd.moves++;
  addStat(next, 'happiness', 4);
  const text = tr`🔑 Du ziehst in dein ${h.name}${hadTenant ? tr`, die Mieter ziehen aus` : ''}. Umzug ${formatMoney(cost, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Kaufen und Finanzieren

function annuity(principal: number, rate: number, years: number): number {
  if (principal <= 0) return 0;
  if (years <= 0) return principal;
  if (rate <= 0) return Math.round(principal / years);
  return Math.round((principal * rate) / (1 - Math.pow(1 + rate, -years)));
}

const PHASE_RATE: Record<Phase, number> = { normal: 0, boom: 0.005, abschwung: -0.003, crash: -0.008, erholung: -0.005 };

/** Bauzins für neue Kredite im Land (ohne Eigenkapital-Aufschlag). */
export function baseRate(state: GameState, content: LifeContent, countryId = countryOf(state)): number {
  const phase = peekMarket(state)?.phase ?? 'normal';
  const credit = hasFlag(state, 'zwangsversteigert') || hasFlag(state, 'insolvenz') ? 0.015 : 0;
  const adj = (HOUSING.rateAdjust as Record<string, number>)[countryId] ?? 0;
  return Math.max(0.005, content.assets.mortgage.rate + PHASE_RATE[phase] + adj + credit);
}

/** Nettoeinkommen, mit dem die Bank rechnet (Lohn, Rente, Mieteinnahmen zu 70 %). */
export function bankIncome(state: GameState): number {
  const l = life(state);
  const wage = l.job ? world.netIncome(state, l.job.salary) : 0;
  const pension = l.retired && l.pension > 0 ? world.netIncome(state, l.pension) : 0;
  const rents = homesOf(state).reduce((s, h) => s + (h.tenant ? h.rentIncome : 0), 0) * 0.7;
  return wage + pension + rents;
}

/** Laufende Raten aller Kredite pro Jahr (Immobilien). */
export function mortgagePayments(state: GameState): number {
  return homesOf(state).reduce((s, h) => s + (h.debt > 0 ? h.payment : 0), 0);
}

export interface FinancingOffer {
  def: FinancingDef;
  down: number;
  /** Bar zu zahlen: Eigenkapital plus Kaufnebenkosten. */
  cash: number;
  loan: number;
  rate: number;
  years: number;
  payment: number;
  /** Zinsen über die ganze Laufzeit (bei gleichem Zins). */
  totalInterest: number;
  eligible: boolean;
  reason?: string;
}

export interface PropertyOffer {
  id: string;
  name: string;
  emoji: string;
  lage: LocationDef;
  price: number;
  sqm: number;
  space: number;
  /** Vergleichsmiete pro Jahr. */
  rent: number;
  /** Laufende Kosten pro Jahr (Unterhalt, Grundsteuer, Versicherung). */
  running: number;
  financing: FinancingOffer[];
  /** Mietrendite brutto (Miete / Preis). */
  yieldPct: number;
  eligible: boolean;
  reason?: string;
}

function propertyTax(state: GameState, h: { value: number; countryId?: string; cityId?: string }): number {
  const rate = (HOUSING.propertyTax as Record<string, number>)[h.countryId ?? countryOf(state)] ?? 0.003;
  return Math.round(h.value * rate * policy(state, 'propertyTaxFactor', h.cityId));
}

function insuranceCost(h: { value: number; insured?: boolean }): number {
  return h.insured === false ? 0 : Math.round(h.value * HOUSING.insurance);
}

/** Laufende Kosten einer Immobilie pro Jahr: Unterhalt, Grundsteuer, Versicherung. */
export function runningCosts(state: GameState, h: OwnedHome): { upkeep: number; tax: number; insurance: number; total: number } {
  const upkeep = h.upkeep;
  const tax = propertyTax(state, h);
  const insurance = insuranceCost(h);
  return { upkeep, tax, insurance, total: upkeep + tax + insurance };
}

export function propertyOffers(state: GameState, content: LifeContent, lageId = 'normal'): PropertyOffer[] {
  const ch = state.character;
  const lage = locationDef(lageId);
  const city = cityOf(state);
  const factor = placeFactor(state, city, 'rent') || 1;
  const idx = priceIndex(state);
  const income = bankIncome(state);
  const existing = mortgagePayments(state);
  const rateBase = baseRate(state, content);
  const credit = hasFlag(state, 'zwangsversteigert') || hasFlag(state, 'insolvenz');
  return content.assets.homes.map((home) => {
    const local = hasWorld(state) ? factor : world.localPrice(state, 1000, 'property') / 1000;
    // Makler (advisors.ts) handelt den Preis herunter: costFactor < 1.
    const price = Math.round((home.price * local * lage.price * idx * policy(state, 'buildFactor', city) * costFactor(state, 'immobilienkauf')) / 1000) * 1000;
    const sqm = (HOUSING.homeSqm as Record<string, number>)[home.id] ?? 90;
    const space = (HOUSING.homeSpace as Record<string, number>)[home.id] ?? 3;
    const baseRent = home.rentSaved || (home.rentIncome ?? 0) / 0.8 || home.price * 0.03;
    const rent = Math.round(baseRent * local * lage.rent * (1 + 0.5 * (idx - 1)));
    const upkeep = world.localPrice(state, home.upkeep);
    const running = upkeep + propertyTax(state, { value: price }) + insuranceCost({ value: price });
    const fees = Math.round(price * HOUSING.purchaseCosts);
    let reason: string | undefined;
    if (ch.age < 18) reason = tr`Ab 18.`;
    else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
    const financing = HOUSING.financing.map((f): FinancingOffer => {
      const down = Math.round(price * f.down);
      const loan = price - down;
      const years = loan > 0 ? Math.min(f.years, 75 - ch.age) : 0;
      const rate = loan > 0 ? rateBase + f.spread : 0;
      const payment = annuity(loan, rate, years);
      let r: string | undefined = reason;
      if (!r && credit && f.down < 0.3) r = tr`Nach Insolvenz oder Zwangsversteigerung nur mit viel Eigenkapital.`;
      else if (!r && ch.money < down + fees) r = tr`Du brauchst ${formatMoney(down + fees, state)} (mit Nebenkosten).`;
      else if (!r && loan > 0 && years < 8) r = tr`Die Bank gibt in deinem Alter keinen so langen Kredit mehr.`;
      else if (!r && loan > 0 && payment + existing > income * 0.4) r = tr`Die Bank hält die Rate für zu hoch für dein Einkommen.`;
      return { def: f, down, cash: down + fees, loan, rate, years, payment, totalInterest: Math.max(0, payment * years - loan), eligible: !r, reason: r };
    });
    const ok = financing.find((f) => f.eligible);
    return {
      id: home.id, name: home.name, emoji: home.emoji, lage, price, sqm, space, rent, running, financing,
      yieldPct: Math.round((rent / price) * 1000) / 10,
      eligible: !!ok, reason: ok ? undefined : financing.find((f) => f.def.id === 'f20')?.reason ?? reason,
    };
  });
}

/** Kaufen vs. Mieten: Kosten im ersten Jahr (Zinsen + Nebenkosten − gesparte Miete), grob. */
export function buyVsRent(offer: PropertyOffer, fin: FinancingOffer): { owning: number; renting: number } {
  const interest = Math.round(fin.loan * fin.rate);
  return { owning: interest + offer.running, renting: offer.rent };
}

export interface BuyOptions {
  lage?: string;
  financing?: string;
  /** Selbst einziehen (Standard: wenn man noch zur Miete wohnt). */
  moveIn?: boolean;
}

export function buyProperty(state: GameState, content: LifeContent, homeId: string, opts: BuyOptions = {}) {
  const offer = propertyOffers(state, content, opts.lage ?? 'normal').find((o) => o.id === homeId);
  if (!offer) throw new Error(`Unbekannte Immobilie "${homeId}".`);
  const fin = offer.financing.find((f) => f.def.id === (opts.financing ?? 'f20'));
  if (!fin) throw new Error(`Unbekannte Finanzierung "${opts.financing}".`);
  if (!fin.eligible) return { state, success: false, text: fin.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const hd = housing(next);
  const l = life(next);
  l.assets ??= { cars: [], homes: [], investments: [], nextId: 1 };
  const a = l.assets;
  const def = content.assets.homes.find((h) => h.id === homeId)!;
  const moveIn = opts.moveIn ?? !hd.homeUid;
  next.character.money -= fin.cash;
  const age = next.character.age;
  const home: OwnedHome = {
    uid: `h${a.nextId++}`,
    id: homeId,
    name: def.name,
    // Marktwert ohne Makler-Rabatt: Gut verhandelt ist sofort ein kleiner Gewinn.
    value: Math.round(offer.price / costFactor(next, 'immobilienkauf')),
    debt: fin.loan,
    payment: fin.payment,
    rentSaved: offer.rent,
    rentIncome: 0,
    upkeep: world.localPrice(next, def.upkeep),
    boughtAge: age,
    countryId: countryOf(next),
    cityId: cityOf(next) ?? 'berlin',
    lage: offer.lage.id,
    condition: rngCondition(next),
    sqm: offer.sqm,
    space: offer.space,
    rate: fin.rate,
    fixedUntil: age + HOUSING.fixedYears,
    termEnd: age + fin.years,
    insured: true,
    price: offer.price + (fin.cash - fin.down),
    renovations: {},
    rentBonus: 0,
    letting: moveIn ? null : 'markt',
    tenant: null,
    selfUsed: moveIn,
  };
  a.homes.push(home);
  if (moveIn) {
    leaveOwnHome(next, hd);
    hd.homeUid = home.uid;
    hd.sinceAge = age;
    hd.moves++;
  } else setFlag(next, 'vermieter', true);
  setFlag(next, 'immobilieGekauft', true);
  addStat(next, 'happiness', 6 + (def.happiness ?? 0) + offer.lage.happiness);
  const how = fin.loan > 0 ? tr`, Kredit ${formatMoney(fin.loan, next)} zu ${pct(fin.rate)}, Rate ${formatMoney(fin.payment, next)} im Jahr` : ' bar';
  const text = tr`${def.emoji} ${def.name} (${offer.lage.name}) gekauft für ${formatMoney(offer.price, next)}${how}. Kaufnebenkosten ${formatMoney(fin.cash - fin.down, next)}.${moveIn ? tr` Du ziehst ein.` : tr` Du suchst Mieter.`}`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Zustand beim Kauf: gebraucht, zwischen 55 und 85. */
function rngCondition(state: GameState): number {
  return 55 + ((state.rngState >>> 5) % 31);
}

export function pct(rate: number): string {
  return `${(Math.round(rate * 1000) / 10).toLocaleString(numberLocale())} %`;
}

// ---------------------------------------------------------------------------
// Verwalten: vermieten, versichern, tilgen, verkaufen

export function setLetting(state: GameState, uid: string, level: TenantLevel | null) {
  const next = clone(state);
  const hd = housing(next);
  const h = homesOf(next).find((x) => x.uid === uid);
  if (!h) throw new Error('Diese Immobilie hast du nicht.');
  if (hd.homeUid === uid) return { state, success: false, text: tr`Du wohnst selbst darin. Zieh erst aus.` };
  h.letting = level;
  if (!level) {
    h.tenant = null;
    h.rentIncome = 0;
  } else if (h.tenant) h.rentIncome = Math.round(marketRent(next, h) * tenantLevel(level).factor);
  if (level) setFlag(next, 'vermieter', true);
  const text = level ? tr`${tenantLevel(level).emoji} ${h.name}: ${tenantLevel(level).name} (${formatMoney(Math.round(marketRent(next, h) * tenantLevel(level).factor), next)} im Jahr).` : tr`${h.name} wird nicht mehr vermietet.`;
  return { state: next, success: true, text };
}

export function tenantLevel(id: string): (typeof HOUSING.tenantLevels)[number] {
  return HOUSING.tenantLevels.find((t) => t.id === id) ?? HOUSING.tenantLevels[1];
}

export function setInsured(state: GameState, uid: string, insured: boolean) {
  const next = clone(state);
  housing(next);
  const h = homesOf(next).find((x) => x.uid === uid);
  if (!h) throw new Error('Diese Immobilie hast du nicht.');
  h.insured = insured;
  const text = insured ? tr`🛡️ ${h.name} ist jetzt versichert (${formatMoney(insuranceCost(h), next)} im Jahr).` : tr`${h.name} ist nicht mehr versichert.`;
  return { state: next, success: true, text };
}

/** Sondertilgung: Kredit schneller abbezahlen. Die Rate bleibt, die Laufzeit wird kürzer. */
export function repayMortgage(state: GameState, uid: string, amount: number) {
  const next = clone(state);
  housing(next);
  const h = homesOf(next).find((x) => x.uid === uid);
  if (!h) throw new Error('Diese Immobilie hast du nicht.');
  const pay = Math.min(Math.round(amount), h.debt, Math.max(0, next.character.money));
  if (pay <= 0) return { state, success: false, text: h.debt > 0 ? tr`Dafür reicht dein Geld nicht.` : tr`Schon abbezahlt.` };
  next.character.money -= pay;
  h.debt -= pay;
  if (h.debt === 0) h.payment = 0;
  else h.payment = Math.min(h.payment, annuity(h.debt, h.rate ?? 0.037, Math.max(1, (h.termEnd ?? next.character.age + 10) - next.character.age)));
  const text = h.debt === 0 ? tr`🎉 ${h.name} ist abbezahlt!` : tr`💶 Sondertilgung ${formatMoney(pay, next)}. Restschuld ${formatMoney(h.debt, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export interface SaleQuoteHome {
  value: number;
  fees: number;
  tax: number;
  debt: number;
  payout: number;
}

export function homeSaleQuote(state: GameState, h: OwnedHome, priceFactor = 1, feeShare = HOUSING.saleCosts): SaleQuoteHome {
  const value = Math.round(h.value * priceFactor);
  const fees = Math.round(value * feeShare);
  const held = state.character.age - h.boughtAge;
  const gain = value - fees - (h.price ?? h.value);
  const tax = !h.selfUsed && held < HOUSING.speculationYears && gain > 0 ? Math.round(gain * HOUSING.speculationTax) : 0;
  return { value, fees, tax, debt: h.debt, payout: value - fees - tax - h.debt };
}

/** Verkaufen. Wer darin wohnt, zieht in eine Mietwohnung (gleiche Größe, so gut es geht). */
export function sellProperty(state: GameState, uid: string) {
  const next = clone(state);
  const hd = housing(next);
  const a = life(next).assets!;
  const h = a.homes.find((x) => x.uid === uid);
  if (!h) throw new Error('Diese Immobilie hast du nicht.');
  const q = homeSaleQuote(next, h);
  a.homes = a.homes.filter((x) => x !== h);
  next.character.money += q.payout;
  let extra = '';
  if (hd.homeUid === uid) {
    hd.homeUid = null;
    hd.rental = rentalFor(h.space ?? 3);
    hd.sinceAge = next.character.age;
    extra = tr` Du ziehst in eine ${rentalDef(hd.rental).name}.`;
  }
  const text = tr`🤝 ${h.name} verkauft für ${formatMoney(q.value, next)}. Makler und Notar ${formatMoney(q.fees, next)}${q.tax ? tr`, Steuer ${formatMoney(q.tax, next)}` : ''}${q.debt ? tr`, Kredit abgelöst ${formatMoney(q.debt, next)}` : ''}. Dir bleiben ${formatMoney(q.payout, next)}.${extra}`;
  log(next, text);
  return { state: next, success: true, text };
}

function rentalFor(space: number): string {
  return space >= 5 ? 'familie' : space >= 3 ? 'mittel' : 'klein';
}

/** Hält housing.homeUid gültig, falls eine Immobilie anderswo verkauft wurde (z. B. Kaufangebot, Erbe). */
export function syncHomeUid(state: GameState) {
  const hd = peekHousing(state);
  if (hd?.homeUid && !homesOf(state).some((h) => h.uid === hd.homeUid)) {
    hd.homeUid = null;
    hd.rental = 'klein';
  }
}

// ---------------------------------------------------------------------------
// Renovieren

export interface RenovationQuote {
  def: RenovationDef;
  contractor: ContractorDef;
  /** Kosten laut Angebot. */
  cost: number;
  /** Schlimmster Fall mit Nachträgen. */
  maxCost: number;
  /** Chance auf saubere Arbeit (Prozent). */
  success: number;
  /** Chance auf die Baugenehmigung (Prozent), falls nötig. */
  permit?: number;
  valueGain: number;
  conditionGain: number;
  /** Ersparnis bei den Nebenkosten pro Jahr (negativ: Mehrkosten). */
  upkeepSaving: number;
  /** Mehr Miete pro Jahr bei Vermietung. */
  rentGain: number;
  eligible: boolean;
  reason?: string;
}

function renovationBaseCost(state: GameState, h: OwnedHome, def: RenovationDef): number {
  const raw = def.fixed ?? (def.perSqm ?? 0) * (h.sqm ?? 90);
  return Math.round(raw * placeFactor(state, h.cityId, 'goods') * (1 - (def.subsidy ?? 0)));
}

function selfFail(state: GameState): number {
  const { smarts, fitness } = state.character.stats;
  return clamp(0.62 - smarts * 0.004 - fitness * 0.002, 0.12, 0.6);
}

export function renovationQuote(state: GameState, uid: string, renoId: string, contractorId: string): RenovationQuote {
  const h = homesOf(state).find((x) => x.uid === uid);
  const def = RENOVATIONS.find((r) => r.id === renoId);
  const contractor = HOUSING.contractors.find((c) => c.id === contractorId);
  if (!h || !def || !contractor) throw new Error('Unbekannte Renovierung.');
  const base = renovationBaseCost(state, h, def);
  // Heimwerken als Hobby (hobbies.ts) spart Arbeitslohn: costFactor < 1.
  const cost = Math.round(base * contractor.cost * costFactor(state, 'renovierung'));
  const fail = contractor.id === 'selbst' ? selfFail(state) : contractor.fail;
  const condGain = def.condition >= 100 ? 100 - (h.condition ?? 70) : Math.min(def.condition, 100 - (h.condition ?? 70));
  const valueGain = Math.round(base * def.value * (1 + contractor.valueBonus) + h.value * 0.002 * condGain);
  const isHouse = HOUSING.houses.includes(h.id);
  const last = h.renovations?.[def.id];
  let reason: string | undefined;
  if (state.character.age < 18) reason = tr`Ab 18.`;
  else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
  else if (def.houseOnly && !isHouse) reason = tr`Nur bei Häusern.`;
  else if (contractor.id === 'selbst' && !def.self) reason = tr`Das darf nur ein Fachbetrieb.`;
  else if (last !== undefined && state.character.age - last < 10) reason = tr`Erst vor ${state.character.age - last} Jahren gemacht.`;
  else if (def.id === 'ausbau' && (h.renovations?.ausbau ?? -1) >= 0) reason = tr`Schon ausgebaut.`;
  else if (state.character.money < cost) reason = tr`Dafür reicht dein Geld nicht.`;
  const upkeepSaving = Math.round(-(h.upkeep * (def.upkeep ?? 0)) - (def.upkeepAdd ? world.localPrice(state, def.upkeepAdd) : 0));
  const rentGain = Math.round(h.rentSaved * Math.min(def.rent ?? 0, Math.max(0, 0.4 - (h.rentBonus ?? 0))));
  return {
    def, contractor, cost, maxCost: Math.round(cost * (1 + contractor.overrun)),
    success: Math.round((1 - fail) * 100), permit: def.permit ? Math.round(def.permit * 100) : undefined,
    valueGain, conditionGain: Math.max(0, condGain), upkeepSaving, rentGain, eligible: !reason, reason,
  };
}

export function renovate(state: GameState, uid: string, renoId: string, contractorId: string) {
  const q = renovationQuote(state, uid, renoId, contractorId);
  if (!q.eligible) return { state, success: false, text: q.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const hd = housing(next);
  const h = homesOf(next).find((x) => x.uid === uid)!;
  const def = q.def;
  const age = next.character.age;
  let text = '';
  const ok = withRng(next, (rng) => {
    if (q.permit !== undefined && !rng.chance(q.permit / 100)) {
      const fee = world.localPrice(next, 500);
      next.character.money -= fee;
      text = tr`🏛️ Das Bauamt lehnt den ${def.name} ab. Die Planung hat ${formatMoney(fee, next)} gekostet.`;
      return false;
    }
    const cost = Math.round(q.cost * (1 + rng.next() * q.contractor.overrun));
    const good = rng.chance(q.success / 100);
    next.character.money -= cost;
    h.price = (h.price ?? h.value) + cost;
    h.renovations ??= {};
    h.renovations[def.id] = age;
    const f = good ? 1 : 0.35;
    h.condition = clamp(Math.round((h.condition ?? 70) + q.conditionGain * (good ? 1 : 0.4)), 0, 100);
    h.value += Math.round(q.valueGain * f);
    h.upkeep = Math.max(0, Math.round(h.upkeep * (1 + (def.upkeep ?? 0) * f) + (def.upkeepAdd ? world.localPrice(next, def.upkeepAdd) : 0)));
    h.rentBonus = Math.min(0.4, (h.rentBonus ?? 0) + (def.rent ?? 0) * f);
    if (def.space) h.space = (h.space ?? 3) + def.space;
    if (def.sqm) h.sqm = Math.round((h.sqm ?? 90) * (1 + def.sqm));
    if (hd.homeUid === uid) addStat(next, 'happiness', good ? def.happiness : Math.round(def.happiness / 2) - 2);
    const over = cost > q.cost ? tr` Nachträge: ${formatMoney(cost - q.cost, next)}.` : '';
    if (good) {
      text = tr`${def.emoji} ${def.name} fertig (${q.contractor.name}): ${formatMoney(cost, next)}.${over} Wert +${formatMoney(Math.round(q.valueGain), next)}.`;
    } else {
      if (rng.chance(0.6)) hd.pending.push({ atAge: age + rng.int(1, 4), uid });
      text = tr`🪛 ${def.name} ist Pfusch geworden (${q.contractor.name}): ${formatMoney(cost, next)}.${over} Der Wert steigt nur um ${formatMoney(Math.round(q.valueGain * f), next)}.`;
    }
    if (contractorId === 'selbst') {
      if (rng.chance(0.06)) {
        addStat(next, 'health', -rng.int(5, 12));
        text += tr` Dabei hast du dich verletzt. 🤕`;
      } else addStat(next, 'happiness', good ? 2 : -1);
      if (good) addStat(next, 'fitness', 1);
    }
    return good;
  });
  log(next, text);
  return { state: next, success: ok, text };
}


// ---------------------------------------------------------------------------
// Jahreslauf

/** Preisindex aller Länder mit Besitz oder Wohnsitz fortschreiben. Verändert state direkt. */
function yearIndex(state: GameState, rng: Rng) {
  const hd = housing(state);
  if (hd.indexAge === state.character.age) return;
  hd.indexAge = state.character.age;
  const countries = new Set([countryOf(state), ...homesOf(state).map((h) => h.countryId ?? countryOf(state))]);
  const r = peekMarket(state)?.lastMarket ?? MARKET_MEAN;
  const common = 0.008 + 0.25 * (r - MARKET_MEAN);
  for (const c of countries) {
    const ret = common + 0.03 * gauss(rng);
    hd.lastReturn[c] = Math.round(ret * 1000) / 1000;
    hd.index[c] = Math.round((hd.index[c] ?? 100) * (1 + ret) * 10) / 10;
  }
}

/**
 * Immobilien im Jahreslauf (aus yearAssets, vor der Jahresbilanz): Wert, Zustand, Zins und Rate, Mieter.
 * Verändert state direkt.
 */
export function yearHomes(state: GameState, content: LifeContent, rng: Rng) {
  const homes = homesOf(state);
  housing(state);
  yearIndex(state, rng);
  const hd = housing(state);
  const ch = state.character;
  const age = ch.age;
  for (const h of homes) {
    const lage = locationDef(h.lage);
    const ret = (hd.lastReturn[h.countryId ?? countryOf(state)] ?? 0.008) + lage.growth + 0.015 * gauss(rng);
    const decay = rng.int(0, 2);
    h.condition = clamp((h.condition ?? 70) - decay, 0, 100);
    h.value = Math.max(0, Math.round(h.value * (1 + ret) * (1 - 0.002 * decay)));
    if (h.debt > 0) {
      // Zinsbindung endet: neuer Zins zum Marktpreis von heute.
      if (h.fixedUntil !== undefined && age >= h.fixedUntil) {
        const ltv = h.debt / Math.max(1, h.value);
        const spread = ltv > 0.8 ? 0.007 : ltv < 0.6 ? -0.003 : 0;
        const old = h.rate ?? content.assets.mortgage.rate;
        h.rate = baseRate(state, content, h.countryId) + spread;
        h.fixedUntil = age + HOUSING.fixedYears;
        h.payment = annuity(h.debt, h.rate, Math.max(5, (h.termEnd ?? age + 15) - age));
        if (Math.abs(h.rate - old) >= 0.001) log(state, tr`🏦 Zinsbindung für ${h.name} ausgelaufen: neuer Zins ${pct(h.rate)} (vorher ${pct(old)}). Rate jetzt ${formatMoney(h.payment, state)} im Jahr.`);
      }
      const interest = Math.round(h.debt * (h.rate ?? content.assets.mortgage.rate));
      const pay = Math.min(h.payment, h.debt + interest);
      ch.money -= pay;
      book(state, 'kredit', -pay);
      h.debt = Math.max(0, h.debt + interest - pay);
      if (h.debt === 0) {
        h.payment = 0;
        log(state, tr`🎉 ${h.name} ist abbezahlt!`);
      }
    }
    if (hd.homeUid === h.uid && age >= 18) h.savedRent = (h.savedRent ?? 0) + baselineRent(state);
    yearTenant(state, h, rng, content);
  }
}

function yearTenant(state: GameState, h: OwnedHome, rng: Rng, content: LifeContent) {
  const hd = housing(state);
  if (hd.homeUid === h.uid || !h.letting) {
    h.rentIncome = 0;
    h.tenant = null;
    return;
  }
  const level = tenantLevel(h.letting);
  const holiday = h.letting === 'ferien';
  let full = Math.round(marketRent(state, h) * level.factor * (1 + (h.tenant?.bump ?? 0)));
  let income = 0;
  if (!h.tenant) {
    const find = level.find * (0.6 + 0.4 * ((h.condition ?? 70) / 100));
    if (rng.chance(find)) {
      const p = rollTenant(rng, level.quality);
      h.tenant = { quality: p.quality, sinceAge: state.character.age, ...(holiday ? {} : { name: p.name, trait: p.trait }) };
      full = Math.round(marketRent(state, h) * level.factor);
      income = Math.round(full * (0.3 + 0.5 * rng.next()));
      if (!holiday) log(state, tr`🔑 ${p.name} zieht in dein ${h.name} ein (${tenantTrait(p.trait)?.emoji ?? ''} ${tenantTrait(p.trait)?.name ?? ''}).`);
    } else log(state, tr`🏚️ Dein ${h.name} steht leer. Niemand will ${formatMoney(full, state)} im Jahr zahlen.`);
  } else if (holiday) {
    // Ferienvermietung: Auslastung schwankt, Gäste nutzen ab, Reinigung kostet.
    income = Math.round(full * (0.55 + 0.45 * rng.next()));
    const cleaning = Math.round(income * 0.15);
    state.character.money -= cleaning;
    book(state, 'reparaturen', -cleaning);
    h.condition = clamp((h.condition ?? 70) - 1, 0, 100);
  } else {
    const trait = tenantTrait(h.tenant.trait);
    income = full;
    if (trait && trait.late > 0 && rng.chance(trait.late)) income = Math.round(full * (0.6 + 0.3 * rng.next()));
    if (trait?.care) h.condition = clamp((h.condition ?? 70) + trait.care, 0, 100);
    const q = h.tenant.quality;
    if (rng.chance(((100 - q) / 100) * 0.07 * (trait?.damage ?? 1))) {
      const damage = Math.round(h.value * 0.02);
      state.character.money -= damage;
      book(state, 'reparaturen', -damage);
      h.condition = clamp((h.condition ?? 70) - 10, 0, 100);
      income = Math.round(full * 0.3);
      h.tenant = null;
      log(state, tr`😤 Mietnomaden in deinem ${h.name}: Miete weg, Wohnung verwüstet. Schaden ${formatMoney(damage, state)}.`);
    } else if (rng.chance((0.08 + (h.letting === 'hoch' ? 0.1 : 0) + (h.tenant.bump ?? 0) * 1.5) * (trait?.leave ?? 1))) {
      if (h.tenant.name) log(state, tr`📦 ${h.tenant.name} zieht aus deinem ${h.name} aus.`);
      income = Math.round(full * (0.5 + 0.4 * rng.next()));
      h.tenant = null;
    }
  }
  h.rentIncome = h.tenant ? full : 0;
  if (income > 0) {
    const interest = Math.round(h.debt * (h.rate ?? content.assets.mortgage.rate));
    const tax = Math.round(Math.max(0, income - h.upkeep - interest) * HOUSING.rentalTax);
    state.character.money += income - tax;
    book(state, 'mieteinnahmen', income);
    h.earnedRent = (h.earnedRent ?? 0) + income - tax;
    book(state, 'steuer', -tax);
  }
}

function pickDamage(h: OwnedHome, rng: Rng) {
  const isHouse = HOUSING.houses.includes(h.id);
  const list = HOUSING.damages.filter((d) => d.id !== 'pfusch' && (!d.houseOnly || isHouse));
  const weights = list.map((d) => (d.rare ? 0.08 : 1));
  return list[rng.weightedIndex(weights)];
}

function applyDamage(state: GameState, h: OwnedHome, d: (typeof HOUSING.damages)[number]) {
  const cost = Math.round(h.value * d.cost);
  const covered = d.insured && h.insured !== false;
  const pay = covered ? Math.min(cost, world.localPrice(state, HOUSING.deductible)) : cost;
  state.character.money -= pay;
  book(state, 'reparaturen', -pay);
  h.condition = clamp((h.condition ?? 70) + d.condition, 0, 100);
  if (covered) h.condition = clamp(h.condition - d.condition / 2, 0, 100);
  if (peekHousing(state)?.homeUid === h.uid) addStat(state, 'happiness', -3);
  log(state, tr`${d.emoji} ${d.name} im ${h.name}: ${d.text} ${covered ? tr`Die Versicherung zahlt, du trägst ${formatMoney(pay, state)}.` : tr`Kosten ${formatMoney(pay, state)}${d.insured ? tr` (nicht versichert)` : ''}.`}`);
}

/**
 * Wohnen im Jahreslauf (nach der Jahresbilanz): Schäden, Pfusch, Zahlungsrückstand und Zwangsversteigerung,
 * Enge in der Wohnung, Eltern-WG. Sprache und Heimweh liegen in relocation.ts. Verändert state direkt.
 */
export function yearHousing(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  if (!state.character.alive) return;
  const hd = housing(state);
  if (age >= 18) yearIndex(state, rng);
  syncHomeUid(state);
  const homes = homesOf(state);
  if (age >= 18 && hasWorld(state)) {
    hd.indexHistory.push([age, Math.round(hd.index[countryOf(state)] ?? 100)]);
    if (hd.indexHistory.length > 100) hd.indexHistory.shift();
  }
  // Schäden: wahrscheinlicher bei schlechtem Zustand.
  for (const h of homes) {
    const chance = 0.04 + ((100 - (h.condition ?? 70)) / 100) * 0.12;
    if (rng.chance(chance)) applyDamage(state, h, pickDamage(h, rng));
  }
  // Pfusch von früher.
  const due = hd.pending.filter((p) => p.atAge <= age);
  hd.pending = hd.pending.filter((p) => p.atAge > age);
  for (const p of due) {
    const h = homes.find((x) => x.uid === p.uid);
    if (h) applyDamage(state, h, HOUSING.damages.find((d) => d.id === 'pfusch')!);
  }
  // Mit 18: Auszug in die erste eigene Wohnung (bleibt die Standardmiete wie bisher).
  if (age === 18) log(state, tr`🏠 Du bist 18. Unter „Zuhause“ kannst du eine Wohnung wählen, bei den Eltern bleiben oder umziehen.`, age);
  if (age >= 18 && !hasFlag(state, 'inHaft') && !hd.homeUid && hd.auto !== false && hd.rental !== 'eltern') {
    const fit = fittingRental(state);
    if (fit !== hd.rental) {
      const bigger = rentalDef(fit).space > rentalDef(hd.rental).space;
      hd.rental = fit;
      hd.sinceAge = age;
      state.character.money -= sameCityMoveCost(state);
      book(state, 'umzug', -sameCityMoveCost(state));
      log(state, bigger ? tr`📦 Ihr braucht mehr Platz und zieht in eine ${rentalDef(fit).name}.` : tr`📦 Die Wohnung ist zu groß geworden. Du ziehst in eine ${rentalDef(fit).name}.`, age);
    }
  }
  if (age >= 18 && !hasFlag(state, 'inHaft')) {
    const space = currentHome(state)?.space ?? rentalDef(hd.rental).space;
    const crowd = householdSize(state) - space;
    if (crowd > 0) {
      addStat(state, 'happiness', -Math.min(6, 2 * crowd));
      if (rng.chance(0.3)) log(state, tr`😣 Es ist eng: ${householdSize(state)} Personen auf ${space === 1 ? tr`einem Platz` : tr`${space} Plätzen`}. Eine größere Wohnung würde helfen.`, age);
    }
    if (!hd.homeUid && hd.rental === 'eltern') {
      if (!parentsNearby(state)) {
        hd.rental = 'klein';
        log(state, tr`🚪 Bei den Eltern geht es nicht mehr. Du ziehst in eine kleine Wohnung.`, age);
      } else if (age >= 23) addStat(state, 'happiness', age >= 27 ? -3 : -2);
    }
    if (!hd.homeUid) addStat(state, 'happiness', Math.sign(rentalDef(hd.rental).happiness) * (rng.chance(0.5) ? 1 : 0));
    else addStat(state, 'happiness', rng.chance(0.5) ? 1 : 0);
  }
  yearArrears(state, rng, age);
}

function yearArrears(state: GameState, rng: Rng, age: number) {
  const hd = housing(state);
  const indebted = homesOf(state).filter((h) => h.debt > 0);
  const payments = indebted.reduce((s, h) => s + h.payment, 0);
  // Rückstand erst, wenn mindestens eine halbe Jahresrate fehlt. Die Bank mahnt zweimal, im dritten Jahr wird versteigert.
  if (indebted.length === 0 || state.character.money >= -0.5 * payments) {
    hd.arrears = 0;
    return;
  }
  hd.arrears++;
  if (hd.arrears === 1) {
    log(state, tr`📨 Die Bank mahnt: Du kommst mit der Rate nicht hinterher. Bleibt das Konto im Minus, droht die Zwangsversteigerung.`, age);
    return;
  }
  if (hd.arrears === 2) {
    log(state, tr`📨 Letzte Mahnung der Bank. Verkaufe selbst oder gleiche das Konto aus, sonst wird im nächsten Jahr versteigert.`, age);
    return;
  }
  const h = indebted.sort((x, y) => y.debt - x.debt)[0];
  foreclose(state, h, rng, age);
  hd.arrears = 0;
}

/** Zwangsversteigerung. Verändert state direkt. */
export function foreclose(state: GameState, h: OwnedHome, rng: Rng, age = state.character.age) {
  const hd = housing(state);
  const a = life(state).assets!;
  const q = homeSaleQuote(state, h, 0.68 + 0.08 * rng.next(), 0.04);
  a.homes = a.homes.filter((x) => x !== h);
  state.character.money += q.value - q.fees - q.debt;
  hd.foreclosures++;
  if (hd.homeUid === h.uid) {
    hd.homeUid = null;
    hd.rental = 'klein';
    hd.sinceAge = age;
  }
  setFlag(state, 'zwangsversteigert', true);
  addStat(state, 'happiness', -15);
  log(state, tr`⚖️ Zwangsversteigerung: Dein ${h.name} geht für ${formatMoney(q.value, state)} weg, nach Abzug des Kredits ${q.value - q.fees - q.debt >= 0 ? tr`bleiben dir ${formatMoney(q.value - q.fees - q.debt, state)}` : tr`bleiben ${formatMoney(q.debt + q.fees - q.value, state)} Schulden`}.`, age);
}

// ---------------------------------------------------------------------------
// Kosten im Haushalt (Jahresbilanz)

/** Wohnkosten über dem Grundbedarf: Mietdifferenz zur passenden Wohnung, Unterhalt, Grundsteuer, Versicherung. */
export function housingCosts(state: GameState, age: number): number {
  const l = lifeOf(state);
  if (!l) return 0;
  const homes = l.assets?.homes ?? [];
  let sum = 0;
  for (const h of homes) {
    sum += h.upkeep + propertyTax(state, h) + (h.condition === undefined ? 0 : insuranceCost(h));
  }
  if (age < 18 || hasFlag(state, 'inHaft')) return sum;
  const hd = l.housing;
  if (!hd) {
    // Alter Stand ohne Wohnzustand: wie bisher (eingesparte Miete der selbst bewohnten Immobilie).
    return sum - homes.reduce((s, h) => s + h.rentSaved, 0);
  }
  const own = hd.homeUid && homes.some((h) => h.uid === hd.homeUid);
  return sum + (own ? 0 : payableRent(state, hd.rental)) - baselineRent(state);
}
registerHouseholdCost(housingCosts, 'wohnen');
registerCommitment((state) => (state.character.age >= 18 ? mortgagePayments(state) : 0));

/** Aufschlüsselung der Wohnkosten für die Anzeige. */
export function housingBreakdown(state: GameState) {
  const hd = housing(state);
  const homes = homesOf(state);
  const own = currentHome(state);
  const rent = own ? 0 : payableRent(state, hd.rental);
  const running = homes.reduce((s, h) => s + runningCosts(state, h).total, 0);
  const payments = mortgagePayments(state);
  const income = homes.reduce((s, h) => s + h.rentIncome, 0);
  return { rent, running, payments, income, baseline: baselineRent(state), shared: hasPartner(state) };
}

/** Gebiet für die Anzeige (z. B. "Berlin 🇩🇪"). */
export function placeLabel(cityId: string | undefined): string {
  if (!cityId) return '';
  try {
    const c = getCity(cityId);
    return `${c.name} ${getCountry(c.country).emoji}`;
  } catch {
    return cityId;
  }
}

