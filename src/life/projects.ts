import { applyEffects, type Effects, type GameState, type Rng } from '../core';
import { advisorTier, book } from './hooks';
import { partnerOf } from './people';
import { percent } from './random';
import { lifeEffectHandlers } from './rules';
import { pickOptions, poolIndex, type MarketPrompt } from './prompts';
import type { LifeContent } from './types';
import { clamp, clone, formatMoney, hasFlag, life, log, withRng } from './util';
import { tr } from '../i18n';

/*
 * Lebensprojekte (Reiter ✨ Projekte): eigener Zoo, Casino, Sammlung und Museum, Bewegung, Filmregie,
 * Motorsport, Geheimdienst. Jedes Projekt ist ein eigenes Modul und meldet sich hier an (registerProjectKind).
 *
 * Dieses Modul bündelt, was alle gemeinsam haben:
 * - Projekt-Momente: Entscheidungen aus den Inhaltsdateien (content/de/projects-*.json → moments). Höchstens eine
 *   pro Jahr über alle Projekte, Chance 30 % + 12 % je weiterem laufenden Projekt (max. 60 %). Gleiche Momente
 *   frühestens nach 5 Jahren wieder, jede Wiederholung zählt nur noch 35 %, höchstens dreimal im Leben.
 *   Jede Antwort mit Zufall zeigt ihre Chance. Die Chance ist echt: genau so wird gewürfelt.
 *   Wertproben: 50 % + (Wert − min) / 50, begrenzt auf 8 % bis 92 % (wie in Szenen und Ruhm-Momenten).
 *   Antworten mit adv erscheinen nur mit angestelltem Berater; jede Stufe über 1 bringt 10 Prozentpunkte.
 *   Unbeantwortet gilt beim nächsten Altern defaultIndex.
 *   Projekte können einen Moment fällig stellen (due: Wahl, Krieg) und Chancen selbst rechnen (odds).
 * - Gewinne auszahlen: Überschüsse eines Projekts gehen nach 25 % Steuer aufs Konto (wie Ausschüttungen der Firma),
 *   Verluste zahlt man aus dem Ersparten.
 */

export const PROJECT_TAX = 0.25;
const COOLDOWN = 5;
const REPEAT_DAMPING = 0.35;
const MAX_REPEATS = 3;

export type Fx = Record<string, unknown> & { money?: number; effects?: Effects };

export interface ProjectOption {
  label: string;
  hint?: string;
  /** Reines Glück (0 bis 1). */
  chance?: number;
  /** Wertprobe. */
  check?: { stat: 'smarts' | 'looks' | 'fitness' | 'health' | 'happiness'; min: number };
  /** Chance rechnet das Projekt aus (ProjectKind.odds), z. B. { "wahl": 0.1 }. */
  odds?: Record<string, number>;
  /** Nur mit angestelltem Berater dieser Art (advisors.json). */
  adv?: string;
  /** Nur, wenn die Bedingung passt (gleiche Schlüssel wie when). */
  when?: Record<string, unknown>;
  ok: Fx;
  fail?: Fx;
  reply: string;
  replyFail?: string;
}

export interface ProjectMomentDef {
  id: string;
  emoji: string;
  title: string;
  text: string[];
  weight?: number;
  when?: Record<string, unknown>;
  /** Grundbetrag als Vielfaches von ProjectKind.amount (für {betrag} und money in den Folgen). */
  amount?: number;
  options: ProjectOption[];
  defaultIndex: number;
}

export interface ProjectKind {
  id: string;
  emoji: string;
  name: string;
  /** Ein Satz für die Kachel, solange das Projekt noch nicht läuft. */
  pitch: string;
  minAge: number;
  order: number;
  /** Statuszeile der Kachel, null = noch nicht begonnen. */
  status: (state: GameState) => string | null;
  /** Läuft gerade (dann kommen Momente). */
  active: (state: GameState) => boolean;
  /** Projekt-eigene Bedingungen in when. undefined = Schlüssel unbekannt. */
  when?: (state: GameState, key: string, value: unknown) => boolean | undefined;
  /** Projekt-eigene Folgen. Rückgabe: Zusatztext für den Lebenslauf. */
  fx?: (state: GameState, key: string, value: unknown, rng: Rng, amount: number, data: Record<string, number | string>, content: LifeContent) => string | void;
  /** Grundbetrag für Momente in Landeswährung (z. B. ein Zehntel des Jahresumsatzes). */
  amount?: (state: GameState) => number;
  /** Projekt liegt in einem anderen Reiter (z. B. Wohnen): Die Kachel springt dorthin. */
  jump?: string;
  /** Platzhalter in Momenttexten ({projekt}, {tier} …). */
  fill?: (state: GameState, text: string, data: Record<string, number | string>) => string;
  /** Kontext beim Erzeugen eines Moments (z. B. welches Tier). */
  context?: (state: GameState, def: ProjectMomentDef, rng: Rng) => Record<string, number | string>;
  /** Chance einer Antwort mit odds, abhängig von der Lage des Projekts. */
  odds?: (state: GameState, odds: Record<string, number>) => number;
  /** Fälliger Moment (z. B. Wahl, Krieg). Kommt beim Jahreswechsel sicher und vor den gewürfelten. */
  due?: (state: GameState) => string | undefined;
  /** Aufschlag auf die Jahreschance, wenn das Projekt läuft. */
  boost?: number;
  moments: ProjectMomentDef[];
}

const KINDS: ProjectKind[] = [];

export function registerProjectKind(kind: ProjectKind) {
  const i = KINDS.findIndex((k) => k.id === kind.id);
  if (i >= 0) KINDS[i] = kind;
  else KINDS.push(kind);
  KINDS.sort((a, b) => a.order - b.order);
}

export function projectKinds(): ProjectKind[] {
  return KINDS;
}

export function projectKind(id: string): ProjectKind | undefined {
  return KINDS.find((k) => k.id === id);
}

export interface ProjectsData {
  prompt: MarketPrompt | null;
  momentAges: Record<string, number>;
  momentCounts: Record<string, number>;
}

export function projects(state: GameState): ProjectsData {
  const l = life(state) as { projects?: ProjectsData };
  l.projects ??= { prompt: null, momentAges: {}, momentCounts: {} };
  return l.projects;
}

function peek(state: GameState): ProjectsData | undefined {
  return (state.extra.life as { projects?: ProjectsData } | undefined)?.projects;
}

export function projectPrompt(state: GameState): MarketPrompt | null {
  return peek(state)?.prompt ?? null;
}

// ---------------------------------------------------------------------------
// Geld

/** Jahresergebnis eines Projekts aufs Konto: Gewinn nach Steuer, Verlust voll. Gibt den Nettobetrag zurück. */
export function payProject(state: GameState, key: string, profit: number): number {
  const p = Math.round(profit);
  if (p > 0) {
    const tax = Math.round(p * PROJECT_TAX);
    state.character.money += p - tax;
    book(state, key, p);
    book(state, 'steuer', -tax);
    return p - tax;
  }
  state.character.money += p;
  book(state, key, p);
  return p;
}

/** Kauf oder Ausgabe für ein Projekt (Konto, Jahresbilanz). false, wenn das Geld fehlt. */
export function spend(state: GameState, key: string, amount: number, allowDebt = false): boolean {
  const a = Math.round(amount);
  if (!allowDebt && state.character.money < a) return false;
  state.character.money -= a;
  book(state, key, -a);
  return true;
}

/** Runde Beträge für die Anzeige (2 gültige Stellen). */
export function niceAmount(v: number): number {
  if (v <= 0) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(v)) - 1));
  return Math.round(v / mag) * mag;
}

// ---------------------------------------------------------------------------
// Momente

const STAT_NAME: Record<string, string> = { smarts: tr`Intelligenz`, looks: tr`Aussehen`, happiness: tr`Glück`, fitness: tr`Fitness`, health: tr`Gesundheit` };

export function projectOptionChance(state: GameState, o: ProjectOption, kind?: ProjectKind): number | null {
  if (o.odds) return clamp(kind?.odds?.(state, o.odds) ?? 0.5, 0.03, 0.95);
  const adv = o.adv ? Math.max(0, advisorTier(state, o.adv) - 1) * 0.1 : 0;
  if (o.check) return clamp(0.5 + (state.character.stats[o.check.stat] - o.check.min) / 50 + adv, 0.08, 0.92);
  if (o.chance !== undefined) return clamp(o.chance + adv, 0.02, 0.95);
  return null;
}

/** Allgemeine Bedingungen, danach die des Projekts. Unbekannte Schlüssel gelten als nicht erfüllt. */
function fits(state: GameState, kind: ProjectKind, when: Record<string, unknown> | undefined): boolean {
  if (!when) return true;
  const ch = state.character;
  for (const [key, v] of Object.entries(when)) {
    let ok: boolean | undefined;
    switch (key) {
      case 'minAge': ok = ch.age >= Number(v); break;
      case 'maxAge': ok = ch.age <= Number(v); break;
      case 'flag': ok = (Array.isArray(v) ? v : [v]).every((f) => hasFlag(state, String(f))); break;
      case 'noFlag': ok = !(Array.isArray(v) ? v : [v]).some((f) => hasFlag(state, String(f))); break;
      case 'partner': ok = !!partnerOf(state) === !!v; break;
      case 'minStat': ok = Object.entries(v as Record<string, number>).every(([s, m]) => ch.stats[s as 'smarts'] >= m); break;
      default: ok = kind.when?.(state, key, v);
    }
    if (!ok) return false;
  }
  return true;
}

function visibleOptions(state: GameState, kind: ProjectKind, def: ProjectMomentDef): number[] {
  return def.options.map((o, i) => ((o.adv && advisorTier(state, o.adv) <= 0) || !fits(state, kind, o.when) ? -1 : i)).filter((i) => i >= 0);
}

function fillText(state: GameState, kind: ProjectKind, text: string, data: Record<string, number | string>): string {
  const money = Number(data.amount) || 0;
  let t = text
    .replace(/\{partner\}/g, partnerOf(state)?.firstName ?? tr`deiner Begleitung`)
    .replace(/\{name\}/g, state.character.firstName)
    .replace(/\{betrag\}/g, formatMoney(money, state));
  if (kind.fill) t = kind.fill(state, t, data);
  return t;
}

function makePrompt(state: GameState, kind: ProjectKind, def: ProjectMomentDef, rng: Rng): MarketPrompt {
  const amount = def.amount ? niceAmount((kind.amount?.(state) ?? 0) * def.amount) : 0;
  const idx = pickOptions(state, `${kind.id}/${def.id}`, def.options, visibleOptions(state, kind, def), def.defaultIndex);
  const data: Record<string, number | string> = { ...(kind.context?.(state, def, rng) ?? {}), amount, idx: idx.join(',') };
  return {
    kind: `projekt:${kind.id}:${def.id}`,
    emoji: def.emoji,
    title: fillText(state, kind, def.title, data),
    text: fillText(state, kind, rng.pick(def.text), data),
    options: idx.map((i) => {
      const o = def.options[i];
      const p = projectOptionChance(state, o, kind);
      const by = o.check ? STAT_NAME[o.check.stat] : undefined;
      return {
        label: fillText(state, kind, o.label, data),
        ...(p !== null ? { chance: percent(p) } : {}),
        ...(o.hint || by ? { hint: o.hint ? fillText(state, kind, o.hint, data) : tr`Hängt an ${by}` } : {}),
      };
    }),
    defaultIndex: Math.max(0, idx.indexOf(def.defaultIndex)),
    data,
  };
}

function findMoment(promptKind: string): { kind: ProjectKind; def: ProjectMomentDef } | null {
  const [, kindId, id] = promptKind.split(':');
  const kind = projectKind(kindId);
  const def = kind?.moments.find((m) => m.id === id);
  return kind && def ? { kind, def } : null;
}

/** Folgen anwenden: money (× Grundbetrag), effects (wie in Ereignissen), Rest an das Projekt. */
export function applyProjectFx(state: GameState, content: LifeContent, kind: ProjectKind, fx: Fx | undefined, rng: Rng, amount: number, data: Record<string, number | string> = {}): string[] {
  if (!fx) return [];
  const notes: string[] = [];
  for (const [key, v] of Object.entries(fx)) {
    if (key === 'money') {
      const m = Math.round(Number(v) * amount);
      state.character.money += m;
      book(state, kind.id, m);
    } else if (key === 'effects') applyEffects(state, v as Effects, rng, lifeEffectHandlers(content));
    else {
      const note = kind.fx?.(state, key, v, rng, amount, data, content);
      if (note) notes.push(note);
    }
  }
  return notes;
}

function resolve(state: GameState, content: LifeContent, rng: Rng, index: number): string {
  const pd = peek(state);
  const p = pd?.prompt;
  if (!pd || !p) return '';
  pd.prompt = null;
  const found = findMoment(p.kind);
  if (!found) return '';
  const { kind, def } = found;
  const o = def.options[poolIndex(p, index)];
  if (!o) return '';
  const chance = projectOptionChance(state, o, kind);
  const ok = chance === null ? true : rng.chance(chance);
  const amount = Number(p.data.amount) || 0;
  const extra = applyProjectFx(state, content, kind, ok ? o.ok : (o.fail ?? o.ok), rng, amount, p.data);
  const reply = fillText(state, kind, ok ? o.reply : (o.replyFail ?? o.reply), p.data);
  return [`${def.emoji} ${reply}`, ...extra].join(' ');
}

/** Spieler beantwortet den offenen Projekt-Moment. */
export function answerProjectPrompt(state: GameState, content: LifeContent, index: number) {
  const next = clone(state);
  if (!projectPrompt(next)) throw new Error('Gerade steht keine Entscheidung an.');
  const text = withRng(next, (rng) => resolve(next, content, rng, index));
  if (text) log(next, text);
  return { state: next, success: true, text };
}

/** Einen bestimmten Moment öffnen (z. B. direkt nach einer Aktion). Ersetzt keinen offenen. */
export function openProjectMoment(state: GameState, rng: Rng, kindId: string, id: string): boolean {
  const kind = projectKind(kindId);
  const def = kind?.moments.find((m) => m.id === id);
  const pd = projects(state);
  if (!kind || !def || pd.prompt) return false;
  pd.momentAges[id] = state.character.age;
  pd.momentCounts[id] = (pd.momentCounts[id] ?? 0) + 1;
  pd.prompt = makePrompt(state, kind, def, rng);
  return true;
}

/** Jahreslauf: offene Entscheidung mit Standard auflösen, vielleicht eine neue würfeln. */
export function yearProjects(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const pd = peek(state);
  if (pd?.prompt) {
    const text = resolve(state, content, rng, pd.prompt.defaultIndex);
    if (text) log(state, text, age);
  }
  if (!state.character.alive || hasFlag(state, 'inHaft')) return;
  const active = KINDS.filter((k) => k.active(state));
  if (!active.length) return;
  for (const kind of active) {
    const id = kind.due?.(state);
    if (id && openProjectMoment(state, rng, kind.id, id)) return;
  }
  const boost = Math.max(0, ...active.map((k) => k.boost ?? 0));
  if (!rng.chance(Math.min(0.6 + boost / 2, 0.3 + boost + 0.12 * (active.length - 1)))) return;
  const p = projects(state);
  const pool: { kind: ProjectKind; def: ProjectMomentDef; w: number }[] = [];
  for (const kind of active) {
    for (const def of kind.moments) {
      if ((def.weight ?? 1) <= 0) continue;
      if (age - (p.momentAges[def.id] ?? -99) < COOLDOWN) continue;
      if ((p.momentCounts[def.id] ?? 0) >= MAX_REPEATS) continue;
      if (!fits(state, kind, def.when)) continue;
      if (!visibleOptions(state, kind, def).length) continue;
      pool.push({ kind, def, w: (def.weight ?? 1) * Math.pow(REPEAT_DAMPING, p.momentCounts[def.id] ?? 0) });
    }
  }
  if (!pool.length) return;
  const pick = pool[rng.weightedIndex(pool.map((x) => x.w))];
  p.momentAges[pick.def.id] = age;
  p.momentCounts[pick.def.id] = (p.momentCounts[pick.def.id] ?? 0) + 1;
  p.prompt = makePrompt(state, pick.kind, pick.def, rng);
}

/** Für Tests: einen bestimmten Moment erzwingen (ersetzt einen offenen). */
export function forceProjectMoment(state: GameState, kindId: string, id: string): GameState {
  const next = clone(state);
  projects(next).prompt = null;
  const ok = withRng(next, (rng) => openProjectMoment(next, rng, kindId, id));
  if (!ok) throw new Error(`Unbekannter Moment "${kindId}:${id}".`);
  return next;
}

/** Passt der Moment gerade? (Tests) */
export function projectMomentFits(state: GameState, kindId: string, id: string): boolean {
  const kind = projectKind(kindId);
  const def = kind?.moments.find((m) => m.id === id);
  return !!kind && !!def && fits(state, kind, def.when) && visibleOptions(state, kind, def).length > 0;
}

// ---------------------------------------------------------------------------
// Übersicht für den Reiter

export interface ProjectTile {
  id: string;
  emoji: string;
  name: string;
  status: string | null;
  /** Läuft gerade und bringt eigene Entscheidungen mit. */
  active: boolean;
  pitch: string;
  locked: string | null;
  jump?: string;
}

export function projectTiles(state: GameState): ProjectTile[] {
  const age = state.character.age;
  return KINDS.map((k) => ({
    id: k.id,
    emoji: k.emoji,
    name: k.name,
    status: k.status(state),
    active: k.active(state),
    pitch: k.pitch,
    locked: age < k.minAge ? tr`ab ${k.minAge}` : null,
    ...(k.jump ? { jump: k.jump } : {}),
  }));
}
