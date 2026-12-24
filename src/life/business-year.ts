import { book } from './hooks';
import type { GameState, Rng } from '../core';
import {
  businessDef,
  businessLog,
  businessValue,
  coverCash,
  currentBusiness,
  initMarket,
  localFactors,
  marketReturn,
  migrateBusiness,
  ownerWorks,
  shiftBusinessAges,
  simulateYear,
  staffWage,
  teamBonus,
  valuationOf,
  GAIN_TAX,
  MARKETING_STEPS,
  type Business,
  type BusinessPlan,
} from './business';
import { resolvePendingBusinessPrompt, rollBusinessEvent } from './business-events';
import { BIG_PROJECTS, maxReachOf } from './business-data';
import { yearBoard, yearFunding } from './business-funding';
import { yearWeek } from './business-grind';
import { yearStage } from './business-strategy';
import { moveText, type WorksReport } from './business-market';
import { fade, fadeHint, leadBlock, settleGoal, stir, timesDone, troubleOf, vetoBlock } from './business-moves';
import { goBankrupt, pctText } from './business-finance';
import { yearTeam } from './business-team';
import { MARKET_MEAN } from './market';
import { gauss, percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { tr } from '../i18n';

/*
 * Jahreslauf der Firma und die Aktionen, die man einmal im Jahr machen kann.
 * Reihenfolge im Jahr: Firmen-Entscheidung vom Vorjahr auflösen, Geschäftsjahr rechnen, Gehalt und Ausschüttung an dich,
 * Kasse decken (Kredit, dein Geld) oder Insolvenz, Team, Börsenkurs, neue Firmen-Entscheidung.
 */

/** Alle Firmen: erst die, um die du dich kümmerst, dann die anderen der Holding. Gibt dein zu versteuerndes Gehalt zurück. */
export function yearBusiness(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const l = life(state);
  const others = l.firms;
  if (!others?.length) return yearOne(state, content, rng, age);
  delete l.firms;
  let pay = yearOne(state, content, rng, age);
  const lead = l.business;
  const left: Business[] = [];
  for (const f of others) {
    l.business = f;
    pay += yearOne(state, content, rng, age);
    if (l.business) left.push(l.business);
  }
  l.business = lead ?? left.shift() ?? null;
  if (l.business) l.business.passive = false;
  if (left.length) l.firms = left;
  return pay;
}

function yearOne(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const l = life(state) as { business?: Business | null };
  const b = l.business;
  if (!b) return 0;
  const def = businessDef(content, b.id);
  if (!def) return 0;
  migrateBusiness(state, def, b);
  initMarket(state, def, b);
  resolvePendingBusinessPrompt(state, content, rng, age);
  const cur = currentBusiness(state);
  if (!cur) return 0;
  const { k, kw } = localFactors(state);
  const works = ownerWorks(state, cur);
  const building = !!cur.build;
  const absent = !works && !cur.ousted;
  if (!cur.passive) yearWeek(state, cur, works, (p) => rng.chance(p));
  if (hasFlag(state, 'inHaft')) cur.quality = clamp(cur.quality - 10, 0, 100);

  const res = simulateYear(cur, { def, k, kw, m: marketReturn(state), works, absent, smarts: state.character.stats.smarts }, rng);
  for (const line of yearFunding(state, cur, age)) businessLog(state, cur, line, age);
  yearWorks(state, cur, res.report.works ?? [], age);
  const mood = yearBoard(state, cur);
  if (cur.report && cur.board) cur.report.board = mood;
  cur.profits.push([age, res.profit]);
  if (cur.profits.length > 80) cur.profits.shift();

  // Ausschüttung an dich: Abgeltungsteuer, nicht vom Lebensstil aufgefressen (sie landet auf dem Konto).
  const myDiv = Math.round(res.dividend * cur.ownership);
  if (myDiv > 0) {
    state.character.money += Math.round(myDiv * (1 - GAIN_TAX));
    book(state, 'dividende', Math.round(myDiv * (1 - GAIN_TAX)));
  }

  // Fehlt Geld? Erst Kreditrahmen, dann dein Konto.
  settleGoal(state, cur, age);
  const c = coverCash(def, cur, k, Math.max(0, state.character.money));
  if (c.fromOwner > 0) {
    const paid = Math.round(c.fromOwner);
    state.character.money -= paid;
    book(state, 'firmaNachschuss', -paid);
    cur.invested += paid;
    businessLog(state, cur, tr`🏦 Die Kasse von {firma} war leer. Du schießt ${formatMoney(c.fromOwner, state)} aus deinem Ersparten nach.`, age);
  }
  if (c.borrowed > 0) businessLog(state, cur, tr`🏦 {firma} nutzt den Kreditrahmen: ${formatMoney(c.borrowed, state)}.`, age);
  if (!c.ok) {
    goBankrupt(state, def, cur, age);
    return res.ownerPay;
  }

  yearTeam(state, content, cur, rng, age);

  // Börse: Stimmung schwankt mit dem Markt und kehrt langsam zu 1 zurück.
  if (cur.listed) {
    const s = cur.listed.sentiment;
    cur.listed.sentiment = clamp(s * Math.exp(def.beta * 1.2 * (marketReturn(state) - MARKET_MEAN) + 0.18 * gauss(rng)) * Math.pow(1 / s, 0.25), 0.3, 3);
    cur.valuation = valuationOf(def, cur, k);
  }

  cur.peakValue = Math.max(cur.peakValue ?? 0, Math.round(cur.valuation * cur.ownership));
  cur.peakStaff = Math.max(cur.peakStaff ?? 0, cur.staff + cur.team.length);
  cur.years.push([age, res.revenue, res.profit, cur.valuation, cur.staff, Math.round(cur.cash)]);
  if (cur.years.length > 80) cur.years.shift();
  if (cur.valuation >= k * 1_000_000_000) setFlag(state, 'einhorn', true);
  if (cur.staff + cur.team.length >= 100) setFlag(state, 'grossunternehmer', true);

  cur.peakShare = Math.max(cur.peakShare ?? 0, res.report.share);
  if (res.report.share >= 0.5) setFlag(state, 'marktfuehrer', true);
  for (const m of res.report.moves) {
    if (m.id === 'pleite') cur.rivalsBeaten = (cur.rivalsBeaten ?? 0) + 1;
    if (m.id === 'pleite' || m.id === 'kartell' || m.id === 'preiskampf') {
      const t = moveText(def, m, (v) => formatMoney(v, state));
      businessLog(state, cur, `${t.emoji} ${t.text}`, age);
    }
  }

  const grown = yearStage(state, cur);
  if (grown) businessLog(state, cur, grown, age);

  if (!cur.passive) addStat(state, 'happiness', res.profit > 0 || building ? 1 : -2);
  if (works) addStat(state, 'health', -1);

  const first = cur.years.length === 1;
  if (building) {
    if (!cur.passive) rollBusinessEvent(state, content, rng, age);
    return res.ownerPay;
  }
  const parts = [tr`📊 ${cur.emoji} {firma}: Umsatz ${formatMoney(res.revenue, state)}, ${res.profit >= 0 ? tr`Gewinn ${formatMoney(res.profit, state)}` : tr`Verlust ${formatMoney(-res.profit, state)}`}`];
  if (res.hired) parts.push(tr`${res.hired} neu eingestellt`);
  if (res.fired) parts.push(`${res.fired} entlassen`);
  if (res.quit) parts.push(tr`${res.quit} haben gekündigt`);
  if (first || cur.years.length % 5 === 0 || res.hired + res.fired + res.quit > 0 || Math.abs(res.profit) > cur.lastRevenue * 0.3) businessLog(state, cur, parts.join(', ') + '.', age);

  if (!cur.passive) rollBusinessEvent(state, content, rng, age);
  else delete cur.queued;
  return res.ownerPay;
}

/** Baustelle im Lebenslauf: geschafft, Rückschlag oder kein Geld. */
function yearWorks(state: GameState, b: Business, works: WorksReport[], age: number) {
  for (const w of works) {
    const say = (t: string) => businessLog(state, b, t, age);
    if (w.result === 'stopp') say(tr`🚧 Baustopp bei {firma}: Für „${w.name}“ fehlen Mittel. Nötig sind ${formatMoney(w.cost, state)}.`);
    else if (w.result === 'rueckschlag') say(tr`🧱 Rückschlag bei {firma}: „${w.name}“ ging schief. ${formatMoney(w.cost, state)} sind weg, aber der nächste Versuch wird leichter.`);
    else if (!w.finished) say(tr`${w.emoji} Geschafft bei {firma}: ${w.name}.`);
    else if (w.project) {
      const p = BIG_PROJECTS.find((x) => x.id === w.project);
      if (p?.flag) setFlag(state, p.flag, true);
      setFlag(state, 'firma_grossprojekt', true);
      addStat(state, 'happiness', 7);
      say(tr`${w.emoji} Fertig! {firma} hat es geschafft: ${p?.name ?? w.name}. Ganz großer Applaus.`);
    } else {
      setFlag(state, 'firma_eroeffnung', true);
      addStat(state, 'happiness', 9);
      say(tr`🎀 Große Eröffnung! {firma} ist fertig gebaut. Ab jetzt wird verdient.`);
    }
  }
}

// ---------------------------------------------------------------------------
// Aktionen (einmal im Jahr)

export type BusinessAction = 'einsatz' | 'werbung' | 'expandieren' | 'weiterbildung';

export interface BusinessActionInfo {
  id: BusinessAction;
  label: string;
  hint: string;
  /** Trubel, den die Aktion bringt. */
  load: number;
  cost?: number;
  chance?: number;
  enabled: boolean;
  reason?: string;
}

function expandCost(state: GameState, content: LifeContent, b: Business): number {
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  if (def.scalable) return Math.round(Math.max(def.startCost * k, b.lastRevenue * 0.25));
  return Math.round((def.expandCost ?? def.startCost) * k * (1 + 0.1 * Math.min(12, b.reach - 1)) * siteStep(b));
}

/** So viele Standorte kommen auf einmal dazu: Große Ketten wachsen in größeren Schritten. */
const siteStep = (b: Business) => Math.max(1, Math.round(b.reach * 0.2));

export function expandChance(b: Business): number {
  const t = teamBonus(b);
  return clamp(0.4 + b.quality / 200 + t.betrieb * 0.2 + (b.morale - 50) / 200 - (b.strain ?? 0) / 160, 0.08, 0.9);
}

export function businessActions(state: GameState, content: LifeContent): BusinessActionInfo[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k, kw } = localFactors(state);
  const again = (id: string) => fadeHint(timesDone(state, id));
  const ad = Math.round(Math.max(def.startCost * k * 0.1, b.lastRevenue * 0.05));
  const grow = expandCost(state, content, b);
  const train = Math.round(Math.max(1000 * k, (b.staff + b.team.length) * staffWage(def, b, kw) * 0.04));
  const atMax = b.reach >= maxReachOf(def, b) - 0.01;
  const block = leadBlock(state, b);
  const list: BusinessActionInfo[] = [
    { id: 'einsatz', load: 9, label: tr`💪 Voll reinhängen`, hint: again('einsatz') ?? tr`Qualität rauf, kostet Kraft`, enabled: true },
    { id: 'werbung', load: 10, label: tr`📣 Kampagne`, hint: again('werbung') ?? tr`Kostet ${formatMoney(ad, state)} aus der Kasse`, cost: ad, chance: 65, enabled: b.cash >= ad, reason: b.cash < ad ? tr`Kasse reicht nicht.` : undefined },
    { id: 'weiterbildung', load: 7, label: tr`🎓 Weiterbildung`, hint: again('weiterbildung') ?? tr`Kostet ${formatMoney(train, state)}, Qualität und Stimmung rauf`, cost: train, enabled: b.cash >= train && b.staff + b.team.length > 0 },
    {
      id: 'expandieren',
      load: 32,
      label: def.scalable ? tr`🌍 Neuer Markt` : tr`🏗️ Neue ${def.unit ?? tr`Filiale`}`,
      hint: def.scalable ? tr`Kostet ${formatMoney(grow, state)}, Reichweite +40 %` : tr`Kostet ${formatMoney(grow, state)}, dann ${Math.min(maxReachOf(def, b), Math.round(b.reach) + siteStep(b))} Standorte`,
      cost: grow,
      chance: percent(expandChance(b)),
      enabled: b.cash >= grow && !atMax && b.lastRevenue > 0 && !vetoBlock(b),
      reason: vetoBlock(b) ?? (atMax ? tr`Mehr geht in dieser Branche nicht.` : b.cash < grow ? tr`Kasse reicht nicht.` : b.lastRevenue <= 0 ? tr`Erst ein Jahr Geschäft.` : undefined),
    },
  ];
  return list.map((a) => ({ ...a, load: troubleOf(state, b, a.load), ...(block ? { enabled: false, reason: block } : {}) }));
}

export function businessAction(state: GameState, content: LifeContent, action: BusinessAction) {
  const info = businessActions(state, content).find((a) => a.id === action);
  if (!info) throw new Error('Du hast keine Firma.');
  if (!info.enabled) return { state, success: false, text: info.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const b = currentBusiness(next)!;
  const def = businessDef(content, b.id)!;
  const f = fade(timesDone(state, action));
  let text = '';
  let success = true;
  switch (action) {
    case 'einsatz': {
      const gain = Math.max(1, Math.round((4 + next.character.stats.smarts / 20) * f));
      b.quality = clamp(b.quality + gain, 0, 100);
      b.morale = clamp(b.morale + 2 * f, 0, 100);
      addStat(next, 'health', -2);
      addStat(next, 'happiness', -1);
      text = tr`${b.emoji} Nächte durchgearbeitet. Qualität +${gain}.`;
      break;
    }
    case 'werbung': {
      b.cash -= info.cost!;
      const hit = withRng(next, (x) => x.chance(0.65));
      const t = teamBonus(b);
      const gain = Math.round((hit ? 10 : 2) * (1 + t.marketing * 0.5) * f);
      b.brand = clamp(b.brand + gain, 0, 100);
      if (hit && def.scalable) b.reach = Math.min(maxReachOf(def, b), b.reach * (1 + 0.1 * f));
      success = hit;
      text = hit ? tr`📣 Die Kampagne zündet! Bekanntheit +${gain}.` : tr`📣 Die Kampagne verpufft. Kaum jemand hat sie bemerkt.`;
      break;
    }
    case 'weiterbildung': {
      b.cash -= info.cost!;
      b.quality = clamp(b.quality + 3 * f, 0, 100);
      b.morale = clamp(b.morale + 6 * f, 0, 100);
      text = tr`🎓 Das Team lernt dazu. Qualität und Stimmung steigen.`;
      break;
    }
    case 'expandieren': {
      b.cash -= info.cost!;
      const ok = withRng(next, (x) => x.chance(expandChance(b)));
      if (def.scalable) b.reach = Math.min(maxReachOf(def, b), b.reach * (ok ? 1.4 : 1.1));
      else b.reach = Math.min(maxReachOf(def, b), Math.round(b.reach) + siteStep(b));
      // Ein missglückter Ausbau bringt extra Trubel. Und die Rivalen merken es immer.
      if (!ok) b.strain = Math.min(100, (b.strain ?? 0) + 12);
      for (const r of b.market?.rivals ?? []) r.power = clamp(r.power + 3, 5, 95);
      if (!ok) {
        b.quality = clamp(b.quality - 10, 0, 100);
        b.morale = clamp(b.morale - 8, 0, 100);
      }
      success = ok;
      text = def.scalable
        ? ok ? tr`🌍 Der neue Markt nimmt euch gut auf!` : tr`🌍 Der neue Markt ist zäh. Viel Aufwand, wenig Kundschaft, das Team ist erschöpft.`
        : ok ? tr`🏗️ ${def.unit ?? tr`Standort`} Nummer ${Math.round(b.reach)} ist eröffnet. Alles läuft rund.` : tr`🏗️ Neuer Standort mit Wachstumsschmerzen: Personal fehlt, Qualität leidet.`;
      break;
    }
  }
  businessLog(next, b, text);
  stir(next, content, b, action, info.load);
  return { state: next, success, text };
}

/** Jahresplan ändern. Gilt ab dem nächsten Geschäftsjahr. */
export function setBusinessPlan(state: GameState, patch: Partial<BusinessPlan>): GameState {
  const b = currentBusiness(state);
  if (!b) throw new Error('Du hast keine Firma.');
  const next = clone(state);
  const nb = currentBusiness(next)!;
  nb.plan = { ...nb.plan, ...patch };
  if (patch.marketing !== undefined && !MARKETING_STEPS.includes(patch.marketing)) nb.plan.marketing = MARKETING_STEPS[1];
  return next;
}

/** Selbst wieder die Führung übernehmen (nach Ablösung nur, wenn du Mehrheit hast). */
export function retakeLead(state: GameState) {
  const b = currentBusiness(state);
  if (!b?.ousted) return { state, success: false, text: tr`Du führst die Firma schon.` };
  if (b.ownership < 0.5) return { state, success: false, text: tr`Ohne Mehrheit lässt dich der Beirat nicht zurück.` };
  const next = clone(state);
  currentBusiness(next)!.ousted = false;
  const text = tr`🧭 Du übernimmst wieder die Führung von ${b.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Die Führung abgeben (du bleibst Gesellschafter). */
export function stepDown(state: GameState) {
  const b = currentBusiness(state);
  if (!b || b.ousted) return { state, success: false, text: tr`Geht gerade nicht.` };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  nb.ousted = true;
  const text = nb.team.some((p) => p.role === 'ceo') ? tr`🎩 Du gibst die Führung von ${nb.name} ab. Die Geschäftsführung übernimmt.` : tr`🪑 Du ziehst dich aus dem Tagesgeschäft von ${nb.name} zurück. Ohne Geschäftsführung leidet die Qualität.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Erbe (für die Dynastie)

export interface BusinessEstate {
  business: Business;
  /** Alter des bisherigen Eigentümers beim Tod. */
  ownerAge: number;
  /** Wert deines Anteils (wie businessValue). */
  value: number;
  /** Weitere Firmen der Holding. */
  more?: Business[];
}

/** Was von der Firma vererbt wird, oder null. */
export function businessEstate(state: GameState): BusinessEstate | null {
  const b = currentBusiness(state);
  if (!b) return null;
  const more = life(state).firms;
  return { business: structuredClone(b), ownerAge: state.character.age, value: businessValue(state), ...(more?.length ? { more: structuredClone(more) } : {}) };
}

/**
 * Firma beim Erben einsetzen: "fuehren" übernimmt sie (alle Altersangaben werden auf das Alter des Erben verschoben,
 * Stimmung sinkt, unsichere Schlüsselpersonen gehen vielleicht), "verkaufen" schreibt den Wert des Anteils gut.
 */
export function inheritBusiness(heir: GameState, content: LifeContent, estate: BusinessEstate, mode: 'fuehren' | 'verkaufen') {
  const next = clone(heir);
  const b = structuredClone(estate.business);
  const l = life(next);
  if (mode === 'verkaufen' || l.business) {
    next.character.money += estate.value;
    const text = tr`🤝 Der Anteil an ${b.name} wird verkauft. Das Erbe bringt ${formatMoney(estate.value, next)}.`;
    log(next, text);
    return { state: next, success: true, text };
  }
  shiftBusinessAges(b, next.character.age - estate.ownerAge);
  b.prompt = null;
  b.ousted = false;
  b.morale = clamp(b.morale - 10, 0, 100);
  b.invested = estate.value;
  const left: string[] = [];
  withRng(next, (rng) => {
    for (const p of [...b.team]) {
      if (p.loyalty < 55 && rng.chance(0.4)) {
        b.team = b.team.filter((x) => x.id !== p.id);
        if (p.equity) b.ownership = Math.min(1, b.ownership + p.equity);
        left.push(p.name);
      }
    }
  });
  l.business = b;
  setFlag(next, 'gruender', true);
  setFlag(next, 'firmaGeerbt', true);
  const def = businessDef(content, b.id);
  if (def) migrateBusiness(next, def, b);
  if (estate.more?.length) {
    // Die übrigen Firmen laufen unter ihrer Geschäftsführung weiter.
    l.firms = structuredClone(estate.more);
    for (const f of l.firms) {
      shiftBusinessAges(f, next.character.age - estate.ownerAge);
      f.prompt = null;
      f.passive = true;
    }
  }
  const text = tr`🏢 Du übernimmst ${b.name} (${pctText(b.ownership)}).${left.length ? tr` ${left.join(tr` und `)} ${left.length > 1 ? tr`gehen` : tr`geht`} beim Führungswechsel.` : ''}`;
  log(next, text);
  return { state: next, success: true, text };
}
