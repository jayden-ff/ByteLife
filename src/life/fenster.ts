import promptsRaw from '../content/de/prompts.json';
import { applyEffects, pickPool, SHOWN, type Effects, type GameState, type StatKey } from '../core';
import { localize, tr } from '../i18n';
import { book } from './hooks';
import { poolIndex, registerWindowPools, type MarketPrompt, type PromptOption } from './prompts';
import { percent } from './random';
import { lifeEffectHandlers } from './rules';
import { clamp, formatMoney } from './util';

/*
 * Antwort-Pools für Fenster, deren Antworten fest im Code stehen (Börsencrash, Steuerprüfung, Klage, Vertrag, Koalition …).
 * Daten: content/de/prompts.json. Nach dem Erzeugen mischt widen() Zusatzantworten in das Fenster, settle() löst sie auf.
 * Mit "as" tut eine Zusatzantwort genau das, was eine feste Antwort tut (Nummer oder Name aus data.ids) und zählt als
 * derselbe Zweig: So bleibt jede wichtige Entscheidung möglich, sieht aber jedes Mal anders aus. Die Standardantwort
 * und die Antwort des eigenen Beraters (data.rat) stehen immer da.
 * "pay" bucht einen Anteil des Betrags ab, um den es geht (base = Schlüssel in data), negativ gibt es Geld.
 */

/** still: Der Text der festen Antwort, auf die sich "as" bezieht, wird nicht angehängt. */
export type WindowOutcome = Effects & { as?: number | string; pay?: number; still?: boolean };

export interface WindowAnswer {
  label: string;
  hint?: string;
  /** Reines Glück (0 bis 1). */
  chance?: number;
  /** Wertprobe wie in Projekt-Momenten. */
  check?: { stat: StatKey; min: number };
  /** Nur, wenn diese Angaben im Fenster stehen, z. B. { "sieg": 1 }. */
  when?: Record<string, number | string>;
  reply: string;
  replyFail?: string;
  ok: WindowOutcome;
  fail?: WindowOutcome;
}

export interface WindowDef {
  id: string;
  /** Schlüssel in data mit dem Betrag für "pay" und {betrag}. */
  base?: string;
  /** Kostenart in der Jahresübersicht. */
  book?: string;
  /** Feste Antworten, die immer dastehen (true = alle). Die Standardantwort steht immer da. */
  fest?: true | (number | string)[];
  /** Plätze, die für Abwechslung frei bleiben. Standard 0: Jede feste Entscheidung ist immer möglich. */
  frei?: number;
  options: WindowAnswer[];
}

/** Stellen 0 bis 5 im Pool gehören den festen Antworten, danach kommen die zusätzlichen. */
const OFFSET = 6;
const STAT_NAME: Partial<Record<StatKey, string>> = { smarts: tr`Intelligenz`, looks: tr`Aussehen`, happiness: tr`Glück`, fitness: tr`Fitness`, health: tr`Gesundheit` };
const ICON = /^(\p{Extended_Pictographic}\S*)\s+/u;

export const WINDOWS = (localize(promptsRaw) as unknown as { windows: WindowDef[] }).windows;
const byId = new Map(WINDOWS.map((w) => [w.id, w]));

/** Stelle der festen Antwort, auf die sich "as" bezieht, -1 wenn es sie hier nicht gibt. */
function target(p: MarketPrompt, as: number | string): number {
  return typeof as === 'number' ? (as < Number(p.data.base) ? as : -1) : String(p.data.names ?? p.data.ids ?? '').split(',').indexOf(as);
}

function chanceOf(state: GameState, o: WindowAnswer): number | null {
  if (o.check) return clamp(0.5 + (state.character.stats[o.check.stat] - o.check.min) / 50, 0.08, 0.92);
  return o.chance ?? null;
}

function fill(state: GameState, p: MarketPrompt, text: string, amount: number): string {
  return text.replace(/\{(\w+)\}/g, (all, key: string) => {
    if (key === 'betrag') return formatMoney(Math.abs(amount), state);
    const v = p.data[key];
    return v === undefined ? all : typeof v === 'number' ? formatMoney(v, state) : v;
  });
}

const amountOf = (def: WindowDef, p: MarketPrompt, o: WindowOutcome | undefined) => Math.round((Number(p.data[def.base ?? '']) || 0) * (o?.pay ?? 0));

function shown(state: GameState, def: WindowDef, p: MarketPrompt, o: WindowAnswer): PromptOption {
  const c = chanceOf(state, o);
  const by = o.check ? STAT_NAME[o.check.stat] : undefined;
  return {
    label: fill(state, p, o.label, amountOf(def, p, o.ok)),
    ...(c !== null ? { chance: percent(c) } : {}),
    ...(o.hint || by ? { hint: o.hint ? fill(state, p, o.hint, amountOf(def, p, o.ok)) : tr`Hängt an ${by!}` } : {}),
  };
}

registerWindowPools({
  widen: (state, p) => {
    const def = byId.get(p.kind);
    if (!def || p.data.idx !== undefined) return;
    const own = p.options;
    p.data.base = own.length;
    const fits = (o: WindowAnswer) =>
      [o.ok, o.fail].every((x) => x?.as === undefined || target(p, x.as) >= 0) && Object.entries(o.when ?? {}).every(([k, v]) => p.data[k] === v);
    const branch = (o: WindowAnswer) => (o.ok.as !== undefined && (!o.fail || o.fail.as === o.ok.as) ? `${target(p, o.ok.as)}` : undefined);
    const idx = pickPool(state, `f:${p.kind}`, [
      ...own.map((_, i) => ({ i, zweig: `${i}`, fest: i === p.defaultIndex || i === p.data.rat || def.fest === true || !!def.fest?.some((f) => target(p, f) === i) })),
      ...def.options.map((o, j) => ({ o, i: OFFSET + j })).filter(({ o }) => fits(o)).map(({ o, i }) => ({ i, neu: true, zweig: branch(o) })),
    ], SHOWN, def.frei ?? 0);
    p.options = idx.map((i) => (i < OFFSET ? own[i] : shown(state, def, p, def.options[i - OFFSET])));
    p.defaultIndex = Math.max(0, idx.indexOf(p.defaultIndex));
    p.data.idx = idx.join(',');
  },

  settle: (state, content, rng, p, index, original) => {
    if (p.data.idx === undefined) return original(index);
    const i = poolIndex(p, index);
    if (i < OFFSET) return i < 0 ? '' : original(i);
    const def = byId.get(p.kind);
    const o = def?.options[i - OFFSET];
    if (!def || !o) return '';
    const c = chanceOf(state, o);
    const ok = c === null || rng.chance(c);
    const { as, pay, still, ...effects } = (ok ? o.ok : o.fail) ?? {};
    const amount = amountOf(def, p, { pay });
    if (amount) {
      state.character.money -= amount;
      book(state, def.book ?? 'sonstiges', -amount);
    }
    applyEffects(state, effects as Effects, rng, lifeEffectHandlers(content));
    const text = fill(state, p, ok ? o.reply : o.replyFail ?? o.reply, amount);
    const rest = as === undefined ? '' : original(target(p, as)).replace(ICON, '');
    return `${ICON.exec(o.label)?.[1] ?? p.emoji} ${text}${rest && !still ? ` ${rest}` : ''}`;
  },
});
