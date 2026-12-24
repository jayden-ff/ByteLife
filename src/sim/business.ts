import { Rng, type GameState } from '../core';
import {
  applyRound,
  businessDef,
  capitalNeed,
  coverCash,
  localFactors,
  MARKET_MEAN,
  MARKET_SD,
  newBusiness,
  pitchChance,
  rounds,
  rollFit,
  simulateYear,
  startLife,
  valuationOf,
  GAIN_TAX,
  type Business,
  type LifeContent,
} from '../life';
import { gauss } from '../life/random';
import { quantile } from './simulate';

/*
 * Gründer-Simulation: spielt eine Firmenart viele Male mit genau dem Modell aus business.ts (simulateYear).
 * Die Gründerin arbeitet Vollzeit, Standardplan, Personal automatisch, startet mit "solidem" Kapital (1,6 × Startkosten).
 * Mit vc = true pitcht sie jedes Jahr die nächste mögliche Runde (mittelmäßiger Pitch) und geht an die Börse, sobald es geht.
 * Läuft als Test (src/sim/business.test.ts) und als Bericht.
 */

export interface FounderStats {
  type: string;
  runs: number;
  survive5: number;
  survive10: number;
  /** Mittleres Jahreseinkommen der Gründerin (Gehalt + Ausschüttung nach Steuer), über die gelebten Jahre. */
  incomeP50: number;
  /** Wert des eigenen Anteils nach 10 Jahren (0 bei Pleite). */
  stakeP50: number;
  stakeP90: number;
  stakeP99: number;
  /** Anteil der Läufe mit Investoren, Börsengang, Anteil über 1 Mio. */
  funded: number;
  ipo: number;
  millionStake: number;
  /** Mittlerer eigener Anteil (Ownership) nach 10 Jahren bei überlebenden Firmen. */
  ownershipP50: number;
  /** Bauphase: wie viele eröffnen (Prozent), in welchem Jahr, und Jahresgewinn später in Prozent des Startgelds. */
  opened: number;
  openYearP50: number;
  returnP50: number;
}

function adult(content: LifeContent, seed: number): GameState {
  const s = startLife(content, { seed, countryId: 'DE' });
  s.character.age = 30;
  s.character.money = 1_000_000;
  s.character.stats.smarts = 60;
  s.character.stats.happiness = 60;
  return s;
}

export function simulateFounder(content: LifeContent, typeId: string, runs = 300, years = 10, vc = false, seed = 7): FounderStats {
  const def = businessDef(content, typeId)!;
  const base = adult(content, seed);
  const { k, kw } = localFactors(base);
  const rng = new Rng(seed * 7919 + typeId.length);
  const allRounds = rounds(content);
  let s5 = 0;
  let s10 = 0;
  let funded = 0;
  let ipo = 0;
  const incomes: number[] = [];
  const stakes: number[] = [];
  const owns: number[] = [];
  const opened: number[] = [];
  const returns: number[] = [];
  for (let r = 0; r < runs; r++) {
    // Große Firmen starten mit dem ganzen Baugeld, Startups mit Bauphase mit Geld bis zur ersten Etappe.
    const own = Math.round(k * (def.heavy ? capitalNeed(def) * 1.25 : def.build ? def.startCost + def.build[0].cost * 1.35 : def.startCost * 1.6));
    const b: Business = newBusiness(base, def, own - def.startCost * k, 0, undefined, content, rollFit(def, rng));
    b.invested = own;
    let money = 60_000 * k;
    let openYear = 0;
    const late: number[] = [];
    let income = 0;
    let lived = 0;
    let alive = true;
    for (let y = 0; y < years && alive; y++) {
      const st = { ...base, character: { ...base.character, age: 30 + y } } as GameState;
      if (vc && b.lastRoundAge !== 30 + y) {
        const next = allRounds.find((x) => (x.vc === undefined || x.vc === !!def.vc) && !b.rounds.includes(x.id) && (!x.after || b.rounds.includes(x.after)) && !b.listed && ok(x, b, y, k, !!def.build));
        if (next) {
          b.lastRoundAge = 30 + y;
          if (rng.chance(pitchChance(next, b, 0.55))) applyRound(st, content, b, next, 'Sim', 1.05);
        }
      }
      const res = simulateYear(b, { def, k, kw, m: MARKET_MEAN + MARKET_SD * gauss(rng), works: true, absent: false, smarts: 60 }, rng);
      b.profits.push([30 + y, res.profit]);
      if (!b.build && !openYear) openYear = y + 1;
      if (openYear && y > openYear + 2) late.push(res.profit);
      income += res.ownerPay * 0.7 + res.dividend * b.ownership * (1 - GAIN_TAX);
      lived++;
      const c = coverCash(def, b, k, money);
      money -= c.fromOwner;
      alive = c.ok;
      if (b.listed) b.valuation = valuationOf(def, b, k);
      if (alive && y === 4) s5++;
    }
    if (alive) s10++;
    if (b.investors.length) funded++;
    if (b.listed) ipo++;
    incomes.push(income / Math.max(1, lived));
    stakes.push(alive ? b.valuation * b.ownership : 0);
    if (alive) owns.push(b.ownership);
    if (openYear) opened.push(openYear);
    if (late.length) returns.push(late.reduce((x, y) => x + y, 0) / late.length / own);
  }
  return {
    type: typeId,
    runs,
    survive5: Math.round((s5 / runs) * 100),
    survive10: Math.round((s10 / runs) * 100),
    incomeP50: Math.round(quantile(incomes, 0.5)),
    stakeP50: Math.round(quantile(stakes, 0.5)),
    stakeP90: Math.round(quantile(stakes, 0.9)),
    stakeP99: Math.round(quantile(stakes, 0.99)),
    funded: Math.round((funded / runs) * 100),
    ipo: Math.round((ipo / runs) * 1000) / 10,
    millionStake: Math.round((stakes.filter((x) => x >= 1_000_000 * k).length / runs) * 100),
    ownershipP50: Math.round(quantile(owns, 0.5) * 100),
    opened: Math.round((opened.length / runs) * 100),
    openYearP50: quantile(opened, 0.5),
    returnP50: Math.round(quantile(returns, 0.5) * 1000) / 10,
  };
}

function ok(r: ReturnType<typeof rounds>[number], b: Business, years: number, k: number, build = false): boolean {
  if (build && b.lastRevenue <= 0) return r.id !== 'angel' && r.id !== 'ipo' && (b.built ?? 0) >= ({ seed: 0, serie_a: 1, serie_b: 2, serie_c: 3 }[r.id] ?? 0);
  if (build && r.id === 'angel') return false;
  if (r.minYears && years < r.minYears) return false;
  if (r.maxValuation && b.valuation > r.maxValuation * k) return false;
  if (r.minQuality && b.quality < r.minQuality) return false;
  if (r.minRevenue && b.lastRevenue < r.minRevenue * k) return false;
  if (r.minGrowth && b.growth < r.minGrowth) return false;
  if (r.minProfit && b.avgProfit < r.minProfit) return false;
  if (r.minValuation && b.valuation < r.minValuation * k) return false;
  return b.ownership >= 0.12 || r.id === 'ipo';
}
