import type { GameState, Rng } from '../core';
import scenesRaw from '../content/de/gruender.json';
import startupsRaw from '../content/de/projects-startups.json';
import { registerWealth, registerYearHook } from './hooks';
import { localNames } from './people';
import { niceAmount, payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { registerLifeCondition } from './rules';
import { openScene, registerSceneKind, type SceneStart, type SceneState } from './scenes';
import { seededRng } from './tenants';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Beteiligungen an Startups (Reiter ✨ Projekte → 🦄 Beteiligungen). Daten: content/de/projects-startups.json.
 *
 * Modell (gerundet, bitte prüfen):
 * - Jedes Jahr drei Pitches (fester Zufall je Jahr): Branche, Phase, Bewertung vor dem Geld, Ticket von bis.
 *   Beim Treffen mit den Gründern (Szene) verraten Fragen die verborgene Qualität, Verhandeln senkt die Bewertung.
 * - Anteil = Ticket / (Bewertung + Ticket). Jedes Jahr je Beteiligung: Pleite (Phase × Branchenrisiko ×
 *   (1,4 − Qualität × 0,8)), nächste Runde (Phase × (0,6 + Qualität × 0,8), Bewertung × Stufe, Anteil −20 %),
 *   Verkauf der Firma (Phase × (0,5 + Qualität)) oder Seitwärts (±10 %).
 * - Jedes Jahr darfst du je Beteiligung in den Beirat (Szene), Geld nachlegen und deinen Anteil verkaufen.
 * - Verkauf: Bewertung × (0,8 bis 2,5) × (0,6 + Qualität × 0,8) × Branchen-Aufschlag. Gewinn nach 25 % Steuer aufs
 *   Konto, der Einsatz kommt steuerfrei zurück. Laufende Beteiligungen zählen mit 80 % der letzten Bewertung zum
 *   Vermögen (schwer verkäuflich).
 */

const SU = localize(startupsRaw, ['prefixes', 'suffixes']);
export const STARTUP_DATA = SU;
export const FOUNDER_SCENES = (localize(scenesRaw) as unknown as { scenes: unknown[] }).scenes;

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
  /** Du hast die Gründer dieses Jahr getroffen. */
  met?: boolean;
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
  /** Alter, in dem du zuletzt im Beirat warst. */
  board?: number;
}

export interface StartupData {
  holdings: StartupHolding[];
  /** Diesjährige Pitches, in die du schon investiert oder die du geprüft hast. */
  taken: string[];
  checked: string[];
  /** Ausgehandelter Nachlass auf die Bewertung in Prozent, je Pitch dieses Jahres. */
  deals?: Record<string, number>;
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
  const deals = peekStartups(state)?.deals ?? {};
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
      value: Math.round((price(state, rand(rng, st.value)) * (1 - (deals[uid] ?? 0) / 100)) / 1000) * 1000,
      quality: Math.round(rng.next() * 100) / 100,
      ticketMin: price(state, st.ticket[0]),
      ticketMax: price(state, st.ticket[1]),
      ...(uid in deals ? { met: true } : {}),
    });
  }
  return list;
}

export function pitchQualityHint(q: number): string {
  return q >= 0.7 ? tr`starkes Team, echte Kunden` : q >= 0.4 ? tr`ordentlich, aber nichts Besonderes` : tr`wackeliger Plan, Gründer zerstritten`;
}

/** Gründer oder Gründerin, fest je Startup. */
function founderOf(state: GameState, content: LifeContent, uid: string): string {
  const rng = seededRng(`gruender:${uid}:${state.seed ?? 0}`);
  const local = localNames(state);
  const pool = rng.chance(0.5) ? local?.female ?? content.names.firstNames.female : local?.male ?? content.names.firstNames.male;
  return rng.pick(pool);
}

/** Vor dem Einstieg: die Gründer treffen (Szene "gruender"). Fragen verraten die Qualität, Verhandeln drückt die Bewertung. */
export function meetFounders(state: GameState, content: LifeContent, uid: string): SceneStart {
  const p = startupPitches(state).find((x) => x.uid === uid);
  if (!p) return { state, success: false, text: tr`Der Pitch ist vorbei.` };
  if (p.met) return { state, success: false, text: tr`Ihr habt euch dieses Jahr schon getroffen.` };
  const next = clone(state);
  withRng(next, (rng) => openScene(next, content, rng, 'gruender', { uid, firma: p.name, sceneTitle: p.name, speaker: founderOf(state, content, uid), q: Math.round(p.quality * 100) }));
  return { state: next, success: true, text: tr`🤝 Du triffst die Leute hinter ${p.name}.` };
}

const ctx = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);

registerSceneKind('gruender', {
  label: tr`Sympathie`,
  chance: (_s, _sc, perf) => clamp(perf, 0.02, 0.98),
  finish: (state, _content, sc, perf) => {
    const uid = String(sc.ctx.uid);
    const name = String(sc.ctx.firma);
    const d = startups(state);
    if (perf < 0.16) {
      d.taken.push(uid);
      return { text: tr`${name} will dein Geld nicht. Sie nehmen lieber das von der Oma.`, emoji: '🚪', good: false };
    }
    const cut = clamp(Math.round((perf - 0.5) * 24 + ctx(sc, 'rabatt') * 0.7), -10, 38);
    (d.deals ??= {})[uid] = cut;
    if (ctx(sc, 'wissen') > 0) d.checked.push(uid);
    const know = ctx(sc, 'wissen') > 0 ? tr`Dein Eindruck: ${pitchQualityHint(ctx(sc, 'q') / 100)}.` : tr`Wie gut die Firma wirklich ist, weißt du immer noch nicht.`;
    const deal = cut > 0 ? tr`Du kannst ${cut} % günstiger einsteigen.` : cut < 0 ? tr`Der Preis ist um ${-cut} % gestiegen.` : tr`Der Preis bleibt, wie er war.`;
    return { text: `${deal} ${know}`, emoji: cut > 0 ? '🤝' : '😅', good: cut >= 0 };
  },
});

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

/** Was der Beteiligung nächstes Jahr passieren kann (0 bis 1). Der Jahreslauf würfelt mit genau diesen Werten. */
export function holdingOdds(h: StartupHolding, quality = h.quality): { fail: number; exit: number; round: number } {
  const st = SU.stages[h.stage];
  return {
    fail: clamp(st.fail * startupSector(h.sector).risk * (1.4 - quality * 0.8), 0, 0.9),
    exit: st.exit * (0.5 + quality),
    round: h.stage < SU.stages.length - 1 ? st.next * (0.6 + quality * 0.8) : 0,
  };
}

const find = (state: GameState, uid: unknown) => peekStartups(state)?.holdings.find((h) => h.uid === uid && h.status === 'aktiv');

/** Einmal im Jahr im Beirat mitreden (Szene "beirat"): Deine Antworten ändern Qualität, Wert und Anteil. */
export function boardMeeting(state: GameState, content: LifeContent, uid: string): SceneStart {
  const h = find(state, uid);
  if (!h) return { state, success: false, text: tr`Die Firma gibt es nicht mehr.` };
  if (h.board === state.character.age) return { state, success: false, text: tr`Der Beirat tagt erst nächstes Jahr wieder.` };
  const next = clone(state);
  find(next, uid)!.board = next.character.age;
  withRng(next, (rng) => openScene(next, content, rng, 'beirat', { uid, firma: h.name, sceneTitle: h.name, speaker: founderOf(state, content, uid), q: Math.round(h.quality * 100) }));
  return { state: next, success: true, text: tr`🪑 Beirat bei ${h.name}. Alle schauen dich an.` };
}

const boardQuality = (h: StartupHolding, sc: SceneState, perf: number) => clamp(h.quality + ctx(sc, 'dq') / 100 + (perf - 0.5) * 0.06, 0.05, 0.98);

registerSceneKind('beirat', {
  label: tr`Übersteht das Jahr`,
  chance: (state, sc, perf) => {
    const h = find(state, sc.ctx.uid);
    return h ? 1 - holdingOdds(h, boardQuality(h, sc, perf)).fail : 0.5;
  },
  finish: (state, _content, sc, perf) => {
    const h = find(state, sc.ctx.uid);
    if (!h) return { text: tr`Die Firma gibt es nicht mehr.`, emoji: '💀', good: false };
    const before = holdingOdds(h);
    const value = h.value;
    h.quality = Math.round(boardQuality(h, sc, perf) * 100) / 100;
    h.value = Math.round(h.value * clamp(1 + ctx(sc, 'wert') / 100, 0.6, 1.8));
    h.stake = clamp(h.stake * (1 + ctx(sc, 'anteil') / 100), 0.0001, 0.9);
    const after = holdingOdds(h);
    const pct = (x: number) => Math.round(x * 100);
    const parts = [tr`Risiko einer Pleite: ${pct(before.fail)} % → ${pct(after.fail)} %.`];
    if (h.value !== value) parts.push(tr`Die Firma ist jetzt ${formatMoney(h.value, state)} wert.`);
    if (ctx(sc, 'anteil')) parts.push(tr`Dein Anteil: ${Math.round(h.stake * 1000) / 10} %.`);
    const good = after.fail <= before.fail && h.value >= value;
    log(state, tr`🪑 Beirat bei ${h.name}: ${parts.join(' ')}`);
    return { text: parts.join(' '), emoji: good ? '📈' : '📉', good };
  },
});

/** Mehr geben die Gründer niemandem. */
export const MAX_STAKE = 0.25;

/** Beträge fürs Nachlegen, passend zur Phase, höchstens bis MAX_STAKE. */
export function topUpSteps(state: GameState, h: StartupHolding): number[] {
  const [a, b] = SU.stages[h.stage].ticket;
  const room = (h.value * (MAX_STAKE - h.stake)) / (1 - MAX_STAKE);
  return [a / 2, a, (a + b) / 3].map((v) => niceAmount(price(state, v))).filter((v) => v <= room);
}

/** Geld nachlegen: mehr Anteil zum aktuellen Wert, und das Polster senkt das Pleiterisiko. */
export function topUp(state: GameState, uid: string, amount: number) {
  const h0 = find(state, uid);
  const a = Math.round(amount);
  if (!h0 || a <= 0) return { state, success: false, text: tr`Die Firma gibt es nicht mehr.` };
  if (!topUpSteps(state, h0).some((v) => v >= a)) return { state, success: false, text: tr`Mehr als ein Viertel geben die Gründer nicht her.` };
  if (state.character.money < a) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  const h = find(next, uid)!;
  spend(next, 'beteiligungen', a);
  startups(next).invested += a;
  h.stake = (h.stake * h.value + a) / (h.value + a);
  h.quality = Math.min(0.98, h.quality + Math.min(0.1, (a / h.value) * 1.2));
  h.value += a;
  h.cost += a;
  const text = tr`💶 Du legst bei ${h.name} ${formatMoney(a, next)} nach und hältst jetzt ${Math.round(h.stake * 1000) / 10} %.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Was dir dieses Jahr jemand für deinen Anteil zahlen würde (fest je Jahr). Direkt nach dem Einstieg kauft niemand. */
export function stakeOffer(state: GameState, h: StartupHolding): number {
  const age = state.character.age;
  if (h.since >= age) return 0;
  return Math.round(holdingValue(h) * (0.6 + 0.5 * seededRng(`anteil:${h.uid}:${age}`).next()) * (0.85 + h.quality * 0.3));
}

export function sellStake(state: GameState, uid: string) {
  const h0 = find(state, uid);
  const offer = h0 ? stakeOffer(state, h0) : 0;
  if (!h0 || !offer) return { state, success: false, text: tr`Gerade kauft niemand deinen Anteil.` };
  const next = clone(state);
  const h = find(next, uid)!;
  exitHolding(next, startups(next), h, offer, next.character.age);
  const text = tr`🤝 Du verkaufst deinen Anteil an ${h.name} für ${formatMoney(offer, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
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
  delete d.deals;
  for (const h of d.holdings) {
    if (h.status !== 'aktiv' || h.since >= age) continue;
    const st = SU.stages[h.stage];
    const sec = startupSector(h.sector);
    const { fail, exit, round: nextRound } = holdingOdds(h);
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
    // Ohne neue Impulse wird aus jeder Firma langsam Durchschnitt. Mitreden im Beirat lohnt sich also jedes Jahr.
    h.quality = Math.round((h.quality + (0.45 - h.quality) * 0.12) * 100) / 100;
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
