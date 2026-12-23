/*
 * Antwort-Pools: Ereignisse, Gesprächsfragen und Momente haben viel mehr Antworten, als auf einmal zu sehen sind.
 * pickPool wählt die sichtbaren aus. Zuerst kommen Antworten, die noch nie zu sehen waren (state.gezeigt, die App
 * nimmt das Gedächtnis in neue Leben mit). Die Auswahl hängt nur am Zustand und verbraucht keinen Seed-Zufall.
 */
import type { GameState } from './types';

/** So viele Antworten stehen zur Wahl, egal wie groß der Pool ist. */
export const SHOWN = 4;

/** Mehr passt nicht in das Gedächtnis (eine Zahl je Pool, ein Bit je Antwort). */
export const MAX_POOL = 30;

export interface PoolItem {
  /** Stelle im Pool. */
  i: number;
  /** Steht immer da, z. B. die Standardantwort eines Moments. */
  fest?: boolean;
  /** Von jedem Zweig steht möglichst eine Antwort da, damit keine Geschichte unerreichbar wird. */
  zweig?: string;
  /** Zusatzantwort: kommt vor den ursprünglichen dran. Eine ursprüngliche ist aber immer dabei. */
  neu?: boolean;
  /** Passt nur gerade zu dieser Figur (Bedingung erfüllt): kommt als Erstes dran. */
  besonders?: boolean;
}

/**
 * Wählt höchstens n Antworten und merkt sie sich in state.gezeigt (verändert state).
 * frei = Plätze, die nicht für Zweige verbraucht werden, damit immer Abwechslung bleibt.
 */
export function pickPool(state: GameState, key: string, items: readonly PoolItem[], n = SHOWN, frei = 1): number[] {
  if (items.length <= n) return items.map((x) => x.i);
  const seen = state.gezeigt?.[key] ?? 0;
  const salt = mix(key, state.rngState ^ Math.imul(state.seed + state.character.age, 2654435761));
  const roll = (x: PoolItem) => mix(`${salt}`, x.i + 1);
  const rank = (x: PoolItem) => ((seen >>> x.i) & 1 ? 2 : x.besonders ? -1 : 0) + (x.neu ? 0 : 1);
  const order = [...items].sort((a, b) => rank(a) - rank(b) || roll(a) - roll(b));

  const picked = order.filter((x) => x.fest).slice(0, n);
  const take = (x: PoolItem | undefined) => { if (x && picked.length < n && !picked.includes(x)) picked.push(x); };
  // Jeder Zweig einmal.
  const branches = [...new Set(order.filter((x) => x.zweig !== undefined).map((x) => x.zweig))].sort((a, b) => mix(a!, salt) - mix(b!, salt));
  for (const z of branches) if (picked.length < n - frei && !picked.some((x) => x.zweig === z)) take(order.find((x) => x.zweig === z));
  const plain = order.filter((x) => !x.neu);
  if (plain.length && plain.length < items.length && !picked.some((x) => !x.neu)) take(plain[0]);
  for (const x of order) take(x);

  let mask = seen;
  for (const x of picked) mask |= 1 << x.i;
  // Alles einmal gesehen: Die Runde beginnt von vorn.
  if (items.every((x) => (mask >>> x.i) & 1)) mask = picked.reduce((m, x) => m | (1 << x.i), 0);
  state.gezeigt = { ...state.gezeigt, [key]: mask };
  return picked.sort((a, b) => roll(a) - roll(b)).map((x) => x.i);
}

/** Kleiner Streuwert (FNV) aus Text und Zahl. */
function mix(text: string, n: number): number {
  let h = 2166136261 ^ n;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}
