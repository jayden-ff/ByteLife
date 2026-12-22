/* Merkt sich, wo man zuletzt war (offener Reiter, Scrollposition), solange dasselbe Leben läuft. */
import { useCallback, useState } from 'react';

const store = new Map<string, unknown>();
let owner: number | undefined;

/** Neues Leben: alles Gemerkte vergessen. */
export function keepFor(seed: number) {
  if (owner !== seed) store.clear();
  owner = seed;
}

export const kept = <T,>(key: string, initial: T): T => (store.has(key) ? (store.get(key) as T) : initial);
export const keep = (key: string, value: unknown) => void store.set(key, value);

/** Wie useState, der Wert überlebt aber das Verlassen der Ansicht. Für Reiter innerhalb eines Themas. */
export function useKept<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => kept(key, initial));
  const set = useCallback((v: T) => { keep(key, v); setValue(v); }, [key]);
  return [value, set];
}
