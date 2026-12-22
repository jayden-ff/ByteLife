import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_KEY,
  exportFileName,
  exportSave,
  importCollection,
  importSave,
  loadGame,
  MAX_IMPORT_BYTES,
  migrateSaveData,
  parseSave,
  saveGame,
} from './storage';
import type { GameState } from '../core';
import { emptyCollection } from '../meta';
import { loadCollection, saveCollection } from './collection-storage';

const KEY = 'boltdrive.save.v1';

/** Alter v1-Spielstand, wie ihn die bisherige Version in localStorage gelegt hat. */
function v1Fixture(): GameState {
  return {
    version: 1,
    seed: 12345,
    rngState: 987654321,
    character: {
      firstName: 'Mia',
      lastName: 'Beispiel',
      age: 24,
      alive: true,
      stats: { happiness: 70, smarts: 55, looks: 60, health: 80, fitness: 65 },
      money: 4200,
      flags: ['hasJob'],
      log: [
        { age: 0, text: 'Geboren.' },
        { age: 24, text: 'Erster Job.', eventId: 'job-start' },
      ],
    },
    seenEvents: ['job-start'],
    pendingEvent: null,
    eventAges: { 'job-start': 24 },
    extra: { life: { decision: null }, world: { countryId: 'DE' } },
  };
}

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('Spielstand laden und migrieren', () => {
  it('lädt einen alten v1-Stand unverändert', () => {
    const fixture = v1Fixture();
    store.set(KEY, JSON.stringify(fixture));
    expect(loadGame()).toEqual(fixture);
    expect(store.has(BACKUP_KEY)).toBe(false);
  });

  it('füllt fehlende optionale Felder mit Defaults und behält vorhandene Werte', () => {
    const raw = v1Fixture() as unknown as Record<string, unknown>;
    delete raw.seenEvents;
    delete raw.pendingEvent;
    const result = migrateSaveData(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.seenEvents).toEqual([]);
    expect(result.state.pendingEvent).toBeNull();
    expect(result.state.character.money).toBe(4200);
    expect(result.state.extra.world).toEqual({ countryId: 'DE' });
  });

  it('ist idempotent: zweimal migrieren ergibt denselben Stand', () => {
    const raw = v1Fixture() as unknown as Record<string, unknown>;
    delete raw.seenEvents;
    const once = migrateSaveData(raw);
    expect(once.ok).toBe(true);
    if (!once.ok) return;
    const twice = migrateSaveData(JSON.parse(JSON.stringify(once.state)));
    expect(twice).toEqual(once);
  });

  it('behält unbekannte Felder (kein Content-Verlust)', () => {
    const raw = { ...v1Fixture(), zukunftsFeld: { haustier: 'Hund' } };
    const result = migrateSaveData(raw);
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.state as unknown as Record<string, unknown>).zukunftsFeld).toEqual({ haustier: 'Hund' });
  });

  it('klemmt Stats in den gültigen Bereich, statt den Stand zu verwerfen', () => {
    const raw = v1Fixture();
    raw.character.stats.happiness = 140;
    raw.character.stats.health = -5;
    const result = migrateSaveData(raw);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.character.stats.happiness).toBe(100);
      expect(result.state.character.stats.health).toBe(0);
    }
  });

  it('lehnt kaputtes JSON sauber ab und behält die Rohdaten als Backup', () => {
    store.set(KEY, '{kaputt');
    expect(parseSave('{kaputt')).toEqual({ ok: false, error: 'invalid-json' });
    expect(loadGame()).toBeNull();
    // Nicht still gelöscht: Original bleibt, Rohdaten liegen zusätzlich als Backup.
    expect(store.get(KEY)).toBe('{kaputt');
    expect(store.get(BACKUP_KEY)).toBe('{kaputt');
  });

  it('lehnt falsche Versionen ab', () => {
    for (const version of [0, 2, 99, '1', undefined]) {
      expect(migrateSaveData({ ...v1Fixture(), version })).toEqual({ ok: false, error: 'unsupported-version' });
    }
  });

  it('lehnt strukturell kaputte Stände ab', () => {
    const noLife = v1Fixture();
    noLife.extra = {};
    expect(migrateSaveData(noLife)).toEqual({ ok: false, error: 'invalid-state' });

    const badStats = v1Fixture() as unknown as Record<string, unknown>;
    (badStats.character as Record<string, unknown>).stats = { happiness: 'viel' };
    expect(migrateSaveData(badStats)).toEqual({ ok: false, error: 'invalid-state' });

    expect(migrateSaveData(null)).toEqual({ ok: false, error: 'not-an-object' });
    expect(migrateSaveData([1, 2])).toEqual({ ok: false, error: 'not-an-object' });
    expect(parseSave('"nur text"')).toEqual({ ok: false, error: 'not-an-object' });
  });

  it('legt vor einer Änderung durch Migration ein Backup des Ausgangsstands ab', () => {
    const raw = v1Fixture() as unknown as Record<string, unknown>;
    delete raw.seenEvents;
    const rawText = JSON.stringify(raw);
    store.set(KEY, rawText);
    expect(loadGame()?.seenEvents).toEqual([]);
    expect(store.get(BACKUP_KEY)).toBe(rawText);
  });
});

describe('Export und Import', () => {
  it('Export → Import ergibt denselben Stand', () => {
    const fixture = v1Fixture();
    const text = exportSave(fixture, new Date('2026-12-21T20:00:00Z'));
    const envelope = JSON.parse(text);
    expect(envelope.app).toBe('nextlife');
    expect(envelope.version).toBe(1);
    expect(envelope.exportedAt).toBe('2026-12-21T20:00:00.000Z');

    const result = importSave(text);
    expect(result).toEqual({ ok: true, state: fixture });
    expect(loadGame()).toEqual(fixture);
  });

  it('lädt Exporte aus der Zeit als ByteLife', () => {
    const old = JSON.stringify({ app: 'bytelife', kind: 'save', version: 1, state: v1Fixture() });
    expect(importSave(old)).toEqual({ ok: true, state: v1Fixture() });
    expect(importCollection(old)).toBeNull();
  });

  it('nimmt die Sammlung mit und führt sie mit der vorhandenen zusammen', () => {
    const text = exportSave(v1Fixture(), new Date(), {
      ...emptyCollection(),
      achievements: { a: { first: '2026-01-01', times: 3, name: 'Mia', age: 20 } },
      albums: { x: ['1', '2'] },
      records: { alter: { value: 90, name: 'Mia', date: '2026-01-01' } },
      lives: 4,
    });
    saveCollection({
      ...emptyCollection(),
      achievements: { a: { first: '2026-02-01', times: 1, name: 'Noah', age: 30 }, b: { first: '2026-02-01', times: 1, name: 'Noah', age: 30 } },
      albums: { x: ['2', '3'] },
      records: { alter: { value: 95, name: 'Noah', date: '2026-02-01' } },
      lives: 2,
    });
    const c = importCollection(text)!;
    expect(c.achievements.a).toEqual({ first: '2026-01-01', times: 3, name: 'Mia', age: 20 });
    expect(Object.keys(c.achievements)).toEqual(['a', 'b']);
    expect([...c.albums.x].sort()).toEqual(['1', '2', '3']);
    expect(c.records.alter.name).toBe('Noah');
    expect(c.lives).toBe(4);
    expect(loadCollection()).toEqual(c);
    for (const bad of ['{kaputt', '{"collection":5}', '{"collection":{"version":9}}']) expect(importCollection(bad)).toBeNull();
    expect(loadCollection()).toEqual(c);
  });

  it('akzeptiert auch einen nackten Stand ohne Export-Hülle', () => {
    const fixture = v1Fixture();
    expect(importSave(JSON.stringify(fixture))).toEqual({ ok: true, state: fixture });
  });

  it('sichert den bisherigen Stand als Backup, bevor der Import ihn ersetzt', () => {
    const old = v1Fixture();
    saveGame(old);
    const imported = v1Fixture();
    imported.character.firstName = 'Noah';
    expect(importSave(exportSave(imported)).ok).toBe(true);
    expect(store.get(BACKUP_KEY)).toBe(JSON.stringify(old));
    expect(loadGame()?.character.firstName).toBe('Noah');
  });

  it('lässt den alten Stand bei ungültigem Import komplett unverändert', () => {
    const old = v1Fixture();
    saveGame(old);
    store.set(BACKUP_KEY, 'altes-backup');
    for (const bad of ['{kaputt', JSON.stringify({ ...v1Fixture(), version: 99 }), JSON.stringify({ hallo: 'welt' })]) {
      expect(importSave(bad).ok).toBe(false);
      expect(store.get(KEY)).toBe(JSON.stringify(old));
      expect(store.get(BACKUP_KEY)).toBe('altes-backup');
    }
  });

  it('begrenzt die Dateigröße', () => {
    const big = ' '.repeat(MAX_IMPORT_BYTES + 1);
    expect(parseSave(big)).toEqual({ ok: false, error: 'too-large' });
    expect(importSave(big)).toEqual({ ok: false, error: 'too-large' });
  });

  it('Dateiname enthält Spielversion und Datum', () => {
    expect(exportFileName(new Date('2026-12-21T20:00:00Z'))).toBe('nextlife-spielstand-v1-2026-12-21.json');
  });
});
