/* Verbindet Spielkern, Systeme und Oberfläche: hält den Zustand, speichert und bietet alle Aktionen an. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { randomSeed, type GameState } from '../core';
import { catalog, lifeContent } from '../content';
import {
  applyToUniversity,
  migrateState,
  refreshNames,
  startEducation,
  type CharacterOptions,
  closeScene,
  startApplication,
  decideAfterSchool,
  doQuickAction,
  dropOut,
  lifeAgeUp,
  lifeChoose,
  chaosAnswer,
  quitJob,
  retire,
  startLifeAt,
  type AfterSchoolChoice,
  continueAsHeir,
  type Will,
  duell,
  peekDuell,
  startDuell,
  type DuellStart,
  type FamilyWealth,
} from '../life';
import { dailyOf, dailyResult, dailyStart, decodeDaily, syncCollection, trackAchievements, type Collection, type MetaEvent } from '../meta';
import { clearGame, commitImport, importCollection, loadGame, parseSave, saveGame, type SaveResult } from './storage';
import { tr } from '../i18n';
import { loadCollection, saveCollection } from './collection-storage';
import { loadShown, saveShown } from './pool-storage';
import { duellNamen, leeren, wartend, weglegen } from './duell-storage';
import { addFriend, addOwn, clearParked, loadDaily, park, parked, saveDaily, takeSharedCode, type DailyBook } from './daily-storage';

function loadMigrated(): GameState | null {
  const saved = loadGame();
  try {
    if (!saved) return null;
    const s = refreshNames(migrateState(saved), lifeContent);
    if (dailyOf(s) === null) s.gezeigt ??= loadShown();
    // Ältere Spielstände: Erfolge, die schon zutreffen, gleich nachtragen.
    trackAchievements(s, lifeContent);
    return s;
  } catch {
    return null;
  }
}

/** Ergebnis aus einem geteilten Link, mit dem die App geöffnet wurde. */
const shared = decodeDaily(takeSharedCode() ?? '');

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

  // Leben des Tages: Ergebnisse, offenes Blatt (Nummer des Tages) und das normale Leben, das so lange wartet.
  const [daily, setDaily] = useState<DailyBook>(() => (shared ? addFriend(loadDaily(), shared) : loadDaily()));
  const [dailyOpen, setDailyOpen] = useState<number | null>(shared?.nr ?? null);
  const [waiting, setWaiting] = useState<string | null>(() => parked()?.character.firstName ?? null);

  // Duell zu zweit: ein pausiertes Duell und das Einzelleben, das während eines Duells wartet.
  const [duellPause, setDuellPause] = useState<[string, string] | null>(() => { const s = wartend('duell'); return s && duellNamen(s); });
  const [solo, setSolo] = useState<string | null>(() => wartend('solo')?.character.firstName ?? null);

  useEffect(() => saveDaily(daily), [daily]);

  useEffect(() => {
    // Geteilter Link bei schon offener App.
    const onHash = () => {
      const r = decodeDaily(takeSharedCode() ?? '');
      if (!r) return;
      setDaily((b) => addFriend(b, r));
      setDailyOpen(r.nr);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!state) return;
    saveGame(state);
    // Ein Leben des Tages läuft bei allen gleich ab und bleibt deshalb ohne Gedächtnis.
    if (dailyOf(state) === null) saveShown(state.gezeigt);
    const nr = state.character.alive ? null : dailyOf(state);
    if (nr !== null) setDaily((b) => addOwn(b, dailyResult(state, lifeContent, nr)));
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

  /** Ein laufendes Einzelleben wartet, solange das Duell dran ist. */
  const soloWeglegen = (): boolean => {
    if (!state?.character.alive || peekDuell(state) || dailyOf(state) !== null) return true;
    if (!weglegen('solo', state)) {
      setNotice(tr`Kein Platz im Speicher, dein Leben läuft normal weiter.`);
      return false;
    }
    setSolo(state.character.firstName);
    return true;
  };
  const beginne = (s: GameState) => {
    s.gezeigt = { ...loadShown(), ...s.gezeigt };
    trackAchievements(s, lifeContent);
    saveGame(s);
    setNotice(null);
    setState(s);
  };
  /** Aus dem Duell zurück ins wartende Einzelleben oder zur Charaktererstellung. */
  const zumSolo = () => {
    const back = wartend('solo');
    if (back) beginne(refreshNames(migrateState(back), lifeContent));
    else {
      clearGame();
      setNotice(null);
      setState(null);
    }
    leeren('solo');
    setSolo(null);
  };

  return {
    /** Namen im pausierten Duell. */
    duellPause,
    /** Vorname im Einzelleben, das während des Duells wartet. */
    solo,
    /** Neues Duell. Ein pausiertes wird dadurch verworfen, ein laufendes Einzelleben wartet. */
    startDuell: (start: DuellStart, wealth: FamilyWealth = 'mittel') => {
      if (!soloWeglegen()) return;
      leeren('duell');
      setDuellPause(null);
      beginne(startDuell(lifeContent, catalog, start, wealth));
    },
    /** Gleiche zwei Figuren, neues Glück. */
    revanche: () => {
      if (!state) return;
      const { start } = duell(state);
      const figuren = start.figuren.map((f) => ({ ...f, seed: randomSeed() })) as DuellStart['figuren'];
      // Wer verloren hat oder zuletzt an der Reihe war, fängt an.
      beginne(startDuell(lifeContent, catalog, { ...start, figuren: [figuren[1], figuren[0]] }, 'mittel'));
    },
    duellWeglegen: () => {
      if (!state || !peekDuell(state)) return;
      if (!weglegen('duell', state)) return setNotice(tr`Kein Platz im Speicher. Das Duell läuft weiter.`);
      setDuellPause(duellNamen(state));
      zumSolo();
    },
    duellFortsetzen: () => {
      const s = wartend('duell');
      if (!s || !soloWeglegen()) return;
      beginne(refreshNames(migrateState(s), lifeContent));
      leeren('duell');
      setDuellPause(null);
    },
    /** Duell endgültig beenden. */
    duellBeenden: zumSolo,
    /** Nur gesetzt, wenn ein Leben läuft. Sonst zeigt die App die Charaktererstellung. */
    state: state as GameState,
    creating: state === null,
    /** Neues Leben, auf Wunsch erst ab startAge (die Jahre davor im Zeitraffer). */
    create: useCallback((options: CharacterOptions, startAge = 0) => {
      setNotice(null);
      const s = startLifeAt(lifeContent, catalog, options, startAge);
      s.gezeigt = loadShown();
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
          const r = lifeChoose(s, catalog, index);
          if (r.text) setNotice(r.text);
          return r.state;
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
    answerScene: useCallback((index: number) => update((s) => chaosAnswer(s, lifeContent, index)), [update]),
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
      update((s) => ({ ...continueAsHeir(s, lifeContent, heirId, will), gezeigt: s.gezeigt }));
    }, [update]),
    /** Neues Leben. Wartet noch ein normales Leben auf das Ende eines Lebens des Tages, geht es dort weiter. */
    restart: useCallback(() => {
      setNotice(null);
      const back = parked();
      clearParked();
      setWaiting(null);
      setState(back ? refreshNames(migrateState(back), lifeContent) : null);
    }, []),
    daily,
    dailyOpen,
    openDaily: setDailyOpen,
    /** Vorname der Figur, die während eines Lebens des Tages wartet. */
    waiting,
    /** Leben des Tages starten. Ein laufendes normales Leben wird so lange geparkt. */
    startDaily: useCallback((nr: number) => {
      if (state?.character.alive && dailyOf(state) === null) {
        if (!park(state)) return setNotice(tr`Kein Platz im Speicher, dein Leben läuft normal weiter.`);
        setWaiting(state.character.firstName);
      }
      setNotice(null);
      setDailyOpen(null);
      const s = startLifeAt(lifeContent, catalog, dailyStart(nr), 0);
      s.extra.tag = nr;
      trackAchievements(s, lifeContent);
      setState(s);
    }, [state]),
    setDailyName: useCallback((name: string) => setDaily((b) => ({ ...b, name })), []),
    /** Ergebnis aus einem Link oder Code eintragen. Gibt den Namen zurück, null bei Unlesbarem. */
    addDailyFriend: useCallback((text: string): string | null => {
      const r = decodeDaily(text);
      if (r) setDaily((b) => addFriend(b, r));
      return r?.name ?? null;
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
