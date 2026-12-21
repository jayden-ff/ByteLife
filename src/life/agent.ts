import type { GameState, Rng } from '../core';
import agentRaw from '../content/de/projects-agent.json';
import { registerOwnCareer, registerYearHook } from './hooks';
import { addLoot, openCase } from './justice';
import { enterOwnJob, inOwnJob, leaveOwnJob, updateOwnJob } from './own-job';
import { registerProjectKind, type ProjectMomentDef } from './projects';
import { percent } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Geheimdienst (Reiter ✨ Projekte → 🕶️ Geheimdienst). Daten: content/de/projects-agent.json. Job „agent“ mit eigener
 * Logik. Der Dienst („Zentralstelle für Aufklärung“) ist erfunden und steht für jedes Land.
 *
 * Modell (gerundet, bitte prüfen):
 * - Bewerbung ab 21 bis 40, sauberes Führungszeugnis, Intelligenz ab 60. Chance 25 % + (Intelligenz − 60)/80 +
 *   Fitness/400 (+10 % mit Militärdienst). Bei Absage ein Jahr warten.
 * - Je Jahr drei Aufträge zur Auswahl, höchstens zwei erledigen. Erfolg = 45 % + (Wert − 50)/100 + 3 % je Rang +
 *   Tarnung/800 − 10 % je Schwierigkeit + Bonus der Vorgehensweise, 10 bis 90 %. Erfolg bringt Ansehen (2 + 2 je Stufe),
 *   Misserfolg kostet Ansehen und Tarnung; bei riskantem Vorgehen droht Festnahme im Ausland.
 * - Ansehen strebt jedes Jahr um 15 % zurück zu 50. Beförderung, wenn Ansehen und Jahre im Rang reichen, und dann
 *   nur mit Glück (freie Stelle): 60 %, 45 %, 30 %, 20 %, 6 % je Rang. Tarnung unter 20: kein Außendienst mehr.
 * - Doppelagent: Schwarzgeld (60.000 € × (Rang + 1) im Jahr), jedes Jahr Gefahr der Enttarnung (6 % + 3 % je Jahr),
 *   dann Verfahren wegen Landesverrats.
 */

const AG = localize(agentRaw, ['codenames']);
export type AgentRank = (typeof AG.ranks)[number] & { analyst?: string; minAge?: number };
export type AgentMissionDef = (typeof AG.missions)[number] & { minRank?: number };
type Approach = { emoji: string; label: string; stat: 'smarts' | 'looks' | 'fitness' | 'happiness'; bonus: number; risk: number };
export const AGENT_DATA = AG;
export const AGENT_MIN_AGE = 21;
const JOB = 'agent';
const MISSIONS_PER_YEAR = 2;

export interface AgentMission {
  id: number;
  type: string;
  city: string;
  difficulty: number;
}

export interface AgentData {
  stage: 'bewerber' | 'dienst' | 'ende';
  track: 'aussen' | 'analyse';
  rank: number;
  rankSince: number;
  standing: number;
  cover: number;
  codename: string;
  missions: number;
  success: number;
  failed: number;
  doneThisYear: number;
  offers: AgentMission[];
  nextId: number;
  double: boolean;
  doubleYears: number;
  lastApply: number;
  captured: number;
  lastYear: number;
  city: string;
}

export function peekAgent(state: GameState): AgentData | null {
  return ((state.extra.life as { agent?: AgentData } | undefined)?.agent ?? null) as AgentData | null;
}
export function isAgent(state: GameState): boolean {
  return inOwnJob(state, JOB) && peekAgent(state)?.stage === 'dienst';
}

const price = (state: GameState, eur: number) => world.localPrice(state, eur);
const approachDef = (id: string) => (AG.approaches as Record<string, Approach>)[id];
export const missionDef = (id: string) => (AG.missions as AgentMissionDef[]).find((m) => m.id === id);

export function agentRankTitle(a: Pick<AgentData, 'rank' | 'track'>): string {
  const r = AG.ranks[a.rank] as AgentRank;
  return a.track === 'analyse' && r.analyst ? r.analyst : r.title;
}

function syncJob(state: GameState, a: AgentData) {
  const r = AG.ranks[a.rank];
  updateOwnJob(state, agentRankTitle(a), price(state, r.salary), a.rank, AG.agency);
}

// ---------------------------------------------------------------------------
// Bewerbung und Dienst

export function agentApplyCheck(state: GameState): { ok: boolean; reason?: string; chance: number } {
  const ch = state.character;
  const a = peekAgent(state);
  const chance = clamp(0.25 + (ch.stats.smarts - 60) / 80 + ch.stats.fitness / 400 + (hasFlag(state, 'gedient') || hasFlag(state, 'soldat') ? 0.1 : 0), 0.05, 0.85);
  let reason: string | undefined;
  if (a?.stage === 'dienst') reason = tr`Du bist schon im Dienst.`;
  else if (a?.stage === 'ende' && hasFlag(state, 'verraeter')) reason = tr`Nach dem Verrat nie wieder.`;
  else if (ch.age < AGENT_MIN_AGE) reason = tr`ab ${AGENT_MIN_AGE}`;
  else if (ch.age > 40) reason = tr`nur bis 40`;
  else if (hasFlag(state, 'vorbestraft')) reason = tr`nur mit sauberem Führungszeugnis`;
  else if (ch.stats.smarts < 60) reason = tr`Intelligenz 60`;
  else if (a && a.lastApply === ch.age) reason = tr`dieses Jahr schon beworben`;
  return { ok: !reason, reason, chance };
}

function newAgent(state: GameState): AgentData {
  const h = (state.character.firstName.length * 7 + state.character.lastName.length * 3 + (state.seed ?? 0)) % AG.codenames.length;
  return {
    stage: 'bewerber',
    track: 'aussen',
    rank: 0,
    rankSince: state.character.age,
    standing: 30,
    cover: 80,
    codename: AG.codenames[h],
    missions: 0,
    success: 0,
    failed: 0,
    doneThisYear: 0,
    offers: [],
    nextId: 1,
    double: false,
    doubleYears: 0,
    lastApply: -1,
    captured: 0,
    lastYear: -1,
    city: AG.cities[0],
  };
}

export function applyToAgency(state: GameState, track: 'aussen' | 'analyse') {
  const check = agentApplyCheck(state);
  if (!check.ok) return { state, success: false, text: check.reason ?? '' };
  const next = clone(state);
  const l = life(next) as { agent?: AgentData };
  const a = l.agent && l.agent.stage !== 'ende' ? l.agent : (l.agent = newAgent(next));
  a.lastApply = next.character.age;
  const ok = withRng(next, (rng) => rng.chance(check.chance));
  if (!ok) {
    const text = tr`📨 Nach Tests, Gesprächen und einer Nacht im Wald kommt ein knapper Brief: Leider nein. Du darfst es nächstes Jahr wieder versuchen.`;
    log(next, text);
    return { state: next, success: false, text };
  }
  a.stage = 'dienst';
  a.track = track;
  a.rank = 0;
  a.rankSince = next.character.age;
  enterOwnJob(next, JOB, agentRankTitle(a), price(next, AG.ranks[0].salary), 0, AG.agency);
  withRng(next, (rng) => rollMissions(next, a, rng));
  setFlag(next, 'agent', true);
  const text = tr`🕶️ Willkommen bei der ${AG.agency}. Dein Deckname: ${a.codename}. Offiziell arbeitest du ab jetzt bei einer Behörde für Statistik.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function leaveAgency(state: GameState) {
  const a0 = peekAgent(state);
  if (!a0 || a0.stage !== 'dienst') return { state, success: false, text: '' };
  const next = clone(state);
  const a = peekAgent(next)!;
  a.stage = 'ende';
  a.offers = [];
  leaveOwnJob(next, JOB, 'gekündigt');
  setFlag(next, 'ex_agent', true);
  const text = tr`🚪 Du gibst Dienstausweis und Waffe ab. Was du erlebt hast, nimmst du mit ins Grab.`;
  log(next, text);
  return { state: next, success: true, text };
}

function rollMissions(_state: GameState, a: AgentData, rng: Rng) {
  const pool = (AG.missions as AgentMissionDef[]).filter((m) => (m.track === 'beide' || m.track === a.track || (a.track === 'aussen' && m.track === 'analyse' && a.cover < 20)) && (m.minRank ?? 0) <= a.rank);
  const usable = a.cover < 20 ? pool.filter((m) => m.track !== 'aussen') : pool;
  a.offers = [];
  const list = [...usable];
  for (let i = 0; i < 3 && list.length; i++) {
    const m = list.splice(rng.int(0, list.length - 1), 1)[0];
    a.offers.push({ id: a.nextId++, type: m.id, city: rng.pick(AG.cities), difficulty: clamp(1 + Math.floor(rng.next() * (1.5 + a.rank * 0.5)), 1, 3) });
  }
}

export function missionChance(state: GameState, a: AgentData, mission: AgentMission, approachId: string): number {
  const ap = approachDef(approachId);
  const st = state.character.stats[ap.stat];
  return clamp(0.45 + (st - 50) / 100 + a.rank * 0.03 + a.cover / 800 - mission.difficulty * 0.1 + ap.bonus, 0.1, 0.9);
}

export function missionOptions(state: GameState) {
  const a = peekAgent(state);
  if (!a || a.stage !== 'dienst') return [];
  return a.offers.map((m) => {
    const def = missionDef(m.type)!;
    return {
      mission: m,
      def,
      text: def.text.replace(/\{stadt\}/g, m.city),
      approaches: def.approaches.map((id) => ({ id, ...approachDef(id), chance: percent(missionChance(state, a, m, id)) })),
    };
  });
}

export function runMission(state: GameState, missionId: number, approachId: string) {
  const a0 = peekAgent(state);
  if (!a0 || a0.stage !== 'dienst') return { state, success: false, text: tr`Du bist nicht im Dienst.` };
  if (a0.doneThisYear >= MISSIONS_PER_YEAR) return { state, success: false, text: tr`Für dieses Jahr reicht es. Mehr als zwei Einsätze schafft niemand.` };
  const m = a0.offers.find((x) => x.id === missionId);
  const def = m && missionDef(m.type);
  if (!m || !def || !def.approaches.includes(approachId)) return { state, success: false, text: tr`Den Auftrag gibt es nicht mehr.` };
  const next = clone(state);
  const a = peekAgent(next)!;
  const ap = approachDef(approachId);
  const chance = missionChance(next, a, m, approachId);
  a.offers = a.offers.filter((x) => x.id !== missionId);
  a.doneThisYear += 1;
  a.missions += 1;
  a.city = m.city;
  const text = withRng(next, (rng) => {
    if (rng.chance(chance)) {
      a.success += 1;
      a.standing = clamp(a.standing + 2 + 2 * m.difficulty, 0, 100);
      addStat(next, 'happiness', 2);
      if (m.difficulty >= 3) setFlag(next, 'agent_meisterstueck', true);
      return `${def.emoji} ${def.ok}`;
    }
    a.failed += 1;
    a.standing = clamp(a.standing - 3 * m.difficulty, 0, 100);
    if (def.track !== 'analyse') a.cover = clamp(a.cover - Math.round(10 * m.difficulty * ap.risk), 0, 100);
    if (ap.risk >= 1) addStat(next, 'health', -rng.int(0, Math.round(10 * ap.risk)));
    let extra = '';
    if (def.track !== 'analyse' && rng.chance(ap.risk * m.difficulty * 0.04)) {
      a.captured += 1;
      a.cover = 0;
      a.standing = clamp(a.standing - 10, 0, 100);
      addStat(next, 'happiness', -15);
      addStat(next, 'health', -8);
      setFlag(next, 'agent_gefangen', true);
      extra = tr` 🚨 Du wirst in ${m.city} festgenommen. Nach Monaten in einer Zelle holt dich ein Gefangenenaustausch zurück. Deine Tarnung ist verbrannt.`;
    }
    addStat(next, 'happiness', -3);
    return `${def.emoji} ${def.fail}${extra}`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Jahreslauf

function exposeDouble(state: GameState, content: LifeContent | undefined, rng: Rng | undefined, a: AgentData, evidence: number): string {
  a.double = false;
  a.stage = 'ende';
  a.offers = [];
  leaveOwnJob(state, JOB, 'entlassen');
  setFlag(state, 'verraeter', true);
  openCase(state, content, rng, { crimeId: 'landesverrat', title: tr`Landesverrat`, emoji: '🕶️', severity: 5, evidence: clamp(evidence + a.doubleYears * 5, 20, 98) });
  return tr`🚨 Festnahme im Morgengrauen: Die Spionageabwehr hat dich als Doppelagent enttarnt. Anklage wegen Landesverrats.`;
}

function agentYear(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const a = peekAgent(state);
  if (!a || a.lastYear === age) return 0;
  a.lastYear = age;
  if (a.stage !== 'dienst' || !inOwnJob(state, JOB)) {
    if (a.stage === 'dienst') a.stage = 'ende';
    return 0;
  }
  if (a.doneThisYear === 0) a.standing = clamp(a.standing - 2, 0, 100);
  a.standing = clamp(Math.round(a.standing + (50 - a.standing) * 0.15), 0, 100);
  a.doneThisYear = 0;
  a.cover = clamp(a.cover + 5, 0, 100);
  if (a.cover < 20 && a.track === 'aussen') {
    a.track = 'analyse';
    log(state, tr`🖥️ Mit verbrannter Tarnung geht es nicht mehr ins Feld. Du wechselst in die Analyse.`, age);
  }
  // Beförderung
  const nextRank = AG.ranks[a.rank + 1] as AgentRank | undefined;
  const vacancy = [0.6, 0.45, 0.3, 0.2, 0.06][a.rank] ?? 0;
  if (nextRank && a.standing >= nextRank.minStanding && age - a.rankSince >= nextRank.years && age >= (nextRank.minAge ?? 0) && rng.chance(vacancy)) {
    a.rank += 1;
    a.rankSince = age;
    a.standing = clamp(a.standing - 8, 0, 100);
    syncJob(state, a);
    addStat(state, 'happiness', 6);
    if (a.rank === AG.ranks.length - 1) setFlag(state, 'geheimdienst_chef', true);
    log(state, tr`🎖️ Beförderung: Du bist jetzt ${agentRankTitle(a)}.`, age);
  } else syncJob(state, a);
  addStat(state, 'happiness', -1);
  // Doppelleben
  let gross = 0;
  if (a.double) {
    a.doubleYears += 1;
    addLoot(state, price(state, 60_000 * (a.rank + 1)));
    addStat(state, 'happiness', -3);
    if (rng.chance(0.06 + a.doubleYears * 0.03)) {
      log(state, exposeDouble(state, content, rng, a, 55), age);
      return 0;
    }
  }
  if (a.success >= 25) setFlag(state, 'agent_legende', true);
  rollMissions(state, a, rng);
  gross += a.rank >= 2 && a.success > a.failed ? Math.round(price(state, 2_000) * a.rank) : 0;
  return gross;
}

registerOwnCareer(JOB, {
  year: agentYear,
  promote: (state) => {
    const a = peekAgent(state);
    if (a) a.standing = clamp(a.standing + 10, 0, 100);
    return true;
  },
  reason: () => tr`Läuft über den Reiter ✨ Projekte → 🕶️ Geheimdienst.`,
});

registerYearHook((state, content, rng, age) => {
  if (!state.character.alive) return;
  agentYear(state, content, rng, age);
});

// ---------------------------------------------------------------------------
// Anmeldung

registerProjectKind({
  id: 'agent',
  emoji: '🕶️',
  name: tr`Geheimdienst`,
  pitch: tr`Decknamen, Quellen, Doppelleben.`,
  minAge: AGENT_MIN_AGE,
  order: 30,
  status: (s) => {
    const a = peekAgent(s);
    if (!a) return null;
    if (a.stage === 'dienst') return tr`${agentRankTitle(a)} · „${a.codename}“`;
    if (a.stage === 'ende') return tr`Ehemals im Dienst`;
    return tr`Bewerbung abgelehnt`;
  },
  active: (s) => isAgent(s),
  amount: (s) => price(s, 60_000 * ((peekAgent(s)?.rank ?? 0) + 1)),
  when: (s, key, v) => {
    const a = peekAgent(s);
    if (!a) return false;
    switch (key) {
      case 'inService': return isAgent(s) === !!v;
      case 'minRank': return a.rank >= Number(v);
      case 'double': return a.double === !!v;
      case 'maxCover': return a.cover <= Number(v);
      case 'track': return a.track === v;
      case 'minSuccess': return a.success >= Number(v);
      default: return undefined;
    }
  },
  fill: (s, text) => text.replace(/\{stadt\}/g, peekAgent(s)?.city ?? AG.cities[0]),
  fx: (s, key, v, rng, amount, _data, content) => {
    const a = peekAgent(s);
    if (!a) return;
    switch (key) {
      case 'standing': a.standing = clamp(a.standing + Number(v), 0, 100); return;
      case 'cover': a.cover = clamp(a.cover + Number(v), 0, 100); return;
      case 'flag': setFlag(s, String(v), true); return;
      case 'track': a.track = v === 'analyse' ? 'analyse' : 'aussen'; syncJob(s, a); return;
      case 'double':
        a.double = !!v;
        if (v) setFlag(s, 'doppelagent', true);
        return;
      case 'doublePay': addLoot(s, Math.round(Number(v) * amount)); return;
      case 'expose': return exposeDouble(s, content, rng, a, Number(v));
      case 'surrender': {
        // Wer sich selbst stellt, kommt glimpflicher davon.
        a.doubleYears = Math.max(0, a.doubleYears - 3);
        return exposeDouble(s, content, rng, a, 35);
      }
      default:
    }
  },
  moments: AG.moments as unknown as ProjectMomentDef[],
});

registerLifeCondition('geheimdienst', (s, v) => {
  const a = peekAgent(s);
  if (typeof v === 'boolean') return isAgent(s) === v;
  const w = v as { minRank?: number; double?: boolean };
  if (!a) return false;
  if (w.minRank !== undefined && a.rank < w.minRank) return false;
  if (w.double !== undefined && a.double !== w.double) return false;
  return true;
});

export function agentYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => agentYear(next, content, rng, next.character.age));
  return next;
}
