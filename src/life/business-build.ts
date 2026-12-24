import type { Rng } from '../core';
import { chaos, ownerSalary, staffWage, teamBonus, valuationOf, type Business, type YearEnv, type YearResult } from './business';
import { BIG_PROJECTS, modsOf, worksChance, worksCost } from './business-data';
import { ensureMarket, shareOf, stepMarket, type WorksReport } from './business-market';
import { clamp, niceMoney } from './util';

/*
 * Bauphase und Großprojekte: beide laufen in Etappen über mehrere Jahre. Rein rechnerisch, ohne Spielstand.
 *
 * - Jede Etappe kostet Geld aus der Kasse und gelingt mit worksChance (Grundchance, Bauweise, Qualität, Technik, Trubel).
 *   Ein Rückschlag kostet nur ein Drittel (SLIP_COST), und der nächste Versuch klappt eher.
 * - Reicht die Kasse nicht, steht die Baustelle still. Das kostet nur Zeit, nie die Firma.
 * - Bauphase (BusinessDef.build): kein Umsatz, bis alle Etappen geschafft sind. Mit `vc` hebt jede Etappe die Bewertung,
 *   damit die nächste Runde die nächste Etappe bezahlt.
 */

/** So viel kostet ein Rückschlag, gemessen an der Etappe. */
export const SLIP_COST = 1 / 3;

/** Ein Jahr Bauphase statt eines Geschäftsjahrs. Verändert b. */
export function buildYear(b: Business, env: YearEnv, rng: Rng): YearResult {
  const { def, k, kw } = env;
  ensureMarket(def, b, rng);
  const t = teamBonus(b);
  const mods = modsOf(b);
  const staff = b.staff * staffWage(def, b, kw);
  const team = b.team.reduce((s, p) => s + p.salary, 0);
  const fixed = (def.startCost * k * 0.3) + (b.sunk ?? 0) * (def.vc ? 0.025 : 0.01);
  const owner = env.works ? ownerSalary(def, b, kw) : 0;
  const interest = b.debt * b.rate;
  const profit = -Math.round(staff + team + fixed + owner + interest);
  b.cash += profit;
  b.lossCarry -= profit;

  const works: WorksReport[] = [];
  const tries = b.build!.mode === 'schnell' ? 2 : 1;
  for (let i = 0; i < tries && b.build; i++) {
    const w = b.build;
    const st = def.build![w.step];
    const cost = worksCost(st.cost * k, w);
    if (b.cash < cost) {
      if (!i) works.push({ name: st.name, emoji: st.emoji, result: 'stopp', cost });
      break;
    }
    const ok = rng.chance(worksChance(st.chance, b, w));
    const paid = Math.round(cost * (ok ? 1 : SLIP_COST));
    b.cash -= paid;
    if (ok) b.sunk = (b.sunk ?? 0) + paid;
    else {
      w.slips += 1;
      works.push({ name: st.name, emoji: st.emoji, result: 'rueckschlag', cost: paid });
      break;
    }
    b.built = (b.built ?? 0) + 1;
    w.step += 1;
    w.slips = 0;
    const finished = w.step >= def.build!.length;
    works.push({ name: st.name, emoji: st.emoji, result: 'ok', cost, ...(finished ? { finished } : {}) });
    if (finished) delete b.build;
  }

  const good = works.some((w) => w.result === 'ok');
  if (good) delete b.stall;
  else b.stall = (b.stall ?? 0) + 1;
  const absent = env.absent && !t.ceo;
  const qTarget = 50 + (env.smarts - 50) * 0.3 + t.technik * 20 + (b.morale - 50) * 0.2 - (absent ? 20 : 0) - chaos(b) * 14 + mods.quality;
  b.quality = clamp(b.quality + (qTarget - b.quality) * 0.3 + rng.int(-3, 3), 0, 100);
  b.brand = clamp(b.brand + (24 + (good ? 14 : 0) + t.marketing * 15 + mods.brand - b.brand) * 0.3, 0, 100);
  b.morale = clamp(b.morale + (58 + (good ? 10 : -8) + mods.morale + (b.plan.wageLevel - 1) * 100 - b.morale) * 0.5, 0, 100);
  b.lastProfit = profit;
  b.avgProfit = 0;
  b.utilization = 1;
  const shareBefore = b.market!.share;
  b.strain = Math.round((b.strain ?? 0) * 0.55);
  const moves = stepMarket(def, b, rng).filter((m) => m.id !== 'preiskampf' && m.id !== 'kopie' && m.id !== 'frieden');
  for (const r of b.market!.rivals) delete r.war;
  for (const p of b.lineup!) p.fresh = 90;
  b.market!.share = shareOf(b);
  if (b.insight) b.insight = Math.max(0, b.insight - 10);
  b.valuation = valuationOf(def, b, k);
  b.planned = false;
  // Zur Eröffnung steht die ganze Mannschaft bereit.
  let hired = 0;
  if (!b.build && b.staff < def.startStaff) {
    hired = def.startStaff - b.staff;
    b.staff = def.startStaff;
  }
  b.report = { products: [], wasted: 0, missed: 0, shareBefore, share: b.market!.share, moves, planned: false, works };
  return {
    demand: 0, capacity: 0, revenue: 0,
    costs: { goods: 0, staff: Math.round(staff), team: Math.round(team), fixed: Math.round(fixed), marketing: 0, owner, interest: Math.round(interest), hiring: 0 },
    profit, tax: 0, dividend: 0, ownerPay: owner, hired, fired: 0, quit: 0, report: b.report,
  };
}

/** Kosten der nächsten Etappe eines Großprojekts, in Landeswährung. */
export function projectCost(b: Pick<Business, 'lastRevenue'>, id: string, k: number): number {
  const p = BIG_PROJECTS.find((x) => x.id === id)!;
  return niceMoney(Math.max(p.min * k, b.lastRevenue * p.kosten));
}

/** Ein Jahr am laufenden Großprojekt. Verändert b. */
export function stepProject(b: Business, k: number, rng: Rng): WorksReport | undefined {
  const w = b.project!;
  const p = BIG_PROJECTS.find((x) => x.id === w.id);
  if (!p) {
    delete b.project;
    return undefined;
  }
  let out: WorksReport | undefined;
  const tries = w.mode === 'schnell' ? 2 : 1;
  for (let i = 0; i < tries && b.project; i++) {
    const cost = worksCost(projectCost(b, p.id, k), w);
    const base = { name: `${p.name}: ${p.etappen[w.step]}`, emoji: p.emoji, cost, project: p.id };
    if (b.cash < cost) return out ?? { ...base, result: 'stopp' };
    if (!rng.chance(worksChance(p.chance, b, w))) {
      w.slips += 1;
      const paid = Math.round(cost * SLIP_COST);
      b.cash -= paid;
      return { ...base, cost: paid, result: 'rueckschlag' };
    }
    b.cash -= cost;
    w.step += 1;
    w.slips = 0;
    const finished = w.step >= p.etappen.length;
    out = { ...base, result: 'ok', ...(finished ? { finished } : {}) };
    if (finished) {
      (b.done ??= []).push(p.id);
      delete b.project;
    }
  }
  return out;
}
