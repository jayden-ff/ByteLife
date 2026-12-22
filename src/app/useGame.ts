/* Verbindet Spielkern, Systeme und Oberfläche: hält den Zustand, speichert und bietet alle Aktionen an. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { choose, type GameState } from '../core';
import { catalog, lifeContent } from '../content';
import {
  applyToUniversity,
  migrateState,
  refreshNames,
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
  startLifeAt,
  type AfterSchoolChoice,
  continueAsHeir,
  type Will,
} from '../life';
import { syncCollection, trackAchievements, type Collection, type MetaEvent } from '../meta';
import { commitImport, importCollection, loadGame, parseSave, saveGame, type SaveResult } from './storage';
import { loadCollection, saveCollection } from './collection-storage';

function loadMigrated(): GameState | null {
  const saved = loadGame();
  try {
    if (!saved) return null;
    const s = refreshNames(migrateState(saved), lifeContent);
    // Ältere Spielstände: Erfolge, die schon zutreffen, gleich nachtragen.
    trackAchievements(s, lifeContent);
    return s;
  } catch {
    return null;
  }
}

/** Mehr als so viele Erfolge auf einmal werden in einem Hinweis zusammengefasst. */
const MAX_TOASTS = 3;

/** Verbindet Spielkern, Lebensmodul und UI. Die UI ruft nur diese Aktionen auf und zeigt den Zustand an. */
export function useGame() {
  // null = Charaktererstellung läuft (kein Spielstand oder neues Leben).
  const [state, setState] = useState<GameState | null>(loadMigrated);
  /** Kurze Rückmeldung auf die letzte Aktion (z. B. Bewerbung). */
  const [notice, setNotice] = useState<string | null>(null);

  // Sammlung über alle Leben (Erfolge, Alben, Wochen-Challenges, Rekorde) und Hinweise auf Neues.
  const collectionRef = useRef<Collection>(loadCollection());
  const [collection, setCollection] = useState<Collection>(collectionRef.current);
  const [metaEvents, setMetaEvents] = useState<MetaEvent[]>([]);
  /** Neue Erfolge und Challenges seit dem letzten Blick in die Übersicht. */
  const [unseen, setUnseen] = useState(0);

  useEffect(() => {
    if (state) saveGame(state);
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const r = syncCollection(collectionRef.current, state, lifeContent, new Date());
    if (r.collection === collectionRef.current) return;
    collectionRef.current = r.collection;
    saveCollection(r.collection);
    setCollection(r.collection);
    if (r.events.length === 0) return;
    const found = r.events.filter((e) => e.kind === 'achievement' || e.kind === 'challenge').length;
    if (found) setUnseen((n) => n + found);
    const unlocked = r.events.filter((e) => e.kind === 'achievement');
    const rest = r.events.filter((e) => e.kind !== 'achievement');
    const shown: MetaEvent[] =
      unlocked.length > MAX_TOASTS
        ? [{ kind: 'bulk', count: unlocked.length, points: unlocked.reduce((sum, e) => sum + e.points, 0), emojis: unlocked.slice(0, 4).map((e) => e.emoji) }, ...rest]
        : r.events;
    setMetaEvents((q) => [...q, ...shown].slice(-8));
  }, [state]);

  const update = useCallback((fn: (s: GameState) => GameState) => {
    setState((s) => {
      if (!s) return s;
      try {
        const next = fn(s);
        // Erfolge nach jedem Schritt prüfen (next ist ein neuer Zustand, s bleibt unverändert).
        if (next !== s) trackAchievements(next, lifeContent);
        return next;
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
    /** Neues Leben, auf Wunsch erst ab startAge (die Jahre davor im Zeitraffer). */
    create: useCallback((options: CharacterOptions, startAge = 0) => {
      setNotice(null);
      const s = startLifeAt(lifeContent, catalog, options, startAge);
      trackAchievements(s, lifeContent);
      setState(s);
    }, []),
    /** Sammlung über alle Leben. */
    collection,
    /** Hinweise auf neue Erfolge, Challenges, Ränge und Rekorde (Warteschlange, älteste zuerst). */
    metaEvents,
    dismissMetaEvent: useCallback(() => setMetaEvents((q) => q.slice(1)), []),
    unseen,
    markSeen: useCallback(() => setUnseen(0), []),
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
    closeScene: useCallback(() => {
      // Die Meldung vom Start der Szene („Klage eingereicht“) ist nach ihrem Ende überholt.
      setNotice(null);
      update((s) => closeScene(s, lifeContent));
    }, [update]),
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
    /**
     * Spielstand aus einer Export-Datei übernehmen. Validiert und migriert erst komplett
     * (siehe storage.ts); bei einem Fehler bleibt der aktuelle Stand unverändert.
     */
    importSave: useCallback((text: string): SaveResult => {
      const result = parseSave(text);
      if (!result.ok) return result;
      try {
        // Erst komplett validieren und migrieren, dann den alten Stand ersetzen.
        const s = refreshNames(migrateState(result.state), lifeContent);
        trackAchievements(s, lifeContent);
        commitImport(s);
        const merged = importCollection(text);
        if (merged) {
          collectionRef.current = merged;
          setCollection(merged);
        }
        setNotice(null);
        setState(s);
        return { ok: true, state: s };
      } catch {
        return { ok: false, error: 'invalid-state' };
      }
    }, []),
  };
}

export type Game = ReturnType<typeof useGame>;
