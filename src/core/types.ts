/* Typen des Spielkerns: GameState, Character, GameEvent. */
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
  /** Mindestens eins der Flags muss gesetzt sein. */
  flagsAny?: string[];
  /** Prüft das Flag "inSchool". */
  inSchool?: boolean;
  /** Prüft das Flag "hasJob". */
  hasJob?: boolean;
  /** Zusätzliche Bedingungen (z. B. job, partner), die über ConditionHandlers registriert sind. */
  [extra: string]: unknown;
}

export interface Effects {
  stats?: Partial<Record<StatKey, Amount>>;
  money?: Amount;
  setFlags?: string[];
  clearFlags?: string[];
  /** Todesursache als Text, oder true für eine allgemeine Ursache. */
  death?: string | boolean;
  /** Plant ein Folgeereignis in einigen Jahren (z. B. Spätfolgen einer Entscheidung). */
  followUp?: FollowUp | FollowUp[];
  /** Zusätzliche Effekte (z. B. grades, jobPerformance), die über EffectHandlers registriert sind. */
  [extra: string]: unknown;
}

export interface FollowUp {
  event: string;
  /** In wie vielen Jahren (Zahl oder [min, max]); 0 heißt nächstes Jahr wie 1. */
  inYears: Amount;
  /** Gleiche Person wie im auslösenden Ereignis (siehe GameEvent.subject). */
  keepSubject?: boolean;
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
  /** Frühestes Kalenderjahr. Setzt src/content/index.ts aus dem Text. */
  ab?: number;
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
  /** Frühestens nach so vielen Jahren wieder. */
  cooldown?: number;
  /**
   * Beteiligte Person, z. B. "partner", "friend", { "role": "colleague", "minBond": 50 }.
   * Wird vom registrierten SubjectResolver aufgelöst; findet er niemanden, fällt das Ereignis aus.
   */
  subject?: unknown;
  /** Mit choices muss der Spieler wählen. */
  choices?: Choice[];
  /** Ab dieser Stelle in choices stehen Zusatzantworten (antworten.json). Setzt src/content/index.ts. */
  extraFrom?: number;
  /** Frühestes Kalenderjahr. Setzt src/content/index.ts aus dem Text. */
  ab?: number;
  /** Ohne choices: Ereignis ist informativ und wirkt sofort. */
  outcomes?: Outcome[];
}

export interface PendingEvent {
  eventId: string;
  /** Indizes der Auswahlmöglichkeiten, die bei Ziehung erlaubt waren. */
  choiceIndexes: number[];
  subjectId?: string;
}

export interface ScheduledEvent {
  eventId: string;
  atAge: number;
  subjectId?: string;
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
  /** Alter, in dem ein Ereignis zuletzt kam (für cooldown). */
  eventAges?: Record<string, number>;
  /** Wie oft ein Ereignis schon kam (Wiederholungsschutz: jedes Mal sinkt sein Gewicht). */
  eventCounts?: Record<string, number>;
  /** Welche Antworten aus einem Pool schon zu sehen waren, je Pool ein Bitfeld (siehe core/pool.ts). */
  gezeigt?: Record<string, number>;
  /** Geplante Folgeereignisse. */
  scheduled?: ScheduledEvent[];
  /** Person des zuletzt gezogenen Ereignisses (für Effekte und Platzhalter). */
  subjectId?: string | null;
  /** Freies Feld für Module außerhalb des Kerns (Schule, Job, ...). Der Kern liest es nicht. */
  extra: Record<string, unknown>;
}
