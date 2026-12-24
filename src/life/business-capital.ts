import { Rng, type GameState } from '../core';
import { businessHistory, currentBusiness, localFactors, type Business, type BusinessDef, type CapitalOption } from './business';
import { capitalNeed, FUNDS, type Fund } from './business-data';
import { clamp, clone, formatMoney, hash, life, log } from './util';
import { tr } from '../i18n';

/*
 * Großes Kapital: Gründerruf, Geldmix bei der Gründung großer Firmen und mehrere Firmen nebeneinander (Holding).
 *
 * - Gründerruf 0 bis 100: Verkäufe, Börsengänge, Jahre als Chef, Vermögen und Bekanntheit heben ihn, Pleiten senken ihn.
 *   Er entscheidet, wie viel fremdes Geld man für Hotels, Airlines oder Fabriken bekommt.
 * - Geldmix: allein, mit Bank, mit Partnern oder als Konsortium. Je mehr fremdes Geld, desto kleiner der eigene Anteil.
 *   Startups mit Bauphase (vc) starten mit Geld bis zur ersten Etappe und holen den Rest in Runden.
 * - Holding: Wer eine Geschäftsführung einstellt (oder die Führung abgibt), darf weiter gründen. Aktiv ist immer eine Firma
 *   (life.business), die anderen liegen in life.firms und laufen ohne Fragen mit.
 */

export const MAX_FIRMS = 6;

export interface RepPart { text: string; value: number }

/** Woraus der Gründerruf besteht. */
export function repParts(state: GameState): RepPart[] {
  const { k } = localFactors(state);
  const l = life(state);
  const past = businessHistory(state);
  const now = allFirms(state);
  const age = state.character.age;
  const sold = past.filter((r) => r.outcome === 'verkauft');
  const broke = past.filter((r) => r.outcome === 'pleite');
  const years = past.reduce((s, r) => s + r.toAge - r.fromAge, 0) + now.reduce((s, b) => s + age - b.foundedAge, 0);
  const log10 = (v: number, from: number, per: number, max: number) => (v > 0 ? clamp(Math.log10(v / k / from) * per, 0, max) : 0);
  const wealth = Math.max(0, state.character.money);
  const fame = l.fame?.fame ?? 0;
  const out: RepPart[] = [
    { text: tr`Auftreten und Köpfchen`, value: 4 + Math.max(0, state.character.stats.smarts - 60) / 4 },
    { text: tr`Jahre als Chef`, value: Math.min(15, years * 0.9) },
    { text: tr`Verkaufte Firmen`, value: Math.min(34, sold.reduce((s, r) => s + 5 + log10(r.payout ?? 0, 100_000, 7, 20), 0)) },
    { text: tr`Laufende Firmen`, value: Math.max(0, ...now.map((b) => log10(b.valuation, 1_000_000, 9, 30))) },
    { text: tr`Börsengänge`, value: Math.min(20, 12 * (past.filter((r) => r.ipoAge !== undefined).length + now.filter((b) => b.listed).length)) },
    { text: tr`Eigenes Vermögen`, value: log10(wealth, 500_000, 9, 30) },
    { text: tr`Bekanntheit`, value: fame / 8 },
    { text: tr`Pleiten`, value: -7 * broke.length },
  ];
  return out.map((p) => ({ ...p, value: Math.round(p.value) })).filter((p) => p.value !== 0);
}

export const founderRep = (state: GameState): number => clamp(repParts(state).reduce((s, p) => s + p.value, 0), 0, 100);

/** Fonds, der bei der Gründung als Partner einsteigt (fest je Jahr und Firmenart). */
export function partnerFund(state: GameState, def: BusinessDef): Fund {
  const list = FUNDS.filter((f) => f.runden.includes('partner'));
  return new Rng((state.seed ^ hash(def.id) ^ (state.character.age * 7919)) >>> 0).pick(list);
}

/** Möglichkeiten, eine große Firma zu bezahlen. */
export function mixOptions(state: GameState, def: BusinessDef): CapitalOption[] {
  const { k } = localFactors(state);
  const nice = (v: number) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 2); return Math.ceil(v / m) * m; };
  const full = capitalNeed(def) * k * 1.25;
  const fund = partnerFund(state, def).id;
  if (def.vc) {
    // Startup: Geld bis zur ersten Etappe, der Rest kommt in Runden.
    const first = (def.startCost + (def.build?.[0]?.cost ?? 0) * 1.35) * k;
    return [
      { id: 'partner', label: tr`Mit Partner bis zur ersten Etappe`, own: nice(first * 0.2), loan: 0, partner: nice(first * 0.85), share: 0.55, rep: 18, fund },
      { id: 'knapp', label: tr`Allein bis zur ersten Etappe`, own: nice(first), loan: 0 },
      { id: 'gross', label: tr`Allein bis zur Eröffnung`, own: nice(full), loan: 0 },
    ];
  }
  return [
    { id: 'konsortium', label: tr`Konsortium`, own: nice(full * 0.07), loan: nice(full * 0.33), partner: nice(full * 0.5), grant: nice(full * 0.1), share: 0.32, rep: 48, fund },
    { id: 'partner', label: tr`Mit Partnern und Bank`, own: nice(full * 0.22), loan: nice(full * 0.35), partner: nice(full * 0.43), share: 0.46, rep: 24, fund },
    { id: 'bank', label: tr`Mit der Bank`, own: nice(full * 0.45), loan: nice(full * 0.55), rep: 8 },
    { id: 'gross', label: tr`Alles selbst`, own: nice(full), loan: 0 },
  ];
}

// ---------------------------------------------------------------------------
// Holding

/** Alle eigenen Firmen, die aktive zuerst. */
export function allFirms(state: GameState): Business[] {
  const b = currentBusiness(state);
  return [...(b ? [b] : []), ...(life(state).firms ?? [])];
}

/** Warum gerade keine weitere Firma geht, sonst undefined. */
export function foundBlock(state: GameState): string | undefined {
  const b = currentBusiness(state);
  if (!b) return undefined;
  if (allFirms(state).length >= MAX_FIRMS) return tr`${MAX_FIRMS} Firmen sind genug.`;
  if (!b.ousted && !b.team.some((p) => p.role === 'ceo')) return tr`${b.name} braucht erst eine Geschäftsführung (Team).`;
  return undefined;
}

/** Eine andere eigene Firma selbst führen. */
export function switchFirm(state: GameState, index: number) {
  const target = life(state).firms?.[index];
  if (!target) return { state, success: false, text: tr`Diese Firma gibt es nicht.` };
  const next = clone(state);
  const l = life(next);
  const b = l.firms!.splice(index, 1)[0];
  if (l.business) l.firms!.unshift({ ...l.business, passive: true });
  b.passive = false;
  l.business = b;
  return { state: next, success: true, text: tr`${b.emoji} Du kümmerst dich jetzt um ${b.name}.` };
}

/** Geld aus der Kasse einer Firma in die andere schieben (nur wenn dir beide mehrheitlich gehören). */
export function moveCash(state: GameState, index: number, amount: number) {
  const next = clone(state);
  const from = currentBusiness(next);
  const to = life(next).firms?.[index];
  const a = Math.min(Math.round(amount), Math.max(0, from?.cash ?? 0));
  if (!from || !to || a <= 0) return { state, success: false, text: tr`Dafür ist kein Geld da.` };
  if (from.ownership < 0.5 || to.ownership < 0.5) return { state, success: false, text: tr`Beide Firmen müssen dir mehrheitlich gehören.` };
  from.cash -= a;
  from.valuation = Math.max(0, from.valuation - a);
  to.cash += a;
  to.valuation += a;
  const text = tr`🔁 ${from.name} überweist ${formatMoney(a, next)} an ${to.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}
