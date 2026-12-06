import type { GameState, Rng } from '../core';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { sendToPrison } from './rules';
import { world } from './world';
import { jobDef } from './career';
import { currentBusiness } from './business';
import { applyMove } from './relocation';
import { citiesOf, WORLD } from '../world';
import {
  addLoot,
  arrest,
  launder,
  priorConvictions,
  justice,
  justiceRule,
  lawyerFee,
  LAWYER_LABEL,
  openCase,
  openTrialScene,
  orgDef,
  sentence,
  sentenceHint,
  statuteYears,
  wantedLevel,
} from './justice';
import { tr } from '../i18n';

export { sentence } from './justice';

/*
 * Straftaten, Planung und Unterwelt. Inhalte in content/de/crimes.json, Justiz in justice.ts.
 *
 * Rechenweg einer Tat (alle Chancen sind in der Planung sichtbar):
 * - Erfolg = Grundchance × (0,7 + 0,6 × Wert/100) + Planung (Auskundschaften, Ausrüstung, Komplizen),
 *   Vorgehen vorsichtig ×1,05 / riskant ×0,9, begrenzt auf 5 bis 95 %.
 * - Entdeckung: bei Erfolg ein Drittel des Grundrisikos, sonst das volle. Fahndungsdruck erhöht es,
 *   Vorsicht und Auskundschaften senken es. Ein Teil davon ist „auf frischer Tat“ (sofort Verhör),
 *   der Rest startet eine Ermittlung (justice.ts), die später zur Festnahme führen kann.
 * - Beute: vorsichtig ×0,6, riskant ×1,5; Komplizen bekommen die Hälfte.
 * Eine Tat pro Jahr.
 */

export type CrimeCategory = 'klein' | 'eigentum' | 'strasse' | 'organisiert' | 'wirtschaft' | 'cyber';

export interface CrimeDef {
  id: string;
  name: string;
  emoji: string;
  category?: CrimeCategory;
  desc?: string;
  minAge: number;
  loot?: [number, number];
  lootSalary?: number;
  success: number;
  skill?: 'fitness' | 'smarts';
  minStat?: number;
  caught: number;
  severity: number;
  /** Beweislage zu Beginn einer Ermittlung. */
  evidence?: [number, number];
  plan?: boolean;
  crew?: boolean;
  minRep?: number;
  rep?: number;
  needsJob?: boolean;
  sectors?: string[];
  needsBusiness?: boolean;
  requiresFlag?: string;
  hidden?: boolean;
  happiness?: number;
}

export interface CrimeCategoryDef {
  id: CrimeCategory;
  name: string;
  emoji: string;
  /** Anteil der Entdeckungen, die auf frischer Tat passieren. */
  flagrant: number;
}

export interface OrganizationDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  crimes: string[];
}

export interface CrimeContent {
  categories: CrimeCategoryDef[];
  organizations: OrganizationDef[];
  ranks: { title: string; minRep: number; income: number }[];
  factions: { id: string; name: string; emoji: string; desc: string }[];
}

export type Approach = 'vorsichtig' | 'normal' | 'riskant';

export interface CrimePlan {
  approach?: Approach;
  scout?: boolean;
  gear?: boolean;
  crew?: boolean;
}

export const APPROACHES: { id: Approach; label: string; emoji: string; hint: string }[] = [
  { id: 'vorsichtig', label: tr`Vorsichtig`, emoji: '🐢', hint: tr`Weniger Beute, weniger Spuren` },
  { id: 'normal', label: tr`Normal`, emoji: '🚶', hint: tr`Ausgewogen` },
  { id: 'riskant', label: tr`Riskant`, emoji: '🔥', hint: tr`Mehr Beute, mehr Spuren` },
];

export function crimeOptions(state: GameState, content: LifeContent) {
  const ch = state.character;
  const l = life(state);
  const used = l.actionsThisYear.includes('tat');
  const rep = l.justice?.rep ?? 0;
  const inOrg = l.justice?.org;
  return content.crimes
    .filter((c) => !c.hidden)
    .map((c) => {
      let reason: string | undefined;
      const orgDiscount = inOrg && orgDef(content, inOrg.id)?.crimes.includes(c.id) ? 15 : 0;
      if (hasFlag(state, 'inHaft')) reason = tr`Nicht aus der Haft.`;
      else if (ch.age < c.minAge) reason = `Ab ${c.minAge}.`;
      else if (c.needsJob && !l.job) reason = tr`Nur mit Job.`;
      else if (c.sectors && !(l.job && c.sectors.includes(jobDef(content, l.job.id)?.sector ?? ''))) reason = tr`Nur mit Job in Finanzen, Beratung oder Recht.`;
      else if (c.needsBusiness && !currentBusiness(state)) reason = tr`Nur mit eigener Firma.`;
      else if (c.requiresFlag && !hasFlag(state, c.requiresFlag)) reason = c.requiresFlag === 'fuehrerschein' ? tr`Braucht einen Führerschein.` : tr`Voraussetzung fehlt.`;
      else if (c.minStat !== undefined && ch.stats[c.skill ?? 'smarts'] < c.minStat) reason = tr`Dafür fehlt dir das Können.`;
      else if (c.minRep !== undefined && rep + orgDiscount < c.minRep) reason = tr`Braucht mehr Ruf in der Unterwelt (${c.minRep}).`;
      else if (used) reason = tr`Dieses Jahr schon.`;
      return { crime: c, eligible: !reason, reason };
    });
}

function crimeById(content: LifeContent, id: string): CrimeDef {
  const c = content.crimes.find((x) => x.id === id);
  if (!c) throw new Error(`Unbekannte Tat "${id}".`);
  return c;
}

function categoryOf(content: LifeContent, c: CrimeDef): CrimeCategoryDef {
  const cats = content.crimeData?.categories ?? [];
  return cats.find((x) => x.id === c.category) ?? { id: 'klein', name: tr`Sonstiges`, emoji: '🕶️', flagrant: 0.6 };
}

export function canUseCrew(state: GameState): boolean {
  const j = life(state).justice;
  return !!j && (j.rep >= 10 || !!j.org);
}

/** Alles, was die Planung anzeigt. */
export interface CrimeOdds {
  success: number;
  /** Gesamtchance, entdeckt zu werden (frische Tat oder Ermittlung). */
  detection: number;
  /** Davon auf frischer Tat. */
  flagrant: number;
  loot: [number, number];
  /** Kosten der Vorbereitung. */
  cost: number;
  share: number;
  hint: string;
  /** Intern: Entdeckung bei Erfolg / Misserfolg und Anteil auf frischer Tat. */
  detS: number;
  detF: number;
  flagS: number;
  flagF: number;
}

export function crimeOdds(state: GameState, content: LifeContent, id: string, plan: CrimePlan = {}): CrimeOdds {
  const c = crimeById(content, id);
  const l = life(state);
  const j = l.justice;
  const stat = state.character.stats[c.skill ?? 'smarts'];
  const approach = plan.approach ?? 'normal';
  const canPlan = !!c.plan;
  const scout = canPlan && !!plan.scout;
  const gear = canPlan && !!plan.gear;
  const crew = !!c.crew && !!plan.crew && canUseCrew(state);
  const org = j?.org && orgDef(content, j.org.id)?.crimes.includes(c.id) ? 0.15 + j.org.rank * 0.05 : 0;
  let success = c.success * (0.7 + (0.6 * stat) / 100) * (scout ? 1.25 : 1) * (gear ? 1.2 : 1) * (crew ? 1.3 : 1) * (1 + org);
  success *= approach === 'vorsichtig' ? 1.05 : approach === 'riskant' ? 0.9 : 1;
  success = clamp(success, 0.05, 0.95);
  const heat = (1 + (j?.heat ?? 0) / 150) * (1 + 0.12 * Math.min(5, priorConvictions(state)));
  const mod = heat * (approach === 'vorsichtig' ? 0.6 : approach === 'riskant' ? 1.4 : 1) * (scout ? 0.85 : 1) * (crew ? 1.1 : 1) * justiceRule(state).police;
  const detS = clamp((c.caught / 3) * mod, 0, 0.95);
  const detF = clamp(c.caught * mod, 0, 0.98);
  const detection = success * detS + (1 - success) * detF;
  const cat = categoryOf(content, c);
  const flagS = cat.flagrant * 0.3;
  const flagF = cat.flagrant * (gear ? 0.7 : 1);
  const flagrant = (1 - success) * detF * flagF + success * detS * flagS;
  const lootMul = (approach === 'vorsichtig' ? 0.6 : approach === 'riskant' ? 1.5 : 1) * (crew ? 0.5 : 1);
  let loot: [number, number] = [0, 0];
  if (c.lootSalary && l.job) loot = [Math.round(l.job.salary * c.lootSalary * 0.6 * lootMul), Math.round(l.job.salary * c.lootSalary * 1.2 * lootMul)];
  else if (c.loot) loot = [world.localPrice(state, Math.round(c.loot[0] * lootMul)), world.localPrice(state, Math.round(c.loot[1] * lootMul))];
  const cost = (scout ? world.localPrice(state, c.severity * 150) : 0) + (gear ? world.localPrice(state, c.severity * c.severity * 250) : 0);
  return { success, detection, flagrant, loot, cost, share: crew ? 0.5 : 1, hint: sentenceHint(state, c.severity), detS, detF, flagS, flagF };
}

/**
 * Tat begehen. Mit trial: true führt eine Festnahme ab der Strafmündigkeit zu Verhör und Gericht als Szene,
 * sonst fällt das Urteil sofort (Simulation, Tests).
 */
export function commitCrime(state: GameState, content: LifeContent, id: string, opts: { trial?: boolean; plan?: CrimePlan } = {}): { state: GameState; success: boolean; text: string } {
  const opt = crimeOptions(state, content).find((o) => o.crime.id === id);
  if (!opt) throw new Error(`Unbekannte Tat "${id}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Nicht möglich.` };
  const c = opt.crime;
  const plan = opts.plan ?? {};
  const odds = crimeOdds(state, content, id, plan);
  if (odds.cost > state.character.money) return { state, success: false, text: tr`Die Vorbereitung kostet ${formatMoney(odds.cost, state)}.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('tat');
  next.character.money -= odds.cost;
  const j = justice(next);
  j.stats.committed += 1;
  let caught = false;
  const text = withRng(next, (rng) => {
    const success = rng.chance(odds.success);
    let text: string;
    let text0 = '';
    let gained = 0;
    if (success) {
      j.stats.success += 1;
      const loot = odds.loot[1] > 0 ? rng.int(odds.loot[0], odds.loot[1]) : 0;
      addLoot(next, loot);
      gained = loot;
      if (c.id === 'geldwaesche') {
        const clean = launder(next, 0.6);
        if (clean > 0) text0 = tr` ${formatMoney(clean, next)} Schwarzgeld sind jetzt sauber.`;
      }
      if (c.happiness) addStat(next, 'happiness', c.happiness);
      j.rep = clamp(j.rep + (c.rep ?? c.severity), 0, 100);
      const crewText = odds.share < 1 ? tr` (nach Abzug für die Komplizen)` : '';
      text = (loot > 0 ? tr`${c.emoji} ${c.name}: Es hat geklappt. Beute: ${formatMoney(loot, next)}${crewText}.` : tr`${c.emoji} ${c.name}: Niemand hat dich gesehen.`) + text0;
    } else text = tr`${c.emoji} ${c.name}: Es ging schief.`;
    j.heat = clamp(j.heat + c.severity * (success ? 3 : 6), 0, 100);
    const detected = rng.chance(success ? odds.detS : odds.detF);
    if (!detected) return text;
    const flagrantShare = success ? odds.flagS : odds.flagF;
    const evidence = rng.int(c.evidence?.[0] ?? 25, c.evidence?.[1] ?? 55) + (plan.crew && odds.share < 1 ? 10 : 0);
    if (rng.chance(flagrantShare)) {
      caught = true;
      const cs = openCase(next, content, rng, { crimeId: c.id, title: c.name, emoji: c.emoji, severity: c.severity, evidence: Math.max(70, evidence + 30), accomplice: odds.share < 1, loot: gained });
      text += tr` Auf frischer Tat ertappt!`;
      if (opts.trial) arrest(next, content, rng, cs, { flagrant: true });
      else quickVerdict(next, rng, c, gained);
      return text;
    }
    openCase(next, content, rng, { crimeId: c.id, title: c.name, emoji: c.emoji, severity: c.severity, evidence, accomplice: odds.share < 1, loot: gained });
    return tr`${text} Die Polizei hat eine Spur und ermittelt.`;
  });
  log(next, text);
  return { state: next, success: !caught && !text.includes('schief'), text };
}

/** Sofortiges Urteil ohne Szenen (Simulation, alte Aufrufe). */
function quickVerdict(state: GameState, rng: Rng, c: CrimeDef, loot: number) {
  const j = justice(state);
  const cs = j.cases.find((x) => x.crimeId === c.id);
  j.cases = j.cases.filter((x) => x.crimeId !== c.id);
  j.stats.caught += 1;
  log(state, `${sentence(state, c.severity, rng, 1, { crimeId: c.id, title: c.name, loot: cs?.loot ?? loot })}`);
}

// ---------------------------------------------------------------------------
// Ermittlungen: was man tun kann

export interface CaseActionOption {
  id: 'untertauchen' | 'vernichten' | 'stellen' | 'absetzen';
  label: string;
  emoji: string;
  hint: string;
  eligible: boolean;
  reason?: string;
}

export function caseActions(state: GameState): CaseActionOption[] {
  const l = life(state);
  const j = l.justice;
  const open = (j?.cases.length ?? 0) > 0;
  const blocked = hasFlag(state, 'inHaft') ? tr`Nicht aus der Haft.` : !open ? tr`Keine Ermittlung gegen dich.` : undefined;
  const used = (k: string) => (l.actionsThisYear.includes(k) ? tr`Dieses Jahr schon.` : undefined);
  return [
    { id: 'untertauchen', label: tr`Untertauchen`, emoji: '🫥', hint: tr`Ein Jahr lang unauffällig leben: Die Ermittlungen kommen kaum voran, Fahndungsdruck sinkt. Kostet Glück und Jobleistung.`, eligible: !(blocked ?? used('justiz:untertauchen')), reason: blocked ?? used('justiz:untertauchen') },
    { id: 'vernichten', label: tr`Spuren beseitigen`, emoji: '🧽', hint: tr`Klug angestellt sinkt die Beweislage deutlich. Geht es schief, wächst sie.`, eligible: !(blocked ?? used('justiz:vernichten')), reason: blocked ?? used('justiz:vernichten') },
    { id: 'stellen', label: tr`Dich stellen`, emoji: '🙋', hint: tr`Geständnis direkt vor Gericht. Kein Freispruch, aber deutlich mildere Strafe.`, eligible: !blocked, reason: blocked },
    (() => {
      const f = flightOption(state);
      return { id: 'absetzen' as const, label: tr`Ins Ausland absetzen`, emoji: '🛫', hint: tr`Neues Land, neues Leben: Job, Freunde und Zuhause bleiben zurück. Kostet ${formatMoney(f.cost, state)}. An der Grenze geschnappt zu werden, heißt Festnahme.`, eligible: f.eligible, reason: f.reason };
    })(),
  ];
}

/** Flucht ins Ausland: Kosten (falsche Papiere, Helfer) und Chance, unbemerkt über die Grenze zu kommen. */
export function flightOption(state: GameState): { eligible: boolean; reason?: string; cost: number; chance: number } {
  const l = life(state);
  const j = l.justice;
  const cost = world.localPrice(state, 6000);
  const stars = wantedLevel(state);
  const chance = clamp(0.85 - stars * 0.08 - (hasFlag(state, 'gesucht') ? 0.1 : 0), 0.35, 0.85);
  let reason: string | undefined;
  if (hasFlag(state, 'inHaft')) reason = tr`Nicht aus der Haft.`;
  else if (!(j?.cases.length) && !hasFlag(state, 'gesucht')) reason = tr`Niemand sucht dich.`;
  else if (state.character.age < 18) reason = 'Ab 18.';
  else if (l.actionsThisYear.includes('justiz:absetzen')) reason = tr`Dieses Jahr schon.`;
  else if (state.character.money < cost) reason = tr`Kostet ${formatMoney(cost, state)}.`;
  return { eligible: !reason, reason, cost, chance };
}

/** Chance, Spuren erfolgreich zu beseitigen. */
export function wipeChance(state: GameState): number {
  return clamp(0.25 + state.character.stats.smarts / 200 - (justice(state).heat / 400), 0.1, 0.8);
}

export function doCaseAction(state: GameState, content: LifeContent, action: CaseActionOption['id']): { state: GameState; text: string } {
  const opt = caseActions(state).find((a) => a.id === action);
  if (!opt?.eligible) return { state, text: opt?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const l = life(next);
  const j = justice(next);
  let text = '';
  withRng(next, (rng) => {
    if (action === 'untertauchen') {
      l.actionsThisYear.push('justiz:untertauchen');
      j.lowAge = next.character.age;
      addStat(next, 'happiness', -4);
      if (l.job) l.job.performance = clamp(l.job.performance - 8, 0, 100);
      text = tr`🫥 Du lebst ein Jahr lang so unauffällig wie möglich.`;
    } else if (action === 'vernichten') {
      l.actionsThisYear.push('justiz:vernichten');
      const target = [...j.cases].sort((a, b) => b.evidence - a.evidence)[0];
      if (rng.chance(wipeChance(next))) {
        const drop = rng.int(15, 30);
        target.evidence = clamp(target.evidence - drop, 0, 100);
        text = tr`🧽 Spuren beseitigt. Die Beweislage zu ${target.title} sinkt auf ${target.evidence} %.`;
      } else {
        target.evidence = clamp(target.evidence + rng.int(10, 20), 0, 100);
        j.heat = clamp(j.heat + 10, 0, 100);
        text = tr`🧽 Dabei hast du neue Spuren hinterlassen. Beweislage zu ${target.title}: ${target.evidence} %.`;
      }
    } else if (action === 'absetzen') {
      l.actionsThisYear.push('justiz:absetzen');
      const f = flightOption(next);
      next.character.money -= f.cost;
      const strongest = [...j.cases].sort((a, b) => b.evidence - a.evidence)[0];
      if (!rng.chance(f.chance)) {
        j.heat = clamp(j.heat + 20, 0, 100);
        text = tr`🛂 An der Grenze ist Schluss. Dein Pass wird geprüft, dann klicken die Handschellen.`;
        if (strongest) {
          strongest.evidence = clamp(strongest.evidence + 15, 0, 100);
          log(next, text);
          arrest(next, content, rng, strongest, { flagrant: true });
          text = '';
        }
        return;
      }
      const from = world.countryId(next);
      const countries = WORLD.countries.filter((c) => c.id !== from);
      const country = rng.pick(countries);
      const city = rng.pick(citiesOf(country.id));
      const until = next.character.age + Math.max(10, ...j.cases.map((c) => statuteYears(c.severity) - c.years));
      const cases = j.cases;
      j.cases = [];
      j.exile = { country: from, until, cases };
      j.heat = 10;
      setFlag(next, 'gesucht', false);
      setFlag(next, 'exil', true);
      const report = applyMove(next, content, city.id, { flight: true, reason: tr`Flucht` });
      text = [tr`🛫 Mit falschen Papieren über die Grenze. Neues Leben in ${city.name}, ${country.name}.`, ...report.lines].join(' ');
    } else {
      const target = [...j.cases].sort((a, b) => b.severity - a.severity)[0];
      j.cases = j.cases.filter((c) => c.id !== target.id);
      setFlag(next, 'gesucht', false);
      text = tr`🙋 Du stellst dich wegen ${target.title}.`;
      openTrialScene(next, content, rng, { severity: target.severity, crime: target.title, crimeId: target.crimeId, evidence: Math.max(70, target.evidence), confess: 1, mult: 0.85, loot: target.loot ?? 0 });
    }
  });
  if (text) log(next, text);
  return { state: next, text: text || tr`An der Grenze festgenommen.` };
}

/** Anwalt dauerhaft beauftragen (zahlt sich bei Verhör und Gericht aus). */
export function lawyerOptions(state: GameState) {
  const j = life(state).justice;
  const current = j?.lawyer ?? 0;
  return [1, 2].map((tier) => {
    const fee = lawyerFee(state, tier);
    let reason: string | undefined;
    if (current >= tier) reason = tr`Schon beauftragt.`;
    else if (state.character.money < fee) reason = tr`Kostet ${formatMoney(fee, state)}.`;
    return { tier, label: LAWYER_LABEL[tier], fee, eligible: !reason, reason };
  });
}

export function hireLawyer(state: GameState, tier: number): { state: GameState; text: string } {
  const opt = lawyerOptions(state).find((o) => o.tier === tier);
  if (!opt?.eligible) return { state, text: opt?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  next.character.money -= opt.fee;
  justice(next).lawyer = tier;
  const text = tr`⚖️ ${opt.label} ist jetzt für dich da (${formatMoney(opt.fee, next)}).`;
  log(next, text);
  return { state: next, text };
}

// ---------------------------------------------------------------------------
// Unterwelt: Organisationen

export function orgOptions(state: GameState, content: LifeContent) {
  const j = life(state).justice;
  const rep = j?.rep ?? 0;
  const ranks = content.crimeData?.ranks ?? [];
  const min = ranks[0]?.minRep ?? 15;
  return (content.crimeData?.organizations ?? []).map((o) => {
    let reason: string | undefined;
    if (hasFlag(state, 'inHaft')) reason = tr`Nicht aus der Haft.`;
    else if (state.character.age < 16) reason = 'Ab 16.';
    else if (j?.org) reason = j.org.id === o.id ? tr`Du bist schon dabei.` : tr`Du gehörst schon zu einer anderen Gruppe.`;
    else if (hasFlag(state, 'verraeter')) reason = tr`Niemand vertraut einem Verräter.`;
    else if (rep < min) reason = tr`Braucht Ruf ${min} in der Unterwelt.`;
    return { org: o, eligible: !reason, reason };
  });
}

export function joinOrg(state: GameState, content: LifeContent, id: string): { state: GameState; text: string } {
  const opt = orgOptions(state, content).find((o) => o.org.id === id);
  if (!opt?.eligible) return { state, text: opt?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  justice(next).org = { id, rank: 0, since: next.character.age };
  setFlag(next, 'unterwelt', true);
  const text = tr`${opt.org.emoji} Du gehörst jetzt zu ${opt.org.name}. Erst mal als ${content.crimeData?.ranks[0]?.title ?? tr`Neuling`}.`;
  log(next, text);
  return { state: next, text };
}

/** Aussteigen. Je höher der Rang, desto unangenehmer. */
export function leaveOrg(state: GameState, content: LifeContent): { state: GameState; text: string } {
  const j = life(state).justice;
  if (!j?.org) return { state, text: tr`Du gehörst zu keiner Organisation.` };
  const next = clone(state);
  const jn = justice(next);
  const org = jn.org!;
  const def = orgDef(content, org.id);
  jn.org = null;
  setFlag(next, 'unterwelt', false);
  let text = tr`${def?.emoji ?? '🚪'} Du steigst bei ${def?.name ?? tr`der Organisation`} aus.`;
  withRng(next, (rng) => {
    if (rng.chance(0.15 + org.rank * 0.12)) {
      const loss = Math.max(0, Math.round(next.character.money * 0.2));
      next.character.money -= loss;
      addStat(next, 'happiness', -6);
      text += tr` Das kommt nicht gut an: Man verlangt ${formatMoney(loss, next)} für deinen Abschied.`;
    } else text += tr` Man lässt dich ziehen.`;
  });
  jn.rep = clamp(jn.rep - 10, 0, 100);
  log(next, text);
  return { state: next, text };
}

export function orgStatus(state: GameState, content: LifeContent) {
  const j = life(state).justice;
  if (!j?.org) return null;
  const def = orgDef(content, j.org.id);
  const ranks = content.crimeData?.ranks ?? [];
  return { def, rank: ranks[j.org.rank], next: ranks[j.org.rank + 1], since: j.org.since, rankIndex: j.org.rank };
}

/** Übersicht für die Anzeige. */
export function crimeStatus(state: GameState) {
  const j = life(state).justice;
  return {
    rep: j?.rep ?? 0,
    heat: j?.heat ?? 0,
    stars: wantedLevel(state),
    cases: (j?.cases ?? []).map((c) => ({ ...c, statute: statuteYears(c.severity) })),
    lawyer: j?.lawyer ?? 0,
    probation: j?.probation ?? null,
    stats: j?.stats,
    dirty: j?.dirty ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Haft (alte API, wird von justice.ts übernommen)

export function prisonRemaining(state: GameState): number {
  const l = life(state);
  return hasFlag(state, 'inHaft') ? Math.max(0, (l.vars?.haftBis ?? 0) - state.character.age) : 0;
}

/** Alter Jahreslauf der Haft. Wird nicht mehr aufgerufen (siehe yearJustice), bleibt für alte Importe. */
export function yearPrison(_state: GameState, _rng: Rng, _age: number) {}

/** Ausbruchsversuch ohne Szene: selten erfolgreich, sonst mehr Haft. */
export function attemptEscape(state: GameState): { state: GameState; success: boolean; text: string } {
  if (!hasFlag(state, 'inHaft')) throw new Error('Du bist nicht in Haft.');
  if (life(state).actionsThisYear.includes('ausbruch')) return { state, success: false, text: tr`Dieses Jahr schon versucht.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('ausbruch');
  const vars = (l.vars ??= {});
  const j = justice(next);
  const prep = j.prison?.prep ?? 0;
  const ok = withRng(next, (rng) => rng.chance(0.06 + next.character.stats.fitness / 1000 + prep * 0.05));
  let text: string;
  if (ok) {
    escaped(next);
    text = tr`Ausbruch geglückt! Ab jetzt lebst du auf der Flucht.`;
  } else {
    vars.haftBis = (vars.haftBis ?? next.character.age) + 2;
    vars.haftJahre = (vars.haftJahre ?? 0) + 2;
    vars.fuehrung = (vars.fuehrung ?? 0) - 1;
    if (j.prison) j.prison.prep = 0;
    text = tr`Der Ausbruch scheitert. Zwei Jahre mehr.`;
  }
  log(next, text);
  return { state: next, success: ok, text };
}

/** Nach geglücktem Ausbruch: frei, aber gesucht. */
export function escaped(state: GameState) {
  const l = life(state);
  const j = justice(state);
  const rest = Math.max(1, (l.vars?.haftBis ?? state.character.age) - state.character.age);
  setFlag(state, 'inHaft', false);
  setFlag(state, 'gesucht', true);
  if (l.vars) l.vars.haftJahre = 0;
  j.stats.escapes += 1;
  j.prison = null;
  j.heat = 90;
  j.rep = clamp(j.rep + 10, 0, 100);
  openCase(state, undefined, undefined, { crimeId: 'flucht', title: tr`Gefangenenflucht`, emoji: '🏃', severity: Math.min(5, 2 + Math.ceil(rest / 3)), evidence: 75 });
}

/** Alte Effekt-Funktion für Ereignisse (jail). */
export { sendToPrison };
