import type { GameState, Rng, StatKey } from '../core';
import { businessDef, businessLog, currentBusiness, localFactors, staffWage, type Business, type BusinessDef, type BusinessPlan } from './business';
import { offerDef, PRICE_MAX, PRICE_MIN } from './business-market';
import { buyerPrompt, saleOffer, sellBusinessFor } from './business-finance';
import { applyEquity, keyLeaves } from './business-team';
import { pickOptions, poolIndex, settleWindow, type MarketPrompt } from './prompts';
import { percent } from './random';
import type { LifeContent } from './types';
import { registerLifeEffect } from './rules';
import { addStat, clamp, clone, formatMoney, setFlag, withRng } from './util';
import { oneDot, tr } from '../i18n';

/*
 * Firmen-Ereignisse: höchstens eines pro Jahr (Chance 65 %), passend zu Branche, Größe und Lage der Firma.
 * Texte und Folgen in content/de/events-business.json, Logik hier. Dazu kommen Momente, die mit echten Beträgen rechnen
 * (Übernahmeangebot), direkt im Code.
 *
 * Jede Antwort mit Zufall zeigt ihre Chance. Die Chance ist echt: genau so wird gewürfelt.
 * Wertproben: Chance = 50 % + (Wert − min) / 50, begrenzt auf 8 % bis 92 % (wie in den Szenen).
 * Unbeantwortet gilt beim nächsten Altern defaultIndex.
 */

export interface BizEffects {
  quality?: number;
  brand?: number;
  morale?: number;
  /** Vielfaches von {betrag}: negativ zahlen, positiv einnehmen. */
  cash?: number;
  staffPct?: number;
  reachPct?: number;
  debtPct?: number;
  /** Zinsaufschlag in Prozentpunkten / 100. */
  rate?: number;
  keyLeaves?: boolean;
  keyLoyalty?: number;
  keySalaryPct?: number;
  keyEquity?: number;
  /** Börsenstimmung. */
  sentiment?: number;
  /** Du wirst als Geschäftsführung abgelöst. */
  ousted?: boolean;
  happiness?: number;
  health?: number;
  smarts?: number;
  /** Frische aller Angebote. */
  fresh?: number;
  /** Stärke des stärksten Rivalen. */
  rival?: number;
  /** Trubel. */
  strain?: number;
  /** Alle Preise mal diesen Faktor. */
  price?: number;
  flag?: string;
  /** Dieses Ereignis folgt sicher im nächsten Jahr. */
  next?: string;
}

export interface BizOptionDef {
  label: string;
  hint?: string;
  chance?: number;
  check?: { stat?: StatKey; company?: 'quality' | 'brand' | 'morale'; min: number };
  ok: BizEffects;
  fail?: BizEffects;
  reply: string;
  replyFail?: string;
  /** Jahresplan dauerhaft ändern (z. B. Preise senken). wageLevel/payout addieren bzw. setzen. */
  plan?: { price?: BusinessPlan['price']; wageLevel?: number; payout?: number };
  amountOverride?: BizAmount;
}

export interface BizAmount {
  revenue?: number;
  debt?: number;
  keySalary?: number;
  staffWage?: number;
  /** Mindestbetrag in deutschen Euro. */
  min: number;
}

export interface BizWhen {
  types?: string[];
  sectors?: string[];
  scalable?: boolean;
  notScalable?: boolean;
  minStaff?: number;
  minQuality?: number;
  maxQuality?: number;
  maxMorale?: number;
  minRevenue?: number;
  minYears?: number;
  hasKey?: boolean;
  hasDebt?: boolean;
  hasInvestors?: boolean;
  ownershipBelow?: number;
  public?: boolean;
  /** Kommt nur als Folge eines anderen Ereignisses (next). */
  chain?: boolean;
  /** Zwischenfall: kommt nicht im Jahreslauf, sondern sofort nach einem Zug, wenn viel Trubel herrscht. */
  incident?: boolean;
  hasRival?: boolean;
  minRival?: number;
  minStrain?: number;
  minShare?: number;
  minOffers?: number;
  /** Letztes Jahr ausverkauft bzw. auf Resten sitzen geblieben. */
  soldOut?: boolean;
  leftover?: boolean;
  /** Wichtigstes Angebot läuft laut Trend heiß (true) oder schlecht (false). */
  hot?: boolean;
}

export interface BizEventDef {
  id: string;
  emoji: string;
  title: string;
  weight?: number;
  when?: BizWhen;
  amount?: BizAmount;
  text: string;
  options: BizOptionDef[];
  defaultIndex: number;
}

export const BIZ_EVENT_CHANCE = 0.65;
const COOLDOWN = 4;

function events(content: LifeContent): BizEventDef[] {
  return content.business?.events ?? [];
}

export function businessPrompt(state: GameState): MarketPrompt | null {
  return currentBusiness(state)?.prompt ?? null;
}

const topRival = (b: Business) => [...(b.market?.rivals ?? [])].sort((x, y) => y.power - x.power)[0];
const topProduct = (b: Business) => [...(b.lineup ?? [])].sort((x, y) => (y.last?.revenue ?? 0) - (x.last?.revenue ?? 0))[0];

function fits(state: GameState, def: BusinessDef, b: Business, w: BizWhen | undefined): boolean {
  if (!w) return true;
  const { k } = localFactors(state);
  if (w.types && !w.types.includes(def.id)) return false;
  if (w.sectors && !w.sectors.includes(def.sector)) return false;
  if (w.scalable && !def.scalable) return false;
  if (w.notScalable && def.scalable) return false;
  if (w.minStaff !== undefined && b.staff < w.minStaff) return false;
  if (w.minQuality !== undefined && b.quality < w.minQuality) return false;
  if (w.maxQuality !== undefined && b.quality > w.maxQuality) return false;
  if (w.maxMorale !== undefined && b.morale > w.maxMorale) return false;
  if (w.minRevenue !== undefined && b.lastRevenue < w.minRevenue * k) return false;
  if (w.minYears !== undefined && state.character.age - b.foundedAge < w.minYears) return false;
  if (w.hasKey && !b.team.length) return false;
  if (w.hasDebt && b.debt <= 0) return false;
  if (w.hasInvestors && !b.investors.length) return false;
  if (w.ownershipBelow !== undefined && b.ownership >= w.ownershipBelow) return false;
  if (w.public !== undefined && !!b.listed !== w.public) return false;
  if (w.chain) return false;
  const rival = topRival(b);
  if ((w.hasRival || w.minRival !== undefined) && (!rival || rival.power < (w.minRival ?? 0))) return false;
  if (w.minStrain !== undefined && (b.strain ?? 0) < w.minStrain) return false;
  if (w.minShare !== undefined && (b.market?.share ?? 0) < w.minShare) return false;
  if (w.minOffers !== undefined && (b.lineup?.length ?? 1) < w.minOffers) return false;
  if (w.soldOut && !((b.report?.missed ?? 0) > b.lastRevenue * 0.2)) return false;
  if (w.leftover && !((b.report?.wasted ?? 0) > b.lastRevenue * 0.04)) return false;
  if (w.hot !== undefined) {
    const t = b.market?.trends[topProduct(b)?.id ?? ''];
    if (!t || (w.hot ? t.now < 1.3 : t.now > 0.75)) return false;
  }
  if (b.ousted && w.ownershipBelow === undefined && !w.public) return false;
  return true;
}

function amountOf(state: GameState, def: BusinessDef, b: Business, a: BizAmount | undefined): number {
  if (!a) return 0;
  const { k, kw } = localFactors(state);
  const key = b.team[0];
  const v = Math.max(
    a.min * k,
    (a.revenue ?? 0) * b.lastRevenue,
    (a.debt ?? 0) * b.debt,
    (a.keySalary ?? 0) * (key?.salary ?? 0),
    (a.staffWage ?? 0) * b.staff * staffWage(def, b, kw),
  );
  const mag = Math.pow(10, Math.max(2, Math.floor(Math.log10(Math.max(1, v))) - 1));
  return Math.round(v / mag) * mag;
}

export function optionChance(state: GameState, b: Business, o: BizOptionDef): number | null {
  if (o.check) {
    const v = o.check.company ? b[o.check.company] : state.character.stats[o.check.stat ?? 'smarts'];
    return clamp(0.5 + (v - o.check.min) / 50, 0.08, 0.92);
  }
  return o.chance ?? null;
}

const STAT_NAME: Record<string, string> = { smarts: tr`Intelligenz`, looks: tr`Aussehen`, happiness: tr`Glück`, quality: tr`Qualität`, brand: tr`Bekanntheit`, morale: tr`Stimmung` };

type MarketNames = { rivale: string; angebot: string };
const marketNames = (def: BusinessDef, b: Business): MarketNames => ({ rivale: topRival(b)?.name ?? tr`die Konkurrenz`, angebot: topProduct(b) ? offerDef(def, topProduct(b).id).name : def.name });
const fillMarket = (t: string, n: MarketNames) => t.replace(/\{rivale\}/g, n.rivale).replace(/\{angebot\}/g, n.angebot);

function makePrompt(state: GameState, _content: LifeContent, def: BusinessDef, b: Business, e: BizEventDef, rng: Rng): MarketPrompt {
  const amount = amountOf(state, def, b, e.amount);
  const key = b.team.length ? rng.pick(b.team) : undefined;
  const names = marketNames(def, b);
  const fill = (t: string, amt = amount) => oneDot(fillMarket(t, names).replace(/\{firma\}/g, b.name).replace(/\{betrag\}/g, formatMoney(amt, state)).replace(/\{key\}/g, key?.name ?? tr`Jemand`));
  const amounts: number[] = [];
  const idx = pickOptions(state, `biz/${e.id}`, e.options, e.options.map((_, i) => i), e.defaultIndex);
  return {
    kind: `biz:${e.id}`,
    emoji: e.emoji,
    title: fill(e.title),
    text: fill(e.text),
    options: idx.map((i) => {
      const o = e.options[i];
      const amt = o.amountOverride ? amountOf(state, def, b, o.amountOverride) : amount;
      amounts[i] = amt;
      const p = optionChance(state, b, o);
      const by = o.check ? STAT_NAME[o.check.company ?? o.check.stat ?? 'smarts'] : undefined;
      return {
        label: fill(o.label, amt),
        ...(p !== null ? { chance: percent(p) } : {}),
        ...(o.hint || by ? { hint: o.hint ?? tr`Hängt an ${by}` } : {}),
      };
    }),
    defaultIndex: Math.max(0, idx.indexOf(e.defaultIndex)),
    data: { amount, idx: idx.join(','), ...names, key: key?.id ?? '', ...Object.fromEntries(idx.map((i) => [`a${i}`, amounts[i]])) },
  };
}

function applyEffects(state: GameState, content: LifeContent, b: Business, fx: BizEffects, amount: number, keyId: string): string[] {
  const extra: string[] = [];
  if (fx.quality) b.quality = clamp(b.quality + fx.quality, 0, 100);
  if (fx.brand) b.brand = clamp(b.brand + fx.brand, 0, 100);
  if (fx.morale) b.morale = clamp(b.morale + fx.morale, 0, 100);
  if (fx.cash) b.cash += Math.round(amount * fx.cash);
  if (fx.staffPct) b.staff = Math.max(0, Math.round(b.staff * (1 + fx.staffPct / 100)));
  if (fx.reachPct) {
    const def = businessDef(content, b.id);
    b.reach = clamp(b.reach * (1 + fx.reachPct / 100), 1, def?.maxReach ?? 100);
  }
  if (fx.debtPct) b.debt = Math.max(0, Math.round(b.debt * (1 + fx.debtPct / 100)));
  if (fx.rate) b.rate = Math.round((b.rate + fx.rate) * 1000) / 1000;
  const key = b.team.find((p) => p.id === keyId) ?? b.team[0];
  if (key && fx.keyLoyalty) key.loyalty = clamp(key.loyalty + fx.keyLoyalty, 0, 100);
  if (key && fx.keySalaryPct) key.salary = Math.round(key.salary * (1 + fx.keySalaryPct / 100));
  if (key && fx.keyEquity) applyEquity(b, key, fx.keyEquity);
  if (fx.keyLeaves) keyLeaves(b, key?.id);
  if (fx.sentiment && b.listed) b.listed.sentiment = clamp(b.listed.sentiment * (1 + fx.sentiment), 0.3, 3);
  if (fx.ousted) b.ousted = true;
  if (fx.fresh) for (const p of b.lineup ?? []) p.fresh = clamp(p.fresh + fx.fresh, 15, 100);
  const rival = topRival(b);
  if (fx.rival && rival) rival.power = clamp(rival.power + fx.rival, 5, 95);
  if (fx.strain) b.strain = clamp((b.strain ?? 0) + fx.strain, 0, 100);
  if (fx.price) for (const p of b.lineup ?? []) p.price = Math.round(clamp(p.price * fx.price, PRICE_MIN, PRICE_MAX) * 100) / 100;
  if (fx.flag) setFlag(state, fx.flag, true);
  if (fx.next) b.queued = fx.next;
  for (const s of ['happiness', 'health', 'smarts'] as const) if (fx[s]) addStat(state, s, fx[s]!);
  return extra;
}

/** Folgen für die eigene Firma aus Ereignissen und Fenstern: { "firma": { "morale": 5, "quality": 2 } }. Ohne Firma passiert nichts. */
registerLifeEffect('firma', (content) => (s, v) => {
  const b = currentBusiness(s);
  if (b) applyEffects(s, content, b, v as BizEffects, 0, '');
});

/** Löst die offene Firmen-Entscheidung auf. Verändert state. */
function resolve(state: GameState, content: LifeContent, rng: Rng, index: number): string {
  const b = currentBusiness(state);
  const p = b?.prompt;
  if (!b || !p) return '';
  b.prompt = null;
  if (p.kind === 'kaufangebot') {
    return settleWindow(state, content, rng, p, index, (i) => (i === 0 ? sellBusinessFor(state, b, Number(p.data.price)) : tr`🙅 Du lehnst das Angebot für ${b.name} ab.`));
  }
  const e = events(content).find((x) => `biz:${x.id}` === p.kind);
  if (!e) return '';
  const at = poolIndex(p, index);
  const o = e.options[at];
  if (!o) return '';
  const chance = optionChance(state, b, o);
  const ok = chance === null ? true : rng.chance(chance);
  const amount = Number(p.data[`a${at}`] ?? p.data.amount) || 0;
  applyEffects(state, content, b, ok ? o.ok : o.fail ?? o.ok, amount, String(p.data.key ?? ''));
  if (o.plan) {
    // Preise gelten je Angebot: günstiger oder teurer als bisher.
    const f = o.plan.price === 'guenstig' ? 0.9 : o.plan.price === 'premium' ? 1.12 : 1;
    if (o.plan.price) applyEffects(state, content, b, { price: f }, 0, '');
    if (o.plan.wageLevel) b.plan.wageLevel = clamp(Math.round((b.plan.wageLevel + o.plan.wageLevel) * 100) / 100, 0.85, 1.3);
    if (o.plan.payout !== undefined) b.plan.payout = o.plan.payout;
  }
  const key = b.team.find((x) => x.id === p.data.key)?.name ?? tr`Die Person`;
  const names = { rivale: String(p.data.rivale ?? ''), angebot: String(p.data.angebot ?? '') };
  const reply = fillMarket(ok ? o.reply : o.replyFail ?? o.reply, names).replace(/\{betrag\}/g, formatMoney(amount, state)).replace(/\{key\}/g, key).replace(/\{firma\}/g, b.name);
  return `${e.emoji} ${oneDot(reply)}`;
}

/** Im Jahreslauf: offene Entscheidung vom Vorjahr mit Standard auflösen. */
export function resolvePendingBusinessPrompt(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const b = currentBusiness(state);
  if (!b?.prompt) return;
  const text = resolve(state, content, rng, b.prompt.defaultIndex);
  const after = currentBusiness(state);
  if (text && after) businessLog(state, after, text, age);
}

/** Im Jahreslauf: vielleicht eine neue Firmen-Entscheidung würfeln. */
export function rollBusinessEvent(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const nb = currentBusiness(state);
  if (!nb || nb.prompt) return;
  const def = businessDef(content, nb.id);
  if (!def) return;

  // Fortsetzung einer Geschichte vom Vorjahr.
  const follow = nb.queued && events(content).find((e) => e.id === nb.queued);
  delete nb.queued;
  if (follow) {
    nb.prompt = makePrompt(state, content, def, nb, follow, rng);
    return;
  }

  // Übernahmeangebot: wächst die Firma stark, klopfen Käufer von selbst an.
  if (!nb.listed && nb.valuation > 0 && nb.growth > 0.3 && nb.lastRevenue > 0 && age - (nb.promptAges?.kaufangebot ?? -99) >= 3 && rng.chance(0.25)) {
    (nb.promptAges ??= {}).kaufangebot = age;
    nb.prompt = buyerPrompt(state, nb, saleOffer(nb, rng), rng.pick([tr`Ein großer Konzern`, tr`Ein ausländischer Konkurrent`, tr`Ein Finanzinvestor`]));
    return;
  }

  if (!rng.chance(BIZ_EVENT_CHANCE)) return;
  const ages = (nb.promptAges ??= {});
  const pool = events(content).filter((e) => age - (ages[e.id] ?? -99) >= COOLDOWN && !e.when?.incident && fits(state, def, nb, e.when));
  if (!pool.length) return;
  const e = pool[rng.weightedIndex(pool.map((x) => (x.weight ?? 1) * (x.when?.types || x.when?.sectors ? 1.5 : 1)))];
  ages[e.id] = age;
  nb.prompt = makePrompt(state, content, def, nb, e, rng);
}

/** Nach einem Zug: Bei viel Trubel geht mit dieser Chance sofort etwas schief und will entschieden werden. */
export function rollIncident(state: GameState, content: LifeContent, b: Business, risk: number, rng: Rng): boolean {
  if (b.prompt || !rng.chance(risk)) return false;
  const def = businessDef(content, b.id);
  if (!def) return false;
  const ages = (b.promptAges ??= {});
  const pool = events(content).filter((e) => e.when?.incident && fits(state, def, b, e.when));
  const oldest = Math.min(...pool.map((e) => ages[e.id] ?? -99));
  const fresh = pool.filter((e) => (ages[e.id] ?? -99) <= oldest + 1);
  if (!fresh.length) return false;
  const e = rng.pick(fresh);
  ages[e.id] = state.character.age;
  b.prompt = makePrompt(state, content, def, b, e, rng);
  return true;
}

/** Spieler beantwortet die offene Firmen-Entscheidung. */
export function answerBusinessPrompt(state: GameState, content: LifeContent, index: number) {
  const next = clone(state);
  const b = currentBusiness(next);
  if (!b?.prompt) throw new Error('Gerade steht keine Firmen-Entscheidung an.');
  const text = withRng(next, (rng) => resolve(next, content, rng, index));
  const after = currentBusiness(next);
  if (text && after) businessLog(next, after, text);
  return { state: next, success: true, text };
}

/** Für Tests: ein bestimmtes Ereignis erzwingen. */
export function forceBusinessEvent(state: GameState, content: LifeContent, id: string): GameState {
  const next = clone(state);
  const b = currentBusiness(next);
  const def = b && businessDef(content, b.id);
  const e = events(content).find((x) => x.id === id);
  if (!b || !def || !e) throw new Error(`Ereignis "${id}" nicht möglich.`);
  withRng(next, (rng) => {
    b.prompt = makePrompt(next, content, def, b, e, rng);
  });
  return next;
}

export function businessEventFits(state: GameState, content: LifeContent, id: string): boolean {
  const b = currentBusiness(state);
  const def = b && businessDef(content, b.id);
  const e = events(content).find((x) => x.id === id);
  return !!(b && def && e && (e.when?.chain || fits(state, def, b, e.when)));
}
