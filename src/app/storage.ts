import { APP_SLUG } from './brand';
import { mergeCollection, type Collection } from '../meta';
import { loadCollection, saveCollection } from './collection-storage';
import { STAT_KEYS, STAT_MAX, STAT_MIN, type GameState } from '../core';

/*
 * Spielstand speichern, laden, exportieren und importieren.
 *
 * Fundament für künftige Features: Jeder Stand wird beim Laden und Importieren
 * erst komplett validiert und über die Migrationskette auf die aktuelle Version
 * gebracht. Erst dann ersetzt er den bisherigen Stand. Kaputte oder
 * inkompatible Stände werden sauber abgelehnt (null bzw. Fehlergrund), nie
 * halb geladen und nie still gelöscht: Die Rohdaten landen vorher als Backup
 * unter einem eigenen localStorage-Key.
 *
 * Neue Save-Version einführen:
 * 1. CURRENT_SAVE_VERSION erhöhen und GameState['version'] in core/types.ts anpassen.
 * 2. In MIGRATIONS eine Funktion von der alten auf die neue Version eintragen.
 *    Sie muss idempotent sein: fehlende Felder mit Defaults füllen, vorhandene
 *    Werte nie überschreiben, zweimal laufen = selber Stand.
 * 3. validateState auf die neue Form anpassen und Fixture-Tests ergänzen.
 */

// Die Schlüssel behalten die früheren Namen des Spiels, sonst wären alte Spielstände weg.
const KEY = 'boltdrive.save.v1';
/** Backup des jeweils vorherigen Stands (Rohdaten), bevor Migration oder Import ihn ersetzt. */
export const BACKUP_KEY = 'boltdrive.save.backup';

export const CURRENT_SAVE_VERSION = 1;
/** Import-Dateien sind Spielstände, keine Archive: großzügig, aber begrenzt. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export type SaveError = 'invalid-json' | 'not-an-object' | 'unsupported-version' | 'invalid-state' | 'too-large';

export type SaveResult = { ok: true; state: GameState } | { ok: false; error: SaveError };

type RawState = Record<string, unknown>;

/**
 * Migrationsschritte je Ausgangsversion: MIGRATIONS[1] macht aus v1 einen v2-Stand.
 * Noch leer, weil v1 die aktuelle Version ist; die Kette steht, damit das nächste
 * Feature mit neuen Feldern nur einen Schritt eintragen muss.
 */
const MIGRATIONS: Record<number, (raw: RawState) => RawState> = {};

function isRecord(value: unknown): value is RawState {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every(isFiniteNumber);
}

const clampStat = (n: number) => Math.min(STAT_MAX, Math.max(STAT_MIN, n));

/**
 * Prüft die Kernstruktur eines (migrierten) Stands und füllt fehlende optionale
 * Felder mit Defaults. Vorhandene Werte bleiben unangetastet, unbekannte Felder
 * bleiben erhalten (kein Content-Verlust). Gibt null zurück, wenn der Stand
 * kaputt oder inkompatibel ist. Das Lebensmodul (extra.life) muss vorhanden
 * sein; Stände aus dem Grundgerüst ohne Lebensmodul werden wie bisher verworfen.
 */
function validateState(raw: RawState): GameState | null {
  const character = raw.character;
  if (!isRecord(character)) return null;
  if (typeof character.firstName !== 'string' || typeof character.lastName !== 'string') return null;
  if (!isFiniteNumber(character.age) || character.age < 0) return null;
  if (typeof character.alive !== 'boolean') return null;
  if (character.causeOfDeath !== undefined && typeof character.causeOfDeath !== 'string') return null;
  if (!isFiniteNumber(character.money)) return null;
  if (!isStringArray(character.flags)) return null;
  if (!Array.isArray(character.log)) return null;
  for (const entry of character.log) {
    if (!isRecord(entry) || !isFiniteNumber(entry.age) || typeof entry.text !== 'string') return null;
    if (entry.eventId !== undefined && typeof entry.eventId !== 'string') return null;
  }
  if (!isRecord(character.stats)) return null;
  const stats: Record<string, number> = {};
  for (const key of STAT_KEYS) {
    const value = character.stats[key];
    if (!isFiniteNumber(value)) return null;
    stats[key] = clampStat(value);
  }

  if (!isFiniteNumber(raw.seed) || !isFiniteNumber(raw.rngState)) return null;
  if (raw.seenEvents !== undefined && !isStringArray(raw.seenEvents)) return null;
  if (raw.pendingEvent !== undefined && raw.pendingEvent !== null) {
    const pending = raw.pendingEvent;
    if (!isRecord(pending) || typeof pending.eventId !== 'string') return null;
    if (!Array.isArray(pending.choiceIndexes) || !pending.choiceIndexes.every(isFiniteNumber)) return null;
    if (pending.subjectId !== undefined && typeof pending.subjectId !== 'string') return null;
  }
  if (raw.eventAges !== undefined && !isNumberRecord(raw.eventAges)) return null;
  if (raw.eventCounts !== undefined && !isNumberRecord(raw.eventCounts)) return null;
  if (raw.scheduled !== undefined) {
    if (!Array.isArray(raw.scheduled)) return null;
    for (const item of raw.scheduled) {
      if (!isRecord(item) || typeof item.eventId !== 'string' || !isFiniteNumber(item.atAge)) return null;
      if (item.subjectId !== undefined && typeof item.subjectId !== 'string') return null;
    }
  }
  if (raw.subjectId !== undefined && raw.subjectId !== null && typeof raw.subjectId !== 'string') return null;
  if (!isRecord(raw.extra) || !isRecord(raw.extra.life)) return null;

  // Defaults nur für fehlende Felder; vorhandene Werte werden nie überschrieben.
  return {
    ...raw,
    version: CURRENT_SAVE_VERSION,
    character: { ...character, stats },
    seenEvents: raw.seenEvents ?? [],
    pendingEvent: raw.pendingEvent ?? null,
    ...(raw.gezeigt === undefined ? {} : { gezeigt: isNumberRecord(raw.gezeigt) ? raw.gezeigt : {} }),
  } as GameState;
}

/**
 * Bringt einen geparsten Stand über die Migrationskette auf die aktuelle Version
 * und validiert ihn. Idempotent: Ein aktueller Stand kommt unverändert (bis auf
 * Defaults für fehlende optionale Felder) wieder heraus.
 */
export function migrateSaveData(data: unknown): SaveResult {
  if (!isRecord(data)) return { ok: false, error: 'not-an-object' };
  // Export-Dateien verpacken den Stand in eine Hülle; nackte Stände (localStorage,
  // alte Exporte) werden genauso akzeptiert.
  const inner = isRecord(data.state) && (data.app === 'bytelife' || data.app === APP_SLUG || data.kind === 'save') ? data.state : data;
  if (!isRecord(inner)) return { ok: false, error: 'not-an-object' };

  let version = inner.version;
  if (!isFiniteNumber(version) || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'unsupported-version' };
  }
  let raw: RawState = inner;
  while (version < CURRENT_SAVE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return { ok: false, error: 'unsupported-version' };
    raw = step(raw);
    version += 1;
    raw = { ...raw, version };
  }
  if (version !== CURRENT_SAVE_VERSION) return { ok: false, error: 'unsupported-version' };

  const state = validateState(raw);
  return state ? { ok: true, state } : { ok: false, error: 'invalid-state' };
}

/** JSON-Text (Datei oder localStorage) zu einem validierten, migrierten Stand. Wirft nie. */
export function parseSave(text: string): SaveResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { ok: false, error: 'too-large' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid-json' };
  }
  return migrateSaveData(data);
}

/** Rohdaten des bisherigen Stands als Backup ablegen, bevor er ersetzt wird. */
function backupRaw(raw: string | null): void {
  if (!raw) return;
  try {
    localStorage.setItem(BACKUP_KEY, raw);
  } catch {
    // Backup ist Absicherung; ohne Speicher läuft das Spiel trotzdem weiter.
  }
}

/** localStorage kann in privaten Tabs oder bei voller Quote werfen, daher immer abgesichert. */
export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const result = parseSave(raw);
    if (!result.ok) {
      // Kaputter/inkompatibler Stand: Rohdaten als Backup behalten, nicht still löschen.
      backupRaw(raw);
      return null;
    }
    // Hat die Migration etwas ergänzt/geändert, bleibt der Ausgangsstand als Backup erhalten,
    // bevor der migrierte Stand ihn beim nächsten Speichern ersetzt.
    if (JSON.stringify(result.state) !== JSON.stringify(JSON.parse(raw))) backupRaw(raw);
    return result.state;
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

/** Kein Leben läuft mehr, beim nächsten Öffnen kommt die Charaktererstellung. */
export function clearGame(): void {
  try {
    localStorage.removeItem(KEY);
  } catch { /* nichts zu tun */ }
}

/** Export-Datei: Hülle mit App, Version, Datum und der Sammlung über alle Leben. */
export function exportSave(state: GameState, now: Date = new Date(), collection: Collection = loadCollection()): string {
  return JSON.stringify(
    {
      app: APP_SLUG,
      kind: 'save',
      version: CURRENT_SAVE_VERSION,
      exportedAt: now.toISOString(),
      state,
      collection,
    },
    null,
    2,
  );
}

/** Dateiname mit Spielversion und Datum, z. B. nextlife-spielstand-v1-2026-12-21.json */
export function exportFileName(now: Date = new Date()): string {
  const date = now.toISOString().slice(0, 10);
  return `${APP_SLUG}-spielstand-v${CURRENT_SAVE_VERSION}-${date}.json`;
}

/**
 * Sammlung aus einer Export-Datei mit der vorhandenen zusammenführen und speichern. Nichts geht verloren:
 * Ältere Dateien ohne Sammlung und kaputte Sammlungen ändern nichts (null).
 */
export function importCollection(text: string): Collection | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || !isRecord(data.collection)) return null;
    const merged = mergeCollection(loadCollection(), data.collection);
    if (merged) saveCollection(merged);
    return merged;
  } catch {
    return null;
  }
}

/**
 * Import: erst komplett validieren und migrieren, dann den bisherigen Stand
 * ersetzen. Bei einem Fehler bleibt der alte Stand unverändert; vorher landet
 * er als Backup unter BACKUP_KEY.
 */
export function importSave(text: string): SaveResult {
  const result = parseSave(text);
  if (!result.ok) return result;
  commitImport(result.state);
  return result;
}

/**
 * Einen bereits validierten (und ggf. weiter migrierten) Stand übernehmen:
 * bisherigen Stand als Backup sichern, dann ersetzen.
 */
export function commitImport(state: GameState): void {
  try {
    backupRaw(localStorage.getItem(KEY));
  } catch {
    // ohne Speicher kein Backup, Import gilt dann nur für die Sitzung
  }
  saveGame(state);
}
