/* Typen der Weltdaten: Land, Region, Stadt, Schulsystem, Hochschule, Auto. */
import type { Range, StatKey } from '../core';

/** Länderkennung nach ISO 3166-1 (z. B. "DE"). */
export type CountryId = string;

/** Effektive Abgabenquote an Vielfachen des Medianlohns: [[Vielfaches, Quote], ...]. */
export type TaxCurve = [number, number][];

export interface RegionDef {
  id: string;
  name: string;
  /** Jahre Grundschule, falls abweichend (z. B. Berlin 6). */
  primaryYears?: number;
  /** Schuljahre bis zum Abitur (12 = G8, 13 = G9). */
  abiturYears?: number;
  minWageHourly?: number;
  /** Zuschlag auf die Abgabenquote (z. B. Bundesstaatssteuer). */
  taxAdjust?: number;
  /** Studium für Einheimische gebührenfrei (Schottland). */
  freeTuition?: boolean;
}

export interface CountryDef {
  id: CountryId;
  name: string;
  emoji: string;
  currency: string;
  symbol: string;
  locale: string;
  /** Landeswährung pro Euro. */
  eurRate: number;
  wageIndex: number;
  priceIndex: number;
  rentIndex: number;
  carIndex: number;
  minWageHourly: number | null;
  /** Ohne gesetzlichen Mindestlohn: übliche Untergrenze aus Tarifverträgen. */
  wageFloorHourly?: number;
  tax: TaxCurve;
  schoolSystem: string;
  gradeScale: string;
  legalAge: number;
  drivingAge: number;
  drinkingAge: number;
  retirementAge: number;
  workMinAge: number;
  regions: RegionDef[];
}

export interface CityDef {
  id: string;
  name: string;
  country: CountryId;
  region: string;
  population: number;
  /** Preis- und Mietfaktor relativ zum Landesdurchschnitt. */
  cost: number;
  /** Lohnfaktor relativ zum Landesdurchschnitt. */
  wage: number;
  tags?: string[];
}

export interface QualificationDef {
  id: string;
  name: string;
  emoji: string;
  /** ISCED-2011-Stufe, länderübergreifend vergleichbar. */
  isced: number;
  /** Abschlüsse, die mit diesem ebenfalls als erfüllt gelten. */
  groups?: string[];
  /** Anzeigename je Land. */
  names: Record<CountryId, string>;
}

export interface Requirements {
  /** Mindestens einer dieser Abschlüsse (oder Gruppen). */
  anyOf?: string[];
  /** Keiner dieser Abschlüsse (verhindert doppelte Abschlüsse). */
  noneOf?: string[];
  minGrades?: number;
  minAge?: number;
  maxAge?: number;
  stats?: Partial<Record<StatKey, Range>>;
}

export interface NextRule {
  stage: string;
  minGrades?: number;
  /** Wahrscheinlichkeit, wenn die Regel passt (z. B. Elternwunsch Gymnasium). */
  chance?: number;
}

export interface StageDef {
  id: string;
  name: string;
  emoji: string;
  kind: 'school' | 'vocational' | 'higher' | 'gap';
  automatic?: boolean;
  /** Endet nach dieser Klassenstufe; Text = Feld der Region (primaryYears, abiturYears). */
  untilClass?: number | 'primaryYears' | 'abiturYears';
  years?: number;
  grants?: string;
  alsoGrants?: string[];
  passGrades?: number;
  next?: NextRule[];
  dropoutFromAge?: number;
  partial?: { minClass?: number; minYears?: number; grants: string }[];
  requires?: Requirements;
  /** vocation = Ausbildungsberuf wählen, university = Hochschule und Fach wählen. */
  pick?: 'vocation' | 'university';
  /** Abschluss eines Studiums (bachelor, master, doktor, ...). */
  degree?: string;
  /** Fest vorgegebenes Fach (z. B. Law School = jura). */
  field?: string;
  /** Vergütung pro Jahr, Euro auf deutschem Niveau. */
  wage?: number;
  /** Kosten pro Jahr, Euro auf deutschem Niveau. */
  cost?: number;
  /** Abschlussprüfung, die am Ende geschrieben wird (sat, yks). */
  test?: string;
  /** Neben dem Job möglich (Abendschule). */
  parallelWork?: boolean;
}

export interface SchoolSystemDef {
  name: string;
  startAge: number;
  stages: StageDef[];
}

export interface VocationDef {
  id: string;
  name: string;
  emoji: string;
  requires: Requirements;
  wageFactor: number;
}

export interface FieldDef {
  id: string;
  name: string;
  emoji: string;
  /** Wie begehrt das Fach ist (0 bis 100), daraus ergibt sich der NC. */
  demand: number;
  degree?: Record<CountryId, string>;
  /** Regelstudienzeit, als Zahl oder je Land. */
  years?: number | Record<CountryId, number>;
  /** Eignungsprüfung über diesen Wert (Kunst, Musik, Sport). */
  aptitude?: StatKey;
}

export interface UniversityKindDef {
  name: string;
  emoji: string;
  fields: string[];
  accepts?: string[];
}

export interface UniversityDef {
  id: string;
  name: string;
  short: string;
  city: string;
  kind: string;
  prestige: number;
  tuition: number;
  tuitionOutOfState?: number;
  minGrade?: number;
  acceptance?: number;
  sat?: number;
  fields?: string[];
  fieldsAdd?: string[];
  fieldsRemove?: string[];
  degree?: string;
  years?: number;
  wage?: number;
  /** Platz für ein eigenes Symbol. Echte Logos werden nicht eingebettet. */
  logo?: string | null;
}

export interface CarClassDef {
  name: string;
  emoji: string;
  /** Unterhalt pro Jahr, Euro auf deutschem Niveau. */
  running: number;
}

export interface CarModelDef {
  id: string;
  name: string;
  class: string;
  price: number;
  fuel: string;
  markets?: CountryId[];
}

export interface CarBrandDef {
  id: string;
  name: string;
  origin: string;
  logo: string | null;
  models: CarModelDef[];
}

export interface NameSet {
  female: string[];
  male: string[];
  last: string[];
}

/** Alle Weltdaten (aus src/content/world/*.json). */
export interface WorldData {
  countries: CountryDef[];
  cities: CityDef[];
  qualifications: QualificationDef[];
  systems: Record<string, SchoolSystemDef>;
  vocations: VocationDef[];
  fields: FieldDef[];
  universityKinds: Record<string, UniversityKindDef>;
  universities: UniversityDef[];
  strictness: Record<CountryId, number>;
  bachelorYears: Record<string, number>;
  cars: { depreciation: number; classes: Record<string, CarClassDef>; brands: CarBrandDef[] };
  names: Record<CountryId, NameSet>;
}

export type Gender = 'female' | 'male' | 'diverse';
export type SkinTone = 0 | 1 | 2 | 3 | 4 | 5;
export type HairColor = 'schwarz' | 'braun' | 'blond' | 'rot' | 'grau';

export interface Appearance {
  gender: Gender;
  /** 0 = Standard-Gelb, 1 bis 5 = Fitzpatrick-Hauttöne der Emojis. */
  skinTone: SkinTone;
  hair: HairColor;
  eyes: 'braun' | 'blau' | 'grün' | 'grau';
  /** Körpergröße als Erwachsene/r in cm. */
  height: number;
  /** Selbst gewähltes Aussehen (Frisur, Bart, Brille, Kleidung). Reine Anzeige, Ids aus ui/symbols. Fehlt bei alten Ständen. */
  stil?: { n?: number; frisur?: string; haarfarbe?: string; bart?: string; brille?: string; hut?: string; outfit?: string; farbe?: string };
}

export interface QualificationRecord {
  id: string;
  /** Abschlussnote 0 bis 100. */
  grade?: number;
  age: number;
  institutionId?: string;
  field?: string;
  countryId: CountryId;
}

/** Laufende Bildungsstufe mit allen Angaben, die das Jahr braucht. */
export interface Enrollment {
  stageId: string;
  yearsDone: number;
  years: number;
  universityId?: string;
  field?: string;
  vocationId?: string;
  degree?: string;
  /** Studiengebühr pro Jahr in Landeswährung nach Stipendium. */
  tuition?: number;
  /** Anteil der Gebühr, den ein Stipendium übernimmt. */
  aid?: number;
}

/** Liegt in GameState.extra.world. Reines JSON. */
export interface WorldState {
  countryId: CountryId;
  regionId: string;
  cityId: string;
  /** Geburtsort, bleibt bei Umzügen erhalten. */
  birthCityId: string;
  /** Wohnt seit diesem Alter in der Stadt (fehlt: seit Geburt). Setzt der Umzug (src/life/relocation.ts). */
  residenceSinceAge?: number;
  /** Wohnt seit diesem Alter im Land (fehlt: seit Geburt). */
  countrySinceAge?: number;
  /** Staatsangehörigkeiten (fehlt: Land des Geburtsorts). */
  citizenships?: CountryId[];
  appearance: Appearance;
  qualifications: QualificationRecord[];
  /** Absolvierte Klassenstufen an allgemeinbildenden Schulen. */
  schoolYears: number;
  enrollment: Enrollment | null;
  /** Testergebnisse, z. B. { sat: 1380 }. */
  tests: Record<string, number>;
  /** Bewerbungen bei Hochschulen in diesem Lebensjahr (Ids). */
  applicationsThisYear: string[];
}
