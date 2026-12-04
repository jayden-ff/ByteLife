/** Die fünf geklemmten Werte einer Figur (0 bis 100). Geld liegt separat. */
export const STAT_KEYS = ['happiness', 'smarts', 'looks', 'health', 'fitness'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

export const STAT_MIN = 0;
export const STAT_MAX = 100;

export interface LogEntry {
  age: number;
  text: string;
  eventId?: string;
}

export interface Character {
  firstName: string;
  lastName: string;
  age: number;
  alive: boolean;
  causeOfDeath?: string;
  stats: Stats;
  /** Geld in ganzen Einheiten, darf negativ sein (Schulden). */
  money: number;
  /** Freie Markierungen, z. B. "inSchool", "hasJob", "married". */
  flags: string[];
  log: LogEntry[];
}

/** Ein Wert oder ein Bereich [min, max], aus dem gewürfelt wird. */
export type Amount = number | [number, number];

export interface Range {
  min?: number;
  max?: number;
}

export interface Conditions {
  minAge?: number;
  maxAge?: number;
  stats?: Partial<Record<StatKey, Range>>;
  money?: Range;
  flagsAll?: string[];
  flagsNone?: string[];
  /** Prüft das Flag "inSchool". */
  inSchool?: boolean;
  /** Prüft das Flag "hasJob". */
  hasJob?: boolean;
}

export interface Effects {
  stats?: Partial<Record<StatKey, Amount>>;
  money?: Amount;
  setFlags?: string[];
  clearFlags?: string[];
  /** Todesursache als Text, oder true für eine allgemeine Ursache. */
  death?: string | boolean;
  /** Zusätzliche Effekte (z. B. grades, jobPerformance), die über EffectHandlers registriert sind. */
  [extra: string]: unknown;
}

export interface Outcome {
  /** Relatives Gewicht, Standard 1. Keine Prozentangabe. */
  chance?: number;
  text?: string;
  effects?: Effects;
}

export interface Choice {
  id?: string;
  label: string;
  conditions?: Conditions;
  outcomes: Outcome[];
}

export interface GameEvent {
  id: string;
  title: string;
  text: string;
  /** Symbol für Lebenslauf und Entscheidungen, z. B. "🎂". */
  emoji?: string;
  conditions?: Conditions;
  /** Relatives Gewicht bei der Auswahl, Standard 1. */
  weight?: number;
  /** Ereignis höchstens einmal pro Leben. */
  once?: boolean;
  /** Mit choices muss der Spieler wählen. */
  choices?: Choice[];
  /** Ohne choices: Ereignis ist informativ und wirkt sofort. */
  outcomes?: Outcome[];
}

export interface PendingEvent {
  eventId: string;
  /** Indizes der Auswahlmöglichkeiten, die bei Ziehung erlaubt waren. */
  choiceIndexes: number[];
}

export interface GameState {
  version: 1;
  seed: number;
  /** Zustand des Zufallsgenerators, damit Speicherstände reproduzierbar weiterlaufen. */
  rngState: number;
  character: Character;
  /** Ids bereits erlebter Ereignisse (für once). */
  seenEvents: string[];
  pendingEvent: PendingEvent | null;
  /** Freies Feld für Module außerhalb des Kerns (Schule, Job, ...). Der Kern liest es nicht. */
  extra: Record<string, unknown>;
}
