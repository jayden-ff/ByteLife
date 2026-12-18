import type { GameState, Rng } from '../core';
import justiceDataRaw from '../content/world/justice.json';
import type { LifeContent } from './types';
import { addStat, clamp, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { breakUp, partnerOf } from './people';
import { endJob } from './career';
import { openScene, currentScene } from './scenes';
import type { SceneState } from './scenes';
import { registerMoveHook } from './hooks';
import { localize, tr } from '../i18n';

const justiceData = localize(justiceDataRaw);

/*
 * Justiz: Ermittlungen, Fahndung, Verhör, Gericht, Strafmaß je Land, Bewährung und Führungszeugnis.
 * Zustand in life.justice (optional, wird bei Bedarf angelegt; alte Spielstände werden dabei übernommen).
 *
 * Ablauf einer Tat (crime.ts):
 * 1. Gelingt sie, wird sie selten entdeckt, misslingt sie, oft. Entdeckt heißt: auf frischer Tat (sofort Verhör)
 *    oder eine Ermittlung beginnt (Akte mit Beweislage 0 bis 100).
 * 2. Ermittlungen wachsen jedes Jahr (Polizeistärke des Landes, Fahndungsdruck). Ab 60 % Beweislage droht die
 *    Festnahme, nach einer Verjährungsfrist wird eingestellt. Untertauchen und Beweise vernichten bremsen.
 * 3. Festnahme: Verhör als Szene. Danach Freilassung mangels Beweisen oder Anklage, dann Gericht als Szene.
 * 4. Urteil nach Schwere, Vorstrafen und Landesrecht: Verwarnung, Sozialstunden, Geldstrafe, Bewährung oder Haft.
 *    Jedes Urteil kommt ins Führungszeugnis und wird nach einer Frist getilgt (in den USA nie).
 *
 * Flags für andere Module: inHaft, gesucht (Fahndung oder auf der Flucht), bewaehrung, vorbestraft (sichtbarer
 * Eintrag im Führungszeugnis), warVorbestraft (jemals verurteilt).
 */

export interface JusticeRule {
  juvenileAge: number;
  adultAge: number;
  sentenceMult: number;
  maxYears: number;
  probationMax: number;
  probationYears: [number, number];
  release: number;
  pleaDeal: number;
  expunge: [number, number, number] | null;
  police: number;
  lawyerCost: number;
  prison: string;
  court: string;
  fineUnit: string;
  bail?: boolean;
  lenient?: string[];
}

const RULES = justiceData.countries as unknown as Record<string, JusticeRule>;

export function justiceRule(countryOrState: string | GameState): JusticeRule {
  const id = typeof countryOrState === 'string' ? countryOrState : world.countryId(countryOrState);
  return RULES[id] ?? RULES.DE;
}

export type RecordOutcome = 'verwarnung' | 'sozialstunden' | 'geldstrafe' | 'bewaehrung' | 'haft' | 'jugendstrafe';

export interface RecordEntry {
  crimeId: string;
  title: string;
  age: number;
  outcome: RecordOutcome;
  years?: number;
  severity: number;
  country: string;
  /** Ab diesem Alter getilgt. null: bleibt für immer. */
  clearAge: number | null;
}

export interface CrimeCase {
  id: number;
  crimeId: string;
  title: string;
  emoji: string;
  severity: number;
  /** Beweislage 0 bis 100. */
  evidence: number;
  /** Alter bei der Tat. */
  age: number;
  /** Jahre, seit die Akte offen ist. */
  years: number;
  accomplice?: boolean;
  /** Beute aus der Tat (Landeswährung): wird bei einer Verurteilung eingezogen. */
  loot?: number;
  /** Bis zu diesem Alter keine Festnahme (nach Freilassung). */
  quietUntil?: number;
}

export interface JusticeStats {
  committed: number;
  success: number;
  caught: number;
  convictions: number;
  acquittals: number;
  escapes: number;
  snitched: number;
  paroles: number;
  /** Beute gesamt und eingezogen (Landeswährung). */
  loot?: number;
  /** Begangene Taten je Art (Id → Anzahl), für Erfolge und das Sammelalbum. */
  kinds?: Record<string, number>;
  confiscated?: number;
}

export interface OrgMembership {
  id: string;
  rank: number;
  since: number;
}

export interface PrisonData {
  /** Alter bei Haftantritt. */
  since: number;
  faction?: string;
  /** Ausbruchsvorbereitung 0 bis 3. */
  prep: number;
  /** Frühestes Alter für die nächste Anhörung. */
  hearingAge?: number;
  respect: number;
}

export interface PendingTrial {
  caseId: number;
  crimeId: string;
  title: string;
  severity: number;
  evidence: number;
  /** Strafmilderung durch Kooperation (Faktor). */
  mult: number;
  confess: number;
  loot?: number;
}

export interface JusticeData {
  /** Ruf in der Unterwelt 0 bis 100. */
  rep: number;
  /** Fahndungsdruck 0 bis 100. */
  heat: number;
  cases: CrimeCase[];
  record: RecordEntry[];
  stats: JusticeStats;
  org?: OrgMembership | null;
  prison?: PrisonData | null;
  probation?: { until: number; suspended: number } | null;
  /** Anwalt unter Vertrag: 0 keiner, 1 erfahren, 2 Spitzenkanzlei. */
  lawyer?: number;
  /** In diesem Jahr untergetaucht. */
  lowAge?: number;
  pending?: PendingTrial | null;
  /** Ins Ausland geflohen: Rückkehr in dieses Land öffnet die Akten wieder (bis zur Verjährung). */
  exile?: { country: string; until: number; cases: CrimeCase[] } | null;
  /** Schwarzgeld in Landeswährung: Beute, die noch nicht ausgegeben oder gewaschen ist (steckt im Kontostand). */
  dirty?: number;
  nextId: number;
}

const EMPTY_STATS: JusticeStats = { committed: 0, success: 0, caught: 0, convictions: 0, acquittals: 0, escapes: 0, snitched: 0, paroles: 0 };

/** Justizdaten, bei Bedarf angelegt. Übernimmt Haft, Bewährung und Vorstrafe aus alten Spielständen. */
export function justice(state: GameState): JusticeData {
  const l = life(state);
  if (l.justice) return l.justice;
  const vars = l.vars ?? {};
  const age = state.character.age;
  const j: JusticeData = { rep: Math.min(40, (vars.kriminell ?? 0) * 5), heat: hasFlag(state, 'gesucht') ? 60 : 0, cases: [], record: [], stats: { ...EMPTY_STATS }, nextId: 1 };
  if (hasFlag(state, 'vorbestraft') || hasFlag(state, 'jugendakte') && (vars.vorstrafen ?? 0) > 0) {
    const years = vars.haftGesamt ?? 0;
    j.record.push({ crimeId: 'alt', title: tr`Frühere Verurteilung`, age, outcome: years > 0 ? 'haft' : 'bewaehrung', years: years || undefined, severity: years > 0 ? 3 : 2, country: world.countryId(state), clearAge: age + (years > 1 ? 10 : 5) });
    j.stats.convictions = Math.max(1, vars.vorstrafen ?? 1);
  }
  if (hasFlag(state, 'inHaft')) j.prison = { since: age - Math.max(0, (vars.haftJahre ?? 1) - Math.max(0, (vars.haftBis ?? age) - age)), prep: 0, respect: 20 };
  if (hasFlag(state, 'bewaehrung')) j.probation = { until: age + 2, suspended: 1 };
  l.justice = j;
  return j;
}

/** Beute verbuchen: aufs Konto, aber als Schwarzgeld markiert. */
export function addLoot(state: GameState, amount: number) {
  if (amount <= 0) return;
  state.character.money += amount;
  const j = justice(state);
  j.dirty = (j.dirty ?? 0) + amount;
  j.stats.loot = (j.stats.loot ?? 0) + amount;
}

/** Schwarzgeld waschen: Anteil wird sauber (Rückgabe: gewaschener Betrag). */
export function launder(state: GameState, share: number): number {
  const j = justice(state);
  const amount = Math.round((j.dirty ?? 0) * clamp(share, 0, 1));
  j.dirty = Math.max(0, (j.dirty ?? 0) - amount);
  return amount;
}

/** Bei einer Verurteilung zieht die Justiz die Beute der Tat ein (Wertersatz) und dazu Schwarzgeld, höchstens das Guthaben. */
function confiscate(state: GameState, loot = 0): string {
  const j = justice(state);
  const amount = Math.min(Math.max(0, state.character.money), Math.round(loot + (j.dirty ?? 0) * 0.8));
  j.dirty = 0;
  if (amount <= 0) return '';
  state.character.money -= amount;
  j.stats.confiscated = (j.stats.confiscated ?? 0) + amount;
  return tr` Die Justiz zieht ${formatMoney(amount, state)} an Taterträgen ein.`;
}

export const WANTED_STARS = 5;

/** Fahndungsstufe 0 bis 5, aus Fahndungsdruck und offenen Akten. */
export function wantedLevel(state: GameState): number {
  const l = life(state);
  if (!l.justice && !hasFlag(state, 'gesucht')) return 0;
  const j = justice(state);
  const maxEv = Math.max(0, ...j.cases.map((c) => c.evidence));
  const v = Math.max(j.heat, maxEv * 0.9, hasFlag(state, 'gesucht') ? 80 : 0);
  return clamp(Math.ceil(v / 20), 0, WANTED_STARS);
}

// ---------------------------------------------------------------------------
// Führungszeugnis

/** Gibt es einen Eintrag, der noch nicht getilgt ist? */
export function hasVisibleRecord(state: GameState): boolean {
  const l = life(state);
  if (!l.justice) return hasFlag(state, 'vorbestraft');
  const age = state.character.age;
  return l.justice.record.some((r) => r.outcome !== 'verwarnung' && (r.clearAge === null || r.clearAge > age));
}

export function visibleRecord(state: GameState): RecordEntry[] {
  const l = life(state);
  if (!l.justice) return [];
  const age = state.character.age;
  return l.justice.record.filter((r) => r.outcome !== 'verwarnung' && (r.clearAge === null || r.clearAge > age));
}

/** Anzahl früherer Verurteilungen (die Polizei kennt Wiederholungstäter). */
export function priorConvictions(state: GameState): number {
  return life(state).justice?.record.filter((r) => r.outcome !== 'verwarnung').length ?? 0;
}

/** Schwerster sichtbarer Eintrag (0 = sauber). */
export function recordSeverity(state: GameState): number {
  const rec = visibleRecord(state);
  if (!rec.length) return hasVisibleRecord(state) ? 2 : 0;
  return Math.max(...rec.map((r) => (r.outcome === 'haft' ? Math.max(3, r.severity) : r.outcome === 'geldstrafe' ? 1 : r.severity)));
}

/** Faktor auf Bewerbungschancen durch das Führungszeugnis. */
export function recordPenalty(state: GameState): number {
  const sev = recordSeverity(state);
  if (sev === 0) return 1;
  const worst = visibleRecord(state).some((r) => r.outcome === 'haft') ? 'haft' : sev <= 1 ? 'fine' : 'mid';
  return worst === 'haft' ? 0.4 : worst === 'mid' ? 0.55 : 0.8;
}

function clearAgeFor(rule: JusticeRule, age: number, outcome: RecordOutcome, years = 0): number | null {
  if (outcome === 'verwarnung') return age;
  if (outcome === 'sozialstunden') return age + 2;
  if (outcome === 'jugendstrafe') return age + years + (rule.expunge ? rule.expunge[1] : 5);
  if (!rule.expunge) return null;
  if (outcome === 'geldstrafe') return age + rule.expunge[0];
  if (outcome === 'bewaehrung' || years <= 1) return age + years + rule.expunge[1];
  return age + years + rule.expunge[2];
}

export function addRecord(state: GameState, entry: Omit<RecordEntry, 'clearAge' | 'country' | 'age'> & { age?: number }) {
  const j = justice(state);
  const age = entry.age ?? state.character.age;
  const rule = justiceRule(state);
  j.record.push({ ...entry, age, country: world.countryId(state), clearAge: clearAgeFor(rule, age, entry.outcome, entry.years) });
  if (entry.outcome !== 'verwarnung') {
    j.stats.convictions += 1;
    setFlag(state, 'warVorbestraft', true);
  }
  syncRecordFlags(state);
}

/** Flag "vorbestraft" folgt dem Führungszeugnis. Von Ereignissen direkt gesetzte Flags werden zu Einträgen. */
export function syncRecordFlags(state: GameState) {
  const j = justice(state);
  const age = state.character.age;
  if (hasFlag(state, 'vorbestraft') && !j.record.some((r) => r.clearAge === null || r.clearAge > age)) {
    const rule = justiceRule(state);
    j.record.push({ crimeId: 'unbekannt', title: tr`Verurteilung`, age, outcome: 'bewaehrung', severity: 2, country: world.countryId(state), clearAge: clearAgeFor(rule, age, 'bewaehrung') });
    setFlag(state, 'warVorbestraft', true);
  }
  setFlag(state, 'vorbestraft', hasVisibleRecord(state));
}

// ---------------------------------------------------------------------------
// Ermittlungen

export interface CaseInput {
  crimeId: string;
  title: string;
  emoji?: string;
  severity: number;
  evidence: number;
  accomplice?: boolean;
  loot?: number;
}

/** Ermittlung starten (auch für andere Module, z. B. Korruption in der Politik). Gibt die Akte zurück. */
export function openCase(state: GameState, _content: LifeContent | undefined, _rng: Rng | undefined, input: CaseInput): CrimeCase {
  const j = justice(state);
  // Gleiche Tat noch offen: Beweise legen zu statt einer zweiten Akte.
  const same = j.cases.find((c) => c.crimeId === input.crimeId);
  if (same) {
    same.evidence = clamp(same.evidence + Math.round(input.evidence / 2), 0, 100);
    same.severity = Math.max(same.severity, input.severity);
    if (input.loot) same.loot = (same.loot ?? 0) + input.loot;
    return same;
  }
  // Amtsträger: Ermittlungen gegen Abgeordnete starten langsamer (Immunität muss erst aufgehoben werden).
  const immunity = hasFlag(state, 'imAmt') ? 0.7 : 1;
  const c: CrimeCase = {
    id: j.nextId++,
    crimeId: input.crimeId,
    title: input.title,
    emoji: input.emoji ?? '📁',
    severity: input.severity,
    evidence: clamp(Math.round(input.evidence * immunity), 0, 100),
    age: state.character.age,
    years: 0,
    ...(input.accomplice ? { accomplice: true } : {}),
    ...(input.loot ? { loot: input.loot } : {}),
  };
  j.cases.push(c);
  j.heat = clamp(j.heat + input.severity * 6, 0, 100);
  return c;
}

/** Nach wie vielen Jahren eine Ermittlung eingestellt wird (vereinfachte Verjährung). */
export function statuteYears(severity: number): number {
  return severity <= 1 ? 2 : severity === 2 ? 4 : severity === 3 ? 7 : severity === 4 ? 12 : 25;
}

function closeCase(state: GameState, id: number) {
  const j = justice(state);
  j.cases = j.cases.filter((c) => c.id !== id);
}

/** Festnahme: Verhör als Szene (oder sofortiges Urteil, wenn gerade keine Szene möglich ist). */
export function arrest(state: GameState, content: LifeContent, rng: Rng, c: CrimeCase, opts: { flagrant?: boolean; interactive?: boolean } = {}) {
  const j = justice(state);
  j.stats.caught += 1;
  setFlag(state, 'gesucht', false);
  const ch = state.character;
  const rule = justiceRule(state);
  const partner = partnerOf(state);
  if (partner) partner.bond = Math.max(0, partner.bond - 12);
  if (ch.age < rule.juvenileAge) {
    closeCase(state, c.id);
    addRecord(state, { crimeId: c.crimeId, title: c.title, outcome: 'verwarnung', severity: c.severity });
    setFlag(state, 'jugendakte', true);
    addStat(state, 'happiness', -5);
    log(state, tr`${c.emoji} Die Polizei bringt dich nach Hause. Deine Eltern sind fassungslos.`);
    return;
  }
  // Bagatellen ohne Verhör: Verwarnung oder Strafbefehl.
  if (c.severity <= 1) {
    closeCase(state, c.id);
    log(state, `${c.emoji} ${c.title}: ${sentence(state, c.severity, rng, 1, { crimeId: c.crimeId, title: c.title, loot: c.loot })}`);
    return;
  }
  if (opts.interactive === false || currentScene(state)) {
    // Ohne Szene: das Verfahren läuft im Schnelldurchlauf mit durchschnittlicher Verteidigung.
    closeCase(state, c.id);
    const acquit = rng.chance(courtChance(state, 0.5, c.severity, c.evidence, 0));
    if (acquit) {
      j.stats.acquittals += 1;
      log(state, tr`${c.emoji} ${c.title}: Freispruch aus Mangel an Beweisen.`);
    } else log(state, tr`${c.emoji} ${c.title}: Schuldig. ${sentence(state, c.severity, rng, 1, { crimeId: c.crimeId, title: c.title, loot: c.loot })}`);
    return;
  }
  openScene(state, content, rng, 'verhoer', {
    caseId: c.id,
    crime: c.title,
    severity: c.severity,
    evidence: c.evidence,
    accomplice: c.accomplice ? 1 : 0,
    flagrant: opts.flagrant ? 1 : 0,
    lawyer: j.lawyer ?? 0,
    gang: j.org ? 1 : 0,
  });
}

// ---------------------------------------------------------------------------
// Verhör (Szene "verhoer")

function ctxNum(sc: { ctx: Record<string, number | string> }, key: string): number {
  const v = sc.ctx[key];
  return typeof v === 'number' ? v : 0;
}

/** Beweislage nach dem Verhör. */
function evidenceAfterInterrogation(sc: SceneState, perf: number): number {
  return clamp(ctxNum(sc, 'evidence') + (0.5 - perf) * 44 + ctxNum(sc, 'confess') * 40 - ctxNum(sc, 'snitch') * 5 + ctxNum(sc, 'flagrant') * 5, 0, 100);
}

export function interrogationChance(_state: GameState, sc: SceneState, perf: number): number {
  if (ctxNum(sc, 'confess') > 0) return 0;
  return clamp(0.5 + (40 - evidenceAfterInterrogation(sc, perf)) / 40, 0.02, 0.92);
}

export function finishInterrogation(state: GameState, _content: LifeContent, sc: SceneState, perf: number, rng: Rng) {
  const j = justice(state);
  const caseId = ctxNum(sc, 'caseId');
  const c = j.cases.find((x) => x.id === caseId);
  const title = String(sc.ctx.crime ?? c?.title ?? tr`die Tat`);
  const snitch = ctxNum(sc, 'snitch') > 0;
  if (snitch) {
    j.rep = clamp(j.rep - 35, 0, 100);
    j.stats.snitched += 1;
    setFlag(state, 'verraeter', true);
    if (j.org) {
      log(state, tr`Deine Organisation hat erfahren, dass du geredet hast. Du bist raus.`);
      j.org = null;
    }
  }
  const ev = evidenceAfterInterrogation(sc, perf);
  if (rng.chance(interrogationChance(state, sc, perf))) {
    if (c) {
      c.evidence = clamp(Math.round(ev * 0.6), 0, 100);
      c.quietUntil = state.character.age + 2;
    }
    j.heat = clamp(j.heat - 15, 0, 100);
    const text = tr`Mangels Beweisen kommst du wieder frei. Die Akte bleibt aber offen.`;
    log(state, text);
    return { text, emoji: '🚪', good: true };
  }
  if (c) closeCase(state, c.id);
  j.pending = {
    caseId,
    crimeId: c?.crimeId ?? 'unbekannt',
    title,
    severity: ctxNum(sc, 'severity') || c?.severity || 2,
    evidence: Math.round(ev),
    mult: snitch ? 0.6 : 1,
    confess: ctxNum(sc, 'confess') > 0 ? 1 : 0,
    loot: c?.loot ?? 0,
  };
  const text = snitch ? tr`Du hast ausgepackt. Die Anklage kommt trotzdem, aber die Staatsanwaltschaft hält Wort.` : ctxNum(sc, 'confess') > 0 ? tr`Dein Geständnis ist zu Protokoll genommen. Es kommt zur Verhandlung.` : tr`Die Staatsanwaltschaft erhebt Anklage. Es kommt zur Verhandlung.`;
  log(state, text);
  return { text, emoji: '📋', good: false };
}

/** Nach dem Schließen einer Szene: Anklage → Gericht. */
export function afterSceneClosed(state: GameState, content: LifeContent | undefined) {
  const l = life(state);
  const p = l.justice?.pending;
  if (!p || !content || l.scene) return;
  l.justice!.pending = null;
  const rule = justiceRule(state);
  withRng(state, (rng) => {
    const deal = p.confess ? 0 : p.severity >= 2 && rng.chance(rule.pleaDeal) ? 1 : 0;
    openTrialScene(state, content, rng, { severity: p.severity, crime: p.title, crimeId: p.crimeId, evidence: p.evidence, mult: p.mult, confess: p.confess, deal, loot: p.loot ?? 0 });
  });
}

// ---------------------------------------------------------------------------
// Gericht (Szene "court")

export interface TrialInput {
  severity: number;
  crime: string;
  crimeId?: string;
  evidence?: number;
  mult?: number;
  confess?: number;
  deal?: number;
  loot?: number;
}

export function openTrialScene(state: GameState, content: LifeContent, rng: Rng | undefined, t: TrialInput) {
  const j = justice(state);
  const lawyer = j.lawyer ?? 0;
  const org = j.org && j.org.rank >= 2 ? 1 : 0;
  const ctx: Record<string, number | string> = {
    severity: t.severity,
    crime: t.crime,
    crimeId: t.crimeId ?? 'unbekannt',
    evidence: t.evidence ?? 55,
    mult: t.mult ?? 1,
    confess: t.confess ?? 0,
    deal: t.deal ?? 0,
    lawyer: Math.max(lawyer, org ? 2 : 0),
    bonus: lawyer * 0.06 + org * 0.04,
    court: justiceRule(state).court,
    loot: t.loot ?? 0,
  };
  if (rng) openScene(state, content, rng, 'court', ctx);
  else withRng(state, (r) => openScene(state, content, r, 'court', ctx));
}

export function courtChance(_state: GameState, perf: number, severity: number, evidence: number, bonus: number, confess = 0): number {
  if (confess > 0) return 0;
  return clamp((perf - 0.35) * 0.9 + bonus - severity * 0.04 + (55 - evidence) / 110, 0, 0.8);
}

export function courtSceneChance(state: GameState, sc: SceneState, perf: number): number {
  return courtChance(state, perf, ctxNum(sc, 'severity'), sc.ctx.evidence === undefined ? 55 : ctxNum(sc, 'evidence'), ctxNum(sc, 'bonus'), ctxNum(sc, 'confess'));
}

export function finishCourt(state: GameState, _content: LifeContent, sc: SceneState, perf: number, rng: Rng) {
  const j = justice(state);
  const title = String(sc.ctx.crime ?? tr`die Tat`);
  const crimeId = String(sc.ctx.crimeId ?? 'unbekannt');
  if (rng.chance(courtSceneChance(state, sc, perf))) {
    j.stats.acquittals += 1;
    const text = tr`Freispruch! Aus Mangel an Beweisen. Du verlässt den Saal als freier Mensch.`;
    log(state, text);
    addStat(state, 'happiness', 6);
    return { text, emoji: '🕊️', good: true };
  }
  // Gute Verteidigung, Geständnis, Deal und Kooperation mildern die Strafe.
  const dealTaken = ctxNum(sc, 'deal') >= 2;
  const mult = clamp(1.45 - perf * 0.9, 0.5, 1.45) * (dealTaken ? 0.67 : ctxNum(sc, 'confess') > 0 ? 0.8 : 1) * (ctxNum(sc, 'mult') || 1);
  const text = `${dealTaken ? tr`Deal angenommen.` : tr`Schuldig.`} ${sentence(state, ctxNum(sc, 'severity'), rng, mult, { crimeId, title, loot: ctxNum(sc, 'loot') })}`;
  log(state, text);
  return { text, emoji: hasFlag(state, 'inHaft') ? '🔒' : '⚖️', good: false };
}

// ---------------------------------------------------------------------------
// Strafmaß

export interface SentenceInfo {
  crimeId: string;
  title: string;
  /** Beute, die eingezogen wird. */
  loot?: number;
}

/** Strafrahmen als kurzer Text für die Planung. */
export function sentenceHint(state: GameState, severity: number): string {
  const rule = justiceRule(state);
  const age = state.character.age;
  if (age < rule.juvenileAge) return tr`Strafunmündig: Ärger mit den Eltern`;
  if (age < rule.adultAge) return severity <= 2 ? tr`Jugendgericht: Sozialstunden` : tr`Jugendstrafe möglich`;
  const lo = severity <= 2 ? 0 : Math.max(1, Math.round((severity === 3 ? 1 : 3) * rule.sentenceMult));
  const hi = Math.min(rule.maxYears, Math.round((severity <= 2 ? 2 : severity === 3 ? 4 : 4 + severity) * rule.sentenceMult));
  if (severity <= 1) return tr`Verwarnung oder Geldstrafe`;
  if (lo === 0) return tr`Geldstrafe bis ${hi} Jahre`;
  return tr`${lo} bis ${hi} Jahre Haft`;
}

/**
 * Urteil. mult verlängert oder verkürzt die Strafe (Verteidigung, Geständnis, Deal).
 * Berücksichtigt Landesrecht, Vorstrafen, offene Bewährung und Jugendstrafrecht.
 */
export function sentence(state: GameState, severity: number, rng: Rng, mult = 1, info: SentenceInfo = { crimeId: 'unbekannt', title: tr`Straftat` }): string {
  const before = justice(state).record.length;
  const text = sentenceCore(state, severity, rng, mult, info);
  const rec = justice(state).record;
  const convicted = rec.length > before && !['verwarnung', 'sozialstunden'].includes(rec[rec.length - 1].outcome);
  return convicted ? text + confiscate(state, info.loot ?? 0) : text;
}

function sentenceCore(state: GameState, severity: number, rng: Rng, mult: number, info: SentenceInfo): string {
  const ch = state.character;
  const l = life(state);
  const vars = (l.vars ??= {});
  const j = justice(state);
  const rule = justiceRule(state);
  const priors = j.record.filter((r) => r.outcome !== 'verwarnung').length;
  vars.kriminell = (vars.kriminell ?? 0) + 1;
  if (rule.lenient?.includes(info.crimeId)) severity = Math.max(1, severity - 1);
  const revoke = j.probation && ch.age <= j.probation.until ? j.probation.suspended : 0;
  const revokeText = revoke > 0 ? tr` Die Bewährung wird widerrufen: ${revoke} Jahr${revoke === 1 ? '' : 'e'} kommen dazu.` : '';
  if (revoke > 0) {
    j.probation = null;
    setFlag(state, 'bewaehrung', false);
  }

  if (ch.age < rule.juvenileAge) {
    addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'verwarnung', severity });
    setFlag(state, 'jugendakte', true);
    addStat(state, 'happiness', -5);
    return tr`Die Polizei bringt dich nach Hause. Deine Eltern sind fassungslos.`;
  }
  if (ch.age < rule.adultAge) {
    setFlag(state, 'jugendakte', true);
    if (severity <= 2 && priors === 0 && revoke === 0) {
      addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'sozialstunden', severity });
      return tr`Das Jugendgericht verurteilt dich zu ${rng.int(4, 12) * 10} Sozialstunden.`;
    }
    const years = Math.max(1, Math.round((severity / 2 + priors * 0.5) * mult * Math.min(1.5, rule.sentenceMult)));
    vars.vorstrafen = (vars.vorstrafen ?? 0) + 1;
    if (years <= 2 && revoke === 0 && rng.chance(mult < 1 ? 0.85 : 0.7)) {
      startProbation(state, rng, years);
      addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'jugendstrafe', years: 0, severity });
      return tr`Jugendstrafe von ${years} Jahr${years > 1 ? 'en' : ''} auf Bewährung.`;
    }
    addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'jugendstrafe', years: years + revoke, severity });
    imprison(state, years + revoke);
    return tr`Jugendstrafe: ${years} Jahr${years > 1 ? 'e' : ''} Jugendhaft.${revokeText}`;
  }
  if (revoke === 0 && (severity === 1 || (severity === 2 && priors === 0 && rng.chance(0.7)))) {
    const fine = world.localPrice(state, Math.round(severity * rng.int(300, 1200) * mult * (1 + priors * 0.5)));
    ch.money -= fine;
    addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'geldstrafe', severity });
    return tr`Geldstrafe: ${formatMoney(fine, state)}.`;
  }
  const base = severity <= 2 ? rng.int(1, 2) : severity === 3 ? rng.int(1, 4) : rng.int(3, 4 + severity);
  const years = clamp(Math.round((base + Math.min(priors, 6) * 0.5) * mult * rule.sentenceMult), 1, rule.maxYears);
  vars.vorstrafen = (vars.vorstrafen ?? 0) + 1;
  if (revoke === 0 && years <= rule.probationMax && priors <= 1 && rng.chance((mult < 1 ? 0.8 : 0.65) - priors * 0.3)) {
    startProbation(state, rng, years);
    addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'bewaehrung', years: 0, severity });
    return tr`${years} Jahr${years > 1 ? 'e' : ''} auf Bewährung. Du bist jetzt vorbestraft.`;
  }
  addRecord(state, { crimeId: info.crimeId, title: info.title, outcome: 'haft', years: years + revoke, severity });
  imprison(state, years + revoke);
  return tr`Urteil: ${years} Jahr${years === 1 ? '' : 'e'} Haft.${revokeText}`;
}

function startProbation(state: GameState, rng: Rng, suspended: number) {
  const rule = justiceRule(state);
  const j = justice(state);
  j.probation = { until: state.character.age + rng.int(rule.probationYears[0], rule.probationYears[1]), suspended };
  setFlag(state, 'bewaehrung', true);
}

/** Haftantritt (wie sendToPrison, aber mit Haftdaten). */
export function imprison(state: GameState, years: number) {
  const l = life(state);
  if (l.job) endJob(state, 'haft');
  if (l.sideJob) l.sideJob = null;
  const wasInside = hasFlag(state, 'inHaft');
  setFlag(state, 'inHaft', true);
  setFlag(state, 'gesucht', false);
  l.vars ??= {};
  const age = state.character.age;
  l.vars.haftBis = (wasInside ? Math.max(l.vars.haftBis ?? age, age) : age) + years;
  l.vars.haftJahre = (wasInside ? l.vars.haftJahre ?? 0 : 0) + years;
  l.vars.haftGesamt = (l.vars.haftGesamt ?? 0) + years;
  l.vars.fuehrung = wasInside ? l.vars.fuehrung ?? 0 : 0;
  const j = justice(state);
  if (!wasInside || !j.prison) j.prison = { since: age, prep: 0, respect: clamp(Math.round(j.rep / 2), 0, 60) };
  j.prison.hearingAge = undefined;
  j.heat = 0;
  addStat(state, 'happiness', -15);
  const partner = partnerOf(state);
  if (partner && partner.bond < 60) breakUp(state, partner, tr`${partner.firstName} trennt sich, als du ins Gefängnis musst.`);
  log(state, tr`Du musst für ${years} Jahr${years === 1 ? '' : 'e'} ins Gefängnis (${justiceRule(state).prison}).`);
}

/** Entlassung, optional mit Reststrafe auf Bewährung. */
export function release(state: GameState, rng: Rng, text: string, paroleYears = 0) {
  const l = life(state);
  const j = justice(state);
  setFlag(state, 'inHaft', false);
  if (l.vars) l.vars.haftJahre = 0;
  if (j.prison?.faction) j.rep = clamp(j.rep + 3, 0, 100);
  j.prison = null;
  if (paroleYears > 0) {
    const rule = justiceRule(state);
    j.probation = { until: state.character.age + Math.max(paroleYears, rng.int(rule.probationYears[0], rule.probationYears[1])), suspended: paroleYears };
    setFlag(state, 'bewaehrung', true);
  }
  log(state, text);
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Einmal im Jahr: Haft, Bewährung, Ermittlungen, Fahndung, Organisation, Führungszeugnis. */
export function yearJustice(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const l = life(state);
  // Ohne Berührung mit der Justiz bleibt der Spielstand unverändert.
  if (!l.justice && !hasFlag(state, 'inHaft') && !hasFlag(state, 'bewaehrung') && !hasFlag(state, 'vorbestraft') && !hasFlag(state, 'gesucht')) return;
  const j = justice(state);
  const rule = justiceRule(state);

  if (hasFlag(state, 'inHaft')) yearInPrison(state, rng, age);
  else if (j.probation && age > j.probation.until) {
    j.probation = null;
    setFlag(state, 'bewaehrung', false);
    log(state, tr`Die Bewährungszeit ist vorbei. Die Strafe ist erlassen.`, age);
  } else if (!j.probation && hasFlag(state, 'bewaehrung')) setFlag(state, 'bewaehrung', false);

  // Schwarzgeld wird schnell ausgegeben (Lebensstil, Hehler, Schulden bei den falschen Leuten), ein kleiner Teil wird nach und nach sauber.
  if ((j.dirty ?? 0) > 0 && !hasFlag(state, 'inHaft')) {
    const spend = Math.min(Math.max(0, state.character.money), Math.round(j.dirty! * 0.45));
    state.character.money -= spend;
    j.dirty = Math.max(0, Math.round(j.dirty! * 0.5));
  }

  // Fahndungsdruck baut sich ab, schneller beim Untertauchen.
  const low = j.lowAge === age - 1;
  j.heat = clamp(j.heat - (low ? 25 : 12), hasFlag(state, 'gesucht') ? 50 : 0, 100);
  j.rep = clamp(j.rep - (j.org ? 0 : 1), 0, 100);

  // Ermittlungen (in Haft ruhen sie).
  if (!hasFlag(state, 'inHaft')) {
    for (const c of [...j.cases]) {
      c.years += 1;
      if (c.years > statuteYears(c.severity)) {
        closeCase(state, c.id);
        log(state, tr`${c.emoji} Die Ermittlungen wegen ${c.title} werden eingestellt.`, age);
        continue;
      }
      const grow = rng.int(3, 15) * rule.police * (1 + j.heat / 200) * (low ? 0.4 : 1) * (hasFlag(state, 'imAmt') ? 0.75 : 1);
      c.evidence = clamp(Math.round(c.evidence + grow), 0, 100);
      if (c.evidence >= 60 && (c.quietUntil ?? 0) <= age && rng.chance(0.45 + (c.evidence - 60) / 80)) {
        log(state, tr`🚓 Festnahme! Es geht um ${c.title}.`, age);
        arrest(state, content, rng, c);
        break;
      }
    }
  }

  if (j.exile && age >= j.exile.until) {
    j.exile = null;
    setFlag(state, 'exil', false);
    log(state, tr`📜 Die Taten in deiner alten Heimat sind verjährt. Du könntest zurück.`, age);
  }

  yearOrganization(state, content, rng, age);
  syncRecordFlags(state);
}

function yearInPrison(state: GameState, rng: Rng, age: number) {
  const l = life(state);
  const j = justice(state);
  const vars = (l.vars ??= {});
  const p = (j.prison ??= { since: age - 1, prep: 0, respect: 20 });
  const until = vars.haftBis ?? age;
  const total = vars.haftJahre ?? 1;
  addStat(state, 'happiness', -3);
  // Draußen laufen Kosten weiter: Unterhalt, Anwalt, Einkauf in der Anstalt, Schadensersatz an Opfer.
  if (state.character.money > 0) state.character.money -= Math.min(state.character.money, world.localPrice(state, 3000) + Math.round(state.character.money * 0.06));
  // Fraktionen: Schutz, Geld oder Ruhe.
  if (p.faction === 'hof') {
    addStat(state, 'fitness', 1);
    j.rep = clamp(j.rep + 2, 0, 100);
    if (rng.chance(0.25)) vars.fuehrung = (vars.fuehrung ?? 0) - 1;
  } else if (p.faction === 'basar') {
    state.character.money += world.localPrice(state, rng.int(300, 1500));
    j.rep = clamp(j.rep + 2, 0, 100);
    if (rng.chance(0.3)) vars.fuehrung = (vars.fuehrung ?? 0) - 1;
  } else if (p.faction === 'leise') {
    addStat(state, 'happiness', 2);
    if (rng.chance(0.3)) vars.fuehrung = (vars.fuehrung ?? 0) + 1;
  } else if (rng.chance(0.2)) {
    addStat(state, 'health', -rng.int(2, 6));
    log(state, tr`Ärger im Hof. Ohne Freunde bist du ein leichtes Ziel.`, age);
  }
  const served = total - Math.max(0, until - age);
  const releaseAt = Math.ceil(total * rule(state).release);
  if (age >= until) {
    release(state, rng, tr`Du hast deine Strafe abgesessen und bist wieder frei.`);
    return;
  }
  // Automatische vorzeitige Entlassung, wenn niemand eine Anhörung beantragt (seltener als mit Anhörung).
  if (served >= releaseAt && (vars.fuehrung ?? 0) >= 1 && rng.chance(0.25)) {
    release(state, rng, tr`Wegen guter Führung wirst du vorzeitig entlassen. Der Rest läuft auf Bewährung.`, Math.max(1, until - age));
  }
}

const rule = (state: GameState) => justiceRule(state);

/** Kann eine Anhörung zur vorzeitigen Entlassung beantragt werden? */
export function paroleOption(state: GameState): { eligible: boolean; reason?: string; fromAge: number } {
  const l = life(state);
  const vars = l.vars ?? {};
  const age = state.character.age;
  const total = vars.haftJahre ?? 1;
  const until = vars.haftBis ?? age;
  const fromAge = until - total + Math.ceil(total * rule(state).release);
  if (!hasFlag(state, 'inHaft')) return { eligible: false, reason: tr`Nicht in Haft.`, fromAge };
  const j = justice(state);
  if (l.actionsThisYear.includes('haft:anhoerung')) return { eligible: false, reason: tr`Dieses Jahr schon.`, fromAge };
  if (age < fromAge) return { eligible: false, reason: tr`Ab ${fromAge} Jahren möglich.`, fromAge };
  if (j.prison?.hearingAge && age < j.prison.hearingAge) return { eligible: false, reason: tr`Nächste Anhörung mit ${j.prison.hearingAge}.`, fromAge };
  if (until - age <= 0) return { eligible: false, reason: tr`Die Entlassung steht ohnehin an.`, fromAge };
  return { eligible: true, fromAge };
}

export function paroleChance(state: GameState, sc: SceneState, perf: number): number {
  const conduct = life(state).vars?.fuehrung ?? 0;
  return clamp(0.12 + perf * 0.6 + conduct * 0.06 - (justice(state).prison?.faction === 'basar' ? 0.08 : 0) + ctxNum(sc, 'bonus'), 0.04, 0.92);
}

export function finishParole(state: GameState, _content: LifeContent, sc: SceneState, perf: number, rng: Rng) {
  const j = justice(state);
  const age = state.character.age;
  if (rng.chance(paroleChance(state, sc, perf))) {
    const rest = Math.max(1, (life(state).vars?.haftBis ?? age) - age);
    j.stats.paroles += 1;
    release(state, rng, tr`Die Kommission stimmt zu. Du kommst frei, die letzten ${rest} Jahr${rest === 1 ? '' : 'e'} laufen auf Bewährung.`, rest);
    return { text: tr`Entlassung auf Bewährung! Draußen wartet ein neues Leben.`, emoji: '🔑', good: true };
  }
  if (j.prison) j.prison.hearingAge = age + rng.int(1, 2);
  const text = perf < 0.35 ? tr`Abgelehnt. Die Kommission war alles andere als überzeugt.` : tr`Abgelehnt, knapp. In einem Jahr darfst du es erneut versuchen.`;
  log(state, text);
  return { text, emoji: '📋', good: false };
}

// ---------------------------------------------------------------------------
// Organisation (Jahreslauf; Beitritt und Austritt in crime.ts)

function yearOrganization(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const j = justice(state);
  const org = j.org;
  if (!org || hasFlag(state, 'inHaft')) return;
  const def = orgDef(content, org.id);
  const ranks = content.crimeData?.ranks ?? [];
  const r = ranks[org.rank];
  if (!def || !r) return;
  const income = world.localPrice(state, Math.round(r.income * (0.6 + rng.next() * 0.8)));
  addLoot(state, income);
  // Der Graue Kreis wäscht für seine Leute.
  if (def.id === 'kreis') launder(state, 0.25);
  j.heat = clamp(j.heat + 4 + org.rank * 4, 0, 100);
  const next = ranks[org.rank + 1];
  if (next && j.rep >= next.minRep && rng.chance(0.5)) {
    org.rank += 1;
    log(state, tr`${def.emoji} Aufstieg bei ${def.name}: Du bist jetzt ${next.title}.`, age);
    if (org.rank === ranks.length - 1) setFlag(state, 'pate', true);
  }
  // Razzien treffen vor allem die Spitze.
  if (rng.chance(0.05 + org.rank * 0.035)) {
    log(state, tr`${def.emoji} Die Polizei ermittelt gegen ${def.name}. Dein Name steht in der Akte.`, age);
    openCase(state, content, rng, { crimeId: 'organisation', title: tr`Mitgliedschaft in ${def.name}`, emoji: '🕸️', severity: 3 + Math.min(2, Math.floor(org.rank / 2)), evidence: 15 + org.rank * 8 });
  }
}

export function orgDef(content: LifeContent, id: string) {
  return content.crimeData?.organizations.find((o) => o.id === id);
}

// ---------------------------------------------------------------------------
// Aktionen bei offenen Ermittlungen

export type CaseActionId = 'untertauchen' | 'vernichten' | 'stellen' | 'anwalt';

export const LAWYER_FEES = [0, 6000, 30000];
export const LAWYER_LABEL = [tr`Kein Anwalt`, tr`Erfahrene Strafverteidigung`, tr`Spitzenkanzlei`];

export function lawyerFee(state: GameState, tier: number): number {
  return world.localPrice(state, Math.round(LAWYER_FEES[tier] * justiceRule(state).lawyerCost));
}

// ---------------------------------------------------------------------------
// Umzug: Geldbeträge umrechnen, Exil

registerMoveHook((state, move) => {
  const j = life(state).justice;
  if (!j) return;
  const r = (v: number | undefined) => (v === undefined ? v : Math.round(v * move.rate));
  if (move.rate !== 1) {
    j.dirty = r(j.dirty);
    j.stats.loot = r(j.stats.loot);
    j.stats.confiscated = r(j.stats.confiscated);
    for (const c of j.cases) c.loot = r(c.loot);
    for (const c of j.exile?.cases ?? []) c.loot = r(c.loot);
  }
  // Zurück im Land, aus dem man geflohen ist: Die alten Akten liegen noch da.
  const ex = j.exile;
  if (ex && move.toCountry === ex.country) {
    j.exile = null;
    setFlag(state, 'exil', false);
    if (move.age < ex.until && ex.cases.length) {
      for (const c of ex.cases) j.cases.push({ ...c, evidence: clamp(c.evidence + 10, 0, 100), quietUntil: undefined });
      j.heat = Math.max(j.heat, 50);
      log(state, tr`🛂 An der Grenze fällt dein Name auf. Die alten Ermittlungen laufen wieder.`);
    }
  }
});
