import { useCallback, useEffect, useState } from 'react';
import { choose, type GameState } from '../core';
import { catalog, lifeContent } from '../content';
import {
  applyForJob,
  decideAfterSchool,
  doQuickAction,
  dropOut,
  finishYear,
  lifeAgeUp,
  quitJob,
  retire,
  startLife,
  type AfterSchoolChoice,
} from '../life';
import { loadGame, saveGame } from './storage';

function newGame(): GameState {
  return startLife(lifeContent);
}

/** Verbindet Spielkern, Lebensmodul und UI. Die UI ruft nur diese Aktionen auf und zeigt den Zustand an. */
export function useGame() {
  const [state, setState] = useState<GameState>(() => loadGame() ?? newGame());
  /** Kurze Rückmeldung auf die letzte Aktion (z. B. Bewerbung). */
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => saveGame(state), [state]);

  const update = useCallback((fn: (s: GameState) => GameState) => {
    setState((s) => {
      try {
        return fn(s);
      } catch (err) {
        // Ungültige Aktion (z. B. Doppelklick): Zustand bleibt, Hinweis erscheint.
        setNotice(err instanceof Error ? err.message : String(err));
        return s;
      }
    });
  }, []);

  const withNotice = useCallback(
    (fn: (s: GameState) => { state: GameState; text: string }) =>
      update((s) => {
        const r = fn(s);
        setNotice(r.text);
        return r.state;
      }),
    [update],
  );

  return {
    state,
    catalog,
    content: lifeContent,
    notice,
    clearNotice: useCallback(() => setNotice(null), []),
    ageUp: useCallback(() => {
      setNotice(null);
      update((s) => lifeAgeUp(s, catalog, lifeContent).state);
    }, [update]),
    choose: useCallback(
      (index: number) =>
        update((s) => {
          const next = choose(s, catalog, index).state;
          finishYear(next);
          return next;
        }),
      [update],
    ),
    /** Beliebige Aktion mit Rückmeldung, z. B. run((s) => interact(s, content, id, 'zeit')). */
    run: useCallback((fn: (s: GameState) => { state: GameState; text: string }) => withNotice(fn), [withNotice]),
    /** Beliebige Aktion ohne Rückmeldung. */
    apply: useCallback((fn: (s: GameState) => GameState) => update(fn), [update]),
    afterSchool: useCallback((choice: AfterSchoolChoice) => update((s) => decideAfterSchool(s, lifeContent, choice)), [update]),
    quickAction: useCallback((id: string) => withNotice((s) => doQuickAction(s, id)), [withNotice]),
    applyForJob: useCallback((jobId: string) => withNotice((s) => applyForJob(s, lifeContent, jobId)), [withNotice]),
    quitJob: useCallback(() => update(quitJob), [update]),
    retire: useCallback(() => update(retire), [update]),
    dropOut: useCallback(() => update((s) => dropOut(s, lifeContent)), [update]),
    restart: useCallback(() => {
      setNotice(null);
      setState(newGame());
    }, []),
  };
}

export type Game = ReturnType<typeof useGame>;
