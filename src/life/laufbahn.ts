/*
 * Kriminelle Laufbahnen (Thema Risiko): zehn Wege vom Anfänger bis zur Legende, vom Hacken bis zum Drogenhandel.
 * Zustand life.bahn, Inhalte in content/de/laufbahn.json (auch die Szene "auftrag"), Ereignisse in events-laufbahn.json.
 *
 * - Jedes Jahr liegen drei Aufträge aus. Es gibt keine feste Grenze: Jeder weitere im selben Jahr ist riskanter (muede).
 * - Ein Auftrag ist die Szene "auftrag" mit zwei Fragen. Gute Antworten heben die Chance, ctx laerm bringt Spuren, ctx beute mehr Geld.
 * - Können (xp) bestimmt den Rang. Ausbau kostet einmalig und jährlich und bringt Chance, Beute, Ruhe oder Einkommen.
 * - Die Fährte (spur) ist der Abstand eines festen Ermittlers. Bei 100 gibt es eine Razzia.
 * Beute läuft wie jede andere über addLoot, Festnahme und Gericht über justice.ts.
 */
import type { GameState, Rng } from '../core';
import raw from '../content/de/laufbahn.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { registerHeirHook, registerMoveHook, registerTextWords, registerYearHook } from './hooks';
import { addLoot, justice, justiceRule, openCase, orgDef, priorConvictions } from './justice';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { openScene, registerSceneKind, type SceneStart, type SceneState } from './scenes';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

type Stat = 'smarts' | 'looks' | 'fitness' | 'happiness';
export interface BahnJob { id: string; stufe: number; emoji: string; name: string; desc: string; loot: [number, number]; p: number; sev: number; win: string }
export interface BahnAusbau { id: string; emoji: string; name: string; desc: string; stufe: number; cost: number; upkeep: number; chance?: number; loot?: number; ruhe?: number; income?: number }
export interface BahnDef {
  id: string; n: number; emoji: string; name: string; desc: string; minAge: number; stat: Stat; crime: string; start: string; stufen: string[];
  /** Jahreseinkommen an der Spitze in Euro, darunter anteilig. */
  income: number;
  /** Verletzungsgefahr bei einem Fehlschlag. */
  gefahr?: number;
  /** Zählt als Gemeinheit (Wesen „fies“). */
  fies?: boolean;
  jobs: BahnJob[]; finale: BahnJob; ausbau: BahnAusbau[]; pech: string[];
}
const DATA = localize(raw) as unknown as { bahnen: BahnDef[]; rivalen: { id: string; name: string }[]; scenes: unknown[] };
export const BAHNEN = DATA.bahnen;
export const BAHN_SCENES = DATA.scenes;
export const bahnDef = (id: string) => BAHNEN.find((b) => b.id === id);

/** Können, ab dem ein Rang erreicht ist. */
export const BAHN_XP = [0, 12, 28, 46, 66, 86];
const TOP = BAHN_XP.length - 1;
const INCOME = [0, 0.04, 0.1, 0.2, 0.36, 0.55];
const BOARD = 3;
const MAX_AUSBAU_HINT = 4;

/** Besonderheit eines Angebots. */
export type Dreh = 'heiss' | 'leise';
const DREH: Record<Dreh, { loot: number; risk: number }> = { heiss: { loot: 1.6, risk: 1.5 }, leise: { loot: 0.7, risk: 0.5 } };

export interface BahnOffer { job: string; mult: number; dreh?: Dreh }
export interface BahnPast { id: string; from: number; to: number; stufe: number; wins: number; end: 'raus' | 'legende' }
export interface BahnData {
  /** Laufende Laufbahn, null nach dem Ausstieg. */
  id: string | null;
  since: number;
  stufe: number;
  offers: BahnOffer[];
  /** Aufträge in diesem Jahr. */
  done: number;
  ruhe?: boolean;
  ausbau: string[];
  /** Fährte des Ermittlers 0 bis 100. */
  spur: number;
  cop: { name: string; f: boolean; freund?: boolean };
  rival: string;
  streit: number;
  /** Können je Laufbahn, bleibt beim Wechsel erhalten. */
  xp: Record<string, number>;
  wins: number;
  total: number;
  finale?: string[];
  past: BahnPast[];
}
type Result = { state: GameState; success: boolean; text: string };

export const peekBahn = (state: GameState): BahnData | undefined => (state.extra.life as LifeData | undefined)?.bahn;
/** Laufende Laufbahn mit ihrer Beschreibung. */
export function activeBahn(state: GameState): { b: BahnData; def: BahnDef } | null {
  const b = peekBahn(state);
  const def = b?.id ? bahnDef(b.id) : undefined;
  return b && def ? { b, def } : null;
}
export const bahnXp = (b: BahnData) => (b.id ? b.xp[b.id] ?? 0 : 0);
export const copName = (b: BahnData) => (b.cop.f ? tr`Kommissarin ${b.cop.name}` : tr`Kommissar ${b.cop.name}`);
export const rivalName = (b: BahnData) => DATA.rivalen.find((r) => r.id === b.rival)?.name ?? DATA.rivalen[0].name;
const no = (state: GameState, text: string): Result => ({ state, success: false, text });
const jailed = (state: GameState) => hasFlag(state, 'inHaft');
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

// ---------------------------------------------------------------------------
// Einstieg und Ausstieg

export function bahnOptions(state: GameState): { def: BahnDef; eligible: boolean; reason?: string; xp: number }[] {
  const b = peekBahn(state);
  return BAHNEN.map((def) => {
    const reason = jailed(state) ? tr`Nicht aus der Haft.`
      : state.character.age < def.minAge ? tr`Ab ${def.minAge}.`
      : b?.id ? tr`Erst die alte Laufbahn beenden.`
      : life(state).actionsThisYear.includes('bahn:ende') ? tr`Lass erst Gras über die Sache wachsen. Nächstes Jahr.` : undefined;
    return { def, eligible: !reason, ...(reason ? { reason } : {}), xp: startXp(b, def.id) };
  });
}

/** Altes Können bleibt, aus anderen Laufbahnen kommt ein Teil mit. */
function startXp(b: BahnData | undefined, id: string): number {
  const all = b?.xp ?? {};
  return Math.round(Math.max(all[id] ?? 0, 0.25 * Math.max(0, ...Object.values(all))));
}

const stufeOf = (xp: number) => BAHN_XP.filter((v) => xp >= v).length - 1;

function begin(state: GameState, content: LifeContent, rng: Rng, def: BahnDef): string {
  const l = life(state);
  const old = l.bahn;
  const xp = startXp(old, def.id);
  l.bahn = {
    id: def.id, since: state.character.age, stufe: Math.min(stufeOf(xp), 3), offers: [], done: 0, ausbau: [], spur: Math.round((old?.spur ?? 0) / 2),
    cop: old?.cop ?? newCop(content, rng), rival: rng.pick(DATA.rivalen.filter((r) => r.id !== old?.rival)).id, streit: rng.int(5, 20),
    xp: { ...old?.xp, [def.id]: xp }, wins: 0, total: old?.total ?? 0, past: old?.past ?? [], ...(old?.finale ? { finale: old.finale } : {}),
  };
  justice(state);
  roll(rng, l.bahn, def);
  return `${def.emoji} ${def.start}`;
}
const newCop = (content: LifeContent, rng: Rng): BahnData['cop'] => ({ name: rng.pick(content.names.lastNames), f: rng.chance(0.5) });

export function startBahn(state: GameState, content: LifeContent, id: string): Result {
  const o = bahnOptions(state).find((x) => x.def.id === id);
  if (!o?.eligible) return no(state, o?.reason ?? '');
  const next = clone(state);
  const text = withRng(next, (rng) => begin(next, content, rng, o.def));
  log(next, text);
  return { state: next, success: true, text };
}

function finish(state: GameState, b: BahnData, end: BahnPast['end']) {
  b.past.push({ id: b.id!, from: b.since, to: state.character.age, stufe: b.stufe, wins: b.wins, end });
  b.id = null;
  b.offers = [];
  b.ausbau = [];
  b.spur = Math.round(b.spur * (end === 'legende' ? 0.2 : 0.5));
  life(state).actionsThisYear.push('bahn:ende');
}

/** Kosten für den Abschied: Weiter oben lässt man niemanden umsonst gehen, Legenden schon. */
export function quitCost(state: GameState): number {
  const a = activeBahn(state);
  if (!a || a.b.stufe < 3 || a.b.finale?.includes(a.def.id)) return 0;
  return Math.round(Math.max(0, state.character.money) * 0.05 * (a.b.stufe - 1));
}

export function quitBahn(state: GameState): Result {
  const a = activeBahn(state);
  if (!a || jailed(state)) return no(state, jailed(state) ? tr`Nicht aus der Haft.` : '');
  const next = clone(state);
  const { b, def } = activeBahn(next)!;
  const cost = quitCost(state);
  const legend = !!b.finale?.includes(def.id);
  next.character.money -= cost;
  finish(next, b, legend ? 'legende' : 'raus');
  const j = justice(next);
  j.heat = clamp(j.heat - 15, 0, 100);
  addStat(next, 'happiness', legend ? 6 : 2);
  const text = legend ? tr`🌅 Du hörst auf dem Höhepunkt auf. In gewissen Kneipen bleibt ab heute ein Stuhl für dich frei.`
    : cost > 0 ? tr`🚪 Du steigst aus. ${rivalName(b)} übernimmt die Kundschaft, und für das „Abschiedsgeschenk“ zahlst du ${formatMoney(cost, next)}.`
    : tr`🚪 Du steigst aus. Der Wecker klingelt jetzt wieder morgens.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Aufträge

function roll(rng: Rng, b: BahnData, def: BahnDef) {
  const next = rng.chance(0.35) ? b.stufe + 1 : b.stufe;
  const pool = def.jobs.filter((j) => j.stufe <= next && j.stufe >= b.stufe - 2);
  const out: BahnOffer[] = [];
  while (out.length < BOARD && pool.length) {
    const i = rng.weightedIndex(pool.map((j) => (j.stufe >= b.stufe ? 3 : j.stufe === b.stufe - 1 ? 2 : 1) * (b.offers.some((o) => o.job === j.id) ? 0.3 : 1)));
    const [job] = pool.splice(i, 1);
    const dreh: Dreh | undefined = rng.chance(0.25) ? 'heiss' : rng.chance(0.25) ? 'leise' : undefined;
    out.push({ job: job.id, mult: rng.int(80, 130) / 100, ...(dreh ? { dreh } : {}) });
  }
  b.offers = out.sort((x, y) => jobOf(def, x.job).stufe - jobOf(def, y.job).stufe);
}
const jobOf = (def: BahnDef, id: string) => def.jobs.find((j) => j.id === id) ?? def.finale;

const bonus = (b: BahnData, def: BahnDef, key: 'chance' | 'loot' | 'ruhe' | 'income') => def.ausbau.filter((x) => b.ausbau.includes(x.id)).reduce((s, x) => s + (x[key] ?? 0), 0);
const orgHelps = (state: GameState, content: LifeContent, def: BahnDef) => {
  const org = life(state).justice?.org;
  return !!org && !!orgDef(content, org.id)?.crimes.includes(def.crime);
};

export interface BahnOfferView { offer: BahnOffer; job: BahnJob; chance: number; risk: number; loot: [number, number]; tooBig: boolean; finale?: boolean }

function viewOf(state: GameState, content: LifeContent, offer: BahnOffer): BahnOfferView {
  const { b, def } = activeBahn(state)!;
  const job = jobOf(def, offer.job);
  const org = orgHelps(state, content, def);
  const need = BAHN_XP[Math.min(job.stufe, TOP)];
  const chance = clamp(job.p + (bahnXp(b) - need) / 220 + (state.character.stats[def.stat] - 50) / 260 + bonus(b, def, 'chance') + (org ? 0.05 : 0) - b.done * 0.07 - (job.stufe > b.stufe ? 0.08 : 0), 0.08, 0.9);
  const dreh = offer.dreh ? DREH[offer.dreh] : { loot: 1, risk: 1 };
  const heat = life(state).justice?.heat ?? 0;
  const risk = dreh.risk * (1 + heat / 200) * (1 + 0.08 * Math.min(5, priorConvictions(state))) * (1 + b.spur / 200) * (1 + b.done * 0.3) * (1 - bonus(b, def, 'ruhe')) * justiceRule(state).police;
  const mult = offer.mult * dreh.loot * (1 + bonus(b, def, 'loot') + (org ? 0.1 : 0));
  const euro = (v: number) => { const p = price(state, v * mult); const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, p))) - 1); return Math.round(p / step) * step; };
  return { offer, job, chance, risk, loot: [euro(job.loot[0]), euro(job.loot[1])], tooBig: job.stufe > b.stufe, ...(job === def.finale ? { finale: true } : {}) };
}

/** Das Letzte Ding wartet, sobald der höchste Rang sicher sitzt. */
export const finaleOpen = (b: BahnData) => !!b.id && b.stufe >= TOP && bahnXp(b) >= 92 && !b.finale?.includes(b.id);

export function bahnOffers(state: GameState, content: LifeContent): BahnOfferView[] {
  const a = activeBahn(state);
  if (!a) return [];
  const list = a.b.offers.map((o) => viewOf(state, content, o));
  if (finaleOpen(a.b) && !a.b.ruhe && !life(state).actionsThisYear.includes('bahn:finale')) list.push(viewOf(state, content, { job: a.def.finale.id, mult: 1 }));
  return list;
}

const DETECT = { win: 0.15, fail: 0.5 };
/** Chance, dass danach ermittelt wird (Anzeige). */
export const offerRisk = (v: BahnOfferView) => clamp((v.chance * DETECT.win + (1 - v.chance) * DETECT.fail) * v.risk, 0.02, 0.95);

export function runOffer(state: GameState, content: LifeContent, jobId: string): SceneStart {
  const a = activeBahn(state);
  const v = bahnOffers(state, content).find((x) => x.job.id === jobId);
  if (!a || !v || jailed(state)) return { state, success: false, text: tr`Dieser Auftrag ist weg.` };
  const next = clone(state);
  const b = life(next).bahn!;
  b.offers = b.offers.filter((o) => o.job !== jobId);
  if (v.finale) life(next).actionsThisYear.push('bahn:finale');
  b.done += 1;
  b.total += 1;
  const j = justice(next);
  j.stats.committed += 1;
  (j.stats.kinds ??= {})[a.def.crime] = (j.stats.kinds[a.def.crime] ?? 0) + 1;
  withRng(next, (rng) => openScene(next, content, rng, 'auftrag', {
    bahn: a.def.n, stufe: b.stufe, job: jobId, firma: v.job.name, sceneTitle: v.job.name, base: v.chance, risk: v.risk, lo: v.loot[0], hi: v.loot[1],
  }));
  return { state: next, success: true, text: `${v.job.emoji} ${v.job.name}` };
}

const num = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);
const sceneChance = (sc: SceneState, perf: number) => clamp(num(sc, 'base') * (0.4 + 0.9 * perf) + num(sc, 'bonus') / 100, 0.04, 0.95);

registerSceneKind('auftrag', {
  label: tr`Chance, dass es klappt`,
  chance: (_s, sc, perf) => sceneChance(sc, perf),
  finish: (state, content, sc, perf, rng) => {
    const b = life(state).bahn!;
    const def = BAHNEN.find((x) => x.n === num(sc, 'bahn'))!;
    const job = jobOf(def, String(sc.ctx.job));
    const j = justice(state);
    const laerm = num(sc, 'laerm');
    const win = rng.chance(sceneChance(sc, perf));
    const lines: string[] = [];
    let loot = 0;
    b.xp[def.id] = clamp((b.xp[def.id] ?? 0) + (win ? rng.int(3, 5) + (job.stufe >= b.stufe ? 1 : 0) : 1), 0, 100);
    b.spur = clamp(b.spur + (win ? 3 : 7) + job.stufe + laerm * 3, 0, 100);
    j.heat = clamp(j.heat + job.sev * (win ? 2 : 4), 0, 100);
    if (win) {
      loot = Math.round(rng.int(num(sc, 'lo'), num(sc, 'hi')) * clamp(1 + num(sc, 'beute') * 0.15, 0.4, 1.8));
      addLoot(state, loot);
      j.stats.success += 1;
      b.wins += 1;
      j.rep = clamp(j.rep + 1 + job.stufe, 0, 100);
      addStat(state, 'happiness', 2);
      if (def.fies) (life(state).vars ??= {}).fies = (life(state).vars!.fies ?? 0) + (b.wins % 3 === 0 ? 1 : 0);
      lines.push(job.win, tr`Dein Anteil: ${formatMoney(loot, state)}.`);
      if (job === def.finale) {
        (b.finale ??= []).push(def.id);
        setFlag(state, 'bahn_legende', true);
        j.rep = clamp(j.rep + 15, 0, 100);
        addStat(state, 'happiness', 10);
        lines.push(tr`Darüber wird man noch reden, wenn du längst Rosen schneidest.`);
      }
      lines.push(...rankUp(state, b, def));
    } else {
      lines.push(rng.pick(def.pech));
      addStat(state, 'happiness', -4);
      if (def.gefahr && rng.chance(def.gefahr)) {
        addStat(state, 'health', -rng.int(6, 16));
        lines.push(tr`Dabei hast du ordentlich etwas abbekommen.`);
      }
    }
    if (rng.chance(clamp((win ? DETECT.win : DETECT.fail) * num(sc, 'risk') + laerm * 0.08, 0.02, 0.92))) {
      if (!win && rng.chance(0.4)) {
        j.stats.caught += 1;
        j.pending = { caseId: 0, crimeId: def.crime, title: job.name, severity: job.sev, evidence: rng.int(60, 88), mult: 1, confess: 0, loot: 0 };
        lines.push(tr`${copName(b)} wartet schon am Ausgang und hält dir höflich die Tür auf. Festnahme.`);
        log(state, `${job.emoji} ${job.name}: ${lines.join(' ')}`);
        return { text: lines.join(' '), emoji: '🚨', good: false };
      }
      openCase(state, content, rng, { crimeId: def.crime, title: job.name, emoji: job.emoji, severity: job.sev, evidence: rng.int(15, 35) + laerm * 5 + (win ? 0 : 10), loot });
      b.spur = clamp(b.spur + 5, 0, 100);
      lines.push(tr`Es bleibt eine Spur zurück. ${copName(b)} legt eine Akte an.`);
    }
    log(state, `${job.emoji} ${job.name}: ${lines.join(' ')}`);
    return { text: lines.join(' '), emoji: win ? '💰' : '🪴', good: win };
  },
});

function rankUp(state: GameState, b: BahnData, def: BahnDef): string[] {
  if (b.stufe >= TOP || bahnXp(b) < BAHN_XP[b.stufe + 1]) return [];
  b.stufe += 1;
  addStat(state, 'happiness', 4);
  setFlag(state, 'unterwelt', true);
  if (b.stufe === TOP) setFlag(state, `bahn_${def.id}_spitze`, true);
  return [tr`Aufstieg: Man nennt dich jetzt „${def.stufen[b.stufe]}“.`];
}

// ---------------------------------------------------------------------------
// Ausbau

export interface AusbauView { def: BahnAusbau; owned: boolean; cost: number; upkeep: number; reason?: string }
export function ausbauOptions(state: GameState): AusbauView[] {
  const a = activeBahn(state);
  if (!a) return [];
  return a.def.ausbau.slice(0, MAX_AUSBAU_HINT + 2).map((def) => {
    const owned = a.b.ausbau.includes(def.id);
    const cost = price(state, def.cost);
    const reason = owned ? undefined : a.b.stufe < def.stufe ? tr`Ab Rang „${a.def.stufen[def.stufe]}“.` : state.character.money < cost ? tr`Dafür fehlt dir das Geld.` : undefined;
    return { def, owned, cost, upkeep: price(state, def.upkeep), ...(reason ? { reason } : {}) };
  });
}

export function buyAusbau(state: GameState, id: string): Result {
  const o = ausbauOptions(state).find((x) => x.def.id === id);
  if (!o || o.owned || o.reason || jailed(state)) return no(state, o?.reason ?? '');
  const next = clone(state);
  next.character.money -= o.cost;
  life(next).bahn!.ausbau.push(id);
  const text = tr`${o.def.emoji} Neu in deinem Geschäft: ${o.def.name}. ${o.def.desc}`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Was nebenbei im Jahr hängen bleibt, nach Unterhalt (Landeswährung). */
export function bahnIncome(state: GameState): { gross: number; upkeep: number } {
  const a = activeBahn(state);
  if (!a) return { gross: 0, upkeep: 0 };
  const { b, def } = a;
  const factor = (1 + bonus(b, def, 'income')) * (b.streit >= 50 ? 0.75 : 1) * (b.ruhe ? 0.5 : b.done > 0 ? 1 : 0.35);
  return { gross: price(state, def.income * INCOME[b.stufe] * factor), upkeep: def.ausbau.filter((x) => b.ausbau.includes(x.id)).reduce((s, x) => s + price(state, x.upkeep), 0) };
}

// ---------------------------------------------------------------------------
// Ermittler

export interface SpurAction { id: 'ruhe' | 'spur' | 'schmieren'; emoji: string; label: string; hint: string; chance?: number; cost?: number; reason?: string }
export function spurActions(state: GameState): SpurAction[] {
  const a = activeBahn(state);
  if (!a) return [];
  const { b } = a;
  const used = (k: string) => (jailed(state) ? tr`Nicht aus der Haft.` : life(state).actionsThisYear.includes(`bahn:${k}`) ? tr`Dieses Jahr schon.` : undefined);
  const cost = price(state, 3000 * (1 + b.stufe));
  const list: SpurAction[] = [
    { id: 'ruhe', emoji: '🫥', label: tr`Füße stillhalten`, hint: tr`Keine Aufträge mehr in diesem Jahr, halbes Einkommen. Die Fährte wird deutlich kälter.` },
    { id: 'spur', emoji: '🐾', label: tr`Falsche Fährte legen`, hint: tr`Klappt es, sucht man dich am anderen Ende der Stadt. Sonst weiß man, dass jemand etwas verbergen will.`, chance: clamp(0.4 + (state.character.stats.smarts - 50) / 160, 0.15, 0.8) },
    { id: 'schmieren', emoji: '✉️', label: tr`Umschlag anbieten`, hint: tr`Geht es schief, gibt es eine Akte wegen Bestechung.`, chance: clamp(0.35 + (state.character.stats.looks - 50) / 250 + a.b.stufe * 0.03, 0.15, 0.7), cost },
  ];
  return list.map((x) => { const reason = used(x.id) ?? (x.cost && state.character.money < x.cost ? tr`Kostet ${formatMoney(x.cost, state)}.` : undefined); return reason ? { ...x, reason } : x; });
}

export function doSpur(state: GameState, content: LifeContent, id: SpurAction['id']): Result {
  const o = spurActions(state).find((x) => x.id === id);
  if (!o || o.reason) return no(state, o?.reason ?? '');
  const next = clone(state);
  const b = life(next).bahn!;
  life(next).actionsThisYear.push(`bahn:${id}`);
  const cop = copName(b);
  const text = withRng(next, (rng) => {
    if (id === 'ruhe') {
      b.ruhe = true;
      b.offers = [];
      b.spur = clamp(b.spur - 25, 0, 100);
      return tr`🫥 Du züchtest Tomaten, grüßt die Nachbarn und gehst um zehn ins Bett. ${cop} schläft im Auto vor deinem Haus ein.`;
    }
    const ok = rng.chance(o.chance!);
    if (id === 'spur') {
      b.spur = clamp(b.spur + (ok ? -20 : 12), 0, 100);
      return ok ? tr`🐾 ${cop} observiert seit drei Wochen einen Minigolfplatz. Dort ist wirklich nichts.` : tr`🐾 Deine falsche Fährte hatte deine echte Adresse auf der Quittung. ${cop} hebt sie auf.`;
    }
    next.character.money -= o.cost!;
    b.spur = clamp(b.spur + (ok ? -35 : 10), 0, 100);
    if (!ok) openCase(next, content, rng, { crimeId: 'bestechung', title: tr`Bestechung`, emoji: '✉️', severity: 2, evidence: rng.int(35, 60) });
    return ok ? tr`✉️ Der Umschlag verschwindet unter einem Käsebrötchen. ${cop} hat plötzlich sehr viel Papierkram.` : tr`✉️ ${cop} zählt das Geld laut nach. Vor Zeugen. Mit Quittung.`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Bei voller Fährte kommt die Razzia: eine schwere Akte und ein Teil vom Ausbau ist weg. */
function razzia(state: GameState, content: LifeContent, rng: Rng, b: BahnData, def: BahnDef, age: number) {
  const lost = b.ausbau.length ? rng.pick(b.ausbau) : undefined;
  b.ausbau = b.ausbau.filter((x) => x !== lost);
  b.spur = 45;
  const name = def.ausbau.find((x) => x.id === lost)?.name;
  log(state, `🚔 ${tr`Razzia! ${copName(b)} steht mit zwanzig Leuten in deinem Flur und alle haben sich höflich die Schuhe abgeputzt.`}${name ? ` ${tr`Beschlagnahmt: ${name}.`}` : ''}`, age);
  openCase(state, content, rng, { crimeId: def.crime, title: `${def.name} (${def.stufen[b.stufe]})`, emoji: def.emoji, severity: clamp(2 + Math.floor(b.stufe / 2), 2, 5), evidence: rng.int(48, 72) });
}

// ---------------------------------------------------------------------------
// Jahreslauf

registerYearHook((state, content, rng, age) => {
  const a = activeBahn(state);
  if (!a) return;
  const { b, def } = a;
  if (jailed(state)) {
    b.offers = [];
    b.done = 0;
    b.spur = clamp(b.spur - 20, 0, 100);
    return;
  }
  const { gross, upkeep } = bahnIncome(state);
  if (gross > 0) addLoot(state, gross);
  if (upkeep > 0) {
    if (state.character.money >= upkeep) state.character.money -= upkeep;
    else {
      const lost = b.ausbau.pop();
      const name = def.ausbau.find((x) => x.id === lost)?.name;
      if (name) log(state, tr`🧾 Für den Unterhalt fehlt das Geld. ${name} gibt es nicht mehr.`, age);
    }
  }
  if (gross > 0 && b.done) log(state, tr`${def.emoji} Dein Geschäft wirft nebenbei ${formatMoney(gross, state)} ab.`, age);
  b.spur = clamp(b.spur - (b.done || b.ruhe ? 5 : 12) - (b.cop.freund ? 10 : 0), 0, 100);
  if (b.spur >= 90 && rng.chance(0.4 + (b.spur - 90) / 20)) razzia(state, content, rng, b, def, age);
  if (!b.done && !b.ruhe) b.xp[def.id] = Math.max(BAHN_XP[b.stufe] * 0.8, bahnXp(b) - 1);
  b.streit = clamp(b.streit + rng.int(-4, 5), 0, 100);
  b.done = 0;
  b.ruhe = false;
  roll(rng, b, def);
});

/** Neues Land, neue Ermittler: Dort kennt dich niemand. */
registerMoveHook((state, move) => {
  const b = peekBahn(state);
  if (!b || move.fromCountry === move.toCountry) return;
  b.spur = 0;
  delete b.cop.freund;
});

/** Familiengeschäft: Wer beim Abendessen zugehört hat, fängt nicht bei null an. */
registerHeirHook((old, next) => {
  const b = peekBahn(old);
  const best = b && Object.entries(b.xp).sort((x, y) => y[1] - x[1])[0];
  if (!b || !best || best[1] < BAHN_XP[3]) return;
  life(next).bahn = { id: null, since: 0, stufe: 0, offers: [], done: 0, ausbau: [], spur: 10, cop: b.cop, rival: b.rival, streit: b.streit, xp: { [best[0]]: 24 }, wins: 0, total: 0, past: [] };
});

// ---------------------------------------------------------------------------
// Ereignisse

type Range = { min?: number; max?: number };
const within = (v: number, r: Range) => (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max);

/** Bedingung bahn: true (läuft gerade), false, oder { id?, stufe?, spur?, streit?, jobs?, ex?, legende?, freund? }. */
registerLifeCondition('bahn', (s, v) => {
  const a = activeBahn(s);
  if (typeof v === 'boolean') return !!a === v;
  const w = v as { id?: string | string[]; stufe?: Range; spur?: Range; streit?: Range; jobs?: Range; ex?: boolean; legende?: boolean; freund?: boolean };
  const b = peekBahn(s);
  if (w.ex !== undefined && (!a && !!b?.past.length) !== w.ex) return false;
  if (w.legende !== undefined && !!b?.finale?.length !== w.legende) return false;
  if (w.ex) return true;
  if (!a) return false;
  return (w.id === undefined || [w.id].flat().includes(a.def.id)) && within(a.b.stufe, w.stufe ?? {}) && within(a.b.spur, w.spur ?? {})
    && within(a.b.streit, w.streit ?? {}) && within(a.b.total, w.jobs ?? {}) && (w.freund === undefined || !!a.b.cop.freund === w.freund);
});

/** Wirkung bahn: { start?, xp?, spur?, streit?, verlust?, geschenk?, freund?, neuerCop?, ende? }. */
registerLifeEffect('bahn', (content) => (s, v, rng) => {
  const w = v as { start?: string; xp?: number; spur?: number; streit?: number; verlust?: boolean; geschenk?: boolean; freund?: boolean; neuerCop?: boolean; ende?: BahnPast['end'] };
  const def = w.start ? bahnDef(w.start) : undefined;
  if (def && !activeBahn(s) && s.character.age >= def.minAge) log(s, begin(s, content, rng, def));
  const a = activeBahn(s);
  if (!a) return;
  const { b } = a;
  if (w.xp) {
    b.xp[a.def.id] = clamp(bahnXp(b) + w.xp, 0, 100);
    for (const t of rankUp(s, b, a.def)) log(s, t);
  }
  if (w.spur) b.spur = clamp(b.spur + w.spur, 0, 100);
  if (w.streit) b.streit = clamp(b.streit + w.streit, 0, 100);
  if (w.neuerCop) { b.cop = newCop(content, rng); b.spur = Math.round(b.spur * 0.4); }
  if (w.freund !== undefined) { if (w.freund) b.cop.freund = true; else delete b.cop.freund; }
  if (w.verlust && b.ausbau.length) {
    const lost = b.ausbau.splice(rng.int(0, b.ausbau.length - 1), 1)[0];
    log(s, tr`Verloren: ${a.def.ausbau.find((x) => x.id === lost)?.name ?? ''}.`);
  }
  if (w.geschenk) {
    const free = a.def.ausbau.filter((x) => !b.ausbau.includes(x.id) && x.stufe <= b.stufe + 1);
    if (free.length) { const x = rng.pick(free); b.ausbau.push(x.id); log(s, tr`${x.emoji} Neu in deinem Geschäft: ${x.name}.`); }
  }
  if (w.ende) finish(s, b, w.ende);
});

registerTextWords((s): Record<string, string> => {
  const b = peekBahn(s);
  if (!b) return {};
  const def = bahnDef(b.id ?? b.past.at(-1)?.id ?? '');
  return { kommissar: copName(b), rivale: rivalName(b), rang: def ? def.stufen[b.stufe] : tr`Anfänger` };
});

const maxStufe = (s: GameState) => { const b = peekBahn(s); return b ? Math.max(0, b.id ? b.stufe : 0, ...b.past.map((p) => p.stufe)) : 0; };
registerMetric('bahnStufe', (c) => maxStufe(c.state));
registerMetric('bahnAuftraege', (c) => peekBahn(c.state)?.total ?? 0);
registerMetric('bahnLegenden', (c) => peekBahn(c.state)?.finale?.length ?? 0);
registerMetric('bahnWege', (c) => { const b = peekBahn(c.state); return b ? new Set([...b.past.map((p) => p.id), ...(b.id ? [b.id] : [])]).size : 0; });

/** Alle Laufbahnen für Lebenslauf und Rückblick. */
export function bahnHistory(state: GameState): { emoji: string; title: string; sub: string; from: number; to: number }[] {
  const b = peekBahn(state);
  if (!b) return [];
  const all: BahnPast[] = [...b.past, ...(b.id ? [{ id: b.id, from: b.since, to: state.character.age, stufe: b.stufe, wins: b.wins, end: 'raus' as const }] : [])];
  return all.flatMap((p) => {
    const def = bahnDef(p.id);
    if (!def) return [];
    const wins = p.wins === 1 ? tr`1 Auftrag erledigt` : tr`${p.wins} Aufträge erledigt`;
    return [{ emoji: def.emoji, title: def.stufen[p.stufe], sub: `${def.name} · ${p.end === 'legende' ? tr`als Legende aufgehört` : wins}`, from: p.from, to: p.to }];
  });
}
