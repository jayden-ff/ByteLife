import type { GameState, Rng } from '../core';
import {
  saleValue,
  businessDef,
  businessLog,
  businessOffers,
  creditLimit,
  currentBusiness,
  endBusiness,
  GAIN_TAX,
  loanRate,
  localFactors,
  newBusiness,
  rollFit,
  teamBonus,
  valuationOf,
  type Business,
  type BusinessDef,
  type RoundDef,
} from './business';
import { FUNDS, hasClause, saleShare, type ClauseId } from './business-data';
import { convertNotes, fundOf, openTalks } from './business-funding';
import { living } from './people';
import { widenWindow, type MarketPrompt } from './prompts';
import { openScene } from './scenes';
import { percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, jahre, life, log, setFlag, useYearlySlot, withRng } from './util';
import { world } from './world';
import { tr, numberLocale } from '../i18n';

/*
 * Geld rund um die Firma: Gründung, Einlage und Entnahme, Bankkredit, Investoren (Business Angel, Seed bis Serie C,
 * Mittelstandsfonds), Börsengang, Aktienverkauf, Verkauf der ganzen Firma und Schließung.
 *
 * Finanzierungsrunde: Investoren bekommen `share` der Firma. Bewertung vor dem Geld (pre-money) = Firmenwert
 * · Pitch-Faktor (0,75 + 0,6 · Pitch-Leistung + Verhandlung). Betrag = pre · share / (1 − share).
 * Alle bisherigen Anteile werden verwässert: neuer Anteil = alter Anteil · pre / (pre + Betrag).
 * Nach einem guten Pitch liegen Term Sheets auf dem Tisch (business-funding.ts), der Börsengang geht direkt.
 * Ob es klappt, entscheidet der Pitch (Szene "pitch"): Chance = Grundchance der Runde · (0,3 + 1,4 · Leistung) + Bonus.
 *
 * Gewinne beim Verkauf von Anteilen werden mit 25 % versteuert (vereinfacht wie Kapitalerträge).
 */

function need(state: GameState, content: LifeContent) {
  const b = currentBusiness(state);
  if (!b) throw new Error('Du hast keine Firma.');
  const def = businessDef(content, b.id);
  if (!def) throw new Error('Unbekannte Firma.');
  return { b, def };
}

// ---------------------------------------------------------------------------
// Gründung

export function foundBusiness(state: GameState, content: LifeContent, id: string, optionIndex = 0, name?: string, starter?: string) {
  const offer = businessOffers(state, content).find((o) => o.def.id === id);
  if (!offer) throw new Error(`Unbekannte Firma "${id}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? tr`Nicht möglich.` };
  const opt = offer.options[optionIndex] ?? offer.options.find((o) => o.affordable);
  if (!opt || !opt.affordable) return { state, success: false, text: tr`Dafür reicht dein Geld nicht.` };
  const next = clone(state);
  const def = offer.def;
  const { k } = localFactors(next);
  next.character.money -= opt.own;
  const fit = withRng(next, (rng) => rollFit(def, rng));
  const partner = opt.partner ?? 0;
  const raised = opt.own + opt.loan + partner + (opt.grant ?? 0);
  const b = newBusiness(next, def, raised - Math.round(def.startCost * k), opt.loan, name, content, fit, starter);
  b.invested = opt.own;
  if (partner && opt.fund) {
    const f = fundOf(opt.fund);
    b.ownership = opt.share ?? 0.5;
    b.investors.push({ name: f.name, round: 'partner', share: 1 - b.ownership, invested: partner, age: next.character.age, fund: f.id, clauses: [...f.klauseln] });
    b.board = { trust: clamp(62 + (f.fx.trust ?? 0), 0, 100), missed: 0 };
  }
  // Holding: Die bisherige Firma läuft unter ihrer Geschäftsführung weiter.
  const l = life(next);
  if (l.business) l.firms = [{ ...l.business, passive: true, prompt: null }, ...(l.firms ?? [])];
  l.business = b;
  setFlag(next, 'gruender', true);
  addStat(next, 'happiness', 5);
  const text = tr`${def.emoji} Du gründest ${b.name} (${def.name})! Eigenes Geld ${formatMoney(opt.own, next)}${opt.loan ? tr`, Gründerkredit ${formatMoney(opt.loan, next)}` : ''}${partner ? tr`, von ${b.investors[0].name} ${formatMoney(partner, next)}` : ''}. In der Kasse nach der Einrichtung: ${formatMoney(b.cash, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Vorschlag für einen Firmennamen. */
export function suggestName(state: GameState, content: LifeContent, id: string, salt = 0): string {
  const def = businessDef(content, id);
  if (!def?.names?.length) return def?.name ?? tr`Meine Firma`;
  const last = state.character.lastName;
  const pool = [...def.names, `${last} ${def.name}`];
  return pool[(state.seed + salt + state.character.age) % pool.length];
}

// ---------------------------------------------------------------------------
// Einlage, Entnahme, Kredit

export function injectCash(state: GameState, content: LifeContent, amount: number) {
  need(state, content);
  const a = Math.min(Math.round(amount), Math.max(0, state.character.money));
  if (a <= 0) return { state, success: false, text: tr`Kein Geld auf deinem Konto.` };
  const next = clone(state);
  const b = currentBusiness(next)!;
  next.character.money -= a;
  b.cash += a;
  // Einlage erhöht den Wert deines Anteils um a · Anteil; der Rest gehört den anderen Gesellschaftern.
  b.invested += a;
  if (b.ownership < 1) {
    // Wer allein nachschießt, bekommt dafür neue Anteile zum aktuellen Wert.
    const pre = Math.max(1, b.valuation);
    b.ownership = (b.ownership * pre + a) / (pre + a);
    for (const i of b.investors) i.share = (i.share * pre) / (pre + a);
  }
  b.valuation += a;
  const text = tr`🏦 Du legst ${formatMoney(a, next)} in ${b.name} ein.`;
  businessLog(next, b, text);
  return { state: next, success: true, text };
}

/** Sonderausschüttung: Geld aus der Kasse. Du bekommst deinen Anteil, nach 25 % Steuer. */
export function withdrawCash(state: GameState, content: LifeContent, amount: number) {
  const { b } = need(state, content);
  const a = Math.min(Math.round(amount), Math.max(0, b.cash));
  if (a <= 0) return { state, success: false, text: tr`In der Firmenkasse ist nichts.` };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  nb.cash -= a;
  nb.valuation = Math.max(0, nb.valuation - a);
  const mine = Math.round(a * nb.ownership);
  const tax = Math.round(mine * GAIN_TAX);
  next.character.money += mine - tax;
  const text = tr`💶 Ausschüttung aus ${nb.name}: ${formatMoney(mine - tax, next)} für dich nach Steuer${nb.ownership < 1 ? tr`, der Rest geht an die anderen Gesellschafter` : ''}.`;
  businessLog(next, nb, text);
  return { state: next, success: true, text };
}

export interface LoanInfo {
  limit: number;
  room: number;
  rate: number;
}

export function loanInfo(state: GameState, content: LifeContent): LoanInfo {
  const { b, def } = need(state, content);
  const { k } = localFactors(state);
  const limit = creditLimit(def, b, k);
  return { limit, room: Math.max(0, limit - b.debt), rate: b.debt > 0 ? b.rate : loanRate(b) };
}

export function takeLoan(state: GameState, content: LifeContent, amount: number) {
  const info = loanInfo(state, content);
  const a = Math.min(Math.round(amount), info.room);
  if (a <= 0) return { state, success: false, text: tr`Die Bank gibt gerade nicht mehr.` };
  const next = clone(state);
  const b = currentBusiness(next)!;
  // Zinssatz: gewichteter Schnitt aus altem und neuem Kredit.
  b.rate = b.debt > 0 ? Math.round(((b.rate * b.debt + loanRate(b) * a) / (b.debt + a)) * 1000) / 1000 : loanRate(b);
  b.debt += a;
  b.cash += a;
  const text = tr`🏦 Kredit für ${b.name}: ${formatMoney(a, next)} zu ${(b.rate * 100).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} % Zinsen. Tilgung 15 % im Jahr.`;
  businessLog(next, b, text);
  return { state: next, success: true, text };
}

export function repayLoan(state: GameState, content: LifeContent, amount: number) {
  const { b } = need(state, content);
  const a = Math.min(Math.round(amount), b.debt, Math.max(0, b.cash));
  if (a <= 0) return { state, success: false, text: b.debt <= 0 ? tr`Kein Kredit offen.` : tr`Die Kasse reicht nicht.` };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  nb.cash -= a;
  nb.debt -= a;
  if (nb.debt <= 0) nb.rate = 0;
  const text = tr`✅ ${formatMoney(a, next)} Kredit zurückgezahlt.${nb.debt <= 0 ? tr` Schuldenfrei!` : ''}`;
  businessLog(next, nb, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Investoren und Börse

export const DEFAULT_ROUNDS: RoundDef[] = [
  { id: 'angel', name: tr`Business Angel`, emoji: '😇', share: 0.15, maxValuation: 4_000_000, minQuality: 40, base: 0.55, who: [tr`Eine Investorin`] },
];

export function rounds(content: LifeContent): RoundDef[] {
  return content.business?.rounds ?? DEFAULT_ROUNDS;
}

export interface RoundOffer {
  round: RoundDef;
  eligible: boolean;
  reason?: string;
  /** Bewertung vor dem Geld bei mittelmäßigem Pitch. */
  preMoney: number;
  amount: number;
  /** Dein Anteil danach. */
  ownershipAfter: number;
  /** Chance bei mittelmäßigem Pitch (Prozent). */
  chance: number;
}

/** Startups mit Bauphase: So viele Etappen erwarten die Investoren je Runde. */
const BUILD_NEEDS: Record<string, number> = { seed: 0, serie_a: 1, serie_b: 2, serie_c: 3 };

function yearsOf(state: GameState, b: Business) {
  return state.character.age - b.foundedAge;
}

/** Bonus der Firma beim Pitch: Qualität, Finanzchef, Geschäftsführung. */
export function firmPitchBonus(b: Business): number {
  const t = teamBonus(b);
  return (b.quality - 50) / 250 + t.finanzen * 0.08 + t.ceo * 0.05 + (b.insight ?? 0) / 900 + (b.board ? (b.board.trust - 55) / 400 : 0) - (b.stall ?? 0) * 0.06;
}

/** Gleiche Formel wie die Szene "pitch" in scenes.ts. */
export function pitchChance(round: RoundDef, b: Business, perf: number, bonus = 0): number {
  return clamp(round.base * (0.3 + 1.4 * perf) + firmPitchBonus(b) + bonus, 0.03, 0.95);
}

export function roundOffers(state: GameState, content: LifeContent): RoundOffer[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const done = life(state).actionsThisYear.includes('firma:runde') || b.lastRoundAge === state.character.age;
  const stages = b.built ?? 0;
  return rounds(content)
    .filter((r) => (r.vc === undefined || r.vc === !!def.vc) && !b.rounds.includes(r.id) && !(b.listed && r.id !== 'ipo') && !(r.id === 'ipo' && b.listed))
    .map((r) => {
      const pre = Math.max(b.valuation, 1);
      const amount = Math.round((pre * 1.05 * r.share) / (1 - r.share));
      let reason: string | undefined;
      const rev = b.lastRevenue;
      // Mit Bauphase zählen geschaffte Etappen statt Umsatz.
      const need = def.vc && def.build && b.lastRevenue <= 0 ? BUILD_NEEDS[r.id] : undefined;
      if (b.ousted) reason = tr`Du führst die Firma nicht mehr.`;
      else if (done) reason = tr`Dieses Jahr schon gepitcht.`;
      else if (r.after && !b.rounds.includes(r.after)) reason = tr`Erst nach der Runde ${rounds(content).find((x) => x.id === r.after)?.name ?? r.after}.`;
      else if (b.talks) reason = tr`Erst die offenen Angebote klären.`;
      else if (def.vc && def.build && r.id === 'angel') reason = tr`Für Business Angels ist das eine Nummer zu groß.`;
      else if (need !== undefined && stages < need) reason = tr`Erst ${need} geschaffte Bauetappen.`;
      else if (r.minYears && yearsOf(state, b) < r.minYears) reason = tr`Firma muss mindestens ${jahre(r.minYears)} alt sein.`;
      else if (r.maxValuation && pre > r.maxValuation * k) reason = tr`Dafür ist die Firma schon zu groß.`;
      else if (r.minQuality && b.quality < r.minQuality) reason = tr`Qualität mindestens ${r.minQuality}.`;
      else if (need === undefined && r.minRevenue && rev < r.minRevenue * k) reason = tr`Umsatz mindestens ${formatMoney(r.minRevenue * k, state)}.`;
      else if (need === undefined && r.minGrowth && b.growth < r.minGrowth) reason = tr`Wachstum mindestens ${Math.round(r.minGrowth * 100)} % im Jahr.`;
      else if (r.minProfit && b.avgProfit < r.minProfit) reason = tr`Die Firma muss Gewinn machen.`;
      else if (r.minValuation && pre < r.minValuation * k) reason = tr`Firmenwert mindestens ${formatMoney(r.minValuation * k, state)}.`;
      else if (b.ownership < 0.12 && r.id !== 'ipo') reason = tr`Du hast zu wenig Anteile für eine weitere Runde.`;
      return {
        round: r,
        eligible: !reason,
        reason,
        preMoney: Math.round(pre * 1.05),
        amount,
        ownershipAfter: b.ownership * (1 - r.share),
        chance: percent(pitchChance(r, b, 0.5)),
      };
    });
}

/** Pitch starten (Szene). Nach der Szene entscheidet closePitch über den Deal. */
export function startPitch(state: GameState, content: LifeContent, roundId: string) {
  const offer = roundOffers(state, content).find((o) => o.round.id === roundId);
  if (!offer) throw new Error(`Unbekannte Runde "${roundId}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const b = currentBusiness(next)!;
  const def = businessDef(content, b.id)!;
  life(next).actionsThisYear.push('firma:runde');
  const text = withRng(next, (rng) => {
    // Am Tisch sitzt ein echter Fonds, beim Börsengang die Bank.
    const fund = offer.round.id === 'ipo' ? undefined : FUNDS[rng.weightedIndex(FUNDS.map((f) => (f.runden.includes(offer.round.id) && !b.investors.some((i) => i.fund === f.id) ? 1 : 0)))];
    const who = fund?.name ?? rng.pick(offer.round.who);
    openScene(next, content, rng, 'pitch', {
      round: offer.round.id,
      roundName: offer.round.name,
      investor: who,
      ...(fund ? { fund: fund.id } : {}),
      speaker: who,
      sector: def.sector,
      firma: b.name,
      vc: def.vc ? 1 : 0,
      ipo: offer.round.id === 'ipo' ? 1 : 0,
      base: offer.round.base,
      firmBonus: firmPitchBonus(b),
      revenue: b.lastRevenue,
      growth: Math.round(b.growth * 100),
    });
    return offer.round.id === 'ipo' ? tr`🔔 Roadshow für den Börsengang von ${b.name}. Die Banken stellen dich den großen Anlegern vor.` : tr`${offer.round.emoji} Termin bei ${who}: Du pitchst ${b.name}.`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Ausgang des Pitches (aufgerufen von der Szene). Verändert state. */
export function closePitch(state: GameState, content: LifeContent, ctx: Record<string, number | string>, perf: number, rng: Rng): { text: string; emoji: string; good: boolean } {
  const b = currentBusiness(state);
  const round = rounds(content).find((r) => r.id === ctx.round);
  if (!b || !round) return { text: tr`Der Termin ist vorbei.`, emoji: '🤝', good: false };
  const p = clamp(Number(ctx.base) * (0.3 + 1.4 * perf) + (Number(ctx.firmBonus) || 0) + (Number(ctx.bonus) || 0), 0.03, 0.95);
  b.lastRoundAge = state.character.age;
  if (!rng.chance(p)) {
    const text =
      round.id === 'ipo'
        ? tr`Der Börsengang von ${b.name} wird verschoben. Die Anleger sind noch nicht überzeugt.`
        : perf < 0.35
          ? tr`${ctx.investor} sagt ab: „Das war leider nichts für uns.“`
          : tr`${ctx.investor} sagt knapp ab: „Spannend, aber gerade nicht in unserem Fokus.“`;
    log(state, text);
    return { text, emoji: perf < 0.35 ? '🙅' : '📭', good: false };
  }
  if (round.id !== 'ipo') {
    const talks = openTalks(b, round, perf, Number(ctx.terms) || 0, ctx.fund ? String(ctx.fund) : undefined, state.character.age, rng);
    const n = talks.sheets.length;
    const text = n > 1 ? tr`${ctx.investor} will einsteigen, und es hat sich herumgesprochen: ${n} Angebote liegen auf dem Tisch. Verhandle und unterschreibe eines, bevor das Jahr um ist.` : tr`${ctx.investor} will einsteigen. Das Angebot liegt auf dem Tisch. Verhandle und unterschreibe, bevor das Jahr um ist.`;
    log(state, text);
    return { text, emoji: '📜', good: true };
  }
  const factor = clamp(0.75 + 0.6 * perf + (Number(ctx.terms) || 0), 0.6, 1.6);
  const text = applyRound(state, content, b, round, String(ctx.investor), factor);
  return { text, emoji: round.id === 'ipo' ? '🔔' : '🎉', good: true };
}

/** Ausgehandelte Bedingungen statt der üblichen. `paid`: was wirklich ankommt. */
export interface RoundDeal { pre: number; amount: number; paid?: number; clauses?: ClauseId[]; fund?: string }

export function applyRound(state: GameState, content: LifeContent, b: Business, round: RoundDef, investor: string, factor: number, deal?: RoundDeal): string {
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const pre = deal?.pre ?? Math.round(Math.max(1, b.valuation) * factor);
  convertNotes(b, pre);
  const amount = deal?.amount ?? Math.round((pre * round.share) / (1 - round.share));
  const post = pre + amount;
  const keep = pre / post;
  // Klausel „schutz“: Wer sie hat, wird nicht verwässert. Den Unterschied zahlst du mit deinen Anteilen.
  let shield = 0;
  for (const i of b.investors) {
    if (i.clauses?.includes('schutz')) shield += i.share * (1 - keep);
    else i.share *= keep;
  }
  b.ownership = Math.max(0.01, b.ownership * keep - shield);
  for (const p of b.team) if (p.equity) p.equity *= keep;
  b.investors.push({ name: investor, round: round.id, share: amount / post, invested: deal?.paid ?? amount, age: state.character.age, ...(deal?.fund ? { fund: deal.fund } : {}), ...(deal?.clauses?.length ? { clauses: [...deal.clauses] } : {}) });
  b.cash += deal?.paid ?? amount;
  b.rounds.push(round.id);
  b.valuation = post;
  let text: string;
  if (round.id === 'ipo') {
    b.listed = { ipoAge: state.character.age, sentiment: clamp(post / Math.max(1, valuationOf(def, { ...b, listed: undefined }, k)), 0.6, 1.8) };
    b.valuation = post;
    setFlag(state, 'boersengang', true);
    addStat(state, 'happiness', 12);
    text = tr`🔔 ${b.name} ist an der Börse! Bewertung ${formatMoney(post, state)}. Die Firma bekommt ${formatMoney(amount, state)}, dein Anteil (${pctText(b.ownership)}) ist ${formatMoney(post * b.ownership, state)} wert.`;
  } else {
    addStat(state, 'happiness', 6);
    text = tr`${round.emoji} Deal! ${investor} steigt mit ${formatMoney(amount, state)} bei ${b.name} ein (${round.name}). Bewertung ${formatMoney(post, state)}. Dein Anteil: ${pctText(b.ownership)}.`;
  }
  if (post >= world.localPrice(state, 1_000_000_000)) setFlag(state, 'einhorn', true);
  log(state, text);
  return text;
}

export const pctText = (x: number) => `${(Math.round(x * 1000) / 10).toLocaleString(numberLocale())} %`;

/** Aktien der eigenen Firma verkaufen (nur nach Börsengang). fraction: Anteil an der ganzen Firma. */
export function sellShares(state: GameState, content: LifeContent, fraction: number) {
  const { b } = need(state, content);
  if (!b.listed) return { state, success: false, text: tr`Erst nach dem Börsengang.` };
  const f = Math.min(fraction, b.ownership);
  if (f <= 0) return { state, success: false, text: tr`Du hast keine Aktien mehr.` };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  const proceeds = Math.round(f * nb.valuation * 0.97);
  const part = f / nb.ownership;
  const basis = Math.round(nb.invested * part);
  const tax = Math.round(Math.max(0, proceeds - basis) * GAIN_TAX);
  nb.invested -= basis;
  nb.ownership -= f;
  nb.listed!.sentiment = clamp(nb.listed!.sentiment - f * 0.6, 0.3, 3);
  next.character.money += proceeds - tax;
  if (proceeds >= world.localPrice(next, 1_000_000)) setFlag(next, 'firmaVerkauftMillion', true);
  const text = tr`📉 Du verkaufst ${pctText(f)} von ${nb.name} an der Börse: ${formatMoney(proceeds - tax, next)} nach Steuer. Dir gehören noch ${pctText(nb.ownership)}.`;
  businessLog(next, nb, text);
  if (nb.ownership < 0.001) {
    endBusiness(next, 'verkauft', proceeds - tax);
    log(next, tr`👋 Du hast alle Aktien verkauft und bist bei ${nb.name} raus.`);
  }
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Verkauf und Schließung

/** Kaufangebot für die ganze Firma (Preis als Vielfaches des Firmenwerts). */
export function saleOffer(def: BusinessDef, b: Business, k: number, rng: Rng): number {
  // Vorkaufsrecht schreckt andere Käufer ab.
  return Math.round(saleValue(def, b, k) * (0.8 + rng.next() * 0.5) * (hasClause(b, 'vorkauf') ? 0.88 : 1));
}

/** Firma an einen Käufer abgeben. Verändert state. Gibt den Text zurück. */
export function sellBusinessFor(state: GameState, b: Business, price: number): string {
  const mine = saleShare(b, price);
  const tax = Math.round(Math.max(0, mine - b.invested) * GAIN_TAX);
  state.character.money += mine - tax;
  addStat(state, 'happiness', mine > b.invested ? 10 : 2);
  if (mine >= world.localPrice(state, 1_000_000)) setFlag(state, 'firmaVerkauftMillion', true);
  b.peakValue = Math.max(b.peakValue ?? 0, mine);
  endBusiness(state, 'verkauft', mine - tax);
  const text = tr`🤝 ${b.name} ist verkauft: ${formatMoney(price, state)} für die ganze Firma. Für deinen Anteil bleiben dir ${formatMoney(mine - tax, state)} nach Steuer.`;
  log(state, text);
  return text;
}

/** Käufer suchen: einmal im Jahr. Erzeugt eine Firmen-Entscheidung mit einem Angebot. */
export function findBuyer(state: GameState, content: LifeContent) {
  const { b, def } = need(state, content);
  const { k } = localFactors(state);
  if (b.listed) return { state, success: false, text: tr`An der Börse verkaufst du Aktien statt der ganzen Firma.` };
  if (b.valuation <= 0) return { state, success: false, text: tr`Gerade will niemand kaufen. Die Firma ist nichts wert.` };
  const next = clone(state);
  if (!useYearlySlot(next, 'firma:kaeufer')) return { state, success: false, text: tr`Dieses Jahr schon gesucht.` };
  const nb = currentBusiness(next)!;
  const text = withRng(next, (rng) => {
    if (!rng.chance(clamp(0.45 + nb.quality / 200 + (nb.lastProfit > 0 ? 0.15 : -0.1), 0.15, 0.9))) return tr`🔍 Du suchst Käufer für ${nb.name}, aber niemand beißt an.`;
    const price = saleOffer(def, nb, k, rng);
    nb.prompt = buyerPrompt(next, nb, price, rng.pick([tr`Ein Konkurrent`, tr`Ein Konzern`, tr`Eine Investorengruppe`, tr`Eine Unternehmerin aus der Region`, tr`Ein Mitarbeiter mit Bankkredit`]));
    return tr`🔍 Es gibt ein Angebot für ${nb.name}!`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Kaufangebot für die ganze Firma, mit Zusatzantworten aus prompts.json. Merkt sich in state, was schon zu sehen war. */
export function buyerPrompt(state: GameState, b: Business, price: number, who: string): MarketPrompt {
  const mine = saleShare(b, price);
  const note = b.build ? tr`Für eine halbe Baustelle zahlt niemand Traumpreise.` : tr`Der aktuelle Firmenwert liegt bei ${formatMoney(b.valuation, state)}.`;
  const p: MarketPrompt = {
    kind: 'kaufangebot',
    emoji: '🤝',
    title: tr`Kaufangebot`,
    text: tr`${who} will ${b.name} kaufen und bietet ${formatMoney(price, state)} für die ganze Firma${b.ownership < 1 ? tr`. Dein Anteil davon: ${formatMoney(mine, state)}` : ''}. ${note}`,
    options: [{ label: tr`🤝 Verkaufen` }, { label: tr`🙅 Ablehnen und weitermachen` }],
    defaultIndex: 1,
    data: { price, mine, team: b.staff > 0 ? 1 : 0 },
  };
  widenWindow(state, p);
  return p;
}

export function closeQuote(state: GameState, content: LifeContent): { payout: number; personalDebt: number } {
  const { b, def } = need(state, content);
  const { k } = localFactors(state);
  const rest = b.cash - b.debt + (b.sunk ? b.sunk * 0.45 : def.startCost * k * 0.1) - (b.friends ?? 0);
  return rest >= 0 ? { payout: saleShare(b, rest), personalDebt: 0 } : { payout: 0, personalDebt: guarantee(def, b, -rest) };
}

/** Bei kleinen Firmen bürgt man privat für Bankkredite (bis zur Hälfte). */
function guarantee(def: BusinessDef, b: Business, gap: number): number {
  if (def.vc || b.investors.length) return 0;
  return Math.round(Math.min(gap, b.debt) * (def.heavy ? 0.1 : 0.5));
}

export function closeBusiness(state: GameState, content: LifeContent) {
  const { b } = need(state, content);
  const q = closeQuote(state, content);
  const next = clone(state);
  next.character.money += q.payout - q.personalDebt;
  addStat(next, 'happiness', -4);
  endBusiness(next, 'geschlossen', q.payout);
  const text =
    q.personalDebt > 0
      ? tr`🚪 Du schließt ${b.name}. Für die Bürgschaft zahlst du privat ${formatMoney(q.personalDebt, next)}.`
      : tr`🚪 Du schließt ${b.name}. Nach allen Rechnungen bleiben dir ${formatMoney(q.payout, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Insolvenz im Jahreslauf. Verändert state. */
export function goBankrupt(state: GameState, def: BusinessDef, b: Business, age: number) {
  const owe = guarantee(def, b, Math.max(0, b.debt - Math.max(0, b.cash)));
  state.character.money -= owe;
  setFlag(state, 'firmaPleite', true);
  addStat(state, 'happiness', -12);
  log(state, tr`💸 ${b.name} ist pleite. Du musst Insolvenz anmelden.${owe > 0 ? tr` Aus der Bürgschaft zahlst du privat ${formatMoney(owe, state)}.` : ''}`, age);
  if (b.friends) {
    // Freunde und Familie haben Geld verloren. Das vergisst niemand so schnell.
    for (const p of living(state).filter((x) => x.bond >= 45).slice(0, 4)) p.bond = clamp(p.bond - 18, 0, 100);
    log(state, tr`👪 Das Geld von Freunden und Familie ist auch weg. Beim nächsten Fest wird es still, wenn du reinkommst.`, age);
  }
  endBusiness(state, 'pleite', 0);
}
