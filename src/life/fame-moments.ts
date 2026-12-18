import type { GameState, Rng } from '../core';
import { advisorTier } from './hooks';
import { partnerOf } from './people';
import { percent } from './random';
import {
  applyFameFx,
  brandDef,
  FAME,
  fakeFollowers,
  fame,
  hasKids,
  isCreatorJob,
  momentAmount,
  peekFame,
  platformDef,
  totalFollowers,
  type FameData,
  type MomentDef,
  type MomentOption,
  type MomentWhen,
} from './fame-state';
import type { MarketPrompt } from './prompts';
import { clamp, clone, formatMoney, log, withRng } from './util';
import { tr } from '../i18n';

/*
 * Ruhm-Momente: Shitstorm, Paparazzi, Talkshow, Reality-Show, Buchvertrag, Stalker … (content/de/fame.json → moments).
 * Höchstens einer pro Jahr, Chance 12 % + Bekanntheit / 220 (mit Account oder Bekanntheit ab 10).
 * Ein Shitstorm kann auch direkt nach einem riskanten Post kommen, eine Schlagzeile nach einer Verurteilung.
 *
 * Jede Antwort mit Zufall zeigt ihre Chance. Die Chance ist echt: genau so wird gewürfelt.
 * Wertproben: Chance = 50 % + (Wert − min) / 50, begrenzt auf 8 % bis 92 % (wie in den Szenen).
 * Antworten mit adv erscheinen nur mit angestelltem Berater; jede Stufe über 1 bringt 10 Prozentpunkte.
 * Unbeantwortet gilt beim nächsten Altern defaultIndex.
 */

const COOLDOWN = 5;
const REPEAT_DAMPING = 0.35;

export function famePrompt(state: GameState): MarketPrompt | null {
  return peekFame(state)?.prompt ?? null;
}

function momentFits(state: GameState, f: FameData, w: MomentWhen | undefined): boolean {
  if (!w) return true;
  const age = state.character.age;
  if (w.minFame !== undefined && f.fame < w.minFame) return false;
  if (w.maxFame !== undefined && f.fame > w.maxFame) return false;
  if (w.minFollowers !== undefined && totalFollowers(f) < w.minFollowers) return false;
  if (w.minImage !== undefined && f.image < w.minImage) return false;
  if (w.maxImage !== undefined && f.image > w.maxImage) return false;
  if (w.minAge !== undefined && age < w.minAge) return false;
  if (w.maxAge !== undefined && age > w.maxAge) return false;
  if (w.partner !== undefined && !!partnerOf(state) !== w.partner) return false;
  if (w.kids !== undefined && hasKids(state) !== w.kids) return false;
  if (w.deal !== undefined && f.deals.length > 0 !== w.deal) return false;
  if (w.dubiousDeal !== undefined && f.deals.some((d) => brandDef(d.brandId)?.dubious) !== w.dubiousDeal) return false;
  if (w.fake !== undefined && fakeFollowers(f) > 0 !== w.fake) return false;
  if (w.maxSecurity !== undefined && f.security > w.maxSecurity) return false;
  if (w.managed !== undefined && f.management !== w.managed) return false;
  if (w.minPeakFame !== undefined && f.peakFame < w.minPeakFame) return false;
  if (w.creatorJob !== undefined && isCreatorJob(state) !== w.creatorJob) return false;
  return true;
}

function visibleOptions(state: GameState, def: MomentDef): number[] {
  return def.options.map((o, i) => (o.adv && advisorTier(state, o.adv) <= 0 ? -1 : i)).filter((i) => i >= 0);
}

export function momentOptionChance(state: GameState, o: MomentOption): number | null {
  const adv = o.adv ? Math.max(0, advisorTier(state, o.adv) - 1) * 0.1 : 0;
  if (o.check) return clamp(0.5 + (state.character.stats[o.check.stat] - o.check.min) / 50 + adv, 0.08, 0.92);
  if (o.chance !== undefined) return clamp(o.chance + adv, 0.02, 0.95);
  return null;
}

const STAT_NAME: Record<string, string> = { smarts: tr`Intelligenz`, looks: tr`Aussehen`, happiness: tr`Glück`, fitness: tr`Fitness`, health: tr`Gesundheit` };

function allMoments(): MomentDef[] {
  return [...FAME.moments, FAME.convicted];
}

function momentById(id: string): MomentDef | undefined {
  return allMoments().find((m) => m.id === id);
}

interface MomentCtx {
  platform?: string;
  brand?: string;
}

function makePrompt(state: GameState, f: FameData, def: MomentDef, rng: Rng, ctx: MomentCtx = {}): MarketPrompt {
  const amount = def.amount ? momentAmount(state, f, def.amount.min) : 0;
  const idx = visibleOptions(state, def);
  const biggest = Object.entries(f.accounts).sort((a, b) => b[1].followers - a[1].followers)[0]?.[0];
  const platform = ctx.platform ?? biggest;
  const brandId = ctx.brand ?? f.deals.find((d) => brandDef(d.brandId)?.dubious)?.brandId ?? f.deals[0]?.brandId;
  const data: Record<string, number | string> = { amount, idx: idx.join(','), platform: platform ?? '', brand: brandId ?? '' };
  return {
    kind: `fame:${def.id}`,
    emoji: def.emoji,
    title: fill(state, def.title, data),
    text: fill(state, rng.pick(def.text), data),
    options: idx.map((i) => {
      const o = def.options[i];
      const p = momentOptionChance(state, o);
      const by = o.check ? STAT_NAME[o.check.stat] : undefined;
      return {
        label: fill(state, o.label, data),
        ...(p !== null ? { chance: percent(p) } : {}),
        ...(o.hint || by ? { hint: o.hint ? fill(state, o.hint, data) : tr`Hängt an ${by}` } : {}),
      };
    }),
    defaultIndex: Math.max(0, idx.indexOf(def.defaultIndex)),
    data,
  };
}

function fill(state: GameState, text: string, data: Record<string, number | string>): string {
  const plat = data.platform ? platformDef(String(data.platform)) : undefined;
  const brand = data.brand ? brandDef(String(data.brand)) : undefined;
  const money = Number(data.amount) || 0;
  return text
    .replace(/\{plattform\}/g, plat ? `${plat.emoji} ${plat.name}` : tr`Social Media`)
    .replace(/\{marke\}/g, brand ? `${brand.emoji} ${brand.name}` : tr`deiner Marke`)
    .replace(/\{partner\}/g, partnerOf(state)?.firstName ?? tr`deiner Begleitung`)
    .replace(/\{name\}/g, state.character.firstName)
    .replace(/\{betrag\}/g, formatMoney(money, state));
}

/** Löst die offene Entscheidung auf. Verändert state. */
function resolve(state: GameState, rng: Rng, index: number): string {
  const f = peekFame(state);
  const p = f?.prompt;
  if (!f || !p) return '';
  f.prompt = null;
  const def = momentById(p.kind.replace(/^fame:/, ''));
  if (!def) return '';
  const idx = String(p.data.idx ?? '').split(',').filter(Boolean).map(Number);
  const o = def.options[idx[index] ?? -1];
  if (!o) return '';
  const chance = momentOptionChance(state, o);
  const ok = chance === null ? true : rng.chance(chance);
  const amount = Number(p.data.amount) || 0;
  const extra = applyFameFx(state, f, ok ? o.ok : o.fail ?? o.ok, amount);
  const reply = fill(state, ok ? o.reply : o.replyFail ?? o.reply, p.data);
  return [`${def.emoji} ${reply}`, ...extra].join(' ');
}

/** Spieler beantwortet den offenen Ruhm-Moment. */
export function answerFamePrompt(state: GameState, index: number) {
  const next = clone(state);
  if (!famePrompt(next)) throw new Error('Gerade steht keine Entscheidung an.');
  const text = withRng(next, (rng) => resolve(next, rng, index));
  if (text) log(next, text);
  return { state: next, success: true, text };
}

/** Im Jahreslauf: offene Entscheidung vom Vorjahr mit Standard auflösen. */
export function resolvePendingFamePrompt(state: GameState, rng: Rng, age: number) {
  const p = peekFame(state)?.prompt;
  if (!p) return;
  const text = resolve(state, rng, p.defaultIndex);
  if (text) log(state, text, age);
}

/** Einen bestimmten Moment öffnen (z. B. Shitstorm nach einem Post). Ersetzt keinen offenen Moment. */
export function openMoment(state: GameState, rng: Rng, id: string, ctx: MomentCtx = {}): boolean {
  const f = fame(state);
  const def = momentById(id);
  if (!def || f.prompt) return false;
  f.momentAges[id] = state.character.age;
  f.momentCounts[id] = (f.momentCounts[id] ?? 0) + 1;
  f.prompt = makePrompt(state, f, def, rng, ctx);
  return true;
}

/** Im Jahreslauf: vielleicht einen Moment würfeln. */
export function rollFameMoment(state: GameState, rng: Rng, age: number) {
  const f = peekFame(state);
  if (!f || f.prompt || !state.character.alive) return;
  if (!Object.keys(f.accounts).length && f.fame < 10) return;
  if (!rng.chance(0.12 + f.fame / 220)) return;
  const pool = FAME.moments.filter((m) => (m.weight ?? 1) > 0 && age - (f.momentAges[m.id] ?? -99) >= COOLDOWN && momentFits(state, f, m.when));
  if (!pool.length) return;
  const weights = pool.map((m) => (m.weight ?? 1) * Math.pow(REPEAT_DAMPING, f.momentCounts[m.id] ?? 0));
  const m = pool[rng.weightedIndex(weights)];
  openMoment(state, rng, m.id);
}

/** Passt der Moment gerade? (für Tests und die Anzeige) */
export function fameMomentFits(state: GameState, id: string): boolean {
  const f = peekFame(state);
  const def = momentById(id);
  return !!f && !!def && momentFits(state, f, def.when);
}

/** Für Tests: einen bestimmten Moment erzwingen (ersetzt einen offenen). */
export function forceFameMoment(state: GameState, id: string): GameState {
  const next = clone(state);
  const f = fame(next);
  const def = momentById(id);
  if (!def) throw new Error(`Unbekannter Moment "${id}".`);
  f.prompt = null;
  withRng(next, (rng) => {
    f.prompt = makePrompt(next, f, def, rng);
  });
  return next;
}

export function fameMomentIds(): string[] {
  return allMoments().map((m) => m.id);
}
