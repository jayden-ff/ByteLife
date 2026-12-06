import { numberLocale } from '../i18n';
import type { GameState } from '../core';
import { WORLD } from './data';
import { place, world } from './world';
import type { CarModelDef, TaxCurve, WorldData } from './types';

/*
 * Wirtschaft: Löhne, Preise, Steuern und Lebenshaltung je Land und Stadt.
 *
 * Annahmen (gerundet, bitte prüfen):
 * - Basiswerte in den Inhaltsdaten sind Euro in einer durchschnittlichen deutschen Stadt.
 * - Lohn vor Ort = Basis × wageIndex (Land) × wage (Stadt) × Wechselkurs.
 * - Miete schwankt zwischen Städten voll mit dem Kostenfaktor, sonstige Preise nur zu 40 %.
 * - Grundbedarf einer Einzelperson in Deutschland: 15.000 € im Jahr (Miete etwa 40 %).
 * - Wer mehr verdient, gibt mehr aus: 35 % des Nettos über dem Grundbedarf fließen in den Lebensstil.
 * - Wer unter dem Grundbedarf liegt, trägt nur die Hälfte der Lücke (WG, Wohngeld, Verzicht).
 * - Kinder unter 18 kosten nichts (die Eltern zahlen).
 */

/** Medianlohn Vollzeit in Deutschland, Euro brutto pro Jahr. */
export const MEDIAN_WAGE_DE = 50_000;
/** Grundbedarf einer Einzelperson in Deutschland, Euro pro Jahr. */
export const BASIC_LIVING_DE = 15_000;
/** Anteil des Nettos über dem Grundbedarf, der zusätzlich ausgegeben wird. */
export const LIFESTYLE_SHARE = 0.35;
/** Anteil der Lücke zum Grundbedarf, der bei kleinem Einkommen trotzdem anfällt (Rest: WG, Wohngeld, Verzicht). */
export const LOW_INCOME_GAP_SHARE = 0.5;
const RENT_SHARE = 0.4;
/** Arbeitsstunden einer Vollzeitstelle pro Jahr. */
export const HOURS_PER_YEAR = 1700;
const GOODS_CITY_SENSITIVITY = 0.4;

export type PriceKind = 'goods' | 'rent' | 'living' | 'car';

/** Lohn vor Ort in Landeswährung aus einem deutschen Euro-Basiswert. */
export function localWage(state: GameState, baseEur: number, data: WorldData = WORLD): number {
  const { country, city } = place(state, data);
  return Math.round(baseEur * country.wageIndex * city.wage * country.eurRate);
}

/** Gehalt einer Vollzeitstelle vor Ort: wie localWage, aber nie unter dem gesetzlichen Mindestlohn. */
export function localSalary(state: GameState, baseEur: number, data: WorldData = WORLD): number {
  const { country } = place(state, data);
  const floor = minimumWageYearly(state, data) ?? (country.wageFloorHourly ? Math.round(country.wageFloorHourly * HOURS_PER_YEAR) : 0);
  return Math.max(localWage(state, baseEur, data), floor);
}

/** Preis vor Ort in Landeswährung aus einem deutschen Euro-Basiswert. */
export function localPrice(state: GameState, baseEur: number, kind: PriceKind = 'goods', data: WorldData = WORLD): number {
  const { country, city } = place(state, data);
  const goods = country.priceIndex * (1 + (city.cost - 1) * GOODS_CITY_SENSITIVITY);
  const rent = country.rentIndex * city.cost;
  const factor =
    kind === 'goods' ? goods : kind === 'rent' ? rent : kind === 'car' ? country.carIndex : RENT_SHARE * rent + (1 - RENT_SHARE) * goods;
  return Math.round(baseEur * factor * country.eurRate);
}

/** Medianlohn des Landes in Landeswährung (ohne Stadtfaktor). */
export function medianWage(state: GameState, data: WorldData = WORLD): number {
  const { country } = place(state, data);
  return MEDIAN_WAGE_DE * country.wageIndex * country.eurRate;
}

/** Abgabenquote aus der Kurve, linear zwischen den Stützstellen. */
export function taxRate(curve: TaxCurve, multipleOfMedian: number): number {
  if (multipleOfMedian <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (multipleOfMedian <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((y1 - y0) * (multipleOfMedian - x0)) / (x1 - x0);
    }
  }
  return curve[curve.length - 1][1];
}

/** Netto pro Jahr nach Steuern und Sozialabgaben, in Landeswährung. */
export function netIncome(state: GameState, gross: number, data: WorldData = WORLD): number {
  if (gross <= 0) return gross;
  const { country, region } = place(state, data);
  const rate = taxRate(country.tax, gross / medianWage(state, data)) + (region.taxAdjust ?? 0);
  return Math.round(gross * (1 - Math.max(0, rate)));
}

/** Lebenshaltung pro Jahr. Mit netto wird der Lebensstil ans Einkommen angepasst. Unter 18 zahlen die Eltern. */
export function livingCost(state: GameState, net?: number, data: WorldData = WORLD): number {
  if (state.character.age < 18) return 0;
  const basic = localPrice(state, BASIC_LIVING_DE, 'living', data);
  if (net === undefined) return basic;
  // Wer weniger hat als den Grundbedarf, spart sich die Hälfte der Lücke ab (WG, Wohngeld, Verzicht).
  if (net < basic) return Math.round(net + LOW_INCOME_GAP_SHARE * (basic - net));
  return Math.round(basic + LIFESTYLE_SHARE * (net - basic));
}

/** Was von einem Bruttojahresgehalt nach Abgaben und Lebenshaltung übrig bleibt (kann negativ sein). */
export function yearlySavings(state: GameState, gross: number, data: WorldData = WORLD): number {
  const net = netIncome(state, gross, data);
  return net - livingCost(state, net, data);
}

/** Gesetzlicher Mindestlohn pro Jahr (Vollzeit, 1.700 Stunden) oder null, wenn es keinen gibt. */
export function minimumWageYearly(state: GameState, data: WorldData = WORLD): number | null {
  const { country, region } = place(state, data);
  const hourly = region.minWageHourly ?? country.minWageHourly;
  return hourly === null || hourly === undefined ? null : Math.round(hourly * HOURS_PER_YEAR);
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Betrag in der Währung der Figur, deutsch formatiert (z. B. "12.500 $"). */
export function formatLocalMoney(state: GameState, value: number, data: WorldData = WORLD): string {
  const currency = place(state, data).country.currency;
  let f = formatters.get(currency);
  if (!f) {
    f = new Intl.NumberFormat(numberLocale(), { style: 'currency', currency, maximumFractionDigits: 0 });
    formatters.set(currency, f);
  }
  return f.format(value);
}

// ---------------------------------------------------------------------------
// Autos

export function findCarModel(modelId: string, data: WorldData = WORLD) {
  for (const brand of data.cars.brands) {
    const model = brand.models.find((m) => m.id === modelId);
    if (model) return { brand, model };
  }
  throw new Error(`Unbekanntes Automodell "${modelId}".`);
}

/** Modelle, die im Land der Figur verkauft werden. */
export function availableCars(state: GameState, data: WorldData = WORLD): { brand: string; model: CarModelDef; price: number }[] {
  const countryId = world(state).countryId;
  return data.cars.brands.flatMap((b) =>
    b.models
      .filter((m) => !m.markets || m.markets.includes(countryId))
      .map((m) => ({ brand: b.name, model: m, price: carPrice(state, m.id, 0, data) })),
  );
}

/** Kaufpreis in Landeswährung; mit ageYears als Gebrauchtwagen (Wertverlust pro Jahr aus cars.json). */
export function carPrice(state: GameState, modelId: string, ageYears = 0, data: WorldData = WORLD): number {
  const { model } = findCarModel(modelId, data);
  const value = model.price * (1 - data.cars.depreciation) ** Math.max(0, ageYears);
  return Math.round(localPrice(state, value, 'car', data) / 100) * 100;
}

/** Unterhalt pro Jahr (Versicherung, Steuer, Sprit, Wartung) in Landeswährung. */
export function carRunningCost(state: GameState, modelId: string, data: WorldData = WORLD): number {
  const { model } = findCarModel(modelId, data);
  return localPrice(state, data.cars.classes[model.class]?.running ?? 3000, 'goods', data);
}
