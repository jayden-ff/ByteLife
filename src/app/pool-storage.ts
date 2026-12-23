/* Welche Antworten schon zu sehen waren, über alle Leben. So kommen in jedem neuen Leben zuerst neue dran. */
import type { GameState } from '../core';

const KEY = 'bytelife.antworten.v1';

type Shown = NonNullable<GameState['gezeigt']>;

export function loadShown(): Shown {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(d).filter(([, v]) => Number.isInteger(v))) as Shown;
  } catch {
    return {};
  }
}

export function saveShown(shown: Shown | undefined): void {
  if (!shown) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(shown));
  } catch { /* ohne Speicher gilt es nur für dieses Leben */ }
}
