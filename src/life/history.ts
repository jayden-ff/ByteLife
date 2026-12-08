import { STAT_KEYS, type GameState } from '../core';
import { netWorth, type Assets } from './assets';

/*
 * Jahresverlauf für Graphen: pro Lebensjahr ein Eintrag mit Vermögen, Depotwert und den fünf Werten.
 * Kompakt als Zahlenreihe gespeichert, damit Spielstände klein bleiben (100 Jahre ≈ 4 KB).
 */

/** [Alter, Vermögen, Depot, Glück, Intelligenz, Aussehen, Gesundheit, Fitness] */
export type HistoryEntry = [number, number, number, number, number, number, number, number];

export function historyOf(state: GameState): HistoryEntry[] {
  return (state.extra.life as { history?: HistoryEntry[] } | undefined)?.history ?? [];
}

/** Eintrag für das aktuelle Alter schreiben oder ersetzen. Verändert state direkt. */
export function recordHistory(state: GameState) {
  const l = state.extra.life as { history?: HistoryEntry[]; assets?: Assets } | undefined;
  if (!l) return;
  const h = (l.history ??= []);
  const ch = state.character;
  const depot = (l.assets?.investments ?? []).reduce((s, i) => s + i.value, 0);
  const entry = [ch.age, Math.round(netWorth(state)), Math.round(depot), ...STAT_KEYS.map((k) => ch.stats[k])] as HistoryEntry;
  if (h.length && h[h.length - 1][0] === ch.age) h[h.length - 1] = entry;
  else h.push(entry);
}

export interface Series {
  ages: number[];
  values: number[];
}

/**
 * Vermögen je Lebensjahr. Der Wert des aktuellen Jahres ist immer der Stand von jetzt,
 * damit Kosten, Strafen oder Gewinne sofort im Vermögen sichtbar sind und nicht erst beim Altern.
 */
export function worthSeries(state: GameState): Series {
  const h = historyOf(state);
  const ages = h.map((e) => e[0]);
  const values = h.map((e) => e[1]);
  if (!state.extra.life || !h.length) return { ages, values };
  const now = Math.round(netWorth(state));
  const age = state.character.age;
  if (ages[ages.length - 1] === age) values[values.length - 1] = now;
  else if (ages[ages.length - 1] < age) {
    ages.push(age);
    values.push(now);
  }
  return { ages, values };
}

export function depotSeries(state: GameState): Series {
  const h = historyOf(state).filter((e) => e[0] >= 18);
  const first = h.findIndex((e) => e[2] > 0);
  const rest = first < 0 ? [] : h.slice(first);
  return { ages: rest.map((e) => e[0]), values: rest.map((e) => e[2]) };
}

export function statSeries(state: GameState, key: (typeof STAT_KEYS)[number]): Series {
  const i = 3 + STAT_KEYS.indexOf(key);
  const h = historyOf(state);
  return { ages: h.map((e) => e[0]), values: h.map((e) => e[i]) };
}

/** Veränderung über die letzten n Jahre (für Pfeile und kurze Sätze). */
export function trend(series: Series, years = 5): number {
  const v = series.values;
  if (v.length < 2) return 0;
  return v[v.length - 1] - v[Math.max(0, v.length - 1 - years)];
}
