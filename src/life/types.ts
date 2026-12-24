/* Typen der Lebensmodule: LifeContent (Inhalte) und LifeData (Zustand in state.extra.life, ein Feld je System). */
import type { Conditions, Range, StatKey } from '../core';

/** Bildungsstufen, in aufsteigender Reihenfolge. */
export type EducationLevel = 'none' | 'schulabschluss' | 'ausbildung' | 'studium';

export interface JobLevel {
  title: string;
  /** Bruttojahresgehalt in Euro (deutscher Basiswert, wird regional umgerechnet). */
  salary: number;
  /** Jahre auf der vorigen Stufe, bevor diese erreichbar ist. */
  years?: number;
  /** Mindestleistung für die Beförderung auf diese Stufe. */
  minPerformance?: number;
  /** Zusätzlicher Abschluss für diese Stufe (z. B. Meister, Doktor). */
  requires?: { qualificationsAny?: string[] };
}

export interface JobRequirements {
  minAge?: number;
  /** Höchstalter beim Einstieg (z. B. Polizei, Profisport). */
  maxAge?: number;
  /** Abschluss-Ids (Welt-Modul), mindestens einer davon. */
  qualificationsAny?: string[];
  /** Fach-Ids aus fields.json, der Abschluss muss in einem davon sein. */
  fields?: string[];
  /** Mindest-ISCED-Stufe des höchsten Abschlusses. */
  minIsced?: number;
  stats?: Partial<Record<StatKey, Range>>;
  flagsAll?: string[];
  flagsAny?: string[];
  /** Keine Vorstrafe erlaubt. */
  cleanRecord?: boolean;
  /** Alte Bildungsstufe (nur noch für alte Inhalte). */
  education?: EducationLevel;
}

/** Ein Berufsweg mit Karrierestufen. */
export interface JobDef {
  id: string;
  title: string;
  emoji?: string;
  sector: string;
  tags?: string[];
  requires: JobRequirements;
  /** Grundchance einer Bewerbung (0 bis 1), bevor Noten, Werte und Kontakte wirken. */
  selectivity: number;
  /** 1 bis 10, senkt jährlich Glück (und ab 7 Gesundheit). */
  stress: number;
  levels: JobLevel[];
  /** Gewichtung der Werte für Bewerbung und Leistung, Standard { smarts: 1 }. */
  skills?: Partial<Record<StatKey, number>>;
  /** Mindestnote (0 bis 100) im passenden Abschluss, sonst nur sehr geringe Chance. */
  minGrade?: number;
  /** Nur in diesen Ländern (Welt-Ids). */
  countries?: string[];
  /** Talentberuf: Aufstieg hängt stärker vom Glück und den Werten ab als von Jahren. */
  talent?: boolean;
  /** Mit diesem Alter endet der Job (z. B. Profisport). */
  maxAgeInJob?: number;
  /** Alte Inhalte: Einstiegsgehalt. Wird aus levels[0] befüllt. */
  salary?: number;
}

export interface SideJobDef {
  id: string;
  title: string;
  emoji?: string;
  salary: number;
  minAge: number;
  stats?: Partial<Record<StatKey, Range>>;
  requiresFlag?: string;
}

export interface Employer {
  id: string;
  name: string;
  /** Logo-Slot. */
  emoji: string;
  sector: string;
  prestige: number;
  /** Nur für diese Berufe (Job-Ids). Ohne Angabe für alle Berufe der Branche. */
  jobs?: string[];
}

export interface LifeContent {
  jobs: JobDef[];
  sideJobs: SideJobDef[];
  employers: Employer[];
  diseases: import('./health').DiseaseDef[];
  crimes: import('./crime').CrimeDef[];
  /** Kategorien, Organisationen, Ränge und Haft-Fraktionen (crimes.json). */
  crimeData?: import('./crime').CrimeContent;
  hobbies: import('./hobbies').HobbyDef[];
  assets: import('./assets').AssetContent;
  /** Fach-Ids mit Titeln (Studium und Ausbildung). */
  fields: { study: Record<string, string>; apprenticeship: Record<string, string> };
  /** Berufsfelder für die Jobsuche: fassen Branchen zusammen (jobs.json → categories). */
  jobCategories?: { id: string; name: string; emoji: string; sectors: string[] }[];
  /** Interaktive Szenen (scenes.json). */
  scenes?: import('./scenes').SceneDef[];
  /** Firmenarten, Finanzierungsrunden, Rollen und Firmen-Ereignisse (business.json, events-business.json). */
  business?: import('./business').BusinessContent;
  /** Parteien, Ämter je Land, Gesetzesvorhaben, Skandale (politics.json). */
  politics?: import('./politics').PoliticsContent;
  names: { firstNames: { female: string[]; male: string[] }; lastNames: string[]; cities: string[] };
}

export interface CurrentJob {
  id: string;
  /** Titel der aktuellen Stufe. */
  title: string;
  /** Bruttojahresgehalt in Landeswährung. */
  salary: number;
  /** Obergrenze für Gehaltserhöhungen auf dieser Stufe. */
  maxSalary?: number;
  /** Leistung im Job, 0 bis 100. */
  performance: number;
  sinceAge: number;
  /** Karrierestufe (Index in JobDef.levels). */
  level?: number;
  levelSinceAge?: number;
  employerId?: string;
  employer?: string;
  /** Alle Stationen in dieser Stelle (Einstieg und Beförderungen). */
  steps?: CareerStep[];
}

/** Eine Station innerhalb einer Stelle, z. B. Junior, dann Senior. */
export interface CareerStep {
  title: string;
  fromAge: number;
  salary: number;
}

export interface SideJob {
  id: string;
  title: string;
  salary: number;
  sinceAge: number;
}

export interface CareerEntry {
  id: string;
  title: string;
  fromAge: number;
  toAge: number;
  lastSalary: number;
  employer?: string;
  /** Höchste erreichte Stufe. */
  level?: number;
  /** Stationen innerhalb der Stelle (fehlt bei alten Spielständen). */
  steps?: CareerStep[];
  /** Wie die Stelle endete. */
  reason: 'gekündigt' | 'entlassen' | 'rente' | 'tod' | 'karriereende' | 'haft';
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
  /** Nebenjob neben Schule oder Studium. */
  sideJob?: SideJob | null;
  /** Rentenpunkte (ein Punkt = ein Jahr Durchschnittsverdienst). */
  pensionPoints?: number;
  /** Letztes Jahr: Einnahmen und Ausgaben, für die Anzeige. */
  lastYear?: {
    income: number;
    expenses: number;
    /** Brutto aus Arbeit, Firma und Rente. */
    gross?: number;
    /** Netto daraus nach Steuern und Sozialabgaben. */
    net?: number;
    /** Jahresbilanz je Zeile (finance.ts): positiv = Einnahme, negativ = Ausgabe. */
    lines?: Record<string, number>;
    /** Veränderung des Kontos im Jahr. */
    change?: number;
    /** Schon in lifeLedger gezählt. */
    folded?: boolean;
  };
  /** Bilanz des ganzen Lebens je Zeile und das Alter, seit dem sie läuft (alte Spielstände fangen später an). */
  lifeLedger?: Record<string, number>;
  lifeLedgerFrom?: number;
  /** Laufende Jahresbilanz (hooks.ts book) und Kontostand zu Jahresbeginn. */
  ledger?: Record<string, number>;
  ledgerStart?: number;
  /** Gewählter Lebensstil (finance.ts LIFESTYLES), Standard normal. */
  lifestyle?: import('./finance').LifestyleId;
  /** Gesamtverdienst über das Leben (brutto). */
  lifetimeEarnings?: number;
  /** Beziehungen (src/life/people.ts). */
  people?: import('./people').PeopleData;
  /** Feste Schulklasse, auch nach der Schule (src/life/klasse.ts). */
  klasse?: import('./klasse').SchoolClass;
  /** Menschen von früher ohne Kontakt und das Alter beim letzten Wiedersehen (src/life/schicksal.ts). */
  frueher?: import('./people').Person[];
  wiedersehen?: number;
  /** Zähler für Ereignisse, z. B. ruf, sucht, karma. */
  vars?: Record<string, number>;
  illnesses?: import('./health').Illness[];
  hobbies?: import('./hobbies').Hobby[];
  assets?: import('./assets').Assets;
  /** Offene Jobangebote (career.ts). */
  offers?: import('./career').JobOfferData[];
  /** Laufende Szene, z. B. Bewerbungsgespräch (scenes.ts). */
  scene?: import('./scenes').SceneState;
  /** Zuletzt gestellte Szenenfragen je Art (gegen Wiederholungen). */
  sceneSeen?: Record<string, string[]>;
  /** Börse, Sparplan, offene Geld-Entscheidung (src/life/market.ts). */
  market?: import('./market').MarketData;
  /** Eigene Firma (src/life/business.ts). */
  business?: import('./business').Business | null;
  /** Weitere eigene Firmen, die nebenher laufen (business-capital.ts). */
  firms?: import('./business').Business[];
  /** Frühere eigene Firmen (für Jobvorschläge, Erfolge und die Familienchronik). */
  businessHistory?: import('./business').BusinessRecord[];
  /** Politik: Partei, Ämter, Wahlkampf, Gesetze (src/life/politics.ts). */
  politics?: import('./politics').PoliticsData;
  /** Jahresverlauf für Graphen (src/life/history.ts). */
  history?: import('./history').HistoryEntry[];
  /** Justiz: Ermittlungen, Führungszeugnis, Haft, Unterwelt (src/life/justice.ts). */
  justice?: import('./justice').JusticeData;
  /** Akte: eigene Fälle zum Anzeigen und Einklagen (src/life/law.ts). */
  law?: import('./law').LawData;
  /** Geburtsjahr nach dem Kalender (zeit.ts). Fehlt es, gilt 2026. */
  jahrgang?: number;
  /** Laufende und erlebte Weltlagen (weltlage.ts). */
  weltlage?: import('./weltlage').WeltlageData;
  /** Lebensziele (ziele.ts) und bereiste Länder (reisen.ts). */
  ziele?: import('./ziele').GoalData;
  reisen?: string[];
  /** Haustiere, auch verstorbene (haustiere.ts). */
  pets?: import('./haustiere').Pet[];
  /** Rückhalt der Eltern: Taschengeld, Studienhilfe (elternhilfe.ts). */
  eltern?: import('./elternhilfe').ParentAid;
  /** Testament beim Notar (familie.ts). */
  testament?: import('./familie').Testament;
  /** Angestellte Berater: Anwalt, Steuerberater … (src/life/advisors.ts). */
  advisors?: import('./advisors').AdvisorData;
  /** Schönheits-OPs, Maske und Pfusch (src/life/schoenheit.ts). */
  schoenheit?: import('./schoenheit').BeautyData;
  /** Erotik-Plattform Samtly, ab 18 (src/life/samtly.ts). */
  samtly?: import('./samtly').SamtlyData;
  /** Musikkarriere: Band oder solo, Songs, Alben, Label (src/life/musik.ts). */
  musik?: import('./musik').MusikData;
  /** Kriminelle Laufbahn: Rang, Aufträge, Ausbau, Ermittler (src/life/laufbahn.ts). */
  bahn?: import('./laufbahn').BahnData;
  /** Königshaus: Reich, Ansehen, Thronfolge, Regierungszeiten (src/life/krone.ts). */
  krone?: import('./krone').KroneData;
  /** Eigener Staat: laufendes Land, früheres Land und Chronik (src/life/staat.ts). */
  staat?: import('./staat').StaatHaus;
  /** Gestrandet: laufender Aufenthalt auf der Insel (insel.ts) und alle überlebten. */
  insel?: import('./insel').InselData;
  inseln?: import('./insel').InselRecord[];
  /** Nachhall zwischen den Bereichen: Id und die Lebensjahre, in denen er kam (nachhall.ts). */
  nachhall?: Record<string, number[]>;
  /** Chaos-Modus: die Sonderregel dieses Lebens (src/life/chaos.ts). */
  chaos?: import('./chaos').ChaosData;
  /** Ruhm und Social Media: Follower, Bekanntheit, Ansehen, Werbeverträge (src/life/fame.ts). */
  fame?: import('./fame-state').FameData;
}

export type { Conditions };
