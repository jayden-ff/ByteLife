import type { GameState } from '../core';

const KEY = 'boltdrive.save.v1';

/** localStorage kann in privaten Tabs oder bei voller Quote werfen, daher immer abgesichert. */
export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<GameState>;
    // Stände ohne Lebensmodul (aus dem Grundgerüst) werden verworfen.
    return data.version === 1 && data.character && data.extra?.life ? (data as GameState) : null;
  } catch {
    return null;
  }
}

export function saveGame(state: GameState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Speichern ist Komfort; das Spiel läuft auch ohne weiter.
  }
}
