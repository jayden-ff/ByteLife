import { useCallback, useEffect, useState } from 'react';
import { choose, type GameState } from '../core';
import { catalog, lifeContent } from '../content';
import {
  applyToUniversity,
  migrateState,
  startEducation,
  type CharacterOptions,
  answerScene,
  closeScene,
  startApplication,
  decideAfterSchool,
  doQuickAction,
  dropOut,
  finishYear,
  lifeAgeUp,
  quitJob,
  retire,
  startLife,
  type AfterSchoolChoice,
  continueAsHeir,
  type Will,
} from '../life';
import { loadGame, saveGame } from './storage';

function loadMigrated(): GameState | null {
  const saved = loadGame();
  try {
    return saved ? migrateState(saved) : null;
  } catch {
    return null;
  }
}

/** Verbindet Spielkern, Lebensmodul und UI. Die UI ruft nur diese Aktionen auf und zeigt den Zustand an. */
export function useGame() {
  // null = Charaktererstellung läuft (kein Spielstand oder neues Leben).
  const [state, setState] = useState<GameState | null>(loadMigrated);
  /** Kurze Rückmeldung auf die letzte Aktion (z. B. Bewerbung). */
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (state) saveGame(state);
  }, [state]);

  const update = useCallback((fn: (s: GameState) => GameState) => {
    setState((s) => {
      if (!s) return s;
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
    /** Nur gesetzt, wenn ein Leben läuft. Sonst zeigt die App die Charaktererstellung. */
    state: state as GameState,
    creating: state === null,
    create: useCallback((options: CharacterOptions) => {
      setNotice(null);
      setState(startLife(lifeContent, options));
    }, []),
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
    afterSchool: useCallback(
      (choice: AfterSchoolChoice, vocationId?: string) => update((s) => decideAfterSchool(s, lifeContent, choice, vocationId)),
      [update],
    ),
    startEducation: useCallback((stageId: string, vocationId?: string) => withNotice((s) => startEducation(s, stageId, vocationId)), [withNotice]),
    applyToUniversity: useCallback(
      (stageId: string, universityId: string, fieldId: string) => withNotice((s) => applyToUniversity(s, stageId, universityId, fieldId)),
      [withNotice],
    ),
    quickAction: useCallback((id: string) => withNotice((s) => doQuickAction(s, id)), [withNotice]),
    /** Bewerbung mit Vorstellungsgespräch (Szene). */
    applyForJob: useCallback((jobId: string) => withNotice((s) => startApplication(s, lifeContent, jobId)), [withNotice]),
    /** Antwort in einer laufenden Szene. */
    answerScene: useCallback((index: number) => update((s) => answerScene(s, lifeContent, index)), [update]),
    closeScene: useCallback(() => update((s) => closeScene(s, lifeContent)), [update]),
    quitJob: useCallback(() => update(quitJob), [update]),
    retire: useCallback(() => update(retire), [update]),
    dropOut: useCallback(() => update((s) => dropOut(s, lifeContent)), [update]),
    /** Nach dem Tod als Kind weiterspielen (Dynastie). */
    continueAs: useCallback((heirId: string, will: Will) => {
      setNotice(null);
      update((s) => continueAsHeir(s, lifeContent, heirId, will));
    }, [update]),
    restart: useCallback(() => {
      setNotice(null);
      setState(null);
    }, []),
  };
}

export type Game = ReturnType<typeof useGame>;
