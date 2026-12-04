import type { Conditions, Range, StatKey } from '../core';

/** Bildungsstufen, in aufsteigender Reihenfolge (siehe content/de/education.json → levels). */
export type EducationLevel = 'none' | 'schulabschluss' | 'ausbildung' | 'studium';

export interface JobDef {
  id: string;
  title: string;
  emoji?: string;
  /** Bruttojahresgehalt zum Einstieg. */
  salary: number;
  requires: { minAge?: number; education?: EducationLevel; stats?: Partial<Record<StatKey, Range>> };
  /** 1 bis 10, senkt jährlich Glück (und ab 7 Gesundheit). */
  stress: number;
}

export interface EducationStageDef {
  id: string;
  title: string;
  emoji?: string;
  startAge?: number;
  years: number;
  automatic?: boolean;
  dropoutFromAge?: number;
  grants?: EducationLevel;
  requires?: { education?: EducationLevel; minGrades?: number };
  /** Geld pro Jahr während der Stufe (Ausbildungsvergütung oder Studienkosten). */
  yearlyMoney?: number;
}

export interface LifeContent {
  jobs: JobDef[];
  stages: EducationStageDef[];
  levels: EducationLevel[];
  names: { firstNames: { female: string[]; male: string[] }; lastNames: string[]; cities: string[] };
}

export interface CurrentJob {
  id: string;
  title: string;
  salary: number;
  /** Obergrenze für Gehaltserhöhungen in diesem Job. */
  maxSalary?: number;
  /** Leistung im Job, 0 bis 100. */
  performance: number;
  sinceAge: number;
}

export interface CareerEntry {
  id: string;
  title: string;
  fromAge: number;
  toAge: number;
  lastSalary: number;
  /** Wie die Stelle endete. */
  reason: 'gekündigt' | 'entlassen' | 'rente' | 'tod';
}

/** Entscheidung, die das Lebensmodul vom Spieler braucht (z. B. nach dem Schulabschluss). */
export type LifeDecision = 'nachDerSchule';

/** Liegt in GameState.extra.life. Reines JSON. */
export interface LifeData {
  city: string;
  education: EducationLevel;
  /** Laufende Bildungsstufe. */
  stage: { id: string; yearsDone: number } | null;
  /** Schulnoten als Wert 0 bis 100 (höher ist besser). */
  grades: number;
  job: CurrentJob | null;
  career: CareerEntry[];
  retired: boolean;
  pension: number;
  decision: LifeDecision | null;
  /** In diesem Lebensjahr bereits genutzte Aktionen. */
  actionsThisYear: string[];
  peakMoney: number;
  /** Abgeschlossene Bildungsstufen (Ids) für die Zusammenfassung. */
  completedStages: string[];
}

export type { Conditions };
