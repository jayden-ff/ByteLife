import { emptyCollection, type Collection } from '../meta';

const KEY = 'bytelife.collection.v1';

/** Sammlung über alle Leben laden. Fehlt sie oder ist sie kaputt, beginnt eine leere. */
export function loadCollection(): Collection {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyCollection();
    const data = JSON.parse(raw) as Partial<Collection>;
    if (data.version !== 1) return emptyCollection();
    return { ...emptyCollection(), ...data } as Collection;
  } catch {
    return emptyCollection();
  }
}

export function saveCollection(c: Collection): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // Speichern ist Komfort; die Sammlung gilt dann nur bis zum Neuladen.
  }
}
