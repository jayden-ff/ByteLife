import type { GameState, Rng } from '../core';
import startupsRaw from '../content/de/projects-startups.json';
import { registerWealth, registerYearHook } from './hooks';
import { payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { registerLifeCondition } from './rules';
import { seededRng } from './tenants';
import type { LifeContent } from './types';
import { addStat, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Beteiligungen an Startups (Reiter ✨ Projekte → 🦄 Beteiligungen). Daten: content/de/projects-startups.json.
 *
 * Modell (gerundet, bitte prüfen):
 * - Jedes Jahr drei Pitches (fester Zufall je Jahr): Branche, Phase, Bewertung vor dem Geld, Ticket von bis.
 *   Gegen eine kleine Gebühr prüfst du das Team (verrät die verborgene Qualität grob).
 * - Anteil = Ticket / (Bewertung + Ticket). Jedes Jahr je Beteiligung: Pleite (Phase × Branchenrisiko ×
 *   (1,4 − Qualität × 0,8)), nächste Runde (Phase × (0,6 + Qualität × 0,8), Bewertung × Stufe, Anteil −20 %),
 *   Verkauf der Firma (Phase × (0,5 + Qualität)) oder Seitwärts (±10 %).
 * - Verkauf: Bewertung × (0,8 bis 2,5) × (0,6 + Qualität × 0,8) × Branchen-Aufschlag. Gewinn nach 25 % Steuer aufs
 *   Konto, der Einsatz kommt steuerfrei zurück. Laufende Beteiligungen zählen mit 80 % der letzten Bewertung zum
 *   Vermögen (schwer verkäuflich).
 */

const SU = localize(startupsRaw, ['prefixes', 'suffixes']);
export type StartupSector = (typeof SU.sectors)[number];
export type StartupStage = (typeof SU.stages)[number];
export const STARTUP_DATA = SU;

export interface Pitch {
  uid: string;
  name: string;
  sector: string;
  stage: number;
  /** Bewertung vor dem Geld (Landeswährung). */
  value: number;
  quality: number;
  ticketMin: number;
  ticketMax: number;
}

export interface StartupHolding {
  uid: string;
  name: string;
  sector: string;
  stage: number;
  value: number;
  stake: number;
  cost: number;
  since: number;
  quality: number;
  growth: number;
  status: 'aktiv' | 'exit' | 'pleite';
  payout?: number;
  endAge?: number;
}

export interface StartupData {
  holdings: StartupHolding[];
  /** Diesjährige Pitches, in die du schon investiert oder die du geprüft hast. */
  taken: string[];
  checked: string[];
  exits: number;
  fails: number;
  invested: number;
  returned: number;
  best: number;
}

export function peekStartups(state: GameState): StartupData | null {
  return ((state.extra.life as { startups?: StartupData } | undefined)?.startups ?? null) as StartupData | null;
}
function startups(state: GameState): StartupData {
  const l = life(state) as { startups?: StartupData };
  l.startups ??= { holdings: [], taken: [], checked: [], exits: 0, fails: 0, invested: 0, returned: 0, best: 0 };
  return l.startups;
}

const price = (state: GameState, eur: number) => world.localPrice(state, eur);
export const startupSector = (id: string) => SU.sectors.find((s) => s.id === id) ?? SU.sectors[0];
const rand = (rng: Rng, [a, b]: number[]) => a + (b - a) * rng.next();

/** Drei Pitches für dieses Jahr. Ändern sich nicht, solange das Jahr läuft. */
export function startupPitches(state: GameState): Pitch[] {
  const age = state.character.age;
  if (age < SU.minAge) return [];
  const rng = seededRng(`pitch:${age}:${state.seed ?? 0}`);
  const taken = new Set(peekStartups(state)?.taken ?? []);
  const rich = state.character.money;
  const list: Pitch[] = [];
  for (let i = 0; i < 3; i++) {
    // Wer mehr Geld hat, bekommt eher Pitches aus späteren Phasen.
    const maxStage = rich > price(state, 5_000_000) ? 4 : rich > price(state, 1_000_000) ? 3 : rich > price(state, 200_000) ? 2 : 1;
    const stage = rng.int(0, maxStage);
    const st = SU.stages[stage];
    const sector = rng.pick(SU.sectors);
    const name = `${rng.pick(SU.prefixes)}${rng.pick(SU.suffixes)}`;
    const uid = `p${age}-${i}`;
    if (taken.has(uid)) continue;
    list.push({
      uid,
      name,
      sector: sector.id,
      stage,
      value: Math.round(price(state, rand(rng, st.value)) / 1000) * 1000,
      quality: Math.round(rng.next() * 100) / 100,
      ticketMin: price(state, st.ticket[0]),
      ticketMax: price(state, st.ticket[1]),
    });
  }
  return list;
}

export function pitchCheckCost(state: GameState, p: Pitch): number {
  return Math.round(Math.max(price(state, 1_500), p.ticketMin * SU.checkCost * 2));
}

export function pitchQualityHint(q: number): string {
  return q >= 0.7 ? tr`starkes Team, echte Kunden` : q >= 0.4 ? tr`ordentlich, aber nichts Besonderes` : tr`wackeliger Plan, Gründer zerstritten`;
}

export function checkPitch(state: GameState, uid: string) {
  const p = startupPitches(state).find((x) => x.uid === uid);
  if (!p) return { state, success: false, text: tr`Der Pitch ist vorbei.` };
  const cost = pitchCheckCost(state, p);
  if (state.character.money < cost) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  spend(next, 'beteiligungen', cost);
  startups(next).checked.push(uid);
  const text = tr`🔍 Prüfung von ${p.name}: ${pitchQualityHint(p.quality)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function investInPitch(state: GameState, uid: string, amount: number) {
  const p = startupPitches(state).find((x) => x.uid === uid);
  if (!p) return { state, success: false, text: tr`Der Pitch ist vorbei.` };
  const a = Math.round(amount);
  if (a < p.ticketMin || a > p.ticketMax) return { state, success: false, text: tr`Das Ticket muss zwischen ${formatMoney(p.ticketMin, state)} und ${formatMoney(p.ticketMax, state)} liegen.` };
  if (state.character.money < a) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  const d = startups(next);
  spend(next, 'beteiligungen', a);
  const stake = a / (p.value + a);
  d.holdings.push({ uid: p.uid, name: p.name, sector: p.sector, stage: p.stage, value: p.value + a, stake, cost: a, since: next.character.age, quality: p.quality, growth: 1, status: 'aktiv' });
  d.taken.push(p.uid);
  d.invested += a;
  setFlag(next, 'business_angel', true);
  const pct = Math.round(stake * 1000) / 10;
  const text = tr`🦄 Du steigst bei ${p.name} ein: ${formatMoney(a, next)} für ${pct} %.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function holdingValue(h: StartupHolding): number {
  return h.status === 'aktiv' ? Math.round(h.stake * h.value) : 0;
}

function exitHolding(state: GameState, d: StartupData, h: StartupHolding, payout: number, age: number) {
  h.status = 'exit';
  h.payout = Math.round(payout);
  h.endAge = age;
  d.exits += 1;
  d.returned += h.payout;
  const back = Math.min(h.payout, h.cost);
  state.character.money += back;
  payProject(state, 'beteiligungen', h.payout - back);
  const multiple = h.payout / Math.max(1, h.cost);
  d.best = Math.max(d.best, Math.round(multiple * 10) / 10);
  if (multiple >= 10) setFlag(state, 'zehnfach_exit', true);
  if (h.value >= price(state, 1_000_000_000)) setFlag(state, 'einhorn_investor', true);
  addStat(state, 'happiness', multiple >= 1 ? 5 : -1);
}

function yearStartups(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const d = peekStartups(state);
  if (!d) return;
  d.taken = [];
  d.checked = [];
  for (const h of d.holdings) {
    if (h.status !== 'aktiv' || h.since >= age) continue;
    const st = SU.stages[h.stage];
    const sec = startupSector(h.sector);
    const fail = st.fail * sec.risk * (1.4 - h.quality * 0.8);
    const nextRound = h.stage < SU.stages.length - 1 ? st.next * (0.6 + h.quality * 0.8) : 0;
    const exit = st.exit * (0.5 + h.quality);
    const r = rng.next();
    if (r < fail) {
      h.status = 'pleite';
      h.endAge = age;
      d.fails += 1;
      log(state, tr`💀 ${h.name} ist pleite. Dein Einsatz von ${formatMoney(h.cost, state)} ist weg.`, age);
    } else if (r < fail + exit) {
      const multiple = (0.8 + 1.7 * rng.next()) * (0.6 + h.quality * 0.8) * sec.upside * h.growth;
      const payout = h.stake * h.value * multiple;
      exitHolding(state, d, h, payout, age);
      log(state, tr`🎉 ${h.name} wird verkauft. Dein Anteil bringt ${formatMoney(Math.round(payout), state)} (${Math.round((payout / h.cost) * 10) / 10}-fach).`, age);
    } else if (r < fail + exit + nextRound) {
      h.value = Math.round(h.value * rand(rng, st.step) * h.growth);
      h.stake *= 1 - SU.dilution;
      h.stage += 1;
      h.growth = 1;
      log(state, tr`🚀 ${h.name} schließt eine ${SU.stages[h.stage].name}-Runde ab. Bewertung jetzt ${formatMoney(h.value, state)}.`, age);
    } else h.value = Math.round(h.value * (0.9 + 0.2 * rng.next()));
  }
  if (d.holdings.length > 40) d.holdings = d.holdings.filter((h) => h.status === 'aktiv' || (h.endAge ?? 0) >= age - 15);
}

registerYearHook((state, content, rng, age) => {
  if (!state.character.alive) return;
  yearStartups(state, content, rng, age);
});

// ---------------------------------------------------------------------------
// Anmeldung

function active(state: GameState): StartupHolding[] {
  return peekStartups(state)?.holdings.filter((h) => h.status === 'aktiv') ?? [];
}
function momentHolding(state: GameState, data: Record<string, number | string>): StartupHolding | undefined {
  return active(state).find((h) => h.uid === data.uid) ?? active(state)[0];
}

registerProjectKind({
  id: 'beteiligungen',
  emoji: '🦄',
  name: tr`Beteiligungen`,
  pitch: tr`Geld für Gründer, Hoffnung auf den großen Wurf.`,
  minAge: SU.minAge,
  order: 85,
  status: (s) => {
    const list = active(s);
    return list.length === 1 ? tr`1 Firma im Portfolio` : list.length ? tr`${list.length} Firmen im Portfolio` : null;
  },
  active: (s) => active(s).length > 0,
  amount: (s) => {
    const h = active(s)[0];
    return h ? Math.max(price(s, 5_000), h.cost) : 0;
  },
  context: (s, _def, rng): Record<string, string> => {
    const list = active(s).filter((h) => h.since < s.character.age);
    const h = list.length ? rng.pick(list) : undefined;
    return h ? { uid: h.uid, firma: h.name } : {};
  },
  when: (s, key, v) => {
    const list = active(s).filter((h) => h.since < s.character.age);
    switch (key) {
      case 'holdings': return list.length >= Number(v);
      case 'minStage': return list.some((h) => h.stage >= Number(v));
      default: return undefined;
    }
  },
  fill: (s, text, data) => text.replace(/\{firma\}/g, String(data.firma ?? momentHolding(s, data)?.name ?? tr`deine Firma`)),
  fx: (s, key, v, _rng, _amount, data) => {
    const d = peekStartups(s);
    const h = momentHolding(s, data);
    if (!d || !h) return;
    const n = Number(v);
    switch (key) {
      case 'rescue':
        if (n <= 0) {
          h.status = 'pleite';
          h.endAge = s.character.age;
          d.fails += 1;
        } else {
          h.growth *= n;
          h.stake = Math.min(0.9, h.stake * 1.25);
        }
        return;
      case 'dilute': h.stake *= n; return;
      case 'growth': h.growth *= n; return;
      case 'exit': {
        const payout = h.stake * h.value * n;
        exitHolding(s, d, h, payout, s.character.age);
        return tr`Dein Anteil bringt ${formatMoney(Math.round(payout), s)}.`;
      }
      case 'sellStake': {
        const payout = h.stake * h.value * n;
        exitHolding(s, d, h, payout, s.character.age);
        return tr`Du bekommst ${formatMoney(Math.round(payout), s)}.`;
      }
      default:
    }
  },
  moments: SU.moments as unknown as ProjectMomentDef[],
});

registerWealth((s) => Math.round(active(s).reduce((sum, h) => sum + holdingValue(h), 0) * 0.8), 'beteiligungen');
registerLifeCondition('beteiligungen', (s, v) => (active(s).length > 0) === !!v);

export function startupYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearStartups(next, content, rng, next.character.age));
  return next;
}
