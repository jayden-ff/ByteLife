import type { GameState } from '../core';
import { life } from './util';

/*
 * Brücke zum Welt-Modul (Orte, Abschlüsse, Preise). Das Welt-Modul registriert seine Funktionen
 * mit setWorldApi(). Bis dahin gelten die Rückfallwerte unten: Deutschland, Preise und Löhne wie
 * in den Daten, Abschlüsse aus der alten Bildungsstufe abgeleitet.
 */

export interface Qualification {
  id: string;
  /** Fach-Id aus content/de/fields.json. Fehlt sie, passt der Abschluss auf jedes Fach (alte Spielstände). */
  field?: string;
  /** Note: deutsche Skala 1,0 bis 6,0 oder Punkte 0 bis 100 (höher ist besser). */
  grade?: number;
  age?: number;
  institutionId?: string;
  /** Ansehen der Hochschule 1 bis 5, falls bekannt. */
  prestige?: number;
}

export type PriceKind = 'goods' | 'rent' | 'car' | 'property';

export interface WorldApi {
  qualifications(state: GameState): Qualification[];
  iscedLevel(state: GameState): number;
  countryId(state: GameState): string;
  /** Lohn aus deutschem Euro-Basiswert, mit Lohnniveau von Land und Stadt. */
  localWage(state: GameState, baseEurDE: number): number;
  localPrice(state: GameState, baseEurDE: number, kind: PriceKind): number;
  /** Netto aus Brutto (Steuern und Abgaben des Landes). */
  netIncome(state: GameState, gross: number): number;
  /** Grundbedarf eines Erwachsenen pro Jahr (Miete, Essen, Versicherung) am Wohnort. */
  livingCost(state: GameState): number;
  currencySymbol?(state: GameState): string;
}

/** ISCED-Stufen der bekannten Abschluss-Ids (für die Rückfallberechnung). */
export const QUAL_ISCED: Record<string, number> = {
  pflichtschule: 2, mittlere_reife: 2, fachhochschulreife: 3, hochschulreife: 3, ged: 3, ausbildung: 3,
  associate: 5, meister: 6, bachelor: 6, master: 7, staatsexamen: 7, mba: 7, jd: 7, md: 7, doktor: 8,
};

/** Deutsche Netto-Quote nach Bruttojahresgehalt (Steuerklasse I, gerundet, Stand 2025). */
const NET_TABLE: [number, number][] = [
  [0, 1], [10000, 0.88], [20000, 0.78], [30000, 0.69], [45000, 0.64], [60000, 0.61], [80000, 0.59], [120000, 0.56], [200000, 0.53], [500000, 0.5],
];

export function germanNetIncome(gross: number): number {
  if (gross <= 0) return gross;
  for (let i = 1; i < NET_TABLE.length; i++) {
    const [g1, r1] = NET_TABLE[i];
    if (gross <= g1) {
      const [g0, r0] = NET_TABLE[i - 1];
      return Math.round(gross * (r0 + ((r1 - r0) * (gross - g0)) / (g1 - g0)));
    }
  }
  return Math.round(gross * NET_TABLE.at(-1)![1]);
}

/** Fächer für den Rückfall, solange das Welt-Modul keine echten Abschlüsse liefert. */
const LEGACY_STUDY = ['medizin', 'jura', 'informatik', 'bwl', 'maschinenbau', 'lehramt', 'psychologie', 'biologie', 'medien', 'soziale_arbeit', 'wirtschaftsinformatik', 'architektur', 'pharmazie', 'chemie', 'elektrotechnik', 'geisteswissenschaften', 'vwl', 'bauingenieurwesen', 'mathematik', 'kunst'];
const LEGACY_APPRENTICE = ['kfz', 'elektro', 'bank', 'industriekaufmann', 'fachinformatiker', 'koch', 'friseur', 'tischler', 'einzelhandel', 'mfa', 'pflege', 'erzieher', 'polizei', 'baecker', 'maurer'];
const STAATSEXAMEN = ['medizin', 'jura', 'pharmazie', 'zahnmedizin', 'lehramt'];

/** Alte Bildungsstufen als Abschlüsse. Das Fach ergibt sich fest aus dem Seed, damit es stabil bleibt. */
function legacyQualifications(state: GameState): Qualification[] {
  const l = life(state);
  const q: Qualification[] = [];
  const done = l.completedStages;
  if (done.includes('weiterfuehrend')) {
    // Gruppen wie im Welt-Modul: Hochschulreife erfüllt auch Fachhochschulreife, mittlere Reife und Pflichtschule.
    const ids = l.grades >= 60 ? ['hochschulreife', 'fachhochschulreife', 'mittlere_reife', 'pflichtschule'] : ['mittlere_reife', 'pflichtschule'];
    for (const id of ids) q.push({ id, grade: l.grades });
  }
  if (done.includes('ausbildung')) q.push({ id: 'ausbildung', field: LEGACY_APPRENTICE[state.seed % LEGACY_APPRENTICE.length], grade: l.grades });
  if (done.includes('studium')) {
    const field = LEGACY_STUDY[(state.seed >>> 3) % LEGACY_STUDY.length];
    q.push({ id: 'bachelor', field, grade: l.grades }, { id: STAATSEXAMEN.includes(field) ? 'staatsexamen' : 'master', field, grade: l.grades });
  }
  return q;
}

const fallback: WorldApi = {
  qualifications: legacyQualifications,
  iscedLevel: (state) => Math.max(1, ...legacyQualifications(state).map((q) => QUAL_ISCED[q.id] ?? 0)),
  countryId: () => 'DE',
  localWage: (_s, base) => base,
  localPrice: (_s, base) => base,
  netIncome: (_s, gross) => germanNetIncome(gross),
  livingCost: () => 14000,
};

let api: WorldApi = fallback;

/** Vom Welt-Modul aufzurufen. Fehlende Funktionen bleiben beim Rückfallwert. */
export function setWorldApi(partial: Partial<WorldApi>) {
  api = { ...fallback, ...partial };
}

export const world = {
  qualifications: (s: GameState) => api.qualifications(s),
  iscedLevel: (s: GameState) => api.iscedLevel(s),
  countryId: (s: GameState) => api.countryId(s),
  localWage: (s: GameState, base: number) => Math.round(api.localWage(s, base)),
  localPrice: (s: GameState, base: number, kind: PriceKind = 'goods') => Math.round(api.localPrice(s, base, kind)),
  netIncome: (s: GameState, gross: number) => Math.round(api.netIncome(s, gross)),
  livingCost: (s: GameState) => Math.round(api.livingCost(s)),
};

/** Note auf 0 bis 100 (höher ist besser), egal ob deutsche Note oder Punkte. */
export function gradeScore(grade: number | undefined): number | undefined {
  if (grade === undefined) return undefined;
  return grade <= 6 ? Math.max(0, Math.min(100, 100 - (grade - 1) * 20)) : grade;
}

export interface QualRequirement {
  qualificationsAny?: string[];
  fields?: string[];
  minIsced?: number;
}

/** Abschlüsse, die eine Anforderung erfüllen. Leere Liste heißt: Anforderung nicht erfüllt (oder keine gestellt). */
export function matchingQualifications(state: GameState, req: QualRequirement): Qualification[] {
  return world.qualifications(state).filter(
    (q) =>
      (!req.qualificationsAny || req.qualificationsAny.includes(q.id)) &&
      (!req.fields || q.field === undefined || req.fields.includes(q.field)),
  );
}

export function meetsQualification(state: GameState, req: QualRequirement): boolean {
  if (req.minIsced !== undefined && world.iscedLevel(state) < req.minIsced) return false;
  if (!req.qualificationsAny && !req.fields) return true;
  return matchingQualifications(state, req).length > 0;
}
