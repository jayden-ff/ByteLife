import { useCallback, useEffect, useState } from 'react';
import { ageUp, choose, newLife, type GameState } from '../core';
import { catalog } from '../content';
import { loadGame, saveGame } from './storage';

/** Verbindet Spielkern und UI. Die UI ruft nur diese Aktionen auf und zeigt den Zustand an. */
export function useGame() {
  const [state, setState] = useState<GameState>(() => loadGame() ?? newLife());

  useEffect(() => saveGame(state), [state]);

  return {
    state,
    catalog,
    ageUp: useCallback(
      () => setState((s) => (s.character.alive && !s.pendingEvent ? ageUp(s, catalog).state : s)),
      [],
    ),
    choose: useCallback(
      (index: number) => setState((s) => (s.pendingEvent ? choose(s, catalog, index).state : s)),
      [],
    ),
    restart: useCallback(() => setState(newLife()), []),
  };
}
