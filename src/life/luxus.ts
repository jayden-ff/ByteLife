import type { GameState, Rng } from '../core';
import luxuryRaw from '../content/de/projects-luxury.json';
import { book, registerFameSource, registerHouseholdCost, registerWealth, registerYearHook } from './hooks';
import { netWorth } from './assets';
import { payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { registerLifeCondition } from './rules';
import { seededRng } from './tenants';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Luxus, Stiftung und Reichenliste (Reiter ✨ Projekte → 💎 Luxus). Daten: content/de/projects-luxury.json.
 *
 * - Luxusgüter: Kaufpreis bar, Unterhalt als Haushaltskosten (Schlüssel „luxus“), Wertverlust pro Jahr, Verkauf zu
 *   einem Anteil des Werts. Sie zählen mit ihrem Wert zum Vermögen und machen jedes Jahr ein wenig glücklicher.
 *   Ein Weingut wirft zusätzlich etwas ab (income, wie ein Projektgewinn).
 * - Stiftung: Ab 1 Mio. € Stiftungskapital. Das Geld gehört dir danach nicht mehr (zählt nicht zum Vermögen und wird
 *   nicht vererbt). Es wächst um 5 % und schüttet 4 % für den Zweck aus. Bringt Glück, Bekanntheit und Flags.
 * - Reichenliste: 100 erfundene Reiche je Land (fester Zufall), Vermögen nach Pareto von 300 Mio. bis 60 Mrd. €
 *   (in Landeswährung). Dein Platz ergibt sich aus deinem Vermögen.
 */

const LUX = localize(luxuryRaw, ['richFirst', 'richLast']);
export type LuxuryItem = (typeof LUX.items)[number] & { flag?: string; income?: number };
export const LUXURY_DATA = LUX;
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

export interface OwnedLuxury {
  uid: string;
  id: string;
  value: number;
  boughtAge: number;
  paid: number;
}

export interface Foundation {
  name: string;
  cause: string;
  capital: number;
  since: number;
  given: number;
}

export interface LuxuryData {
  items: OwnedLuxury[];
  nextId: number;
  foundation: Foundation | null;
  fameBonus: number;
}

export function peekLuxury(state: GameState): LuxuryData | null {
  return ((state.extra.life as { luxus?: LuxuryData } | undefined)?.luxus ?? null) as LuxuryData | null;
}
function luxury(state: GameState): LuxuryData {
  const l = life(state) as { luxus?: LuxuryData };
  l.luxus ??= { items: [], nextId: 1, foundation: null, fameBonus: 0 };
  return l.luxus;
}
export const luxuryItem = (id: string) => (LUX.items as LuxuryItem[]).find((x) => x.id === id);

export function luxuryShop(state: GameState) {
  const owned = new Set(peekLuxury(state)?.items.map((i) => i.id) ?? []);
  return (LUX.items as LuxuryItem[]).map((item) => {
    const cost = price(state, item.price);
    let reason: string | undefined;
    if (state.character.age < 18) reason = tr`ab 18`;
    else if (owned.has(item.id)) reason = tr`hast du`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { item, price: cost, upkeep: Math.round(cost * item.upkeep), eligible: !reason, reason };
  });
}

export function buyLuxury(state: GameState, id: string) {
  const o = luxuryShop(state).find((x) => x.item.id === id);
  if (!o) throw new Error('Unbekanntes Luxusgut.');
  if (!o.eligible) return { state, success: false, text: o.reason ?? '' };
  const next = clone(state);
  const d = luxury(next);
  spend(next, 'luxus', o.price);
  d.items.push({ uid: `x${d.nextId++}`, id, value: o.price, boughtAge: next.character.age, paid: o.price });
  if (o.item.flag) setFlag(next, o.item.flag, true);
  setFlag(next, 'luxus', true);
  addStat(next, 'happiness', Math.round(o.item.happiness / 2) + 2);
  const text = tr`${o.item.emoji} Gekauft: ${o.item.name} für ${formatMoney(o.price, next)}. Unterhalt etwa ${formatMoney(o.upkeep, next)} im Jahr.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function luxurySaleQuote(o: OwnedLuxury): number {
  const item = luxuryItem(o.id);
  return Math.round(o.value * (item?.sale ?? 0.7));
}

export function sellLuxury(state: GameState, uid: string) {
  const o = peekLuxury(state)?.items.find((x) => x.uid === uid);
  if (!o) return { state, success: false, text: '' };
  const next = clone(state);
  const d = luxury(next);
  const payout = luxurySaleQuote(o);
  next.character.money += payout;
  book(next, 'luxus', payout);
  d.items = d.items.filter((x) => x.uid !== uid);
  const item = luxuryItem(o.id);
  const text = tr`${item?.emoji ?? '💎'} ${item?.name ?? ''} verkauft für ${formatMoney(payout, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Stiftung

export function foundationMin(state: GameState): number {
  return price(state, LUX.foundation.min);
}

export function foundFoundation(state: GameState, cause: string, amount: number) {
  const c = LUX.causes.find((x) => x.id === cause);
  if (!c) throw new Error('Unbekannter Zweck.');
  const a = Math.round(amount);
  const d0 = peekLuxury(state);
  if (state.character.age < 18) return { state, success: false, text: tr`Eine Stiftung gründest du ab 18.` };
  if (!d0?.foundation && a < foundationMin(state)) return { state, success: false, text: tr`Eine Stiftung braucht mindestens ${formatMoney(foundationMin(state), state)}.` };
  if (a <= 0 || state.character.money < a) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  const d = luxury(next);
  spend(next, 'stiftung', a);
  let text: string;
  if (d.foundation) {
    d.foundation.capital += a;
    text = tr`🎗️ Du stockst die ${d.foundation.name} um ${formatMoney(a, next)} auf.`;
  } else {
    d.foundation = { name: tr`${next.character.lastName}-Stiftung`, cause, capital: a, since: next.character.age, given: 0 };
    text = tr`🎗️ Die ${d.foundation.name} ist gegründet: ${formatMoney(a, next)} für ${c.emoji} ${c.name}. Das Geld gehört ab jetzt der Stiftung.`;
  }
  setFlag(next, 'stifter', true);
  addStat(next, 'happiness', 6);
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Reichenliste

export interface RichEntry {
  name: string;
  source: string;
  wealth: number;
  you?: boolean;
}

/** Die 100 Reichsten im Land (erfunden, fest je Land und Leben). */
export function richList(state: GameState): RichEntry[] {
  const rng = seededRng(`reich:${world.countryId(state)}:${state.seed ?? 0}`);
  const list: RichEntry[] = [];
  const used = new Set<string>();
  for (let i = 0; i < 100; i++) {
    // Pareto: wenige sehr Reiche, viele knapp über der Grenze.
    const u = rng.next();
    const eur = Math.min(60e9, 3e8 * Math.pow(1 - u, -1 / 1.1));
    // Jeder Name nur einmal (16 × 16 Kombinationen reichen für 100).
    let name = '';
    for (let k = 0; k < 20 && (!name || used.has(name)); k++) name = `${rng.pick(LUX.richFirst)} ${rng.pick(LUX.richLast)}`;
    used.add(name);
    list.push({ name, source: rng.pick(LUX.richSources), wealth: Math.round(price(state, eur) / 1e6) * 1e6 });
  }
  return list.sort((a, b) => b.wealth - a.wealth);
}

export function richRank(state: GameState): { rank: number | null; list: RichEntry[]; gap: number } {
  const list = richList(state);
  const me = netWorth(state);
  const pos = list.findIndex((e) => me > e.wealth);
  const last = list[list.length - 1].wealth;
  if (pos < 0) return { rank: null, list, gap: Math.max(0, last - me) };
  const merged = [...list.slice(0, pos), { name: `${state.character.firstName} ${state.character.lastName}`, source: tr`du`, wealth: me, you: true }, ...list.slice(pos, 99)];
  return { rank: pos + 1, list: merged, gap: 0 };
}

// ---------------------------------------------------------------------------
// Jahreslauf

function yearLuxury(state: GameState, _content: LifeContent, _rng: Rng, age: number) {
  const d = peekLuxury(state);
  if (!d) return;
  let joy = 0;
  for (const o of d.items) {
    const item = luxuryItem(o.id);
    if (!item) continue;
    o.value = Math.max(0, Math.round(o.value * (1 - item.loss)));
    joy += item.happiness;
    if (item.income) payProject(state, 'luxus', Math.round(o.value * item.income));
  }
  // Abnehmender Nutzen: Das dritte Spielzeug freut weniger als das erste.
  if (joy > 0) addStat(state, 'happiness', Math.min(4, Math.round(Math.sqrt(joy) / 2)));
  const f = d.foundation;
  if (f) {
    f.capital = Math.round(f.capital * (1 + LUX.foundation.growth));
    const give = Math.round(f.capital * LUX.foundation.payout);
    f.capital -= give;
    f.given += give;
    addStat(state, 'happiness', 1);
    if (f.given >= price(state, 10_000_000)) setFlag(state, 'grosser_stifter', true);
    if (age % 5 === 0) {
      const c = LUX.causes.find((x) => x.id === f.cause);
      log(state, tr`🎗️ Die ${f.name} hat bisher ${formatMoney(f.given, state)} für ${c?.name ?? ''} ausgegeben.`, age);
    }
  }
  d.fameBonus = Math.round(d.fameBonus * 0.7);
  const r = richRank(state);
  if (r.rank !== null) {
    setFlag(state, 'reichenliste', true);
    if (r.rank <= 10) setFlag(state, 'top10_reich', true);
    if (r.rank === 1) setFlag(state, 'reichste_person', true);
  }
}

registerYearHook(yearLuxury);
registerHouseholdCost((state) => {
  const d = peekLuxury(state);
  if (!d) return 0;
  return d.items.reduce((sum, o) => sum + Math.round(o.value * (luxuryItem(o.id)?.upkeep ?? 0)), 0);
}, 'luxus');
registerWealth((s) => peekLuxury(s)?.items.reduce((sum, o) => sum + o.value, 0) ?? 0, 'luxus');
registerFameSource((s) => {
  const d = peekLuxury(s);
  if (!d) return 0;
  const items = d.items.reduce((sum, o) => sum + (luxuryItem(o.id)?.fame ?? 0), 0);
  const fnd = d.foundation ? 6 + Math.min(14, Math.log10(Math.max(1, d.foundation.given)) * 2) : 0;
  return Math.round(Math.min(40, items) + fnd + d.fameBonus);
});
registerLifeCondition('luxus', (s, v) => ((peekLuxury(s)?.items.length ?? 0) > 0) === !!v);
registerLifeCondition('stiftung', (s, v) => !!peekLuxury(s)?.foundation === !!v);

registerProjectKind({
  id: 'luxus',
  emoji: '💎',
  name: tr`Luxus und Stiftung`,
  pitch: tr`Yacht, Jet, Insel. Oder etwas Bleibendes.`,
  minAge: 18,
  order: 90,
  status: (s) => {
    const d = peekLuxury(s);
    if (!d || (!d.items.length && !d.foundation)) return null;
    const items = d.items.length === 1 ? tr`1 Luxusgut` : tr`${d.items.length} Luxusgüter`;
    return d.foundation ? (d.items.length ? tr`${items} · Stiftung` : tr`Stiftung`) : items;
  },
  active: (s) => {
    const d = peekLuxury(s);
    return !!d && (d.items.length > 0 || !!d.foundation);
  },
  amount: (s) => Math.max(price(s, 50_000), netWorth(s) * 0.01),
  context: (s, _def, rng): Record<string, string | number> => {
    const r = richRank(s);
    if (r.rank === null) return {};
    const others = r.list.filter((e) => !e.you).slice(0, 30);
    const rival = rng.pick(others);
    return { rivale: rival.name, platz: r.rank };
  },
  when: (s, key, v) => {
    const d = peekLuxury(s);
    switch (key) {
      case 'group': return !!d?.items.some((o) => luxuryItem(o.id)?.group === v);
      case 'minItems': return (d?.items.length ?? 0) >= Number(v);
      case 'foundation': return !!d?.foundation === !!v;
      case 'listed': return (richRank(s).rank !== null) === !!v;
      default: return undefined;
    }
  },
  fill: (_s, text, data) => text.replace(/\{rivale\}/g, String(data.rivale ?? '')).replace(/\{platz\}/g, String(data.platz ?? '')),
  fx: (s, key, v) => {
    const d = peekLuxury(s);
    if (!d) return;
    if (key === 'fame') d.fameBonus = clamp(d.fameBonus + Number(v) * 2, 0, 30);
  },
  moments: LUX.moments as unknown as ProjectMomentDef[],
});

export function luxuryYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearLuxury(next, content, rng, next.character.age));
  return next;
}
