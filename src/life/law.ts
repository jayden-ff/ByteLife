import type { GameState, Rng } from '../core';
import lawRulesRaw from '../content/world/law.json';
import lawRaw from '../content/de/law.json';
import type { ActionResult } from './career';
import { advisorTier, book, registerDismissalHook, registerMoveHook, registerYearHook } from './hooks';
import { currentHome, peekHousing } from './housing';
import { justiceRule } from './justice';
import { market } from './market';
import { localNames, personById } from './people';
import { registerPrompt, widenWindow, type PromptOption } from './prompts';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { currentScene, openScene, registerSceneKind, type SceneState } from './scenes';
import { seededRng } from './tenants';
import type { CurrentJob, LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { getCity, world as worldState } from '../world';
import { localize, tr } from '../i18n';

/*
 * Die Akte: Unrecht, das der Figur passiert, bleibt als Fall liegen, bis sie handelt oder die Frist abläuft.
 * (Verfahren gegen die Figur selbst liegen in justice.ts.) Zustand in life.law, wird erst beim ersten Fall angelegt.
 *
 * Ablauf:
 * 1. Ein Ereignis (Effekt legalCase) oder eine Entlassung (career.ts) legt einen Fall an: Streitwert, Beweislage 0 bis 100, Frist.
 * 2. Jedes Jahr verblassen die Beweise (gesicherte langsamer), manchmal taucht etwas Neues auf.
 * 3. Wege: anzeigen (Strafverfahren), klagen (Szene "klage"), Vergleich, vergeben. Unbekannte Täter muss erst die Polizei finden.
 * 4. Im letzten Jahr der Frist fragt eine Entscheidung (Art recht_frist) genau einmal nach.
 * 5. Nach einer verlorenen Klage gibt es bei größeren Summen eine Berufung, einmal und nur im selben Jahr.
 *
 * Umgekehrt kann auch die Figur jemandem Unrecht tun (Effekt legalWrong). Manchmal kommt Jahre später Post vom
 * Anwalt (Entscheidung recht_gegner). Das steht nicht in der Akte, damit die Rechnung überrascht.
 *
 * Fristen und Kosten je Land in content/world/law.json, Fallarten in content/de/law.json. Eine Runde ist ein Jahr:
 * Echte Fristen unter einem Jahr (z. B. Kündigungsschutzklage in Deutschland) gelten deshalb nur im selben Lebensjahr.
 * Fälle aus der Kindheit laufen ab 18 und lassen sich erst dann einklagen.
 */

const LAW = localize(lawRaw);
const RULES = localize(lawRulesRaw).countries as Record<string, LawRule>;
const ADULT = 18;

export interface LawRule {
  /** Fristen in Jahren nach dem Vorfall (0 = nur im selben Jahr). */
  civil: number;
  injury: number;
  dismissal: number;
  complaint: number;
  report: number;
  /** Anteil der gegnerischen Kosten, den der Verlierer trägt. */
  loserPays: number;
  /** Gerichtskosten als Anteil des Streitwerts. */
  fee: number;
  /** Faktor auf zugesprochene Summen. */
  award: number;
  jury: boolean;
  /** Erfolgshonorar (Anteil am Gewinn), 0 = nicht üblich. */
  successFee: number;
  court: string;
}

export interface LawKind {
  id: string;
  area: string;
  emoji: string;
  title: string;
  text: string;
  against: string;
  claim: number[];
  /** Streitwert in Monatsgehältern statt Euro. */
  months?: boolean;
  limit: string;
  evidence: number[];
  secure: string;
  secureCost: number;
  crime: number;
  solvent: number;
  forgive?: boolean;
  trade?: boolean;
}

/** Unrecht, das die Figur selbst begangen hat. */
export interface LawWrongKind {
  id: string;
  emoji: string;
  title: string;
  /** Vorwurf im Brief vom Anwalt. */
  text: string;
  claim: number[];
}

export const LAW_KINDS = LAW.kinds as LawKind[];
export const LAW_WRONGS = LAW.wrongs as LawWrongKind[];

export interface LawCase {
  id: number;
  kind: string;
  /** Name der Gegenseite, leer solange der Täter unbekannt ist. */
  opponent: string;
  /** Person aus dem Leben der Figur, falls beteiligt. */
  personId?: string;
  /** Arbeitgeber, damit eine Klage den aktuellen Job belastet. */
  employerId?: string;
  /** Streitwert in Landeswährung. */
  claim: number;
  evidence: number;
  secured: boolean;
  /** Alter beim Vorfall. */
  age: number;
  /** Letztes Alter, in dem man klagen kann. */
  until: number;
  /** Letztes Alter, in dem man anzeigen kann (fehlt, wenn es keine Straftat ist). */
  reportUntil?: number;
  reported?: 'verurteilt' | 'eingestellt';
  /** Die Nachfrage im letzten Jahr der Frist kam schon. */
  asked?: boolean;
  /** Zweite Instanz nach einer verlorenen Klage. */
  appeal?: boolean;
  country: string;
}

export interface LawWrong {
  kind: string;
  opponent: string;
  personId?: string;
  claim: number;
  /** Lebensjahr, in dem der Brief kommt. */
  dueAge: number;
  country: string;
}

export interface LawStats {
  opened: number;
  won: number;
  lost: number;
  settled: number;
  convicted: number;
  forgiven: number;
  expired: number;
  /** Erstrittene Summe in Landeswährung. */
  money: number;
}

/** Liegt in life.law. Reines JSON. */
export interface LawData {
  cases: LawCase[];
  /** Noch unentdecktes eigenes Unrecht, das irgendwann herauskommt. */
  wrongs?: LawWrong[];
  nextId: number;
  stats: LawStats;
}

/** Mehr offene Fälle gibt es nie zugleich, damit die Akte übersichtlich bleibt. */
export const MAX_LAW_CASES = 5;

export function lawRule(countryOrState: string | GameState): LawRule {
  const id = typeof countryOrState === 'string' ? countryOrState : world.countryId(countryOrState);
  return RULES[id] ?? RULES.DE;
}

export function lawKind(id: string): LawKind {
  const k = LAW_KINDS.find((x) => x.id === id);
  if (!k) throw new Error(`Unbekannte Fallart "${id}".`);
  return k;
}

/** Zustand lesen, ohne ihn anzulegen. */
export function peekLaw(state: GameState): LawData | undefined {
  return (state.extra.life as { law?: LawData } | undefined)?.law;
}

function law(state: GameState): LawData {
  const l = life(state);
  l.law ??= { cases: [], nextId: 1, stats: { opened: 0, won: 0, lost: 0, settled: 0, convicted: 0, forgiven: 0, expired: 0, money: 0 } };
  return l.law;
}

const roundNice = (v: number) => {
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1));
  return Math.round(v / mag) * mag;
};

// ---------------------------------------------------------------------------
// Fall anlegen

export interface NewLawCase {
  kind: string;
  /** Beweise sind schon gesichert (Antwort „Beweise sichern“). */
  secured?: boolean;
  /** Streitwert als Anteil des Guthabens in Prozent (Betrug), sonst aus der Fallart. */
  claimPercent?: number;
  /** Fester Streitwert in deutschen Euro. */
  claim?: number;
}

function opponentName(state: GameState, rng: Rng, k: LawKind): string {
  if (k.against === 'unbekannt') return '';
  const city = getCity(worldState(state).cityId).name;
  if (k.against === 'klinik') return tr`Klinikum ${city}`;
  if (k.against === 'fluglinie') return tr`Air Sonnenschein`;
  if (k.against === 'finanzamt') return tr`Finanzamt ${city}`;
  if (k.against === 'stadt') return tr`Stadt ${city}`;
  const last = rng.pick(localNames(state)?.last ?? ['Keller', 'Brandt', 'Novak']);
  if (k.trade) return tr`Firma ${last}`;
  return rng.chance(0.5) ? tr`Frau ${last}` : tr`Herr ${last}`;
}

/** Legt einen Fall in die Akte. age: Lebensjahr des Vorfalls. Gibt null zurück, wenn dort kein Platz ist. */
export function openLawCase(state: GameState, rng: Rng, input: NewLawCase, age = state.character.age, job: CurrentJob | null = life(state).job): LawCase | null {
  const k = lawKind(input.kind);
  const d = law(state);
  const same = d.cases.find((c) => c.kind === k.id);
  if (same) {
    // Dasselbe passiert noch einmal: Der alte Fall wird stärker, statt dass ein zweiter dazukommt.
    same.evidence = clamp(same.evidence + 12, 0, 100);
    same.secured ||= !!input.secured;
    return same;
  }
  if (d.cases.length >= MAX_LAW_CASES) return null;
  const rule = lawRule(state);
  const firm = k.against === 'firma' && !k.trade;
  const person = k.against === 'person' ? personById(state, state.subjectId) : undefined;
  const claim =
    input.claimPercent !== undefined ? Math.max(0, state.character.money) * (input.claimPercent / 100)
    : k.months ? ((job?.salary ?? 0) / 12) * clamp(1.5 + (age - (job?.sinceAge ?? age)) * 0.5, 1.5, 12)
    : world.localPrice(state, input.claim ?? rng.int(k.claim[0], k.claim[1]));
  if (claim < 1) return null;
  const from = Math.max(age, ADULT);
  const c: LawCase = {
    id: d.nextId++,
    kind: k.id,
    opponent: person ? `${person.firstName} ${person.lastName}` : firm ? job?.employer ?? tr`die Firma` : opponentName(state, rng, k),
    ...(person ? { personId: person.id } : {}),
    ...(firm && job?.employerId ? { employerId: job.employerId } : {}),
    claim: roundNice(claim),
    evidence: clamp(rng.int(k.evidence[0], k.evidence[1]) + (input.secured ? 20 : 0), 0, 100),
    secured: !!input.secured,
    age,
    until: from + rule[k.limit as 'civil' | 'injury' | 'dismissal'],
    ...(k.crime ? { reportUntil: age + (k.crime === 1 ? rule.complaint : rule.report) } : {}),
    country: world.countryId(state),
  };
  d.cases.push(c);
  d.stats.opened += 1;
  return c;
}

/** Letztes Alter, in dem noch etwas geht. Bei unbekannten Tätern zählt die Frist für die Anzeige. */
const lastAge = (c: LawCase) => (c.opponent ? c.until : c.reportUntil ?? c.until);

function deadlineText(c: LawCase, age: number): string {
  return lastAge(c) <= age ? tr`nur dieses Jahr` : tr`bis du ${lastAge(c)} bist`;
}

function closeLawCase(state: GameState, id: number) {
  const d = law(state);
  d.cases = d.cases.filter((c) => c.id !== id);
}

// ---------------------------------------------------------------------------
// Chancen und Kosten

/** Gerichtskosten beim Einreichen der Klage. */
export function lawFee(state: GameState, c: LawCase): number {
  return Math.round(c.claim * lawRule(state).fee * (c.appeal ? 1.5 : 1));
}

/** Erfolgschance einer Klage bei einer Leistung von 0 bis 1 in der Verhandlung. */
export function suitChance(evidence: number, perf: number, bonus = 0): number {
  return clamp(0.1 + evidence * 0.006 + (perf - 0.5) * 0.55 + bonus, 0.03, 0.95);
}

function reportChance(state: GameState, c: LawCase): number {
  // Betrüger ohne Namen findet die Polizei deutlich seltener.
  return clamp((0.1 + c.evidence * 0.008) * Math.sqrt(justiceRule(state).police) * (c.opponent ? 1 : 0.6), 0.04, 0.9);
}

// Wer schon einmal gewonnen hat, lässt sich seltener auf einen Vergleich ein.
const settleChance = (c: LawCase) => clamp((0.2 + c.evidence * 0.007) * (c.appeal ? 0.5 : 1), 0.1, 0.9);
const caseTitle = (c: LawCase) => (c.appeal ? tr`Berufung: ${lawKind(c.kind).title}` : lawKind(c.kind).title);
const settleAmount = (c: LawCase) => roundNice(c.claim * (0.35 + c.evidence * 0.003));

// ---------------------------------------------------------------------------
// Ansicht

export type LawActionId = 'sichern' | 'klagen' | 'vergleich' | 'anzeigen' | 'vergeben' | 'ablegen';

export interface LawActionView {
  id: LawActionId;
  label: string;
  hint: string;
  /** Erfolgschance in Prozent, falls Zufall im Spiel ist. */
  chance?: number;
  cost?: number;
  eligible: boolean;
  reason?: string;
}

export interface LawCaseView {
  id: number;
  kind: string;
  area: string;
  emoji: string;
  title: string;
  text: string;
  /** Name der Gegenseite oder null, solange der Täter unbekannt ist. */
  opponent: string | null;
  claim: number;
  evidence: number;
  secured: boolean;
  reported?: LawCase['reported'];
  /** Jahre bis zum Fristende, 0 = letztes Jahr. */
  yearsLeft: number;
  deadline: string;
  actions: LawActionView[];
}

const slot = (c: LawCase, id: LawActionId) => `akte:${c.id}:${id}`;
const pct = (v: number) => Math.round(v * 100);

function caseActions(state: GameState, c: LawCase, busy = !!currentScene(state)): LawActionView[] {
  const k = lawKind(c.kind);
  const age = state.character.age;
  const used = (id: LawActionId) => life(state).actionsThisYear.includes(slot(c, id));
  const money = Math.max(0, state.character.money);
  const fee = lawFee(state, c);
  const block = !state.character.alive ? tr`Zu spät.` : hasFlag(state, 'inHaft') ? tr`Nicht in Haft.` : world.countryId(state) !== c.country ? tr`Nur im Land des Vorfalls.` : undefined;
  const civil = block ?? (age < ADULT ? tr`Erst ab ${ADULT}.` : !c.opponent ? tr`Der Täter ist unbekannt. Erst anzeigen.` : undefined);
  const list: LawActionView[] = [];
  const add = (a: Omit<LawActionView, 'eligible' | 'reason'>, reason: string | undefined) => {
    const r = reason ?? ((a.cost ?? 0) > money ? tr`Zu teuer.` : undefined);
    list.push({ ...a, eligible: !r, ...(r ? { reason: r } : {}) });
  };
  if (!c.secured) {
    const cost = world.localPrice(state, k.secureCost);
    add({ id: 'sichern', label: tr`Beweise sichern`, hint: k.secure, ...(cost ? { cost } : {}) }, state.character.alive ? undefined : tr`Zu spät.`);
  }
  if (k.crime && !c.reported && !c.appeal) {
    add(
      { id: 'anzeigen', label: tr`Anzeigen`, hint: c.opponent ? tr`Bringt die Sache vor den Strafrichter und stärkt deine Beweise.` : tr`Die Polizei sucht den Täter. Erst dann kannst du klagen.`, chance: pct(reportChance(state, c)) },
      block ?? (age > (c.reportUntil ?? age) ? tr`Die Frist für eine Anzeige ist vorbei.` : undefined),
    );
  }
  add({ id: 'klagen', label: c.appeal ? tr`Berufung einlegen` : tr`Einklagen`, hint: tr`Verhandlung vor Gericht um ${formatMoney(c.claim, state)}.`, chance: pct(suitChance(c.evidence, 0.5, lawyerBonus(state))), ...(fee ? { cost: fee } : {}) }, civil ?? (busy ? tr`Gerade nicht möglich.` : undefined));
  add({ id: 'vergleich', label: tr`Vergleich anbieten`, hint: tr`Schnell und ohne Gericht: ${formatMoney(settleAmount(c), state)}.`, chance: pct(settleChance(c)) }, civil ?? (used('vergleich') ? tr`Dieses Jahr schon versucht.` : undefined));
  if (k.forgive) add({ id: 'vergeben', label: tr`Vergeben`, hint: tr`Du lässt los. Das tut gut.` }, undefined);
  else add({ id: 'ablegen', label: tr`Lass gut sein`, hint: tr`Der Fall verschwindet aus der Akte.` }, undefined);
  return list;
}

/** Offene Fälle für die Anzeige, die dringendsten zuerst. Leer, solange nichts in der Akte liegt. */
export function lawCases(state: GameState): LawCaseView[] {
  const age = state.character.age;
  return [...(peekLaw(state)?.cases ?? [])]
    .sort((a, b) => lastAge(a) - lastAge(b) || a.id - b.id)
    .map((c) => {
      const k = lawKind(c.kind);
      return {
        id: c.id,
        kind: k.id,
        area: k.area,
        emoji: k.emoji,
        title: caseTitle(c),
        text: k.text,
        opponent: c.opponent || null,
        claim: c.claim,
        evidence: c.evidence,
        secured: c.secured,
        reported: c.reported,
        yearsLeft: Math.max(0, lastAge(c) - age),
        deadline: deadlineText(c, age),
        actions: caseActions(state, c),
      };
    });
}

// ---------------------------------------------------------------------------
// Handeln

/** Aktion in der Akte. „klagen“ öffnet die Verhandlung als Szene. */
export function lawAction(state: GameState, content: LifeContent, caseId: number, action: LawActionId): ActionResult {
  const c0 = peekLaw(state)?.cases.find((c) => c.id === caseId);
  if (!c0) throw new Error(`Der Fall ${caseId} liegt nicht in der Akte.`);
  const a = caseActions(state, c0).find((x) => x.id === action);
  if (!a) return { state, success: false, text: tr`Das geht hier nicht.` };
  if (!a.eligible) return { state, success: false, text: a.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const c = law(next).cases.find((x) => x.id === caseId)!;
  const r = withRng(next, (rng) => act(next, content, rng, c, action));
  log(next, r.text);
  return { state: next, ...r };
}

function act(state: GameState, content: LifeContent, rng: Rng, c: LawCase, action: LawActionId): { success: boolean; text: string } {
  switch (action) {
    case 'sichern': return secure(state, c);
    case 'anzeigen': return report(state, rng, c);
    case 'klagen': return sue(state, content, rng, c);
    case 'vergleich': return settle(state, rng, c);
    case 'vergeben': return forgive(state, c);
    case 'ablegen': return drop(state, c);
  }
}

function pay(state: GameState, amount: number) {
  if (!amount) return;
  state.character.money -= amount;
  book(state, 'rechtsstreit', -amount);
}

function earn(state: GameState, amount: number) {
  state.character.money += amount;
  book(state, 'rechtsstreit', amount);
  law(state).stats.money += amount;
}

/** Eine Klage oder Anzeige nimmt einem die Gegenseite übel: Freunde, Familie und der aktuelle Chef. */
function sour(state: GameState, c: LawCase, bond: number) {
  const p = personById(state, c.personId);
  if (p) p.bond = clamp(p.bond - bond, 0, 100);
  const job = life(state).job;
  if (job && c.employerId && job.employerId === c.employerId) job.performance = clamp(job.performance - 12, 0, 100);
}

function secure(state: GameState, c: LawCase) {
  const k = lawKind(c.kind);
  pay(state, world.localPrice(state, k.secureCost));
  c.secured = true;
  c.evidence = clamp(c.evidence + 20, 0, 100);
  return { success: true, text: tr`${k.emoji} ${k.title}: Die Beweise sind gesichert und verblassen jetzt langsamer.` };
}

function report(state: GameState, rng: Rng, c: LawCase) {
  const k = lawKind(c.kind);
  const known = !!c.opponent;
  sour(state, c, 35);
  if (rng.chance(reportChance(state, c))) {
    c.reported = 'verurteilt';
    c.evidence = clamp(c.evidence + 25, 0, 100);
    if (!known) {
      c.opponent = opponentName(state, rng, { ...k, against: 'person' });
      // Die Frist für das Geld läuft erst, wenn man weiß, wer es war.
      c.until = Math.max(c.until, state.character.age + lawRule(state).civil);
    }
    law(state).stats.convicted += 1;
    addStat(state, 'happiness', 5);
    return {
      success: true,
      text: known
        ? tr`🚓 Deine Anzeige hat Erfolg: ${c.opponent} wird verurteilt. Das hilft dir auch bei einer Klage.`
        : tr`🚓 Die Polizei klärt den Fall: ${c.opponent} wird verurteilt. Jetzt kannst du dein Geld einklagen.`,
    };
  }
  c.reported = 'eingestellt';
  addStat(state, 'happiness', -3);
  if (!known) {
    closeLawCase(state, c.id);
    return { success: false, text: tr`🚓 ${k.title}: Kein Täter gefunden, Verfahren eingestellt. Der Fall ist erledigt.` };
  }
  return { success: false, text: tr`🚓 Verfahren eingestellt, ${c.opponent} kommt davon. Klagen kannst du trotzdem noch.` };
}

function settle(state: GameState, rng: Rng, c: LawCase) {
  const l = life(state);
  l.actionsThisYear.push(slot(c, 'vergleich'));
  if (!rng.chance(settleChance(c))) return { success: false, text: tr`🤝 ${c.opponent} lehnt deinen Vergleich ab.` };
  const amount = settleAmount(c);
  earn(state, amount);
  law(state).stats.settled += 1;
  sour(state, c, 8);
  closeLawCase(state, c.id);
  addStat(state, 'happiness', 3);
  return { success: true, text: tr`🤝 Vergleich: ${c.opponent} zahlt ${formatMoney(amount, state)}, und die Sache ist vom Tisch.` };
}

function forgive(state: GameState, c: LawCase) {
  const p = personById(state, c.personId);
  if (p) p.bond = clamp(p.bond + 15, 0, 100);
  law(state).stats.forgiven += 1;
  closeLawCase(state, c.id);
  addStat(state, 'happiness', 4);
  return { success: true, text: tr`🕊️ Du vergibst, und ${c.opponent} kann es kaum glauben. Ein Gewicht weniger auf den Schultern.` };
}

function drop(state: GameState, c: LawCase) {
  closeLawCase(state, c.id);
  return { success: true, text: tr`📁 ${lawKind(c.kind).title}: Du lässt es gut sein.` };
}

// ---------------------------------------------------------------------------
// Verhandlung (Szene "klage")

const lawyerBonus = (state: GameState) => advisorTier(state, 'anwalt') * 0.04;

const num = (sc: SceneState, key: string) => (typeof sc.ctx[key] === 'number' ? (sc.ctx[key] as number) : 0);

function sue(state: GameState, content: LifeContent, rng: Rng, c: LawCase) {
  const k = lawKind(c.kind);
  const rule = lawRule(state);
  pay(state, lawFee(state, c));
  if (!c.appeal) sour(state, c, 40);
  openScene(state, content, rng, 'klage', {
    caseId: c.id,
    crime: k.title,
    opponent: c.opponent,
    claimText: formatMoney(c.claim, state),
    evidence: c.evidence,
    court: c.appeal ? tr`Berufungsgericht` : rule.court,
    jury: rule.jury ? 1 : 0,
    successFee: rule.successFee > 0 ? 1 : 0,
    lawyer: advisorTier(state, 'anwalt'),
    bonus: lawyerBonus(state),
    amt: ['klinik', 'finanzamt', 'stadt', 'fluglinie'].includes(k.against) ? 1 : 0,
    [k.area]: 1,
  });
  return { success: true, text: tr`⚖️ Klage eingereicht: ${caseTitle(c)}. Gegenseite: ${c.opponent}, Streitwert: ${formatMoney(c.claim, state)}.` };
}

const sceneChance = (_s: GameState, sc: SceneState, perf: number) => (num(sc, 'deal') > 0 ? 1 : suitChance(num(sc, 'evidence'), perf, num(sc, 'bonus')));

/** Wer nicht flüssig ist, zahlt in drei Jahresraten; die letzte bleibt manchmal aus. */
function collect(state: GameState, rng: Rng, c: LawCase, amount: number): string {
  if (rng.chance(lawKind(c.kind).solvent)) {
    earn(state, amount);
    return tr`${c.opponent} zahlt dir ${formatMoney(amount, state)}.`;
  }
  const rate = Math.round(amount / 3);
  earn(state, rate);
  const later = market(state).pending;
  later.push({ atAge: state.character.age + 1, amount: rate, text: tr`💶 ${c.opponent} zahlt die zweite Rate: {money}.` });
  if (rng.chance(0.7)) later.push({ atAge: state.character.age + 2, amount: rate, text: tr`💶 ${c.opponent} zahlt die letzte Rate: {money}.` });
  else later.push({ atAge: state.character.age + 2, amount: 0, text: '', lossText: tr`💶 ${c.opponent} ist pleite. Die letzte Rate siehst du nie.` });
  return tr`${c.opponent} ist knapp bei Kasse und zahlt ${formatMoney(rate * 3, state)} in drei Jahresraten.`;
}

/** Ab diesem Streitwert (deutsche Euro) lohnt sich eine zweite Instanz. */
const APPEAL_MIN = 2500;

/** Der verlorene Fall kommt für den Rest des Jahres zurück in die Akte. Gleich nach der Verhandlung fragt recht_frist nach. */
function appeal(state: GameState, c: LawCase) {
  const again: LawCase = { ...c, appeal: true, asked: false, until: state.character.age, evidence: clamp(c.evidence - 8, 0, 100) };
  law(state).cases.push(again);
  offerNow(state, again);
}

const wonFns = new Map<string, (state: GameState) => void>();
/** Zusätzliche Folge einer gewonnenen Klage je Fallart, z. B. Sorgerecht. */
export function registerCaseWon(kind: string, fn: (state: GameState) => void) {
  wonFns.set(kind, fn);
}

registerSceneKind('klage', {
  label: tr`Chance auf Erfolg`,
  chance: sceneChance,
  finish: (state, _content, sc, perf, rng) => {
    const d = law(state);
    const c = d.cases.find((x) => x.id === num(sc, 'caseId'));
    if (!c) return { text: tr`Das Verfahren wird eingestellt.`, emoji: '📁', good: false };
    const rule = lawRule(state);
    closeLawCase(state, c.id);
    let good = true;
    let text: string;
    if (num(sc, 'deal') > 0) {
      d.stats.settled += 1;
      text = tr`Vergleich im Gerichtssaal. ${collect(state, rng, c, roundNice(c.claim * 0.55))}`;
      addStat(state, 'happiness', 3);
    } else if (rng.chance(sceneChance(state, sc, perf))) {
      d.stats.won += 1;
      setFlag(state, 'klageGewonnen', true);
      // Geschworene urteilen großzügig, aber unberechenbar.
      const swing = rule.jury ? 0.5 + rng.next() * 1.4 : 0.9 + rng.next() * 0.2;
      const gross = c.claim * (0.75 + perf * 0.5) * rule.award * swing;
      const net = roundNice(num(sc, 'noWinNoFee') > 0 ? gross * (1 - rule.successFee) : gross);
      text = tr`Gewonnen! ${collect(state, rng, c, net)}`;
      addStat(state, 'happiness', 8);
      wonFns.get(c.kind)?.(state);
    } else {
      d.stats.lost += 1;
      good = false;
      const costs = roundNice(c.claim * 0.25 * rule.loserPays);
      pay(state, costs);
      text = costs > 0 ? tr`Klage abgewiesen. Du trägst Kosten der Gegenseite: ${formatMoney(costs, state)}.` : tr`Klage abgewiesen. Immerhin zahlt hier jeder nur seinen eigenen Anwalt.`;
      addStat(state, 'happiness', -6);
      if (!c.appeal && c.claim >= world.localPrice(state, APPEAL_MIN)) appeal(state, c);
    }
    log(state, `⚖️ ${text}`);
    return { text, emoji: good ? '🏆' : '📉', good };
  },
});

// ---------------------------------------------------------------------------
// Jahreslauf

const CLUE_CHANCE = 0.12;

registerYearHook((state, _content, rng, age) => {
  const d = peekLaw(state);
  if (!d?.cases.length) return;
  for (const c of [...d.cases]) {
    const k = lawKind(c.kind);
    if (age > lastAge(c)) {
      closeLawCase(state, c.id);
      d.stats.expired += 1;
      log(state, tr`📁 ${k.title}: Die Frist ist abgelaufen, der Fall ist verjährt.`, age);
      continue;
    }
    // Im Jahr des Vorfalls ist noch alles frisch.
    if (c.age >= age) continue;
    c.evidence = clamp(c.evidence - (c.secured ? rng.int(1, 3) : rng.int(5, 9)), 0, 100);
    if (rng.chance(CLUE_CHANCE)) {
      c.evidence = clamp(c.evidence + rng.int(15, 25), 0, 100);
      log(state, tr`🔎 Neues im Fall „${k.title}“: ${rng.pick(LAW.clues).text}`, age);
    }
  }
});

// Eine schlechte Leistung im Job gibt der Firma einen Grund; deshalb sind die Beweise hier eher dünn.
registerDismissalHook((state, job, age) => {
  const rng = seededRng(`kuendigung:${age}:${job.salary}:${state.character.firstName}`);
  const c = openLawCase(state, rng, { kind: 'kuendigung' }, age, job);
  // Im Jahreslauf (age ist das kommende Lebensjahr) fragt yearPrompts gleich danach selbst.
  if (c && age === state.character.age) offerNow(state, c);
});

registerMoveHook((state, move) => {
  const d = peekLaw(state);
  if (!d || move.rate === 1) return;
  for (const c of [...d.cases, ...(d.wrongs ?? [])]) c.claim = Math.round(c.claim * move.rate);
  d.stats.money = Math.round(d.stats.money * move.rate);
});

// ---------------------------------------------------------------------------
// Entscheidungen: letzte Chance vor Fristende, Angebot der Gegenseite

/** Fall, dessen Frist im Lebensjahr age endet und zu dem noch niemand gefragt hat. */
function dueCase(state: GameState, age: number): LawCase | undefined {
  if (age < ADULT || hasFlag(state, 'inHaft')) return undefined;
  return peekLaw(state)?.cases.find((c) => !c.asked && lastAge(c) === age && c.country === world.countryId(state));
}

const DEADLINE_ACTIONS: LawActionId[] = ['klagen', 'vergleich', 'anzeigen'];

function deadlinePrompt(state: GameState, c: LawCase) {
  const k = lawKind(c.kind);
  c.asked = true;
  // Beantwortet wird erst, wenn keine Szene mehr läuft (Berufung: gleich nach der verlorenen Verhandlung).
  const offered = caseActions(state, c, false).filter((a) => a.eligible && DEADLINE_ACTIONS.includes(a.id));
  offered.sort((a, b) => DEADLINE_ACTIONS.indexOf(a.id) - DEADLINE_ACTIONS.indexOf(b.id));
  const icon: Partial<Record<LawActionId, string>> = { klagen: '⚖️', vergleich: '🤝', anzeigen: '🚓' };
  const options: PromptOption[] = offered.map((a) => ({
    label: `${icon[a.id]} ${a.label}${a.cost ? ` (${formatMoney(a.cost, state)})` : ''}`,
    hint: a.hint,
    ...(a.chance !== undefined ? { chance: a.chance } : {}),
  }));
  options.push({ label: tr`📁 Lass gut sein`, hint: c.appeal ? tr`Das Urteil gilt.` : tr`Der Fall verjährt.` });
  return {
    kind: 'recht_frist',
    emoji: '⏳',
    title: c.appeal ? tr`Noch eine Runde?` : tr`Letzte Chance: ${k.title}`,
    text: c.appeal
      ? tr`Du kannst gegen das Urteil Berufung einlegen (${k.title}). Gegenseite: ${c.opponent}. Streitwert: ${formatMoney(c.claim, state)}, Beweislage: ${c.evidence} %. Das geht nur dieses Jahr und nur einmal.`
      : c.opponent
      ? tr`${k.text} Gegenseite: ${c.opponent}. Streitwert: ${formatMoney(c.claim, state)}, Beweislage: ${c.evidence} %. Nach diesem Jahr ist es zu spät.`
      : tr`${k.text} Schaden: ${formatMoney(c.claim, state)}, Beweislage: ${c.evidence} %. Der Täter ist unbekannt, und nach diesem Jahr ermittelt niemand mehr.`,
    options,
    defaultIndex: options.length - 1,
    data: { caseId: c.id, actions: offered.map((a) => a.id).join(','), ids: [...offered.map((a) => a.id), 'ablegen'].join(','), gegner: c.opponent ?? '', summe: c.claim, art: c.appeal ? 'berufung' : c.opponent ? 'gegner' : 'unbekannt' },
  };
}

/** Endet die Frist noch im selben Jahr, sofort fragen: Nächstes Jahr wäre es zu spät. */
function offerNow(state: GameState, c: LawCase) {
  if (dueCase(state, state.character.age) !== c || market(state).prompt) return;
  const p = deadlinePrompt(state, c);
  widenWindow(state, p);
  market(state).prompt = p;
}

registerPrompt({
  kind: 'recht_frist',
  cooldown: 0,
  maxTimes: 0,
  // yearPrompts läuft vor dem Geburtstag: Es geht um das neue Lebensjahr.
  weight: (s) => (dueCase(s, s.character.age + 1) ? 1000 : 0),
  make: (s) => deadlinePrompt(s, dueCase(s, s.character.age + 1)!),
  resolve: (s, content, rng, p, i) => {
    const c = law(s).cases.find((x) => x.id === Number(p.data.caseId));
    if (!c) return '';
    const action = String(p.data.actions).split(',').filter(Boolean)[i] as LawActionId | undefined;
    return act(s, content, rng, c, action ?? 'ablegen').text;
  },
});

/** Stärkster Fall, bei dem die Gegenseite von sich aus ein Angebot machen könnte. */
function offerCase(state: GameState): LawCase | undefined {
  if (state.character.age < ADULT) return undefined;
  return peekLaw(state)?.cases.filter((c) => c.opponent && c.evidence >= 55 && c.country === world.countryId(state)).sort((a, b) => b.evidence - a.evidence)[0];
}

registerPrompt({
  kind: 'recht_angebot',
  cooldown: 4,
  weight: (s) => (offerCase(s) ? 0.8 : 0),
  make: (s) => {
    const c = offerCase(s)!;
    const k = lawKind(c.kind);
    const amount = roundNice(c.claim * 0.45);
    const options: PromptOption[] = [
      { label: tr`🤝 Annehmen (${formatMoney(amount, s)})`, hint: tr`Sofort und sicher` },
      { label: tr`💬 Mehr verlangen`, chance: 45, hint: tr`Chance auf ${formatMoney(roundNice(c.claim * 0.7), s)}. Sonst platzt das Angebot.` },
      { label: tr`✋ Ablehnen`, hint: tr`Der Fall bleibt in deiner Akte.` },
    ];
    return {
      kind: 'recht_angebot',
      emoji: '✉️',
      title: tr`Ein Angebot`,
      text: tr`${c.opponent} hat gehört, dass du gute Beweise hast (${k.title}), und bietet dir ${formatMoney(amount, s)}, wenn du nicht klagst.`,
      options,
      defaultIndex: 2,
      data: { caseId: c.id, amount, more: roundNice(c.claim * 0.7), gegner: c.opponent! },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const c = law(s).cases.find((x) => x.id === Number(p.data.caseId));
    if (!c || i === 2) return '';
    if (i === 1 && !rng.chance(0.45)) return tr`💬 ${c.opponent} zieht das Angebot zurück. Der Fall bleibt in deiner Akte.`;
    const amount = Number(i === 1 ? p.data.more : p.data.amount);
    earn(s, amount);
    law(s).stats.settled += 1;
    closeLawCase(s, c.id);
    addStat(s, 'happiness', 3);
    return tr`🤝 ${c.opponent} zahlt dir ${formatMoney(amount, s)}. Der Fall ist erledigt.`;
  },
});

// ---------------------------------------------------------------------------
// Post vom Anwalt: eigenes Unrecht kommt Jahre später heraus

/** So oft kommt eine Sache überhaupt heraus. */
const WRONG_CHANCE = 0.55;

/** Merkt sich ein Unrecht der Figur. Ob und wann es herauskommt, steht sofort fest, aber nirgends in der Anzeige. */
export function addWrong(state: GameState, rng: Rng, kind: string) {
  const k = LAW_WRONGS.find((x) => x.id === kind);
  if (!k) throw new Error(`Unbekanntes Unrecht "${kind}".`);
  const age = state.character.age;
  const d = law(state);
  if (age < ADULT || !rng.chance(WRONG_CHANCE) || d.wrongs?.some((w) => w.kind === kind)) return;
  const p = personById(state, state.subjectId);
  (d.wrongs ??= []).push({
    kind,
    opponent: p ? `${p.firstName} ${p.lastName}` : opponentName(state, rng, { ...LAW_KINDS[0], against: 'person' }),
    ...(p ? { personId: p.id } : {}),
    claim: roundNice(world.localPrice(state, rng.int(k.claim[0], k.claim[1]))),
    dueAge: age + rng.int(1, Math.max(2, lawRule(state).civil)),
    country: world.countryId(state),
  });
}

const dueWrong = (state: GameState, age: number) => peekLaw(state)?.wrongs?.find((w) => w.dueAge <= age && w.country === world.countryId(state));
const defenseChance = (state: GameState) => 0.35 + advisorTier(state, 'anwalt') * 0.08;
const IGNORE_CHANCE = 0.3;

registerPrompt({
  kind: 'recht_gegner',
  cooldown: 3,
  maxTimes: 0,
  weight: (s) => (dueWrong(s, s.character.age + 1) ? 1000 : 0),
  make: (s) => {
    const w = dueWrong(s, s.character.age + 1)!;
    const k = LAW_WRONGS.find((x) => x.id === w.kind)!;
    const half = roundNice(w.claim / 2);
    return {
      kind: 'recht_gegner',
      emoji: '✉️',
      title: tr`Post vom Anwalt`,
      text: tr`${k.text} ${w.opponent} fordert ${formatMoney(w.claim, s)} von dir.`,
      options: [
        { label: tr`🙏 Entschuldigen und zahlen (${formatMoney(w.claim, s)})`, hint: tr`Dann ist es erledigt, auch im Kopf.` },
        { label: tr`🤝 Die Hälfte anbieten (${formatMoney(half, s)})`, chance: 50, hint: tr`Sonst zahlst du alles.` },
        { label: tr`⚖️ Vor Gericht verteidigen`, chance: pct(defenseChance(s)), hint: tr`Sonst zahlst du alles und die Kosten.` },
        { label: tr`🙈 Ignorieren`, chance: pct(IGNORE_CHANCE), hint: tr`Sonst wird es die Hälfte teurer.` },
      ],
      defaultIndex: 0,
      data: { wrong: w.kind, gegner: w.opponent, summe: w.claim },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const d = law(s);
    const w = d.wrongs?.find((x) => x.kind === p.data.wrong);
    if (!w) return '';
    d.wrongs = d.wrongs!.filter((x) => x !== w);
    const lose = (factor: number) => {
      const amount = roundNice(w.claim * factor);
      pay(s, amount);
      addStat(s, 'happiness', -4);
      return formatMoney(amount, s);
    };
    if (i === 1) {
      if (!rng.chance(0.5)) return tr`🤝 ${w.opponent} lehnt ab und besteht auf der ganzen Summe. Du zahlst ${lose(1)}.`;
      return tr`🤝 ${w.opponent} ist einverstanden. Du zahlst ${lose(0.5)}, und die Sache ist erledigt.`;
    }
    if (i === 2) {
      const rule = lawRule(s);
      if (!rng.chance(defenseChance(s))) return tr`⚖️ Das Gericht gibt ${w.opponent} recht. Mit allen Kosten zahlst du ${lose(1 + rule.fee + 0.25 * rule.loserPays)}.`;
      addStat(s, 'happiness', 2);
      return tr`⚖️ Die Forderung wird abgewiesen. ${w.opponent} geht leer aus.`;
    }
    if (i === 3) {
      if (rng.chance(IGNORE_CHANCE)) return tr`🙈 Du wirfst den Brief weg. Es kommt nie wieder einer.`;
      return tr`🙈 Der nächste Brief kommt vom Gericht. Jetzt zahlst du ${lose(1.5)}.`;
    }
    pay(s, w.claim);
    addStat(s, 'happiness', 2);
    const person = personById(s, w.personId);
    if (person) person.bond = clamp(person.bond + 10, 0, 100);
    return tr`🙏 Du entschuldigst dich und zahlst ${formatMoney(w.claim, s)}. ${w.opponent} nimmt es an.`;
  },
});

// ---------------------------------------------------------------------------
// Ereignisse

/** Eigenes Unrecht merken (Id aus law.json, Liste wrongs). */
registerLifeEffect('legalWrong', () => (s, v, rng) => {
  if (s.extra.life) addWrong(s, rng, String(v));
});

/** Fall in die Akte legen: Id der Fallart oder { kind, secured?, claim?, claimPercent? }. Vor fire und moneyPercent angeben. */
registerLifeEffect('legalCase', () => (s, v, rng) => {
  if (!s.extra.life) return;
  const c = openLawCase(s, rng, typeof v === 'string' ? { kind: v } : (v as NewLawCase));
  if (!c) return;
  const age = s.character.age;
  log(s, tr`📁 Neuer Fall in deiner Akte: ${lawKind(c.kind).title}. Frist: ${deadlineText(c, age)}.`);
  offerNow(s, c);
});

/** Wohnt zur Miete (true) oder nicht (false). Kostgeld bei den Eltern zählt nicht. */
registerLifeCondition('rents', (s, v) => {
  const l = s.extra.life ? peekHousing(s) : undefined;
  return (!!l && l.rental !== 'eltern' && !currentHome(s) && s.character.age >= ADULT) === Boolean(v);
});
