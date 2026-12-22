import { book, runStudyAid } from './hooks';
import { clampStat, Rng, type GameState, type StatKey } from '../core';
import {
  WORLD,
  formatLocalMoney,
  getCity,
  getQualification,
  gradeFor,
  hasQualification,
  iscedLevel,
  localPrice,
  localWage,
  netIncome,
  place,
  qualificationName,
  syncWorldFlags,
  world,
  type FieldDef,
  type Requirements,
  type StageDef,
  type UniversityDef,
  type VocationDef,
  type WorldData,
  type WorldState,
} from '../world';
import type { EducationLevel, LifeData } from './types';
import { tr } from '../i18n';

/*
 * Bildungsweg je Land: Schulformen, Abschlüsse, Ausbildung und Hochschulen.
 * Die Stufen kommen aus content/world/schools.json, die Hochschulen aus universities.json.
 *
 * Annahmen (bitte prüfen):
 * - Der Notenwert (0 bis 100) folgt jedes Jahr zu 20 % der Intelligenz, plus Zufall ±3.
 * - Die Abschlussnote ist der Notenwert am Ende der Stufe. Für die Zulassung zählt die Note des Abschlusses,
 *   der den Zugang öffnet (Abitur fürs Studium, Bachelor für den Master).
 * - Fach-NC = Beliebtheit des Fachs × Strenge des Landes (Deutschland und Türkei 1,0, USA 0,3). Medizin mindestens 0,95.
 * - Ohne Auswahlverfahren ist der Platz sicher, sobald die Note reicht. Mit Auswahlverfahren (acceptance) entscheidet
 *   der Zufall, gewichtet mit Notenabstand und (USA) SAT.
 * - Studierende zahlen Studiengebühr plus 3.000 € (deutsches Niveau) Lebenshaltung. Wie viel davon die Eltern übernehmen, rechnet elternhilfe.ts.
 * - Azubis, Freiwillige und Doktoranden behalten 30 % ihres Nettos (Rest geht für Wohnen und Alltag drauf).
 */

export const STUDENT_LIVING_GAP_DE = 3000;
export const TRAINEE_KEEP_SHARE = 0.3;
const MEDICAL_FIELDS = ['medizin', 'zahnmedizin'];

const STAGE_FLAGS: Record<StageDef['kind'], string> = {
  school: 'inSchool',
  vocational: 'inAusbildung',
  higher: 'inStudium',
  gap: 'inGapYear',
};

// ---------------------------------------------------------------------------
// Kleine Helfer (bewusst lokal, damit dieses Modul unabhängig vom Rest von src/life bleibt)

function lifeData(state: GameState): LifeData {
  const l = state.extra.life as LifeData | undefined;
  if (!l) throw new Error('Kein Lebensmodul im Spielstand.');
  return l;
}

function setFlag(state: GameState, flag: string, on: boolean) {
  const flags = state.character.flags;
  if (on && !flags.includes(flag)) flags.push(flag);
  if (!on) state.character.flags = flags.filter((f) => f !== flag);
}

function log(state: GameState, text: string, age = state.character.age) {
  state.character.log.push({ age, text });
}

function addStat(state: GameState, key: StatKey, delta: number) {
  state.character.stats[key] = clampStat(state.character.stats[key] + delta);
}

function withRng<T>(state: GameState, fn: (rng: Rng) => T): T {
  const rng = new Rng(state.rngState);
  const result = fn(rng);
  state.rngState = rng.state;
  return result;
}

// ---------------------------------------------------------------------------
// Stufen

export function schoolSystem(state: GameState, data: WorldData = WORLD) {
  const system = data.systems[place(state, data).country.schoolSystem];
  if (!system) throw new Error(`Kein Schulsystem für ${world(state).countryId}.`);
  return system;
}

export function getStage(state: GameState, id: string, data: WorldData = WORLD): StageDef {
  const stage = schoolSystem(state, data).stages.find((s) => s.id === id);
  if (!stage) throw new Error(`Unbekannte Bildungsstufe "${id}".`);
  return stage;
}

/** Laufende Stufe oder null. */
export function currentStage(state: GameState, data: WorldData = WORLD) {
  const e = world(state).enrollment;
  return e ? { enrollment: e, stage: getStage(state, e.stageId, data) } : null;
}

/** Dauer einer Stufe in Jahren für diese Figur (Klassenstufen hängen von Bundesland und bisherigen Schuljahren ab). */
export function stageYears(state: GameState, stage: StageDef, data: WorldData = WORLD): number {
  if (stage.untilClass !== undefined) {
    const { region } = place(state, data);
    const target =
      typeof stage.untilClass === 'number'
        ? stage.untilClass
        : stage.untilClass === 'primaryYears'
          ? (region.primaryYears ?? 4)
          : (region.abiturYears ?? 13);
    return Math.max(1, target - world(state).schoolYears);
  }
  return stage.years ?? 1;
}

/** Alte Bildungsstufe für Jobs und Zusammenfassung, abgeleitet aus den Abschlüssen. */
export function legacyEducationLevel(state: GameState, data: WorldData = WORLD): EducationLevel {
  if (iscedLevel(state, data) >= 5) return 'studium';
  if (hasQualification(state, 'ausbildung', data)) return 'ausbildung';
  if (iscedLevel(state, data) >= 2) return 'schulabschluss';
  return 'none';
}

/** Prüft Zugangsvoraussetzungen. Gibt null zurück, wenn alles passt, sonst den Grund. */
export function checkRequirements(state: GameState, req: Requirements | undefined, grades = lifeData(state).grades, data: WorldData = WORLD): string | null {
  if (!req) return null;
  const ch = state.character;
  const w = world(state);
  if (req.minAge !== undefined && ch.age < req.minAge) return tr`Ab ${req.minAge} Jahren.`;
  if (req.maxAge !== undefined && ch.age > req.maxAge) return tr`Nur bis ${req.maxAge} Jahre.`;
  if (req.noneOf?.some((q) => hasQualification(state, q, data))) return tr`Diesen Abschluss hast du schon.`;
  if (req.anyOf && !req.anyOf.some((q) => hasQualification(state, q, data))) {
    return tr`Braucht ${req.anyOf.map((q) => qualificationName(q, w.countryId, data)).join(' oder ')}.`;
  }
  if (req.minGrades !== undefined && grades < req.minGrades) return tr`Note ${gradeFor(state, req.minGrades, data)} oder besser nötig.`;
  for (const [key, range] of Object.entries(req.stats ?? {}) as [StatKey, { min?: number; max?: number }][]) {
    if (range.min !== undefined && ch.stats[key] < range.min) return tr`Körperliche Eignung fehlt.`;
  }
  return null;
}

function grantQualification(state: GameState, id: string, extra: { grade?: number; institutionId?: string; field?: string }, data: WorldData) {
  const w = world(state);
  const age = state.character.age;
  if (w.qualifications.some((q) => q.id === id && q.field === extra.field)) return;
  w.qualifications.push({ id, age, countryId: w.countryId, ...extra });
  const l = lifeData(state);
  l.education = legacyEducationLevel(state, data);
  syncWorldFlags(state, data);
}

/** Abschluss von außerhalb des Bildungswegs vergeben (z. B. Studium an einer Bundeswehr-Universität in military.ts). */
export function awardQualification(state: GameState, id: string, extra: { grade?: number; institutionId?: string; field?: string } = {}) {
  grantQualification(state, id, extra, WORLD);
}

/** Stufe direkt beginnen (ohne Prüfung der Voraussetzungen). Für Migration und Tests. */
export function enrollStage(state: GameState, stageId: string, details: Partial<NonNullable<WorldState['enrollment']>> = {}, data: WorldData = WORLD) {
  enroll(state, getStage(state, stageId, data), details, data);
}

function enroll(state: GameState, stage: StageDef, details: Partial<NonNullable<WorldState['enrollment']>> = {}, data: WorldData = WORLD) {
  const w = world(state);
  const l = lifeData(state);
  w.enrollment = { stageId: stage.id, yearsDone: 0, years: details.years ?? stageYears(state, stage, data), ...details };
  l.stage = { id: stage.id, yearsDone: 0 };
  setFlag(state, STAGE_FLAGS[stage.kind], true);
  const where = details.universityId ? tr` an der ${universityName(details.universityId, data)}` : '';
  const what = details.field ? ` (${fieldName(details.field, data)})` : details.vocationId ? ` als ${vocation(details.vocationId, data).name}` : '';
  log(state, tr`Du beginnst: ${stage.name}${what}${where}.`);
}

function leaveStage(state: GameState, stage: StageDef) {
  const w = world(state);
  const l = lifeData(state);
  w.enrollment = null;
  l.stage = null;
  setFlag(state, STAGE_FLAGS[stage.kind], false);
}

function partialGrant(state: GameState, stage: StageDef, data: WorldData) {
  const w = world(state);
  const done = w.enrollment?.yearsDone ?? 0;
  const rule = stage.partial?.find((p) => (p.minClass === undefined || w.schoolYears >= p.minClass) && (p.minYears === undefined || done >= p.minYears));
  if (rule && !hasQualification(state, rule.grants, data)) {
    grantQualification(state, rule.grants, { grade: lifeData(state).grades }, data);
    log(state, tr`Du gehst mit ${qualificationName(rule.grants, w.countryId, data)}.`);
  }
}

/** Abschlussprüfung (SAT in den USA, YKS in der Türkei): Wert 0 bis 100 bzw. SAT 400 bis 1600. */
/** Zentrale Aufnahmeprüfungen, die stärker zählen als die Schulnote (Türkei, China, Korea, Japan, Brasilien, Indien, VAE, Nigeria). */
const CENTRAL_EXAMS = ['yks', 'gaokao', 'suneung', 'kyotsu', 'enem', 'cuet', 'emsat', 'jamb'];
const EXAM_NAMES: Record<string, string> = { yks: 'YKS', gaokao: 'Gaokao', suneung: 'Suneung', kyotsu: 'Kyōtsū-Test', enem: 'ENEM', cuet: 'CUET', emsat: 'EmSAT', jamb: 'JAMB (UTME)' };

function writeTest(state: GameState, test: string, rng: Rng) {
  const l = lifeData(state);
  const share = Math.max(0, Math.min(1, 0.55 * (l.grades / 100) + 0.45 * (state.character.stats.smarts / 100) + (rng.next() - 0.5) * 0.16));
  const w = world(state);
  if (test === 'sat') {
    w.tests.sat = Math.round((400 + 1200 * share) / 10) * 10;
    log(state, tr`SAT geschrieben: ${w.tests.sat} Punkte.`);
  } else {
    w.tests[test] = Math.round(share * 100);
    log(state, tr`${EXAM_NAMES[test] ?? test.toUpperCase()} geschrieben: besser als ${w.tests[test]} % der Prüflinge.`);
  }
}

function finishStage(state: GameState, rng: Rng, data: WorldData) {
  const w = world(state);
  const l = lifeData(state);
  const e = w.enrollment!;
  const stage = getStage(state, e.stageId, data);
  if (stage.test) writeTest(state, stage.test, rng);
  const passed = l.grades >= (stage.passGrades ?? 0);
  const grants = e.degree ?? stage.grants;
  const country = w.countryId;

  if (passed && grants) {
    const extra = { grade: l.grades, institutionId: e.universityId, field: e.field ?? e.vocationId };
    grantQualification(state, grants, extra, data);
    for (const q of stage.alsoGrants ?? []) grantQualification(state, q, { grade: l.grades }, data);
    log(state, tr`Abschluss geschafft: ${qualificationName(grants, country, data)} (Note ${gradeFor(state, l.grades, data)}).`);
    addStat(state, 'happiness', stage.kind === 'school' ? 4 : 8);
  } else if (grants) {
    log(state, tr`Abschlussprüfung nicht bestanden: ${stage.name}.`);
    addStat(state, 'happiness', -8);
    partialGrant(state, stage, data);
  } else {
    log(state, `${stage.name} abgeschlossen.`);
  }
  l.completedStages.push(stage.id);
  leaveStage(state, stage);

  if (stage.automatic && stage.next) {
    const rule = stage.next.find((r) => l.grades >= (r.minGrades ?? 0) && (r.chance === undefined || rng.chance(r.chance)));
    if (rule) {
      enroll(state, getStage(state, rule.stage, data), {}, data);
      return;
    }
  }
  if (stage.kind === 'school') l.decision = 'nachDerSchule';
}

/** Jahreswechsel der Bildung: Einschulung, Noten, Geld, Abschlüsse. Verändert state direkt. */
export function educationYear(state: GameState, rng: Rng, age: number, data: WorldData = WORLD) {
  const w = world(state);
  const l = lifeData(state);
  w.applicationsThisYear = [];
  const system = schoolSystem(state, data);

  if (!w.enrollment) {
    if (age === system.startAge && w.schoolYears === 0 && !l.completedStages.length) enroll(state, system.stages[0], {}, data);
    return;
  }

  const e = w.enrollment;
  const stage = getStage(state, e.stageId, data);
  e.yearsDone += 1;
  if (l.stage) l.stage.yearsDone = e.yearsDone;
  if (stage.kind === 'school') w.schoolYears += 1;
  l.grades = clampStat(l.grades + (state.character.stats.smarts - l.grades) * 0.2 + rng.int(-3, 3));

  const uni = e.universityId ? university(e.universityId, data) : null;
  const wageBase = (uni?.wage ?? stage.wage ?? 0) * (e.vocationId ? vocation(e.vocationId, data).wageFactor : 1);
  if (wageBase > 0) {
    const pay = Math.round(netIncome(state, localWage(state, wageBase, data), data) * TRAINEE_KEEP_SHARE);
    state.character.money += pay;
    book(state, 'verguetung', pay);
  }
  const cost = yearlyStudyCost(state, stage, e.tuition, data);
  if (cost > 0) {
    state.character.money -= cost;
    book(state, 'bildung', -cost);
    runStudyAid(state, cost, age);
  }

  if (e.yearsDone >= e.years) finishStage(state, rng, data);
}

/** Einschulung bzw. Stufe zum Spielstart prüfen (z. B. Figur startet mit 4 in den Niederlanden). */
export function educationStart(state: GameState, data: WorldData = WORLD) {
  const w = world(state);
  if (!w.enrollment && state.character.age >= schoolSystem(state, data).startAge && w.schoolYears === 0) {
    enroll(state, schoolSystem(state, data).stages[0], {}, data);
  }
}

// ---------------------------------------------------------------------------
// Abbrechen

export function canLeaveEducation(state: GameState, data: WorldData = WORLD): boolean {
  const cur = currentStage(state, data);
  if (!cur || !state.character.alive) return false;
  return cur.stage.automatic ? cur.stage.dropoutFromAge !== undefined && state.character.age >= cur.stage.dropoutFromAge : true;
}

export function leaveEducation(state: GameState, data: WorldData = WORLD): GameState {
  if (!canLeaveEducation(state, data)) throw new Error('Abbrechen ist gerade nicht möglich.');
  const next = structuredClone(state);
  const { stage } = currentStage(next, data)!;
  partialGrant(next, stage, data);
  leaveStage(next, stage);
  addStat(next, 'happiness', -3);
  log(next, tr`Du hast abgebrochen: ${stage.name}.`);
  return next;
}

// ---------------------------------------------------------------------------
// Wahl des nächsten Bildungswegs

export interface EducationOption {
  stage: StageDef;
  eligible: boolean;
  reason?: string;
  years: number;
  /** Kurzer Hinweis zu Dauer und Geld. */
  hint: string;
  /** Abschluss schon vorhanden: Option wird in der Oberfläche ausgeblendet. */
  redundant: boolean;
}

const KIND_ORDER: Record<StageDef['kind'], number> = { higher: 0, vocational: 1, school: 2, gap: 3 };

/** Was die Figur jetzt beginnen kann (nach der Schule oder später im Leben). */
export function educationOptions(state: GameState, data: WorldData = WORLD): EducationOption[] {
  const w = world(state);
  const working = state.character.flags.includes('hasJob');
  return schoolSystem(state, data)
    .stages.filter((s) => !s.automatic)
    .map((stage) => {
      const years = stage.pick === 'university' ? (stage.years ?? 0) : stageYears(state, stage, data);
      let reason: string | null = null;
      if (!state.character.alive) reason = tr`Die Figur lebt nicht mehr.`;
      else if (w.enrollment) reason = tr`Du bist schon in einer Ausbildung.`;
      else if (working && !stage.parallelWork) reason = tr`Erst den Job kündigen.`;
      else reason = checkRequirements(state, stage.requires, admissionGrade(state, stage, data), data);
      if (!reason && stage.pick === 'vocation' && !vocationOptions(state, data).some((v) => v.eligible)) reason = tr`Kein Ausbildungsberuf passt.`;
      if (!reason && stage.pick === 'university' && !fieldOptions(state, stage.id, data).some((f) => f.eligible)) reason = tr`Keine Hochschule nimmt dich mit dieser Note.`;
      const parts = [years ? tr`${years} Jahre` : tr`je nach Fach`];
      if (stage.wage) parts.push(tr`${formatLocalMoney(state, localWage(state, stage.wage, data), data)} brutto/Jahr`);
      if (stage.cost) parts.push(tr`kostet ${formatLocalMoney(state, localPrice(state, stage.cost, 'goods', data), data)}/Jahr`);
      if (stage.parallelWork) parts.push(tr`neben dem Job`);
      const redundant = !!stage.requires?.noneOf?.some((q) => hasQualification(state, q, data));
      return { stage, eligible: !reason, reason: reason ?? undefined, years, hint: parts.join(' · '), redundant };
    })
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || KIND_ORDER[a.stage.kind] - KIND_ORDER[b.stage.kind]);
}

/** Note, die für den Zugang zählt: Note des höchsten passenden Abschlusses (Abitur fürs Studium, Bachelor für den Master). */
export function admissionGrade(state: GameState, stage: StageDef, data: WorldData = WORLD): number {
  const w = world(state);
  const l = lifeData(state);
  const relevant = new Set(stage.requires?.anyOf ?? []);
  const records = w.qualifications.filter((r) => relevant.has(r.id) || (getQualification(r.id, data).groups ?? []).some((g) => relevant.has(g)));
  let grade = records.length ? Math.max(...records.map((r) => r.grade ?? l.grades)) : l.grades;
  // Türkei, China, Korea …: Die Hochschulzulassung hängt vor allem an der zentralen Prüfung (YKS, Gaokao, Suneung …).
  const exam = CENTRAL_EXAMS.find((t) => w.tests[t] !== undefined);
  if (stage.pick === 'university' && stage.degree === 'bachelor' && exam) grade = 0.4 * grade + 0.6 * w.tests[exam]!;
  // USA: Mit Associate Degree vom Community College ist der Wechsel an eine Uni leichter.
  if (stage.degree === 'bachelor' && hasQualification(state, 'associate', data)) grade = Math.min(100, grade + 8);
  return grade;
}

// --- Ausbildungsberufe

export function vocation(id: string, data: WorldData = WORLD): VocationDef {
  const v = data.vocations.find((x) => x.id === id);
  if (!v) throw new Error(`Unbekannter Ausbildungsberuf "${id}".`);
  return v;
}

export function vocationOptions(state: GameState, data: WorldData = WORLD) {
  const stage = schoolSystem(state, data).stages.find((s) => s.pick === 'vocation');
  return data.vocations.map((v) => {
    // Außerhalb Deutschlands gibt es keine eigene mittlere Reife: dort reicht der Pflichtschulabschluss.
    const req = world(state).countryId === 'DE' ? v.requires : { ...v.requires, anyOf: v.requires.anyOf?.map((q) => (q === 'mittlere_reife' ? 'pflichtschule' : q)) };
    const reason = checkRequirements(state, req, lifeData(state).grades, data);
    const wage = stage?.wage ? localWage(state, stage.wage * v.wageFactor, data) : 0;
    return { vocation: v, eligible: !reason, reason: reason ?? undefined, wage };
  });
}

// --- Hochschulen

export function university(id: string, data: WorldData = WORLD): UniversityDef {
  const u = data.universities.find((x) => x.id === id);
  if (!u) throw new Error(`Unbekannte Hochschule "${id}".`);
  return u;
}

export function universityName(id: string, data: WorldData = WORLD): string {
  return university(id, data).name;
}

export function field(id: string, data: WorldData = WORLD): FieldDef {
  const f = data.fields.find((x) => x.id === id);
  if (!f) throw new Error(`Unbekanntes Fach "${id}".`);
  return f;
}

export function fieldName(id: string, data: WorldData = WORLD): string {
  return data.fields.find((f) => f.id === id)?.name ?? data.vocations.find((v) => v.id === id)?.name ?? id;
}

/** Fächer, die eine Hochschule anbietet. */
export function universityFields(u: UniversityDef, data: WorldData = WORLD): string[] {
  const base = u.fields ?? data.universityKinds[u.kind]?.fields ?? [];
  return [...new Set([...base, ...(u.fieldsAdd ?? [])])].filter((f) => !(u.fieldsRemove ?? []).includes(f));
}

function universitiesInCountry(state: GameState, data: WorldData) {
  const countryId = world(state).countryId;
  return data.universities.filter((u) => getCity(u.city, data).country === countryId);
}

/** Fächer, die für diese Stufe in Frage kommen (Master/Promotion nur im bisherigen Fach). */
function allowedFields(state: GameState, stage: StageDef, data: WorldData): string[] {
  if (stage.field) return [stage.field];
  if (stage.degree === 'bachelor' || stage.degree === 'mba') return stage.degree === 'mba' ? ['bwl'] : data.fields.map((f) => f.id);
  const studied = world(state).qualifications.filter((q) => q.field && data.fields.some((f) => f.id === q.field)).map((q) => q.field!);
  return [...new Set(studied)];
}

/** Benötigte Note (0 bis 100) für ein Fach an einer Hochschule. */
export function requiredGrade(state: GameState, stage: StageDef, u: UniversityDef, fieldId: string, data: WorldData = WORLD): number {
  const countryId = world(state).countryId;
  if (stage.degree !== 'bachelor') return Math.max(stage.requires?.minGrades ?? 0, Math.round((u.minGrade ?? 0) * 0.9));
  let strict = data.strictness[countryId] ?? 0.5;
  if (MEDICAL_FIELDS.includes(fieldId)) strict = Math.max(strict, 0.95);
  // Target-Unis (Ansehen ab 85) wollen bessere Noten: je Punkt darüber 2,5 Notenpunkte mehr (TUM 95: +25).
  const elite = u.acceptance === undefined && u.prestige > 85 ? (u.prestige - 85) * 2.5 : 0;
  return Math.min(95, Math.max(u.minGrade ?? 0, Math.round(field(fieldId, data).demand * strict + elite)));
}

export interface UniversityOption {
  university: UniversityDef;
  cityName: string;
  required: number;
  /** Zulassungschance 0 bis 1 (0 = keine Chance). */
  chance: number;
  /** Studiengebühr pro Jahr in Landeswährung (vor Stipendium). */
  tuition: number;
  years: number;
  degree: string;
  eligible: boolean;
  reason?: string;
}

function acceptsEntry(state: GameState, stage: StageDef, u: UniversityDef, data: WorldData): string | null {
  if (stage.degree !== 'bachelor') return null;
  const accepts = data.universityKinds[u.kind]?.accepts ?? ['hochschulreife', 'meister'];
  const nl = world(state).countryId === 'NL' && u.kind === 'fh';
  if (accepts.some((q) => hasQualification(state, q, data)) || (nl && hasQualification(state, 'ausbildung', data))) return null;
  return tr`Braucht ${accepts.map((q) => qualificationName(q, world(state).countryId, data)).join(' oder ')}.`;
}

/** Alles, was ein Jahr dieser Stufe kostet: Kursgebühr, Studiengebühr und im Studium die Lebenshaltung. Vor dem Zuschuss der Eltern. */
export function yearlyStudyCost(state: GameState, stage: StageDef, tuition = 0, data: WorldData = WORLD): number {
  const course = stage.cost ? localPrice(state, stage.cost, 'goods', data) : 0;
  return course + (stage.kind === 'higher' ? tuition + localPrice(state, STUDENT_LIVING_GAP_DE, 'living', data) : 0);
}

/** Studiengebühr pro Jahr für diese Figur (US: in-state/out-of-state, Schottland: gebührenfrei für Schotten). */
export function tuitionFor(state: GameState, u: UniversityDef, data: WorldData = WORLD): number {
  const w = world(state);
  const uniRegion = getCity(u.city, data).region;
  if (u.tuitionOutOfState !== undefined && uniRegion !== w.regionId) return u.tuitionOutOfState;
  if (uniRegion === w.regionId && place(state, data).region.freeTuition) return 0;
  return u.tuition;
}

function programYears(state: GameState, stage: StageDef, u: UniversityDef, f: FieldDef | undefined, data: WorldData): { years: number; degree: string } {
  const w = world(state);
  const degree = u.degree ?? (stage.degree === 'bachelor' ? (f?.degree?.[w.countryId] ?? 'bachelor') : stage.degree!);
  if (u.years) return { years: u.years, degree };
  if (stage.degree !== 'bachelor') return { years: stage.years ?? 2, degree };
  const fy = f?.years;
  const years = typeof fy === 'number' ? fy : (fy?.[w.countryId] ?? data.bachelorYears[w.regionId] ?? data.bachelorYears[w.countryId] ?? 3);
  return { years, degree };
}

/** Zulassungschance, ohne Zufall. */
export function admissionChance(state: GameState, stage: StageDef, u: UniversityDef, fieldId: string, data: WorldData = WORLD): number {
  const grade = admissionGrade(state, stage, data);
  const required = requiredGrade(state, stage, u, fieldId, data);
  if (grade < required) return 0;
  let chance = 1;
  if (u.acceptance !== undefined) {
    chance = u.acceptance * (1 + (grade - required) / 12);
    const sat = world(state).tests.sat;
    if (u.sat && sat !== undefined) chance *= Math.max(0.3, Math.min(1.6, 1 + (sat - u.sat) / 200));
  }
  const apt = field(fieldId, data).aptitude;
  if (apt && stage.degree === 'bachelor') chance *= Math.max(0.05, Math.min(1, (state.character.stats[apt] - 30) / 50));
  return Math.max(0, Math.min(0.95, chance));
}

/** Hochschulen im Land für ein Fach, beste zuerst. */
export function universityOptions(state: GameState, stageId: string, fieldId: string, data: WorldData = WORLD): UniversityOption[] {
  const stage = getStage(state, stageId, data);
  const w = world(state);
  const f = data.fields.find((x) => x.id === fieldId);
  return universitiesInCountry(state, data)
    .filter((u) => universityFields(u, data).includes(fieldId))
    .map((u) => {
      const required = requiredGrade(state, stage, u, fieldId, data);
      const entry = acceptsEntry(state, stage, u, data);
      const applied = w.applicationsThisYear.includes(u.id);
      const chance = entry ? 0 : admissionChance(state, stage, u, fieldId, data);
      const reason = entry ?? (applied ? tr`Dieses Jahr schon beworben.` : chance === 0 ? tr`Note ${gradeFor(state, required, data)} oder besser nötig.` : undefined);
      const { years, degree } = programYears(state, stage, u, f, data);
      return {
        university: u,
        cityName: getCity(u.city, data).name,
        required,
        chance,
        tuition: tuitionFor(state, u, data),
        years,
        degree,
        eligible: !reason,
        reason,
      };
    })
    .sort((a, b) => b.university.prestige - a.university.prestige);
}

/** Fächer mit Anzahl passender Hochschulen und bester Chance. */
export function fieldOptions(state: GameState, stageId: string, data: WorldData = WORLD) {
  const stage = getStage(state, stageId, data);
  return allowedFields(state, stage, data)
    .map((id) => {
      const unis = universityOptions(state, stageId, id, data);
      const open = unis.filter((u) => u.eligible);
      return { field: field(id, data), offered: unis.length, open: open.length, bestChance: Math.max(0, ...open.map((u) => u.chance)), eligible: open.length > 0 };
    })
    .filter((f) => f.offered > 0);
}

export interface EducationResult {
  state: GameState;
  success: boolean;
  text: string;
}

/** Bewerbung an einer Hochschule. Bei Zusage beginnt das Studium sofort. Eine Bewerbung pro Hochschule und Jahr. */
export function applyToUniversity(state: GameState, stageId: string, universityId: string, fieldId: string, data: WorldData = WORLD): EducationResult {
  const stage = getStage(state, stageId, data);
  const blocked = educationOptions(state, data).find((o) => o.stage.id === stageId);
  if (!blocked?.eligible) return { state, success: false, text: blocked?.reason ?? tr`Gerade nicht möglich.` };
  const option = universityOptions(state, stageId, fieldId, data).find((o) => o.university.id === universityId);
  if (!option) return { state, success: false, text: tr`Diese Hochschule bietet das Fach nicht an.` };
  if (!option.eligible) return { state, success: false, text: option.reason ?? tr`Gerade nicht möglich.` };

  const next = structuredClone(state);
  const w = world(next);
  const l = lifeData(next);
  w.applicationsThisYear.push(universityId);
  const u = option.university;
  const admitted = withRng(next, (rng) => rng.chance(option.chance));
  if (!admitted) {
    const text = tr`Absage von der ${u.name}.`;
    log(next, text);
    return { state: next, success: false, text };
  }
  const aid = withRng(next, (rng) => scholarship(option.tuition, l.grades, u, rng));
  const tuition = Math.round(option.tuition * (1 - aid));
  if (l.decision === 'nachDerSchule') l.decision = null;
  enroll(next, stage, { universityId, field: fieldId, years: option.years, degree: option.degree, tuition, aid }, data);
  const aidText = aid > 0 ? tr` Stipendium: ${Math.round(aid * 100)} % der Gebühren.` : '';
  const text = tr`Zusage von der ${u.name}!${aidText}`;
  log(next, text);
  addStat(next, 'happiness', 6);
  return { state: next, success: true, text };
}

/**
 * Stipendium als Anteil der Studiengebühr.
 * Annahme: Teure Privatunis (ab 20.000 im Jahr) vergeben Bedarfs- und Leistungsstipendien, im Schnitt etwa 40 %.
 * Sonst gibt es nur bei sehr guten Noten gelegentlich ein Leistungsstipendium.
 */
function scholarship(tuition: number, grades: number, u: UniversityDef, rng: Rng): number {
  if (tuition <= 0) return 0;
  const expensive = tuition >= 20_000 && u.tuitionOutOfState === undefined;
  if (expensive) return Math.min(1, Math.round((rng.next() * 0.7 + (grades >= 85 ? 0.2 : 0)) * 20) / 20);
  return grades >= 90 && rng.chance(0.3) ? 0.5 : 0;
}

/** Ausbildung, Schule oder Auszeit ohne Hochschulbewerbung beginnen. */
export function startEducation(state: GameState, stageId: string, vocationId?: string, data: WorldData = WORLD): EducationResult {
  const option = educationOptions(state, data).find((o) => o.stage.id === stageId);
  if (!option) throw new Error(`Bildungsweg "${stageId}" gibt es hier nicht.`);
  if (!option.eligible) return { state, success: false, text: option.reason ?? tr`Gerade nicht möglich.` };
  if (option.stage.pick === 'university') throw new Error('Für ein Studium bitte applyToUniversity nutzen.');
  if (option.stage.pick === 'vocation') {
    const v = vocationOptions(state, data).find((x) => x.vocation.id === vocationId);
    if (!v) throw new Error('Bitte einen Ausbildungsberuf wählen.');
    if (!v.eligible) return { state, success: false, text: v.reason ?? tr`Gerade nicht möglich.` };
  }
  const next = structuredClone(state);
  const l = lifeData(next);
  if (l.decision === 'nachDerSchule') l.decision = null;
  enroll(next, option.stage, vocationId ? { vocationId } : {}, data);
  return { state: next, success: true, text: tr`Du beginnst: ${option.stage.name}.` };
}

/** Nach der Schule direkt arbeiten. */
export function skipEducation(state: GameState): GameState {
  const next = structuredClone(state);
  const l = lifeData(next);
  if (l.decision !== 'nachDerSchule') throw new Error('Gerade steht keine Entscheidung nach der Schule an.');
  l.decision = null;
  log(next, tr`Du willst direkt Geld verdienen.`);
  return next;
}

/** Beschreibung der laufenden Stufe für die Anzeige, z. B. "Gymnasium, 3. Jahr". */
export function enrollmentLabel(state: GameState, data: WorldData = WORLD): { emoji: string; title: string; sub?: string } | null {
  const cur = currentStage(state, data);
  if (!cur) return null;
  const { enrollment: e, stage } = cur;
  const parts = [e.field ? fieldName(e.field, data) : e.vocationId ? vocation(e.vocationId, data).name : null, e.universityId ? university(e.universityId, data).short : null].filter(Boolean);
  return { emoji: stage.emoji, title: tr`${stage.name}, ${e.yearsDone + 1}. Jahr`, sub: parts.length ? parts.join(' · ') : undefined };
}
