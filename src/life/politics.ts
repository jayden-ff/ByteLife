import type { GameState, Rng, StatKey } from '../core';
import { citySize, getCity, getCountry, hasWorld, world as worldState } from '../world';
import { endJob } from './career';
import { registerHouseholdCost, registerMoveHook, type MoveInfo } from './hooks';
import { formatLifeText } from './people';
import type { MarketPrompt, PromptOption } from './prompts';
import { gauss, normCdf, percent } from './random';
import { openScene, registerSceneKind } from './scenes';
import { hasVisibleRecord } from './justice';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { politicsEvents } from './politics-events';
import { tr, decimalSep } from '../i18n';

/*
 * Politik: Partei, Ämter von der Gemeinde bis zum Staat, Wahlkampf, Wahlen, Regierungen.
 * Inhalte (Parteien, Ämter je Land, Gesetzesvorhaben, Skandale) liegen in content/de/politics.json,
 * Entscheidungen im Amt in politics-events.ts. Zustand in life(state).politics. Alle Parteien und
 * Personen sind erfunden.
 *
 * Rechenweg (Annahmen, bitte prüfen):
 * - Drei Werte der Figur: Rückhalt in der Partei (partyRank), Beliebtheit (approval) und Bekanntheit (fame), je 0 bis 100.
 * - Umfragen je Partei schwanken jährlich um ihren Landeswert. Regionen und Städte weichen fest um bis zu ±6 bzw. ±8 Punkte ab.
 * - Persönliche Stärke = (Beliebtheit − 50)/250 + (Bekanntheit − 40)/400 + Ausstrahlung + Amtsbonus − Skandale.
 * - Direktwahl: Stimmenanteil ≈ 50 % + Abstand der eigenen Partei zur stärksten anderen + persönliche Stärke + Wahlkampf.
 *   Gewinnchance = Normalverteilung mit 5 Punkten Unsicherheit.
 * - Listenwahl (Rat, Landtag, Parlament): Chance auf ein Mandat aus Parteistärke, Listenplatz (Rückhalt) und Wahlkampf.
 * - Spitzenkandidatur: Die Partei muss stärkste Kraft werden und eine Koalition finden.
 * - Wahlkampfbudget wirkt logarithmisch: doppeltes Geld bringt nur einen kleinen Zuschlag mehr.
 */

// ---------------------------------------------------------------------------
// Inhalte

export type OfficeKind = 'list' | 'direct' | 'parliament' | 'appointed' | 'assembly' | 'honor';
export type OfficeLevel = 'kommunal' | 'land' | 'bund' | 'staat';
export type OfficeScope = 'city' | 'region' | 'country';

export interface PartyDef {
  id: string;
  name: string;
  short: string;
  emoji: string;
  /** Wirtschaft (−1 links bis +1 Markt), Gesellschaft (−1 konservativ bis +1 progressiv). */
  lean: [number, number];
  desc: string;
}

export interface OfficeNeed {
  partyRank?: number;
  experience?: number;
  fame?: number;
  leader?: boolean;
  /** Vorher ein Amt mindestens dieses Rangs gehabt (oder gerade inne). */
  prior?: number;
}

export interface OfficeDef {
  id: string;
  emoji: string;
  level: OfficeLevel;
  scope: OfficeScope;
  kind: OfficeKind;
  /** Wahl gemeinsam mit diesem Amt (Spitzenkandidatur bei der Parlamentswahl). */
  tiedTo?: string;
  term: number;
  limit?: number;
  minAge: number;
  /** Jahresbezüge in deutschen Euro. */
  salary: number;
  fullTime: boolean;
  /** Erfahrungspunkte pro Amtsjahr. */
  weight: number;
  /** Rang auf der Leiter (1 Gemeinderat bis 7 Staatsoberhaupt). */
  rank: number;
  exec?: boolean;
  need: OfficeNeed;
  title?: string;
  titleBig?: string;
  body?: string;
  regions?: string[];
  honorOf?: string;
  ceremonial?: boolean;
  disabled?: boolean;
}

export interface CountryPolitics {
  executive: 'parliament' | 'president';
  electoral: 'proportional' | 'majority';
  threshold: number;
  primaries?: boolean;
  twoParty?: string[];
  parties: Record<string, number>;
  offices: Record<string, Partial<OfficeDef>>;
}

export interface PolEffects {
  approval?: number;
  fame?: number;
  partyRank?: number;
  ind?: Record<string, number>;
  policy?: Record<string, number>;
  stats?: Partial<Record<StatKey, number>>;
  /** Deutsche Euro, regional umgerechnet. */
  money?: number;
  heat?: number;
  reply?: string;
  law?: string;
  follow?: { issue: string; inYears: number };
  scene?: 'presse';
  resign?: boolean;
  switchParty?: boolean;
  loseDoctor?: boolean;
  partnerBond?: number;
  take?: boolean;
  takeFunds?: boolean;
  fundsShare?: number;
}

export interface PolOption extends PolEffects {
  label: string;
  hint?: string;
  lean?: [number, number];
  chance?: number;
  check?: StatKey;
  min?: number;
  vote?: boolean;
  fail?: PolEffects;
}

export interface IssueWhen {
  citysize?: string[];
  indicatorBelow?: Record<string, number>;
  indicatorAbove?: Record<string, number>;
  minFame?: number;
  minRank?: number;
  minHeat?: number;
  hasPartner?: boolean;
  qual?: string[];
}

export interface IssueDef {
  id: string;
  emoji: string;
  title: string;
  text: string;
  levels?: OfficeLevel[];
  role?: 'exec' | 'leg' | 'any' | 'ceremonial';
  ministry?: string;
  weight?: number;
  once?: boolean;
  when?: IssueWhen;
  minRank?: number;
  amount?: number;
  options: PolOption[];
}

export interface PoliticsContent {
  parties: PartyDef[];
  offices: OfficeDef[];
  ministries: { id: string; name: string; emoji: string }[];
  indicators: { id: string; name: string; emoji: string }[];
  countries: Record<string, CountryPolitics>;
  /** Länder ohne freie Wahlen: Begründung für den Politik-Tab. */
  closed?: Record<string, string>;
  issues: IssueDef[];
  scandals: IssueDef[];
  offers: IssueDef[];
}

// ---------------------------------------------------------------------------
// Zustand

export interface OfficeHeld {
  id: string;
  title: string;
  sinceAge: number;
  /** Alter, in dem die Amtszeit mit einer Wahl endet (fehlt bei ernannten Ämtern). */
  termEndAge?: number;
  terms: number;
  placeKey: string;
  placeName: string;
  ministry?: string;
  minority?: boolean;
}

export interface OfficeRecord {
  id: string;
  title: string;
  placeName: string;
  fromAge: number;
  toAge: number;
  reason: string;
}

export interface Campaign {
  officeId: string;
  electionAge: number;
  reelection?: boolean;
  /** Wahlkampfwirkung (Anteil der Stimmen). */
  bonus: number;
  spent: number;
  done: string[];
  /** Wirkung des TV-Duells. */
  debate?: number;
}

export interface LawRecord {
  title: string;
  emoji: string;
  age: number;
  placeKey: string;
  placeName: string;
  policy?: Record<string, number>;
}

export interface Government {
  parties: string[];
  head: string;
  sinceAge: number;
  minority?: boolean;
}

export interface PoliticsData {
  party: string | null;
  joinedAge?: number;
  partyRank: number;
  approval: number;
  fame: number;
  leader?: boolean;
  office: OfficeHeld | null;
  history: OfficeRecord[];
  campaign: Campaign | null;
  /** Wahlkampfkasse in Landeswährung. */
  funds: number;
  /** Verdacht durch Korruption, 0 bis 100. */
  heat: number;
  bribes: number;
  polls: Record<string, number>;
  pollCountry: string;
  gov: Government | null;
  /** Versatz der Wahltermine je Amt. */
  offsets: Record<string, number>;
  laws: LawRecord[];
  indicators: Record<string, Record<string, number>>;
  /** Wirksame Faktoren am Wohnort (Miete, Grundsteuer, Bauen, Steuern, Polizei), Standard 1. */
  policy: Record<string, number>;
  prompt: MarketPrompt | null;
  promptAges: Record<string, number>;
  queue: { issue: string; age: number }[];
  scandalPenalty: number;
  elections: number;
  wins: number;
}

export const IND_KEYS = ['wirtschaft', 'soziales', 'umwelt', 'sicherheit', 'haushalt'] as const;

/** Im Jahreslauf ist das neue Alter schon bekannt, character.age aber noch das alte. */
let clock: number | null = null;

export function now(state: GameState): number {
  return clock ?? state.character.age;
}

export function plog(state: GameState, text: string) {
  log(state, text, now(state));
}

export function politics(state: GameState): PoliticsData | null {
  return (state.extra.life as { politics?: PoliticsData } | undefined)?.politics ?? null;
}

export function polContent(content: LifeContent): PoliticsContent {
  if (!content.politics) throw new Error('Politik-Inhalte fehlen.');
  return content.politics;
}

export function partyDef(content: LifeContent, id: string | null | undefined): PartyDef | undefined {
  return id ? polContent(content).parties.find((p) => p.id === id) : undefined;
}

export function countryPolitics(state: GameState, content: LifeContent): CountryPolitics | null {
  if (!content.politics || !hasWorld(state)) return null;
  return content.politics.countries[worldState(state).countryId] ?? null;
}

/** Amt mit den Besonderheiten des Landes, null wenn es das Amt dort (oder in der Region) nicht gibt. */
export function officeDef(state: GameState, content: LifeContent, id: string): OfficeDef | null {
  const cp = countryPolitics(state, content);
  const base = content.politics?.offices.find((o) => o.id === id);
  if (!cp || !base) return null;
  const o = { ...base, ...(cp.offices[id] ?? {}), need: { ...base.need, ...(cp.offices[id]?.need ?? {}) } } as OfficeDef;
  if (o.disabled) return null;
  if (o.regions && !o.regions.includes(worldState(state).regionId)) return null;
  return o;
}

export function allOffices(state: GameState, content: LifeContent): OfficeDef[] {
  return (content.politics?.offices ?? []).map((o) => officeDef(state, content, o.id)).filter((o): o is OfficeDef => !!o);
}

function cityPop(state: GameState): number {
  return getCity(worldState(state).cityId).population;
}

export function officeTitle(state: GameState, def: OfficeDef): string {
  const big = def.titleBig && cityPop(state) >= 100_000 ? def.titleBig : def.title ?? def.id;
  return formatLifeText(state, big);
}

/** Ort eines Amts: Schlüssel und Name. */
export function placeOf(state: GameState, scope: OfficeScope): { key: string; name: string } {
  const w = worldState(state);
  if (scope === 'city') return { key: `city:${w.cityId}`, name: getCity(w.cityId).name };
  const country = getCountry(w.countryId);
  if (scope === 'region') return { key: `region:${w.regionId}`, name: country.regions.find((r) => r.id === w.regionId)?.name ?? w.regionId };
  return { key: `country:${w.countryId}`, name: country.name };
}

/** Bezüge: Bürgermeister großer Städte verdienen mehr, in Dörfern ist es fast ein Ehrenamt. */
export function officeSalary(state: GameState, def: OfficeDef): number {
  let eur = def.salary;
  if (def.id === 'buergermeister') {
    const size = citySize(cityPop(state));
    eur *= { metropole: 2.2, grossstadt: 1.5, mittelstadt: 1, kleinstadt: 0.75, dorf: 0.25 }[size];
  }
  return world.localWage(state, eur);
}

export function isFullTime(state: GameState, def: OfficeDef): boolean {
  if (def.id === 'buergermeister') return cityPop(state) >= 5_000;
  return def.fullTime;
}

// ---------------------------------------------------------------------------
// Hilfen

/** Fester Wert −1 bis 1 aus einem Text (für Abweichungen von Regionen und Städten). */
function hashUnit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (((h >>> 0) % 20001) / 10000) - 1;
}

function partiesHere(state: GameState, content: LifeContent): string[] {
  return Object.keys(countryPolitics(state, content)?.parties ?? {});
}

/** Landesweite Umfragen (Anteile summieren sich auf 1). */
export function nationalPolls(state: GameState, content: LifeContent): Record<string, number> {
  const p = politics(state);
  const cp = countryPolitics(state, content);
  if (p && cp && p.pollCountry === worldState(state).countryId && Object.keys(p.polls).length) return p.polls;
  return normalize({ ...(cp?.parties ?? {}) });
}

function normalize(shares: Record<string, number>): Record<string, number> {
  const sum = Object.values(shares).reduce((s, v) => s + Math.max(0, v), 0) || 1;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(shares)) out[k] = Math.max(0, v) / sum;
  return out;
}

/** Umfragen an einem Ort (Stadt und Region weichen fest vom Landeswert ab). */
export function localPolls(state: GameState, content: LifeContent, scope: OfficeScope): Record<string, number> {
  const nat = nationalPolls(state, content);
  if (scope === 'country') return nat;
  const { key } = placeOf(state, scope);
  const spread = scope === 'city' ? 0.08 : 0.06;
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(nat)) out[id] = Math.max(0.005, v + spread * hashUnit(`${key}:${id}`) * Math.min(1, v * 3));
  return normalize(out);
}

export function experience(state: GameState, content: LifeContent): number {
  const p = politics(state);
  if (!p) return 0;
  const w = (id: string) => content.politics?.offices.find((o) => o.id === id)?.weight ?? 1;
  let sum = p.history.reduce((s, r) => s + Math.max(0, r.toAge - r.fromAge) * w(r.id), 0);
  if (p.office) sum += Math.max(0, now(state) - p.office.sinceAge) * w(p.office.id);
  return sum;
}

function hadOffice(p: PoliticsData, ids: string[]): boolean {
  return (!!p.office && ids.includes(p.office.id)) || p.history.some((r) => ids.includes(r.id));
}


function residenceYears(state: GameState): number {
  const w = state.extra.world as { residenceSinceAge?: number } | undefined;
  return now(state) - (w?.residenceSinceAge ?? 0);
}

function inGovernment(state: GameState): boolean {
  const p = politics(state);
  return !!p?.party && !!p.gov?.parties.includes(p.party);
}

// ---------------------------------------------------------------------------
// Wahltermine

function cycleDef(state: GameState, content: LifeContent, def: OfficeDef): OfficeDef {
  return def.tiedTo ? officeDef(state, content, def.tiedTo) ?? def : def;
}

/** Alter der nächsten Wahl für ein Amt (strikt nach `after`). */
export function nextElectionAge(state: GameState, content: LifeContent, def: OfficeDef, after = now(state)): number {
  const p = politics(state);
  const c = cycleDef(state, content, def);
  const term = Math.max(1, c.term);
  const off = ((p?.offsets[c.id] ?? 0) % term + term) % term;
  let a = after + 1;
  while ((((a - off) % term) + term) % term !== 0) a++;
  return a;
}

function assignOffsets(p: PoliticsData, content: LifeContent, rng: Rng, levels?: OfficeLevel[]) {
  for (const o of content.politics?.offices ?? []) {
    if (levels && !levels.includes(o.level)) continue;
    p.offsets[o.id] = rng.int(0, 11);
  }
}

// ---------------------------------------------------------------------------
// Partei

export const PARTY_MIN_AGE = 16;

function freshPolitics(state: GameState): PoliticsData {
  return {
    party: null,
    partyRank: 0,
    approval: 50,
    fame: 0,
    office: null,
    history: [],
    campaign: null,
    funds: 0,
    heat: 0,
    bribes: 0,
    polls: {},
    pollCountry: hasWorld(state) ? worldState(state).countryId : 'DE',
    gov: null,
    offsets: {},
    laws: [],
    indicators: {},
    policy: {},
    prompt: null,
    promptAges: {},
    queue: [],
    scandalPenalty: 0,
    elections: 0,
    wins: 0,
  };
}

function ensurePolitics(state: GameState, content: LifeContent, rng: Rng): PoliticsData {
  const l = life(state);
  if (!l.politics) {
    l.politics = freshPolitics(state);
    assignOffsets(l.politics, content, rng);
  }
  ensurePolls(state, content, rng);
  return l.politics;
}

function ensurePolls(state: GameState, content: LifeContent, rng: Rng) {
  const p = politics(state);
  const cp = countryPolitics(state, content);
  if (!p || !cp) return;
  const cid = worldState(state).countryId;
  if (p.pollCountry === cid && Object.keys(p.polls).length) return;
  const polls: Record<string, number> = {};
  for (const [id, v] of Object.entries(cp.parties)) polls[id] = Math.max(0.005, v + gauss(rng) * 0.02);
  p.polls = normalize(polls);
  p.pollCountry = cid;
  p.gov = formGovernment(state, content, p.polls, rng, now(state));
}

export interface PartyOption {
  party: PartyDef;
  poll: number;
  member: boolean;
}

export function partyOptions(state: GameState, content: LifeContent): PartyOption[] {
  const polls = nationalPolls(state, content);
  const p = politics(state);
  return partiesHere(state, content)
    .map((id) => ({ party: partyDef(content, id)!, poll: polls[id] ?? 0, member: p?.party === id }))
    .filter((o) => !!o.party)
    .sort((a, b) => b.poll - a.poll);
}

export interface PolResult {
  state: GameState;
  success: boolean;
  text: string;
}

export function canDoPolitics(state: GameState, content: LifeContent): string | null {
  if (!countryPolitics(state, content)) return (hasWorld(state) && content.politics?.closed?.[worldState(state).countryId]) || tr`Politik gibt es hier noch nicht.`;
  if (state.character.age < PARTY_MIN_AGE) return tr`Politik geht ab ${PARTY_MIN_AGE}.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (hasFlag(state, 'gesucht')) return tr`Auf der Flucht ist an Politik nicht zu denken.`;
  return null;
}

export function joinParty(state: GameState, content: LifeContent, partyId: string): PolResult {
  const block = canDoPolitics(state, content);
  if (block) return { state, success: false, text: block };
  if (!partiesHere(state, content).includes(partyId)) throw new Error(`Partei "${partyId}" gibt es hier nicht.`);
  const cur = politics(state);
  if (cur?.party === partyId) return { state, success: false, text: tr`Da bist du schon Mitglied.` };
  if (cur?.party) return { state, success: false, text: tr`Tritt erst aus deiner Partei aus.` };
  if (cur?.joinedAge !== undefined && state.character.age - cur.joinedAge < 1) return { state, success: false, text: tr`Nicht im selben Jahr wieder eintreten.` };
  const next = clone(state);
  const party = partyDef(content, partyId)!;
  withRng(next, (rng) => {
    const p = ensurePolitics(next, content, rng);
    p.party = partyId;
    p.joinedAge = next.character.age;
    // Wer schon Ämter hatte, startet nicht ganz unten.
    p.partyRank = clamp(10 + Math.min(30, experience(next, content) * 2) + rng.int(0, 6), 0, 60);
    p.leader = false;
  });
  setFlag(next, 'politiker', true);
  const text = tr`${party.emoji} Du bist jetzt Mitglied im ${party.name}. Willkommen im Ortsverband!`;
  plog(next, text);
  return { state: next, success: true, text };
}

export function leaveParty(state: GameState, content: LifeContent): PolResult {
  const p0 = politics(state);
  if (!p0?.party) return { state, success: false, text: tr`Du bist in keiner Partei.` };
  const next = clone(state);
  const p = politics(next)!;
  const party = partyDef(content, p.party);
  p.party = null;
  p.partyRank = 0;
  p.leader = false;
  p.joinedAge = next.character.age;
  if (p.campaign && officeDef(next, content, p.campaign.officeId)?.kind !== 'direct') p.campaign = null;
  setFlag(next, 'politiker', false);
  p.fame = clamp(p.fame + 2, 0, 100);
  const text = tr`🚪 Du trittst aus dem ${party?.name ?? tr`Partei`} aus.${p.office ? tr` Dein Amt behältst du, ab jetzt parteilos.` : ''}`;
  plog(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Persönliche Stärke und Wahlchancen

function charisma(state: GameState): number {
  const s = state.character.stats;
  return ((s.looks + s.smarts) / 2 - 50) / 600;
}

function execBonus(state: GameState, def: OfficeDef): number {
  const p = politics(state);
  if (!p?.office || p.office.id !== def.id || !def.exec) return 0;
  const ind = p.indicators[p.office.placeKey];
  if (!ind) return 0;
  const avg = IND_KEYS.reduce((s, k) => s + (ind[k] ?? 50), 0) / IND_KEYS.length;
  return (avg - 50) / 400;
}

export function personalStrength(state: GameState, def: OfficeDef): number {
  const p = politics(state);
  if (!p) return 0;
  const incumbent = p.office?.id === def.id ? 0.03 : 0;
  return clamp((p.approval - 50) / 300 + (p.fame - 40) / 500 + charisma(state) + incumbent + execBonus(state, def) - p.scandalPenalty, -0.12, 0.08);
}

/** Listenplatz: Ab diesem Rückhalt bekommt man einen guten Platz (Rat, Landtag, Parlament). */
const LIST_OFFSET = [0, 20, 50, 78];

/** Unsicherheit bei Direktwahlen (Stimmenanteil). */
const ELECTION_SD = 0.07;

const LIST_DIRECT_WEIGHT: Record<OfficeLevel, number> = { kommunal: 0.5, land: 0.8, bund: 0.9, staat: 0.9 };

export interface ElectionOdds {
  /** Gewinnchance 0 bis 1. */
  chance: number;
  /** Erwarteter Stimmenanteil (Kandidat oder Partei). */
  share: number;
  /** Anteil der eigenen Partei am Ort. */
  partyShare: number;
  note: string;
}

/** Chance bei der Wahl, mit optionalem Zusatz (z. B. TV-Duell). */
export function electionOdds(state: GameState, content: LifeContent, def: OfficeDef, extra = 0): ElectionOdds {
  const p = politics(state);
  const cp = countryPolitics(state, content);
  if (!p || !cp) return { chance: 0, share: 0, partyShare: 0, note: '' };
  const camp = p.campaign?.officeId === def.id ? p.campaign.bonus + (p.campaign.debate ?? 0) : 0;
  // Die Konkurrenz macht auch Wahlkampf: zählt nur zur Hälfte, höchstens 6 Punkte.
  const c = clamp((camp + extra) * 0.5, -0.06, 0.06);
  const personal = personalStrength(state, def);
  const scope = def.scope;
  const polls = localPolls(state, content, scope);
  const mine = p.party ? polls[p.party] ?? 0 : 0;
  const others = Object.entries(polls).filter(([id]) => id !== p.party).map(([, v]) => v);
  const top = Math.max(0, ...others);
  const kind = def.kind;
  // Je höher das Amt, desto stärker die Konkurrenz.
  const competition = 0.02 * (def.rank - 1);

  if (kind === 'list') {
    if (!p.party) return { chance: 0, share: 0, partyShare: 0, note: tr`Nur über eine Partei.` };
    const below = cp.electoral === 'proportional' && mine < cp.threshold;
    const chance = below ? 0.02 : clamp(0.02 + mine * 1.2 + (p.partyRank - LIST_OFFSET[Math.min(3, def.rank)]) / 120 + (personal + c) * 1.5 - competition, 0.02, 0.95);
    return { chance, share: mine, partyShare: mine, note: below ? tr`Deine Partei liegt unter der Sperrklausel.` : tr`Listenplatz nach Rückhalt in der Partei` };
  }
  if (kind === 'direct') {
    const partyEdge = p.party ? (mine - top) * LIST_DIRECT_WEIGHT[def.level] : -0.12;
    const share = clamp(0.5 + partyEdge + personal + c - competition, 0.03, 0.9);
    return { chance: normCdf((share - 0.5) / ELECTION_SD), share, partyShare: mine, note: p.party ? tr`Direktwahl` : tr`Ohne Partei ist es schwer.` };
  }
  if (kind === 'parliament') {
    const boosted = mine + (personal + c) * 0.5;
    const largest = normCdf((boosted - top - competition / 2) / 0.04);
    const alone = boosted > 0.5;
    return { chance: alone ? largest : largest * 0.8, share: boosted, partyShare: mine, note: tr`Partei muss stärkste Kraft werden und eine Regierung bilden` };
  }
  if (kind === 'assembly') {
    const chance = clamp((inGovernment(state) ? 0.15 : 0.03) + (p.fame - 65) / 250 + (p.partyRank - 80) / 300 + c * 2, 0.02, 0.4);
    return { chance, share: chance, partyShare: mine, note: tr`Gewählt von den Abgeordneten` };
  }
  return { chance: 0, share: 0, partyShare: mine, note: tr`Wird ernannt` };
}

// ---------------------------------------------------------------------------
// Kandidatur

export interface OfficeOption {
  def: OfficeDef;
  title: string;
  /** held = hat das Amt, open = jetzt kandidieren, later = erst später, locked = Voraussetzungen fehlen, appointed = wird ernannt */
  status: 'held' | 'open' | 'later' | 'locked' | 'appointed' | 'campaign';
  reason?: string;
  inYears?: number;
  odds?: ElectionOdds;
  primary?: number;
}

function needReason(state: GameState, content: LifeContent, def: OfficeDef): string | null {
  const p = politics(state)!;
  const ch = state.character;
  if (ch.age < def.minAge) return tr`Ab ${def.minAge} Jahren.`;
  const partyless = !p.party;
  const directOk = def.kind === 'direct' && def.level === 'kommunal';
  if (partyless && !directOk) return tr`Nur mit Partei.`;
  if (hasVisibleRecord(state) && def.rank >= 2) return tr`Mit Vorstrafe stellt dich keine Partei auf.`;
  const n = def.need;
  if (!partyless && n.partyRank && p.partyRank < n.partyRank) return tr`Rückhalt in der Partei ${Math.round(p.partyRank)}/${n.partyRank}.`;
  const exp = experience(state, content);
  if (n.experience && exp < n.experience) return tr`Erfahrung ${Math.floor(exp)}/${n.experience} (Jahre im Amt).`;
  if (n.fame && p.fame < n.fame) return tr`Bekanntheit ${Math.round(p.fame)}/${n.fame}.`;
  if (n.leader && !p.leader) return tr`Nur als Parteivorsitz.`;
  if (n.prior && highestRank(state, content) < n.prior) return tr`Erst ein Amt ab Stufe ${n.prior} (z. B. ${PRIOR_EXAMPLE[n.prior] ?? tr`Parlament`}).`;
  if (def.scope !== 'country' && residenceYears(state) < 1) return tr`Erst ein Jahr am Ort wohnen.`;
  return null;
}

const PRIOR_EXAMPLE: Record<number, string> = { 2: tr`Bürgermeister oder Landtag`, 3: tr`Parlament`, 4: tr`Ministerpräsident, Senat oder Ministerium` };

/** Höchster Rang aller bisherigen und des aktuellen Amts. */
export function highestRank(state: GameState, content: LifeContent): number {
  const p = politics(state);
  if (!p) return 0;
  const ids = [...p.history.map((r) => r.id), ...(p.office ? [p.office.id] : [])];
  return Math.max(0, ...ids.map((id) => content.politics?.offices.find((o) => o.id === id)?.rank ?? 0));
}

function primaryChance(state: GameState, content: LifeContent, def: OfficeDef): number | undefined {
  const cp = countryPolitics(state, content);
  const p = politics(state);
  if (!cp?.primaries || !p?.party || def.kind !== 'direct') return undefined;
  if (p.office?.id === def.id) return 1;
  return clamp(0.3 + (p.partyRank - 50) / 60 + (p.fame - 30) / 150, 0.05, 0.95);
}

export function officeOptions(state: GameState, content: LifeContent): OfficeOption[] {
  const p = politics(state);
  if (!p) return [];
  const age = now(state);
  const curRank = p.office ? officeDef(state, content, p.office.id)?.rank ?? 0 : 0;
  return allOffices(state, content)
    .filter((d) => d.kind !== 'honor')
    .map((def): OfficeOption => {
      const title = officeTitle(state, def);
      if (p.office?.id === def.id) return { def, title, status: 'held' };
      if (p.campaign?.officeId === def.id) return { def, title, status: 'campaign', odds: electionOdds(state, content, def) };
      const reason = needReason(state, content, def);
      if (def.kind === 'appointed') return { def, title, status: 'appointed', reason: reason ?? (def.id === 'minister' || def.id === 'regierungschef' ? tr`Wird ernannt, wenn deine Partei regiert.` : tr`Wird ernannt.`) };
      if (reason) return { def, title, status: 'locked', reason };
      if (curRank > def.rank) return { def, title, status: 'locked', reason: tr`Du hast schon ein höheres Amt.` };
      if (def.kind === 'parliament' && p.office && p.office.id !== def.tiedTo && curRank > (officeDef(state, content, def.tiedTo ?? '')?.rank ?? 0) && !p.leader) return { def, title, status: 'locked', reason: tr`Erst Mandat oder Vorsitz.` };
      const when = nextElectionAge(state, content, def);
      const inYears = when - age;
      const odds = electionOdds(state, content, def);
      if (p.campaign) return { def, title, status: 'later', reason: tr`Du bist schon im Wahlkampf.`, inYears, odds };
      if (inYears > 1) return { def, title, status: 'later', inYears, odds, reason: tr`Nächste Wahl in ${inYears} Jahren.` };
      return { def, title, status: 'open', inYears, odds, primary: primaryChance(state, content, def) };
    });
}

export function declareCandidacy(state: GameState, content: LifeContent, officeId: string): PolResult {
  const block = canDoPolitics(state, content);
  if (block) return { state, success: false, text: block };
  const opt = officeOptions(state, content).find((o) => o.def.id === officeId);
  if (!opt) throw new Error(`Amt "${officeId}" gibt es hier nicht.`);
  if (opt.status !== 'open') return { state, success: false, text: opt.reason ?? tr`Gerade keine Kandidatur möglich.` };
  const next = clone(state);
  const p = politics(next)!;
  const def = opt.def;
  const party = partyDef(content, p.party);
  let text = '';
  const ok = withRng(next, (rng) => {
    if (opt.primary !== undefined && opt.primary < 1) {
      if (!rng.chance(opt.primary)) {
        p.partyRank = clamp(p.partyRank - 4, 0, 100);
        p.fame = clamp(p.fame + 2, 0, 100);
        text = tr`🗳️ Vorwahl verloren. Die Partei schickt jemand anderen ins Rennen um das Amt als ${opt.title}.`;
        return false;
      }
      text = tr`🗳️ Vorwahl gewonnen! `;
    }
    p.campaign = { officeId: def.id, electionAge: nextElectionAge(next, content, def), bonus: 0, spent: 0, done: [] };
    const where = placeOf(next, def.scope).name;
    text += def.kind === 'parliament'
      ? tr`📣 Du ziehst als Spitzenkandidat${femaleSuffix(next)} des ${party?.name ?? ''} in den Wahlkampf. Ziel: ${opt.title}.`
      : tr`📣 Du kandidierst als ${opt.title} (${where}). Die Wahl ist nächstes Jahr.`;
    p.fame = clamp(p.fame + 2, 0, 100);
    return true;
  });
  plog(next, text);
  return { state: next, success: ok, text };
}

function femaleSuffix(state: GameState): string {
  return formatLifeText(state, tr`{g:in|}`);
}

export function withdrawCandidacy(state: GameState): PolResult {
  const p0 = politics(state);
  if (!p0?.campaign) return { state, success: false, text: tr`Du bist in keinem Wahlkampf.` };
  const next = clone(state);
  const p = politics(next)!;
  const re = p.campaign!.reelection;
  p.campaign = null;
  p.partyRank = clamp(p.partyRank - 3, 0, 100);
  const text = re ? tr`🙅 Du trittst nicht erneut an. Deine Amtszeit endet mit der Wahl.` : tr`🙅 Du ziehst deine Kandidatur zurück.`;
  plog(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Wahlkampf

export interface CampaignAction {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  cost?: number;
  chance?: number;
  enabled: boolean;
  reason?: string;
  illegal?: boolean;
}

const BUDGET_BASE: Record<string, number> = {
  gemeinderat: 1500, buergermeister: 12000, landtag: 20000, landeschef: 150000, parlament: 40000, senat: 120000, regierungschef: 400000, praesident: 800000, minister: 0,
};
const BUDGET_STEPS = [
  { id: 'budget_s', label: tr`Kleines Budget`, mul: 0.5 },
  { id: 'budget_m', label: tr`Solides Budget`, mul: 1 },
  { id: 'budget_l', label: tr`Großes Budget`, mul: 2.5 },
];

function statChance(state: GameState, stat: StatKey, min: number): number {
  return clamp(0.5 + (state.character.stats[stat] - min) / 50, 0.08, 0.92);
}

function campaignBudgetBase(state: GameState, def: OfficeDef): number {
  let base = BUDGET_BASE[def.id] ?? 10000;
  if (def.id === 'buergermeister' || def.id === 'gemeinderat') base *= clamp(Math.sqrt(cityPop(state) / 100_000), 0.3, 4);
  return world.localPrice(state, base);
}

/** Wirkung eines Budgets: logarithmisch, höchstens 6 Punkte. */
function budgetEffect(spent: number, base: number): number {
  return Math.min(0.06, 0.025 * Math.log2(1 + spent / Math.max(1, base)));
}

export function campaignActions(state: GameState, content: LifeContent): CampaignAction[] {
  const p = politics(state);
  const camp = p?.campaign;
  if (!p || !camp) return [];
  const def = officeDef(state, content, camp.officeId);
  if (!def) return [];
  const base = campaignBudgetBase(state, def);
  const money = state.character.money + p.funds;
  const done = (id: string) => camp.done.includes(id);
  const out: CampaignAction[] = [];
  for (const b of BUDGET_STEPS) {
    const cost = Math.round(base * b.mul);
    const gain = budgetEffect(camp.spent + cost, base) - budgetEffect(camp.spent, base);
    out.push({ id: b.id, emoji: '💸', label: b.label, hint: tr`+${(gain * 100).toFixed(1).replace('.', decimalSep())} Punkte, zuerst aus der Wahlkampfkasse`, cost, enabled: !done('budget') && cost <= money, reason: done('budget') ? tr`Schon investiert.` : cost > money ? tr`Zu wenig Geld.` : undefined });
  }
  const tuer = statChance(state, 'fitness', 40);
  out.push({ id: 'tuer', emoji: '🚪', label: tr`Haustürwahlkampf`, hint: tr`Klingeln, reden, zuhören. Kostet Kraft.`, chance: tuer, enabled: !done('tuer') });
  out.push({ id: 'social', emoji: '📱', label: tr`Social-Media-Offensive`, hint: tr`Kann viral gehen, oder nach hinten los.`, chance: statChance(state, 'looks', 45), enabled: !done('social') });
  if (def.rank >= 2) out.push({ id: 'debatte', emoji: '📺', label: tr`TV-Duell`, hint: tr`Live gegen die Konkurrenz. Gute Antworten bewegen die Umfrage.`, enabled: !done('debatte') });
  out.push({ id: 'promi', emoji: '🌟', label: tr`Prominente Unterstützung`, hint: tr`Bekannte Gesichter werben für dich.`, chance: clamp(0.25 + p.fame / 150, 0.1, 0.85), enabled: !done('promi') });
  out.push({ id: 'schmutz', emoji: '🗞️', label: tr`Schmutzkampagne`, hint: tr`Altes über die Konkurrenz ausgraben. Fliegt sie auf, schadet es dir.`, chance: 0.6, enabled: !done('schmutz') });
  out.push({ id: 'stimmenkauf', emoji: '💰', label: tr`Stimmen kaufen`, hint: tr`Illegal. Wirkt, aber hinterlässt Spuren.`, cost: Math.round(base * 0.8), enabled: !done('stimmenkauf') && base * 0.8 <= money, illegal: true });
  return out;
}

function spend(state: GameState, amount: number) {
  const p = politics(state)!;
  const fromFunds = Math.min(p.funds, amount);
  p.funds -= fromFunds;
  state.character.money -= amount - fromFunds;
}

export function campaignAction(state: GameState, content: LifeContent, id: string): PolResult {
  const a = campaignActions(state, content).find((x) => x.id === id);
  if (!a) throw new Error(`Wahlkampfaktion "${id}" gibt es nicht.`);
  if (!a.enabled) return { state, success: false, text: a.reason ?? tr`Schon gemacht.` };
  const next = clone(state);
  const p = politics(next)!;
  const camp = p.campaign!;
  const def = officeDef(next, content, camp.officeId)!;
  const before = electionOdds(next, content, def).chance;
  let ok = true;
  const text = withRng(next, (rng) => {
    if (id.startsWith('budget')) {
      camp.done.push('budget');
      const base = campaignBudgetBase(next, def);
      spend(next, a.cost!);
      camp.bonus += budgetEffect(camp.spent + a.cost!, base) - budgetEffect(camp.spent, base);
      camp.spent += a.cost!;
      return tr`💸 Plakate, Anzeigen, Flyer: Du steckst ${formatMoney(a.cost!, next)} in den Wahlkampf.`;
    }
    camp.done.push(id);
    switch (id) {
      case 'tuer': {
        addStat(next, 'health', -1);
        addStat(next, 'fitness', 1);
        ok = rng.chance(a.chance!);
        camp.bonus += ok ? 0.015 : 0.005;
        p.approval = clamp(p.approval + (ok ? 2 : 0), 0, 100);
        return ok ? tr`🚪 Hunderte Türen, viele gute Gespräche. Die Leute erinnern sich an dich.` : tr`🚪 Viele Türen blieben zu. Ein Hund hat dich in die Wade gebissen.`;
      }
      case 'social': {
        ok = rng.chance(a.chance!);
        camp.bonus += ok ? 0.02 : -0.01;
        p.fame = clamp(p.fame + (ok ? 5 : 3), 0, 100);
        return ok ? tr`📱 Dein Video geht viral. Millionen Aufrufe!` : tr`📱 Ein unglücklicher Clip, viel Häme. Das war nichts.`;
      }
      case 'promi': {
        ok = rng.chance(a.chance!);
        camp.bonus += ok ? 0.02 : 0;
        return ok ? tr`🌟 Eine bekannte Schauspielerin tritt bei deiner Kundgebung auf. Die Halle ist voll.` : tr`🌟 Alle angefragten Promis haben abgesagt.`;
      }
      case 'schmutz': {
        ok = rng.chance(0.6);
        if (ok) {
          camp.bonus += 0.025;
          return tr`🗞️ Die Geschichte über die Konkurrenz schlägt ein. Ihre Umfragewerte sacken ab.`;
        }
        camp.bonus -= 0.03;
        p.approval = clamp(p.approval - 6, 0, 100);
        p.scandalPenalty = Math.min(0.08, p.scandalPenalty + 0.02);
        return tr`🗞️ Aufgeflogen! Alle wissen jetzt, dass die Schmutzkampagne von dir kam.`;
      }
      case 'stimmenkauf': {
        spend(next, a.cost!);
        camp.bonus += 0.03;
        p.heat = clamp(p.heat + 30, 0, 100);
        p.bribes += 1;
        return tr`💰 Über Mittelsleute fließen ${formatMoney(a.cost!, next)} an „Wahlhelfer“. Hoffentlich redet niemand.`;
      }
      case 'debatte': {
        openDebate(next, content, rng, def);
        return tr`📺 Das Studio ist hell, die Kameras laufen. Gleich geht es los.`;
      }
      default:
        throw new Error(`Unbekannte Aktion "${id}".`);
    }
  });
  const after = electionOdds(next, content, def).chance;
  const diff = Math.round((after - before) * 100);
  const full = id === 'debatte' ? text : tr`${text} Chance jetzt ${percent(after)} %${diff ? ` (${diff > 0 ? '+' : ''}${diff})` : ''}.`;
  plog(next, text);
  return { state: next, success: ok, text: full };
}

function opponentName(state: GameState, content: LifeContent, rng: Rng): string {
  const names = content.names;
  const g = rng.chance(0.5);
  const first = rng.pick(g ? names.firstNames.female : names.firstNames.male);
  const last = rng.pick(names.lastNames);
  void state;
  return `${first} ${last}`;
}

function openDebate(state: GameState, content: LifeContent, rng: Rng, def: OfficeDef) {
  const p0 = electionOdds(state, content, def).chance;
  const up = electionOdds(state, content, def, 0.04).chance;
  const down = electionOdds(state, content, def, -0.04).chance;
  // Linearisierung: Leistung 0 bis 1 verschiebt die Umfrage um −4 bis +4 Punkte.
  openScene(state, content, rng, 'debate' as never, { speaker: opponentName(state, content, rng), p0, up, down, officeId: def.id });
}

registerSceneKind('debate', {
  label: tr`Wahlchance`,
  chance: (_s, sc, perf) => {
    const n = (k: string) => Number(sc.ctx[k]) || 0;
    const t = (perf - 0.5) * 2;
    return clamp(t >= 0 ? n('p0') + (n('up') - n('p0')) * t : n('p0') + (n('p0') - n('down')) * t, 0.01, 0.99);
  },
  finish: (state, _content, sc, perf) => {
    const p = politics(state);
    const effect = Math.round((perf - 0.5) * 8 * 10) / 10;
    if (p?.campaign) p.campaign.debate = (perf - 0.5) * 0.08;
    if (p) p.fame = clamp(p.fame + 3, 0, 100);
    const who = String(sc.ctx.speaker ?? tr`die Konkurrenz`);
    const text = perf >= 0.65
      ? tr`📺 Klarer Sieg im TV-Duell gegen ${who}! Die Umfragen springen um ${effect.toFixed(1).replace('.', decimalSep())} Punkte.`
      : perf >= 0.4
        ? tr`📺 Ein Unentschieden gegen ${who}. Beide Lager sind zufrieden.`
        : tr`📺 Das Duell gegen ${who} ging daneben. Die Umfragen sacken um ${Math.abs(effect).toFixed(1).replace('.', decimalSep())} Punkte ab.`;
    plog(state, text);
    return { text, emoji: perf >= 0.65 ? '🏆' : perf >= 0.4 ? '🤝' : '😓', good: perf >= 0.4 };
  },
});

registerSceneKind('presse', {
  label: tr`Wirkung auf deine Beliebtheit`,
  chance: (_s, sc, perf) => clamp(0.5 + (perf - 0.5) * 1.2 + (Number(sc.ctx.bonus) || 0), 0.02, 0.98),
  finish: (state, _content, sc, perf) => {
    const p = politics(state);
    const delta = Math.round((perf - 0.5) * 20);
    if (p) {
      p.approval = clamp(p.approval + delta, 0, 100);
      p.fame = clamp(p.fame + 2, 0, 100);
      if (sc.ctx.purpose === 'scandal' && perf >= 0.6) p.scandalPenalty = Math.max(0, p.scandalPenalty - 0.02);
      if (sc.ctx.purpose === 'scandal' && perf < 0.35) p.scandalPenalty = Math.min(0.1, p.scandalPenalty + 0.02);
    }
    const text = perf >= 0.65 ? tr`🎙️ Starker Auftritt! Deine Beliebtheit steigt um ${delta} Punkte.` : perf >= 0.4 ? tr`🎙️ Ein ordentlicher Auftritt. Nichts gewonnen, nichts verloren.` : tr`🎙️ Ein Debakel vor laufenden Kameras. Beliebtheit ${delta} Punkte.`;
    plog(state, text);
    return { text, emoji: perf >= 0.65 ? '👏' : perf >= 0.4 ? '🙂' : '😬', good: perf >= 0.4 };
  },
});

export function openPress(state: GameState, content: LifeContent, rng: Rng, purpose: 'scandal' | 'interview') {
  const names = content.names;
  openScene(state, content, rng, 'presse' as never, { purpose, speaker: `${rng.chance(0.5) ? tr`Frau` : tr`Herr`} ${rng.pick(names.lastNames)}` });
}

// ---------------------------------------------------------------------------
// Aktionen außerhalb des Wahlkampfs (je einmal pro Jahr)

export interface PolAction {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  chance?: number;
  cost?: number;
  enabled: boolean;
  reason?: string;
  danger?: boolean;
}

function used(state: GameState, id: string): boolean {
  return life(state).actionsThisYear.includes(`pol:${id}`);
}

export function politicsActions(state: GameState, content: LifeContent): PolAction[] {
  const p = politics(state);
  if (!p) return [];
  const out: PolAction[] = [];
  const u = (id: string) => (used(state, id) ? tr`Dieses Jahr schon.` : undefined);
  if (p.party) {
    out.push({ id: 'basis', emoji: '🗳️', label: tr`Parteiarbeit`, hint: tr`Sitzungen, Infostände, Kuchen backen. Mehr Rückhalt in der Partei.`, enabled: !used(state, 'basis'), reason: u('basis') });
    out.push({ id: 'spenden', emoji: '🍽️', label: tr`Spendendinner`, hint: tr`Geld für die Wahlkampfkasse sammeln.`, enabled: !used(state, 'spenden'), reason: u('spenden') });
    if (!p.leader) {
      const cooldown = state.character.age - (p.promptAges.vorsitz ?? -99) < 4;
      const ready = p.partyRank >= 80 && p.fame >= 50 && experience(state, content) >= 12 && !cooldown;
      out.push({ id: 'vorsitz', emoji: '👑', label: tr`Für den Parteivorsitz kandidieren`, hint: ready ? tr`Wer die Partei führt, kann Regierungschef werden.` : cooldown ? tr`Der nächste Parteitag kommt erst noch.` : tr`Ab Rückhalt 80, Bekanntheit 50 und 12 Jahren Erfahrung.`, chance: ready ? leaderChance(p) : undefined, enabled: ready && !used(state, 'vorsitz'), reason: ready ? u('vorsitz') : tr`Noch nicht so weit.` });
    }
  }
  out.push({ id: 'interview', emoji: '🎙️', label: tr`Interview geben`, hint: tr`Pressekonferenz mit Fragen. Gute Antworten machen dich beliebter.`, enabled: (p.fame >= 10 || !!p.office) && !used(state, 'interview'), reason: p.fame < 10 && !p.office ? tr`Dich kennt noch niemand.` : u('interview') });
  if (p.office) out.push({ id: 'sprechstunde', emoji: '☕', label: tr`Bürgersprechstunde`, hint: tr`Zuhören, Sorgen aufnehmen. Etwas beliebter.`, enabled: !used(state, 'sprechstunde'), reason: u('sprechstunde') });
  if (!p.office && p.history.some((r) => (officeRank(content, r.id) ?? 0) >= 4)) out.push({ id: 'vortrag', emoji: '🎤', label: tr`Bezahlte Vorträge`, hint: tr`Ehemalige Amtsträger sind gefragt.`, enabled: !used(state, 'vortrag'), reason: u('vortrag') });
  return out;
}

function officeRank(content: LifeContent, id: string): number | undefined {
  return content.politics?.offices.find((o) => o.id === id)?.rank;
}

function leaderChance(p: PoliticsData): number {
  return clamp(0.04 + (p.partyRank - 80) / 200 + (p.fame - 50) / 300, 0.02, 0.15);
}

export function politicsAction(state: GameState, content: LifeContent, id: string): PolResult {
  const a = politicsActions(state, content).find((x) => x.id === id);
  if (!a) throw new Error(`Aktion "${id}" gibt es gerade nicht.`);
  if (!a.enabled) return { state, success: false, text: a.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push(`pol:${id}`);
  const p = politics(next)!;
  let ok = true;
  const text = withRng(next, (rng) => {
    switch (id) {
      case 'basis': {
        const gain = Math.max(1, Math.round(rng.int(4, 8) * (1 - p.partyRank / 120)));
        p.partyRank = clamp(p.partyRank + gain, 0, 100);
        addStat(next, 'happiness', -1);
        return tr`🗳️ Du hast Plakate geklebt und bis spät in Sitzungen gesessen. Rückhalt +${gain}.`;
      }
      case 'spenden': {
        const s = next.character.stats;
        const eur = Math.round(rng.int(400, 1500) * (1 + p.fame / 20) * (0.7 + (s.looks + s.smarts) / 300));
        const amount = world.localPrice(next, eur);
        p.funds += amount;
        p.partyRank = clamp(p.partyRank + 1, 0, 100);
        return tr`🍽️ Beim Spendendinner kommen ${formatMoney(amount, next)} für die Wahlkampfkasse zusammen.`;
      }
      case 'vorsitz': {
        p.promptAges.vorsitz = next.character.age;
        ok = rng.chance(leaderChance(p));
        if (ok) {
          p.leader = true;
          p.fame = clamp(p.fame + 8, 0, 100);
          p.partyRank = clamp(p.partyRank + 5, 0, 100);
          setFlag(next, 'parteichef', true);
          return formatLifeText(next, tr`👑 Der Parteitag wählt dich {g:zur Vorsitzenden|zum Vorsitzenden}! Du führst jetzt die Partei.`);
        }
        p.partyRank = clamp(p.partyRank - 5, 0, 100);
        return tr`👑 Knapp verloren. Der Parteitag hat sich für jemand anderen entschieden.`;
      }
      case 'interview': {
        openPress(next, content, rng, 'interview');
        return tr`🎙️ Mikrofone, Kameras, Blitzlichter.`;
      }
      case 'sprechstunde': {
        const gain = rng.int(1, 3);
        p.approval = clamp(p.approval + gain, 0, 100);
        return tr`☕ Bürgersprechstunde: viel Kaffee, viele Sorgen. Beliebtheit +${gain}.`;
      }
      case 'vortrag': {
        const amount = world.localPrice(next, Math.round(p.fame * rng.int(100, 300)));
        next.character.money += amount;
        return tr`🎤 Ein paar Reden vor Verbänden und Banken bringen ${formatMoney(amount, next)}.`;
      }
      default:
        throw new Error(`Unbekannte Aktion "${id}".`);
    }
  });
  plog(next, text);
  return { state: next, success: ok, text };
}

export function resignOffice(state: GameState, content: LifeContent): PolResult {
  const p0 = politics(state);
  if (!p0?.office) return { state, success: false, text: tr`Du hast kein Amt.` };
  const next = clone(state);
  const p = politics(next)!;
  const title = p.office!.title;
  endOffice(next, content, tr`Rücktritt`);
  p.partyRank = clamp(p.partyRank - 5, 0, 100);
  if (p.campaign?.reelection) p.campaign = null;
  const text = tr`🚪 Du trittst als ${title} zurück.`;
  plog(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Amt antreten und beenden

export function takeOffice(state: GameState, content: LifeContent, def: OfficeDef, opts: { ministry?: string; minority?: boolean; reelected?: boolean } = {}) {
  const p = politics(state)!;
  const age = now(state);
  if (opts.reelected && p.office?.id === def.id) {
    p.office.terms += 1;
    p.office.termEndAge = def.kind === 'appointed' ? undefined : nextElectionAge(state, content, def);
    return;
  }
  if (p.office) endOffice(state, content, tr`Wechsel ins neue Amt`, true);
  const place = placeOf(state, def.scope);
  const title = officeTitle(state, def);
  p.office = {
    id: def.id,
    title,
    sinceAge: age,
    termEndAge: def.kind === 'appointed' ? undefined : nextElectionAge(state, content, def),
    terms: 1,
    placeKey: place.key,
    placeName: place.name,
    ...(opts.ministry ? { ministry: opts.ministry } : {}),
    ...(opts.minority ? { minority: true } : {}),
  };
  setFlag(state, 'imAmt', true);
  setFlag(state, `amt:${def.id}`, true);
  setFlag(state, 'warImAmt', true);
  p.fame = Math.max(p.fame, def.rank * 9);
  const l = life(state);
  if (isFullTime(state, def) && l.job) {
    const job = l.job.title;
    endJob(state, 'gekündigt');
    plog(state, tr`Für das Amt gibst du deinen Job als ${job} auf.`);
  }
  recomputePolicy(state);
}

export function endOffice(state: GameState, content: LifeContent, reason: string, quiet = false) {
  const p = politics(state);
  if (!p?.office) return;
  const o = p.office;
  p.history.push({ id: o.id, title: o.title + (o.ministry ? ` (${ministryName(content, o.ministry)})` : ''), placeName: o.placeName, fromAge: o.sinceAge, toAge: now(state), reason });
  setFlag(state, `amt:${o.id}`, false);
  setFlag(state, 'imAmt', false);
  p.office = null;
  // Die Regierung bleibt bei der Partei, bis neu gewählt wird.
  if (p.gov?.head === 'player') p.gov = { ...p.gov, head: p.party ?? p.gov.parties[0] ?? 'keine' };
  if (!quiet && reason !== 'Rücktritt') plog(state, tr`Deine Zeit als ${o.title} endet (${reason}).`);
}

export function ministryName(content: LifeContent, id: string): string {
  return polContent(content).ministries.find((m) => m.id === id)?.name ?? id;
}

// ---------------------------------------------------------------------------
// Regierungen

/** Regierung aus Umfragen: stärkste Partei plus passende Partner bis zur Mehrheit. */
export function formGovernment(state: GameState, content: LifeContent, polls: Record<string, number>, rng: Rng, age: number): Government | null {
  const cp = countryPolitics(state, content);
  if (!cp) return null;
  const inParl = Object.entries(polls).filter(([, v]) => v >= cp.threshold);
  const total = inParl.reduce((s, [, v]) => s + v, 0) || 1;
  const seats = inParl.map(([id, v]) => [id, v / total] as [string, number]).sort((a, b) => b[1] - a[1]);
  if (!seats.length) return null;
  if (cp.executive === 'president') {
    // Präsidialsystem: Die Partei des Präsidenten regiert, meist eine der beiden stärksten.
    const top2 = seats.slice(0, 2);
    const pick = rng.chance(top2[0][1] / (top2[0][1] + (top2[1]?.[1] ?? 0))) ? top2[0][0] : (top2[1]?.[0] ?? top2[0][0]);
    return { parties: [pick], head: pick, sinceAge: age };
  }
  const [lead, leadShare] = seats[0];
  if (leadShare > 0.5) return { parties: [lead], head: lead, sinceAge: age };
  const leadLean = partyDef(content, lead)?.lean ?? [0, 0];
  const dist = (id: string) => {
    const l = partyDef(content, id)?.lean ?? [0, 0];
    return Math.hypot(l[0] - leadLean[0], l[1] - leadLean[1]) + rng.next() * 0.3;
  };
  const partners = seats.slice(1).sort((a, b) => dist(a[0]) - dist(b[0]));
  const gov = [lead];
  let sum = leadShare;
  for (const [id, s] of partners) {
    if (sum > 0.5) break;
    gov.push(id);
    sum += s;
  }
  return { parties: gov, head: lead, sinceAge: age, ...(sum <= 0.5 ? { minority: true } : {}) };
}

// ---------------------------------------------------------------------------
// Politische Faktoren am Wohnort

/** Faktoren der Gesetze, die am aktuellen Wohnort gelten. */
export function recomputePolicy(state: GameState) {
  const p = politics(state);
  if (!p || !hasWorld(state)) return;
  const w = worldState(state);
  const here = new Set([`city:${w.cityId}`, `region:${w.regionId}`, `country:${w.countryId}`]);
  const policy: Record<string, number> = {};
  for (const law of p.laws) {
    if (!law.policy || !here.has(law.placeKey)) continue;
    for (const [k, v] of Object.entries(law.policy)) policy[k] = Math.round((policy[k] ?? 1) * v * 1000) / 1000;
  }
  p.policy = policy;
}

/** Faktor einer Politik am Wohnort (1 = keine Änderung). */
export function policyFactor(state: GameState, key: string): number {
  return politics(state)?.policy?.[key] ?? 1;
}

export function indicators(state: GameState, key: string): Record<string, number> {
  const p = politics(state);
  return p?.indicators[key] ?? Object.fromEntries(IND_KEYS.map((k) => [k, 50]));
}

function ensureIndicators(p: PoliticsData, key: string, rng: Rng): Record<string, number> {
  if (!p.indicators[key]) p.indicators[key] = Object.fromEntries(IND_KEYS.map((k) => [k, rng.int(38, 62)]));
  return p.indicators[key];
}

export { ensureIndicators };

// ---------------------------------------------------------------------------
// Wahlen auflösen

function resolveElection(state: GameState, content: LifeContent, rng: Rng, age: number): string | null {
  const p = politics(state)!;
  const camp = p.campaign!;
  const def = officeDef(state, content, camp.officeId);
  const odds = def ? electionOdds(state, content, def) : null;
  p.campaign = null;
  if (!def || !odds) return null;
  const won = rng.chance(odds.chance);
  p.elections += 1;
  const title = officeTitle(state, def);
  const where = placeOf(state, def.scope).name;
  const pct = (v: number) => `${Math.round(v * 100)} %`;

  if (def.kind === 'parliament') {
    const tied = def.tiedTo ? officeDef(state, content, def.tiedTo) : null;
    const share = clamp(odds.share + gauss(rng) * 0.02, 0.01, 0.7);
    if (won) {
      p.wins += 1;
      if (share > 0.5) {
        takeOffice(state, content, def, { reelected: camp.reelection });
        if (def.scope === 'country') p.gov = { parties: [p.party!], head: 'player', sinceAge: age };
        return tr`🎉 Wahlabend: ${pct(share)} für deine Partei, die absolute Mehrheit! Du bist ${title}.`;
      }
      if (tied && p.office?.id !== def.id) takeOffice(state, content, tied);
      p.prompt = coalitionPrompt(state, content, def, share, camp.reelection);
      return null;
    }
    if (camp.reelection) endOffice(state, content, tr`Wahl verloren`);
    if (tied && p.party) takeOffice(state, content, tied);
    if (def.scope === 'country') p.gov = formGovernment(state, content, p.polls, rng, age);
    p.partyRank = clamp(p.partyRank - 8, 0, 100);
    if (p.leader && rng.chance(0.5)) {
      p.leader = false;
      setFlag(state, 'parteichef', false);
      return tr`📉 Wahlabend: Nur ${pct(share)} für deine Partei, nicht die stärkste Kraft. Du trittst als Parteichef${femaleSuffix(state)} zurück und gehst in die Opposition.`;
    }
    return tr`📉 Wahlabend: ${pct(share)} für deine Partei, es reicht nicht für die Regierung. Du führst die Opposition an.`;
  }

  if (def.kind === 'list') {
    if (won) {
      p.wins += 1;
      takeOffice(state, content, def, { reelected: camp.reelection });
      return tr`🎉 Wahlabend: Deine Partei holt ${pct(odds.partyShare)}, und dein Listenplatz reicht! Du bist ${title} (${where}).`;
    }
    if (camp.reelection) endOffice(state, content, tr`Mandat verloren`);
    p.fame = clamp(p.fame + 1, 0, 100);
    return tr`😞 Wahlabend: Deine Partei holt ${pct(odds.partyShare)}. Dein Listenplatz war zu weit hinten.`;
  }

  // Direkt- und Versammlungswahl
  const share = def.kind === 'assembly' ? (won ? rng.int(51, 70) / 100 : rng.int(25, 49) / 100) : clamp(odds.share + gauss(rng) * ELECTION_SD * 0.5, 0.05, 0.85);
  const shown = won ? Math.max(share, 0.502) : Math.min(share, 0.498);
  if (won) {
    p.wins += 1;
    takeOffice(state, content, def, { reelected: camp.reelection });
    if (def.id === 'praesident' && countryPolitics(state, content)?.executive === 'president' && p.party) p.gov = { parties: [p.party], head: 'player', sinceAge: age };
    p.approval = clamp(p.approval + 5, 0, 100);
    return tr`🎉 Wahlabend: ${pct(shown)} der Stimmen! ${camp.reelection ? tr`Wiedergewählt als` : tr`Du bist`} ${title}${def.scope === 'country' ? '' : ` von ${where}`}.`;
  }
  if (camp.reelection) endOffice(state, content, 'abgewählt');
  p.fame = clamp(p.fame + 3, 0, 100);
  p.partyRank = clamp(p.partyRank - 3, 0, 100);
  return tr`😞 Wahlabend: ${pct(shown)} der Stimmen. Es hat nicht gereicht.`;
}

// Koalition

function coalitionPrompt(state: GameState, content: LifeContent, def: OfficeDef, share: number, reelection?: boolean): MarketPrompt {
  const p = politics(state)!;
  const cp = countryPolitics(state, content)!;
  const polls = localPolls(state, content, def.scope);
  const mine = p.party!;
  const myLean = partyDef(content, mine)?.lean ?? [0, 0];
  const total = Object.values(polls).filter((v) => v >= cp.threshold).reduce((s, v) => s + v, 0) || 1;
  const seat = (id: string) => (id === mine ? share : (polls[id] ?? 0) * (1 - share) / Math.max(0.01, total - (polls[mine] ?? 0)));
  const myLeanDist = (id: string) => {
    const l = partyDef(content, id)?.lean ?? [0, 0];
    return Math.hypot(l[0] - myLean[0], l[1] - myLean[1]) / 2;
  };
  const others = Object.keys(polls).filter((id) => id !== mine && polls[id] >= cp.threshold).sort((a, b) => myLeanDist(a) - myLeanDist(b));
  const combos: string[][] = [];
  for (const a of others) if (seat(mine) + seat(a) > 0.5) combos.push([a]);
  if (combos.length < 2) {
    for (let i = 0; i < others.length; i++)
      for (let j = i + 1; j < others.length; j++)
        if (seat(mine) + seat(others[i]) + seat(others[j]) > 0.5 && !combos.some((c) => c.length === 1 && (c[0] === others[i] || c[0] === others[j]))) combos.push([others[i], others[j]]);
  }
  const picks = combos.slice(0, 2);
  const data: Record<string, number | string> = { officeId: def.id, share, reelection: reelection ? 1 : 0 };
  const options: PromptOption[] = picks.map((c, i) => {
    const dist = c.reduce((s, id) => s + myLeanDist(id), 0) / c.length + (c.length - 1) * 0.1;
    const chance = clamp(0.92 - dist * 0.6 + (p.partyRank - 60) / 300, 0.2, 0.95);
    data[`c${i}`] = c.join(',');
    data[`p${i}`] = chance;
    data[`d${i}`] = dist;
    const names = c.map((id) => `${partyDef(content, id)?.emoji ?? ''} ${partyDef(content, id)?.name ?? id}`).join(' und ');
    return { label: tr`Koalition mit ${names}`, hint: dist > 0.45 ? tr`Schwierige Partner, viele Zugeständnisse` : tr`Passt inhaltlich gut`, chance: percent(chance) };
  });
  options.push({ label: tr`Minderheitsregierung wagen`, hint: tr`Sofort im Amt, aber jedes Jahr kann sie stürzen` });
  options.push({ label: tr`In die Opposition gehen`, hint: formatLifeText(state, tr`Du bleibst {g:Abgeordnete|Abgeordneter} und sammelst Kräfte`) });
  const title = officeTitle(state, def);
  return {
    kind: 'koalition',
    emoji: '🤝',
    title: tr`Koalitionsverhandlungen`,
    text: tr`Wahlabend: Deine Partei ist mit ${Math.round(share * 100)} % stärkste Kraft, aber ohne eigene Mehrheit. Mit wem willst du regieren? Am Ende könntest du ${title} sein.`,
    options,
    defaultIndex: 0,
    data,
  };
}

export function resolveCoalition(state: GameState, content: LifeContent, rng: Rng, prompt: MarketPrompt, index: number): string {
  const p = politics(state)!;
  const def = officeDef(state, content, String(prompt.data.officeId));
  if (!def) return '';
  const title = officeTitle(state, def);
  const combos = prompt.options.length - 2;
  const age = now(state);
  if (index < combos) {
    const partners = String(prompt.data[`c${index}`]).split(',');
    const chance = Number(prompt.data[`p${index}`]);
    const dist = Number(prompt.data[`d${index}`]);
    const names = partners.map((id) => partyDef(content, id)?.name ?? id).join(' und ');
    if (rng.chance(chance)) {
      takeOffice(state, content, def, { reelected: prompt.data.reelection === 1 });
      p.partyRank = clamp(p.partyRank - Math.round(dist * 8), 0, 100);
      if (def.scope === 'country') p.gov = { parties: [p.party!, ...partners], head: 'player', sinceAge: age };
      return tr`🤝 Der Koalitionsvertrag mit ${names} steht. Du bist ${title}!`;
    }
    loseChefSeat(state, content, def);
    if (def.scope === 'country') p.gov = formGovernment(state, content, nationalPolls(state, content), rng, age);
    return tr`💔 Die Verhandlungen mit ${names} scheitern. Die anderen Parteien bilden eine Regierung ohne euch. Du gehst in die Opposition.`;
  }
  if (index === combos) {
    takeOffice(state, content, def, { minority: true, reelected: prompt.data.reelection === 1 });
    if (def.scope === 'country') p.gov = { parties: [p.party!], head: 'player', sinceAge: age, minority: true };
    return tr`⚖️ Du wagst eine Minderheitsregierung und bist ${title}. Jede Abstimmung wird ein Krimi.`;
  }
  loseChefSeat(state, content, def);
  if (def.scope === 'country') p.gov = formGovernment(state, content, nationalPolls(state, content), rng, age);
  p.fame = clamp(p.fame + 2, 0, 100);
  return tr`🪑 Du gehst in die Opposition. Die nächste Wahl kommt bestimmt.`;
}

/** Bisherige Regierungsspitze ohne Mehrheit: zurück auf den Abgeordnetensitz. */
function loseChefSeat(state: GameState, content: LifeContent, def: OfficeDef) {
  const p = politics(state)!;
  if (p.office?.id !== def.id) return;
  endOffice(state, content, tr`Koalition gescheitert`);
  const tied = def.tiedTo ? officeDef(state, content, def.tiedTo) : null;
  if (tied) takeOffice(state, content, tied);
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Für den Jahreslauf: Bezüge (brutto) des Amts, sonst 0. Verändert state direkt. */
export function yearPolitics(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  clock = age;
  try {
    return yearPoliticsInner(state, content, rng, age);
  } finally {
    clock = null;
  }
}

function yearPoliticsInner(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  const p = politics(state);
  if (!p || !content.politics || !hasWorld(state)) return 0;
  ensurePolls(state, content, rng);
  const cp = countryPolitics(state, content);
  if (!cp) return 0;

  // Offene Entscheidung vom Vorjahr mit Standard auflösen.
  if (p.prompt) {
    const text = politicsEvents.resolve(state, content, rng, p.prompt.defaultIndex);
    if (text) log(state, text, age);
  }

  driftPolls(state, content, rng);

  // In Haft: Amt weg, Partei wendet sich ab.
  if (hasFlag(state, 'inHaft')) {
    if (p.office) endOffice(state, content, tr`Haft`);
    p.campaign = null;
    if (p.party && p.partyRank > 0) {
      log(state, tr`Deine Partei schließt dich aus.`, age);
      p.party = null;
      p.leader = false;
      setFlag(state, 'politiker', false);
    }
    p.partyRank = 0;
    p.approval = clamp(p.approval - 10, 0, 100);
    return 0;
  }

  let result: string | null = null;
  // Wahl
  if (p.campaign && p.campaign.electionAge <= age) result = resolveElection(state, content, rng, age);
  // Amtszeit vorbei, ohne erneut anzutreten
  if (p.office?.termEndAge !== undefined && p.office.termEndAge <= age) {
    const def = officeDef(state, content, p.office.id);
    endOffice(state, content, def?.limit && p.office.terms >= def.limit ? tr`Amtszeitbegrenzung` : tr`Amtszeit vorbei`);
  }
  // Landesweite Wahl ohne Spielerbeteiligung: neue Regierung.
  nationalElection(state, content, rng, age);
  // Erneut antreten
  autoReelection(state, content, age);

  // Bezüge und Rentenpunkte
  let gross = 0;
  if (p.office) {
    const def = officeDef(state, content, p.office.id);
    if (def) {
      gross = officeSalary(state, def);
      const l = life(state);
      l.pensionPoints = (l.pensionPoints ?? 0) + Math.min(2, gross / world.localWage(state, 45_000));
      addStat(state, 'happiness', def.rank >= 5 ? -2 : -1);
      if (def.rank >= 5 && rng.chance(0.3)) addStat(state, 'health', -1);
    }
  }

  // Werte treiben langsam
  // Beliebtheit fällt zur Mitte zurück, im Amt nutzt sie sich ab.
  const fatigue = p.office ? (officeDef(state, content, p.office.id)?.exec ? 3 : 1) : 0;
  p.approval = clamp(p.approval + (50 - p.approval) * 0.25 - fatigue + gauss(rng) * 3, 0, 100);
  // Bekanntheit sinkt zum Sockel des Amts zurück (ohne Amt Richtung 0).
  const fameFloor = p.office ? (officeDef(state, content, p.office.id)?.rank ?? 1) * 9 : 0;
  p.fame = clamp(p.fame + (fameFloor - p.fame) * 0.15, 0, 100);
  if (p.party) p.partyRank = clamp(p.partyRank - 2, 0, 100);
  p.heat = Math.max(0, p.heat * 0.85 - 1);
  p.scandalPenalty = Math.max(0, p.scandalPenalty * 0.6 - 0.002);
  if (p.party) p.funds += world.localPrice(state, Math.round(p.partyRank * 8));

  // Folgen des Amts für Stadt, Land, Staat
  if (p.office) {
    const ind = ensureIndicators(p, p.office.placeKey, rng);
    for (const k of IND_KEYS) ind[k] = clamp(Math.round(ind[k] + (50 - ind[k]) * 0.08 + gauss(rng) * 2), 0, 100);
    const def = officeDef(state, content, p.office.id);
    if (def?.exec) {
      const avg = IND_KEYS.reduce((s, k) => s + ind[k], 0) / IND_KEYS.length;
      p.approval = clamp(p.approval + (avg - 50) / 8, 0, 100);
    }
  }

  inOfficeTurns(state, content, rng, age);

  if (result) {
    // Das Wahlergebnis hat Vorrang vor allen anderen Entscheidungen.
    if (!p.prompt || p.prompt.kind !== 'koalition') p.prompt = { kind: 'wahl', emoji: result.startsWith('🎉') ? '🎉' : '🗳️', title: tr`Wahlabend`, text: result.replace(/^\S+\s/, ''), options: [{ label: tr`Weiter` }], defaultIndex: 0, data: {} };
    log(state, result, age);
  } else if (!p.prompt) {
    politicsEvents.roll(state, content, rng, age);
  }
  return gross;
}

function driftPolls(state: GameState, content: LifeContent, rng: Rng) {
  const p = politics(state)!;
  const cp = countryPolitics(state, content)!;
  const polls: Record<string, number> = {};
  for (const [id, base] of Object.entries(cp.parties)) {
    const cur = p.polls[id] ?? base;
    let v = cur + (base - cur) * 0.15 + gauss(rng) * 0.012;
    // Wer die eigene Partei führt oder regiert, färbt auf sie ab.
    if (id === p.party && (p.leader || (p.office && (officeDef(state, content, p.office.id)?.rank ?? 0) >= 5))) v += (p.approval - 50) / 1500;
    polls[id] = Math.max(0.005, v);
  }
  p.polls = normalize(polls);
}

function nationalElection(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const p = politics(state)!;
  const cp = countryPolitics(state, content)!;
  const key = cp.executive === 'president' ? 'praesident' : 'parlament';
  const def = officeDef(state, content, key);
  if (!def) return;
  const c = cycleDef(state, content, def);
  const off = p.offsets[c.id] ?? 0;
  if (((age - off) % c.term + c.term) % c.term !== 0) return;
  if (p.gov && p.gov.sinceAge === age) return;
  if (p.gov?.head === 'player') return;
  const before = p.gov?.parties.includes(p.party ?? '') ?? false;
  p.gov = formGovernment(state, content, p.polls, rng, age);
  const after = p.gov?.parties.includes(p.party ?? '') ?? false;
  if (p.office?.id === 'minister' && !after) endOffice(state, content, tr`Regierungswechsel`);
  if (p.office?.id === 'regierungschef' && !after) endOffice(state, content, tr`Regierungswechsel`);
  if (p.party && before !== after) log(state, after ? tr`🏛️ Deine Partei ist jetzt an der Regierung beteiligt.` : tr`🏛️ Deine Partei muss in die Opposition.`, age);
}

function autoReelection(state: GameState, content: LifeContent, age: number) {
  const p = politics(state)!;
  const o = p.office;
  if (!o || p.campaign || o.termEndAge === undefined || o.termEndAge !== age + 1) return;
  const def = officeDef(state, content, o.id);
  if (!def) return;
  if (def.limit && o.terms >= def.limit) {
    log(state, tr`Deine letzte Amtszeit als ${o.title} läuft ab. Erneut antreten darfst du nicht.`, age);
    return;
  }
  if (!p.party && def.kind !== 'direct') return;
  p.campaign = { officeId: o.id, electionAge: o.termEndAge, reelection: true, bonus: 0, spent: 0, done: [] };
  log(state, tr`🗳️ Nächstes Jahr wird gewählt. Du trittst als ${o.title} wieder an.`, age);
}

function inOfficeTurns(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const p = politics(state)!;
  const o = p.office;
  if (!o) return;
  const def = officeDef(state, content, o.id);
  if (!def) return;
  // Minderheitsregierung kann stürzen.
  if (o.minority && rng.chance(0.18)) {
    endOffice(state, content, tr`Misstrauensvotum`);
    if (def.scope === 'country') p.gov = formGovernment(state, content, p.polls, rng, age);
    log(state, tr`⚖️ Die Opposition stürzt deine Minderheitsregierung per Misstrauensvotum.`, age);
    return;
  }
  // Abwahl bei miserablen Werten
  if (def.exec && p.approval < 12 && rng.chance(0.25)) {
    const what = def.kind === 'parliament' || def.kind === 'appointed' ? tr`Deine eigene Partei lässt dich fallen.` : def.id === 'praesident' ? tr`Das Parlament leitet ein Amtsenthebungsverfahren ein und setzt dich ab.` : tr`Ein Abwahlverfahren hat Erfolg.`;
    endOffice(state, content, 'abgesetzt');
    p.partyRank = clamp(p.partyRank - 15, 0, 100);
    log(state, tr`📉 ${what} Dein Amt ist weg.`, age);
    return;
  }
  // Umbildung
  if (o.id === 'minister' && rng.chance(0.08)) {
    endOffice(state, content, tr`Kabinettsumbildung`);
    log(state, tr`🔄 Bei der Kabinettsumbildung bist du raus.`, age);
    return;
  }
  // Ehrenamt an der Spitze (Schweiz: Bundespräsidium für ein Jahr)
  const honor = allOffices(state, content).find((x) => x.kind === 'honor' && x.honorOf === o.id);
  if (honor && rng.chance(0.2) && !p.history.some((r) => r.id === honor.id && r.toAge >= age - 6)) {
    const title = officeTitle(state, honor);
    p.history.push({ id: honor.id, title, placeName: o.placeName, fromAge: age, toAge: age + 1, reason: 'turnusgemäß' });
    p.fame = clamp(p.fame + 10, 0, 100);
    log(state, tr`🎖️ Turnusgemäß bist du dieses Jahr ${title}.`, age);
  }
}

// ---------------------------------------------------------------------------
// Umzug und Kosten

registerMoveHook((state: GameState, move: MoveInfo) => {
  const p = politics(state);
  if (!p) return;
  const contentOffices: Record<string, OfficeScope> = { gemeinderat: 'city', buergermeister: 'city', landtag: 'region', landeschef: 'region' };
  const o = p.office;
  if (o) {
    const scope = contentOffices[o.id] ?? 'country';
    const lost = move.toCountry !== move.fromCountry || (scope === 'region' && move.toRegion !== move.fromRegion) || (scope === 'city' && move.toCity !== move.fromCity);
    if (lost) {
      p.history.push({ id: o.id, title: o.title, placeName: o.placeName, fromAge: o.sinceAge, toAge: move.age, reason: tr`Umzug` });
      setFlag(state, `amt:${o.id}`, false);
      setFlag(state, 'imAmt', false);
      p.office = null;
      plog(state, tr`Mit dem Umzug endet dein Amt als ${o.title}.`);
    }
  }
  if (p.campaign) {
    p.campaign = null;
    plog(state, tr`Dein Wahlkampf endet mit dem Umzug.`);
  }
  p.funds = Math.round(p.funds * (move.rate ?? 1));
  if (move.toCountry !== move.fromCountry) {
    if (p.party) plog(state, tr`Im neuen Land gibt es deine Partei nicht. Deine Mitgliedschaft endet.`);
    p.party = null;
    p.partyRank = 0;
    p.leader = false;
    p.fame = Math.round(p.fame * 0.3);
    p.polls = {};
    p.gov = null;
    setFlag(state, 'politiker', false);
    setFlag(state, 'parteichef', false);
  }
  withRng(state, (rng) => {
    for (const off of Object.keys(p.offsets)) if (move.toCountry !== move.fromCountry || ['gemeinderat', 'buergermeister', 'landtag', 'landeschef'].includes(off)) p.offsets[off] = rng.int(0, 11);
  });
  recomputePolicy(state);
});

// Mitgliedsbeitrag und Steuergesetze wirken auf die Haushaltskasse.
registerHouseholdCost((state) => {
  const p = politics(state);
  if (!p) return 0;
  let cost = p.party ? world.localPrice(state, 120) : 0;
  const tax = p.policy?.taxFactor ?? 1;
  const salary = life(state).job?.salary ?? 0;
  if (tax !== 1 && salary > 0) cost += Math.round((tax - 1) * 0.3 * salary);
  return cost;
}, 'politik');

/** Wie viele Jahre bis zur nächsten Wahl des eigenen Amts. */
export function yearsToElection(state: GameState): number | null {
  const o = politics(state)?.office;
  return o?.termEndAge !== undefined ? o.termEndAge - now(state) : null;
}

/** Höchstes Amt im Leben (für Zusammenfassung und Erfolge). */
export function topOffice(state: GameState, content?: LifeContent): { id: string; title: string } | null {
  const p = politics(state);
  if (!p) return null;
  const all = [...p.history.map((r) => ({ id: r.id, title: r.title })), ...(p.office ? [{ id: p.office.id, title: p.office.title }] : [])];
  if (!all.length) return null;
  const rank = (id: string) => content?.politics?.offices.find((o) => o.id === id)?.rank ?? ['gemeinderat', 'buergermeister', 'landtag', 'parlament', 'landeschef', 'minister', 'regierungschef', 'praesident'].indexOf(id);
  return all.sort((a, b) => rank(b.id) - rank(a.id))[0];
}

export function heldOffice(state: GameState, ids: string[]): boolean {
  const p = politics(state);
  return !!p && hadOffice(p, ids);
}
