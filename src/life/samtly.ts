/*
 * Samtly: erfundene Bezahlplattform für Erotik-Creator, erst ab 18 (volljaehrig.ts). Zustand life.samtly.
 * Drehs bringen Fans, Abos bringen jeden Jahr Geld, Sonderwünsche der Fans sind kleine Extra-Aufträge.
 * Inhalte in content/de/samtly.json, Ereignisse in events-nacht.json. Alles frech, nichts explizit.
 */
import type { GameState, Rng, StatKey } from '../core';
import raw from '../content/de/samtly.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { fameScore, registerFameSource, registerIncome, registerYearHook } from './hooks';
import { formatLifeText, partnerOf } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { ADULT_AGE, adultOk } from './volljaehrig';
import { world } from './world';
import { jahr } from './zeit';

export interface ShootDef {
  id: string; emoji: string; label: string; hint: string; skill: StatKey;
  /** Reiz 1 bis 3: mehr Fans, aber eher spricht es sich herum. */
  heat: number;
  /** Kosten in deutschen Euro. */
  cost?: number;
  /** Nur mit Beziehung (beide volljährig). */
  partner?: boolean;
  /** Ab so vielen Fans. */
  fans?: number;
  minAge?: number;
  texts: string[];
  flop: string;
}
export interface WishDef { id: string; emoji: string; text: string; pay: [number, number]; chance?: number; ok: string; fail?: string; stats?: Partial<Record<StatKey, number>> }
export interface PriceDef { id: string; label: string; price: number; reach: number }

const DATA = localize(raw) as unknown as { names: string[]; prices: PriceDef[]; shoots: ShootDef[]; wishes: WishDef[] };
export const SAMTLY_PRICES = DATA.prices;

export interface SamtlyData {
  name: string;
  since: number;
  /** Mit Maske: weniger Fans, bleibt eher geheim. */
  mask: boolean;
  price: string;
  fans: number;
  /** Laune der Fans 0 bis 100. */
  mood: number;
  shootsLeft: number;
  made: number;
  lastMade: Record<string, number>;
  earned: number;
  lastIncome: number;
  lastChange: number;
  peak: number;
  /** Das Umfeld weiß Bescheid. */
  known: boolean;
  wishes: string[];
  seenWishes: string[];
  wishesDone: number;
  studio?: boolean;
  chat?: boolean;
  closed?: number;
}

type Result = { state: GameState; success: boolean; text: string };
const FEE = 0.2;
const CHAT_SHARE = 0.15;
const STUDIO_COST = 12_000;
const STAR_FANS = 5000;

const peek = (state: GameState) => (state.extra.life as LifeData | undefined)?.samtly;
/** Laufendes Profil, sonst undefined. */
export const samtly = (state: GameState) => { const d = peek(state); return d && d.closed === undefined ? d : undefined; };
export const samtlyVisible = (state: GameState) => adultOk(state) && jahr(state) >= 2016;
export const studioCost = (state: GameState) => world.localPrice(state, STUDIO_COST);
const budget = (d: SamtlyData) => (d.studio ? 4 : 3);
const no = (state: GameState, text: string): Result => ({ state, success: false, text });

function blocker(state: GameState): string | undefined {
  if (state.character.age < ADULT_AGE) return tr`Ab ${ADULT_AGE}.`;
  if (!adultOk(state)) return tr`Gerade nicht möglich.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  return undefined;
}

function change(state: GameState, fn: (next: GameState, rng: Rng) => string): Result {
  const next = clone(state);
  const text = formatLifeText(next, withRng(next, (rng) => fn(next, rng)));
  log(next, text);
  return { state: next, success: true, text };
}

export function openSamtly(state: GameState, mask: boolean): Result {
  const b = blocker(state) ?? (samtly(state) ? tr`Dein Profil läuft schon.` : undefined);
  if (b) return no(state, b);
  return change(state, (next, rng) => {
    const old = peek(next);
    const age = next.character.age;
    life(next).samtly = {
      name: old?.name ?? rng.pick(DATA.names), since: age, mask, price: 'mittel', fans: old ? Math.round(old.fans * 0.3) : 0, mood: 60, shootsLeft: 3,
      made: old?.made ?? 0, lastMade: {}, earned: old?.earned ?? 0, lastIncome: 0, lastChange: 0, peak: old?.peak ?? 0, known: old?.known ?? false,
      wishes: [], seenWishes: old?.seenWishes ?? [], wishesDone: old?.wishesDone ?? 0, ...(old?.studio ? { studio: true } : {}),
    };
    setFlag(next, 'samtly', true);
    setFlag(next, 'ex_samtly', false);
    const name = life(next).samtly!.name;
    return old
      ? tr`🍑 Comeback auf Samtly: „${name}“ ist wieder da. Die alten Fans haben die Kerzen angelassen.`
      : tr`🍑 Dein Samtly-Profil steht. Künstlername: „${name}“. Ausweis hochgeladen, Vorhang zu, Licht an.`;
  });
}

export function closeSamtly(state: GameState): Result {
  if (!samtly(state)) return no(state, tr`Es gibt kein Profil.`);
  return change(state, (next) => {
    const d = samtly(next)!;
    d.closed = next.character.age;
    setFlag(next, 'samtly', false);
    setFlag(next, 'ex_samtly', true);
    return tr`🍑 Du hängst den Seidenmantel an den Nagel. „${d.name}“ verabschiedet sich mit einer Träne und einer Kusshand.`;
  });
}

/** Woran ein Dreh gerade scheitert. */
function shootBlock(state: GameState, d: SamtlyData, s: ShootDef): string | undefined {
  if (s.partner && !partnerOf(state)) return tr`Nur mit Beziehung.`;
  if (s.partner && (partnerOf(state)?.bond ?? 0) < 55) return tr`${partnerOf(state)!.firstName} hat darauf keine Lust.`;
  if (s.fans && d.fans < s.fans) return tr`Ab ${s.fans} Fans.`;
  if (s.minAge && state.character.age < s.minAge) return tr`Ab ${s.minAge}.`;
  if (d.shootsLeft <= 0) return tr`Dieses Jahr ist alles abgedreht.`;
  if (s.cost && state.character.money < world.localPrice(state, s.cost)) return tr`Zu teuer.`;
  return undefined;
}

/** Güte eines Drehs 0 bis 100. Dasselbe zweimal hintereinander zieht nicht. */
function quality(state: GameState, d: SamtlyData, s: ShootDef): number {
  const st = state.character.stats;
  const gap = d.lastMade[s.id] === undefined ? 9 : state.character.age - d.lastMade[s.id];
  return clamp(st[s.skill] * 0.5 + st.looks * 0.35 + (d.studio ? 12 : 0) + s.heat * 3 - (gap <= 0 ? 30 : gap === 1 ? 15 : gap === 2 ? 6 : 0), 0, 100);
}

/** So viele Fans trägt ein Dreh dieser Güte. Bekannte Gesichter ziehen viel mehr an, Erfahrung baut sich über etwa 20 Drehs auf. */
function reach(state: GameState, d: SamtlyData, q: number): number {
  const price = DATA.prices.find((p) => p.id === d.price)!;
  const fame = d.mask ? 0 : fameScore(state);
  const routine = 0.3 + Math.min(0.9, d.made * 0.045);
  return (40 + 1300 * (q / 100) ** 3) * routine * (1 + (fame / 25) ** 2) * price.reach * (d.mask ? 0.6 : 1) * (0.7 + d.mood / 200);
}

/** Chance, dass sich das Profil nach diesem Dreh herumspricht. */
const leakRisk = (d: SamtlyData, s: ShootDef) => (d.known ? 0 : (d.mask ? 0.03 : 0.12) + s.heat * (d.mask ? 0.01 : 0.05));

export interface ShootView { def: ShootDef; reason?: string; quality: number; leak: number; cost: number }
export interface WishView { def: WishDef; pay: [number, number] }
export interface SamtlyView { data: SamtlyData; budget: number; yearly: number; shoots: ShootView[]; wishes: WishView[]; star: boolean }

const wishPay = (state: GameState, d: SamtlyData, w: WishDef): [number, number] => {
  const f = 1 + Math.log10(d.fans + 1) / 2;
  return [world.localPrice(state, w.pay[0] * f), world.localPrice(state, w.pay[1] * f)];
};

function yearlyIncome(state: GameState, d: SamtlyData): number {
  const price = DATA.prices.find((p) => p.id === d.price)!;
  return Math.round(world.localPrice(state, d.fans * price.price * 12) * (1 - FEE) * (d.chat ? 1 - CHAT_SHARE : 1));
}

export function samtlyView(state: GameState): SamtlyView | null {
  const d = samtly(state);
  if (!d) return null;
  return {
    data: d, budget: budget(d), yearly: yearlyIncome(state, d), star: d.fans >= STAR_FANS,
    shoots: DATA.shoots.map((s) => ({ def: s, reason: blocker(state) ?? shootBlock(state, d, s), quality: Math.round(quality(state, d, s)), leak: Math.round(leakRisk(d, s) * 100), cost: s.cost ? world.localPrice(state, s.cost) : 0 })),
    wishes: d.wishes.flatMap((id) => { const w = DATA.wishes.find((x) => x.id === id); return w ? [{ def: w, pay: wishPay(state, d, w) }] : []; }),
  };
}

function becomeKnown(state: GameState, d: SamtlyData) {
  d.known = true;
  setFlag(state, 'samtly_bekannt', true);
}

export function shoot(state: GameState, id: string): Result {
  const d0 = samtly(state);
  const def = DATA.shoots.find((s) => s.id === id);
  const b = blocker(state) ?? (d0 && def ? shootBlock(state, d0, def) : tr`Es gibt kein Profil.`);
  if (b || !def) return no(state, b ?? '');
  return change(state, (next, rng) => {
    const d = samtly(next)!;
    const q = clamp(quality(next, d, def) + rng.int(-8, 8), 0, 100);
    if (def.cost) next.character.money -= world.localPrice(next, def.cost);
    d.shootsLeft -= 1;
    d.made += 1;
    d.lastMade[def.id] = next.character.age;
    const cap = reach(next, d, q);
    const viral = rng.chance(0.05);
    const gain = Math.round(Math.max(rng.int(3, 12), (cap - d.fans) * (0.1 + 0.05 * def.heat) * (rng.int(60, 140) / 100)) * (viral ? 2.5 : 1));
    d.fans += gain;
    d.lastChange += gain;
    d.peak = Math.max(d.peak, d.fans);
    if (d.fans >= STAR_FANS) setFlag(next, 'samtly_star', true);
    d.mood = clamp(d.mood + (q >= 35 ? rng.int(2, 7) : -4), 0, 100);
    addStat(next, 'happiness', q >= 35 ? 1 : -1);
    const partner = partnerOf(next);
    if (def.partner && partner) partner.bond = clamp(partner.bond + rng.int(-3, 5), 0, 100);
    let text = `${def.emoji} ${q >= 35 ? rng.pick(def.texts) : def.flop} ${tr`${gain} neue Fans.`}`;
    if (viral) text += ` ${tr`Das Video geht rum wie Gebäck im Büro.`}`;
    if (rng.chance(leakRisk(d, def))) {
      becomeKnown(next, d);
      text += ` ${tr`Und dann schreibt dir jemand aus deinem Umfeld: „Bist das etwa du?“ Jetzt ist es raus.`}`;
    }
    return text;
  });
}

/** Sonderwunsch eines Fans annehmen oder ablehnen. */
export function answerWish(state: GameState, id: string, accept: boolean): Result {
  const d0 = samtly(state);
  const w = DATA.wishes.find((x) => x.id === id);
  const b = blocker(state) ?? (d0?.wishes.includes(id) ? undefined : tr`Diese Anfrage ist weg.`);
  if (b || !w) return no(state, b ?? '');
  return change(state, (next, rng) => {
    const d = samtly(next)!;
    d.wishes = d.wishes.filter((x) => x !== id);
    if (!accept) {
      d.mood = clamp(d.mood - 1, 0, 100);
      return tr`${w.emoji} Du lehnst freundlich ab. Ein bisschen Würde ist auch schön.`;
    }
    d.wishesDone += 1;
    const [min, max] = wishPay(next, d, w);
    if (w.chance !== undefined && !rng.chance(w.chance)) {
      d.mood = clamp(d.mood - 3, 0, 100);
      addStat(next, 'happiness', -2);
      return `${w.emoji} ${w.fail ?? w.ok}`;
    }
    const pay = Math.round(rng.int(min, max) * 0.75);
    next.character.money += pay;
    d.earned += pay;
    d.mood = clamp(d.mood + 3, 0, 100);
    for (const [k, v] of Object.entries(w.stats ?? {}) as [StatKey, number][]) addStat(next, k, v);
    return `${w.emoji} ${w.ok} ${tr`${formatMoney(pay, next)} nach Steuern.`}`;
  });
}

export function setSamtlyPrice(state: GameState, price: string): Result {
  if (!samtly(state) || !DATA.prices.some((p) => p.id === price)) return no(state, '');
  const next = clone(state);
  samtly(next)!.price = price;
  return { state: next, success: true, text: '' };
}

/** Maske abnehmen: mehr Fans, dafür weiß es bald jeder. */
export function unmask(state: GameState): Result {
  if (!samtly(state)?.mask || blocker(state)) return no(state, blocker(state) ?? '');
  return change(state, (next, rng) => {
    const d = samtly(next)!;
    d.mask = false;
    const gain = Math.round(d.fans * 0.4) + rng.int(5, 30);
    d.fans += gain;
    becomeKnown(next, d);
    return tr`🎭 Du nimmst die Maske ab. ${gain} neue Fans, 41 Nachrichten von früheren Mitschülern.`;
  });
}

export function buySamtly(state: GameState, what: 'studio' | 'chat'): Result {
  const d0 = samtly(state);
  const cost = studioCost(state);
  if (!d0 || blocker(state)) return no(state, blocker(state) ?? '');
  if (what === 'studio' && (d0.studio || state.character.money < cost)) return no(state, tr`Zu teuer.`);
  return change(state, (next) => {
    const d = samtly(next)!;
    if (what === 'studio') {
      next.character.money -= cost;
      d.studio = true;
      d.shootsLeft += 1;
      return tr`🎥 Das Gästezimmer ist jetzt ein Studio: Samtvorhang, Ringlicht, abschließbare Tür. Die Tür war die beste Idee.`;
    }
    d.chat = !d.chat;
    return d.chat
      ? tr`💬 Ab jetzt flirtet ein Chat-Team in deinem Namen. Es besteht aus Günther, 58.`
      : tr`💬 Du schreibst wieder selbst. Günther fehlt den Fans jetzt schon.`;
  });
}

// ---------------------------------------------------------------------------
// Jahreslauf und Verbindungen

registerIncome((state, _rng, age) => {
  const d = samtly(state);
  if (!d) return 0;
  d.lastIncome = 0;
  if (hasFlag(state, 'inHaft')) return 0;
  const sum = Math.round(yearlyIncome(state, d) * (d.shootsLeft < budget(d) ? 1 : 0.4));
  if (sum < 1) return 0;
  d.lastIncome = sum;
  d.earned += sum;
  log(state, tr`🍑 Samtly-Abos: ${formatMoney(sum, state)} (brutto).`, age);
  return sum;
});

registerYearHook((state, _content, rng) => {
  const d = samtly(state);
  if (!d) return;
  const active = d.shootsLeft < budget(d);
  const before = d.fans;
  const loss = hasFlag(state, 'inHaft') ? 0.7 : active ? clamp(0.3 - d.mood / 500 - (d.chat ? 0.06 : 0), 0.05, 0.4) : 0.5;
  d.fans = Math.round(d.fans * (1 - loss));
  d.lastChange = d.fans - before;
  d.mood = clamp(Math.round(d.mood + (55 - d.mood) * 0.2 + (d.chat ? 6 : 0) - (active ? 0 : 15)), 0, 100);
  d.shootsLeft = budget(d);
  const open = DATA.wishes.filter((w) => !d.seenWishes.includes(w.id));
  if (open.length < 3) d.seenWishes = [];
  const pool = open.length < 3 ? [...DATA.wishes] : open;
  d.wishes = [];
  for (let i = 0; i < 1 + Number(d.fans >= 100) + Number(d.fans >= 1000) && pool.length; i++) d.wishes.push(pool.splice(rng.int(0, pool.length - 1), 1)[0].id);
  d.seenWishes.push(...d.wishes);
});

// Ohne Maske macht ein großes Profil selbst bekannt, höchstens bis zur Lokalprominenz.
registerFameSource((state) => { const d = samtly(state); return d && !d.mask && d.known ? clamp((Math.log10(d.fans + 1) - 1.5) * 13, 0, 36) : 0; });

/** Bedingung: laufendes Profil mit so vielen Fans { min, max }. */
registerLifeCondition('samtlyFans', (s, v) => { const d = samtly(s); const r = v as { min?: number; max?: number }; return !!d && d.fans >= (r.min ?? 0) && d.fans <= (r.max ?? Infinity); });
/** Effekt: Fans in Prozent ändern. */
registerLifeEffect('samtlyFansPct', () => (s, v) => { const d = samtly(s); if (d) d.fans = Math.max(0, Math.round(d.fans * (1 + Number(v) / 100))); });
/** Effekt: Profil schließen oder das Umfeld einweihen. */
registerLifeEffect('samtlyClose', () => (s) => { const d = samtly(s); if (d) { d.closed = s.character.age; setFlag(s, 'samtly', false); setFlag(s, 'ex_samtly', true); } });
registerLifeEffect('samtlyKnown', () => (s) => { const d = samtly(s); if (d) becomeKnown(s, d); });

registerMetric('samtlyFans', (c) => peek(c.state)?.peak ?? 0);
registerMetric('samtlyWishes', (c) => peek(c.state)?.wishesDone ?? 0);
registerMetric('samtlyShoots', (c) => peek(c.state)?.made ?? 0);
