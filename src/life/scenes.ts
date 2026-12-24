import { pickPool, SHOWN, type GameState, type Rng, type StatKey } from '../core';
import { employerChance, endJob, hire, jobDef, jobOffers, pickEmployer, screeningChance, STAT_LABEL } from './career';
import { addPerson, datingAges, formatLifeText, partnerOf, people, playerGender, type Gender } from './people';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { afterSceneClosed, courtSceneChance, finishCourt, finishInterrogation, finishParole, interrogationChance, paroleChance } from './justice';
import { escaped } from './crime';
import { closePitch } from './business-finance';
import { costFactor } from './hooks';
import { tr } from '../i18n';

/*
 * Szenen: kleine interaktive Situationen mit mehreren Fragen hintereinander, z. B. ein Bewerbungsgespräch.
 * Fragen und Antworten liegen in content/de/scenes.json, Start und Ausgang je Art hier.
 *
 * Rechenweg:
 * - Jede Antwort gibt Punkte (score). Antworten mit Wertprobe (check) oder Glück (chance) würfeln:
 *   Erfolg gibt pass, Misserfolg fail. Chance einer Wertprobe: 50 % + (Wert − min) / 50, begrenzt auf 8 % bis 92 %.
 * - Leistung = Punkte relativ zu den möglichen Punkten der gestellten Fragen (0 bis 1). Während der Szene
 *   zählen offene Fragen als Durchschnitt, deshalb startet die Anzeige bei 50 %.
 * - Jede Art rechnet die Leistung in eine Erfolgschance um (siehe KINDS). Bei 50 % Leistung entspricht sie
 *   dem bisherigen Sofortergebnis, damit die Balance gleich bleibt. Gute Antworten heben sie deutlich.
 */

export type SceneKind = 'interview' | 'date' | 'raise' | 'court' | 'license' | 'party' | 'escape' | 'pitch' | 'verhoer' | 'anhoerung' | 'debate' | 'presse' | 'klage' | 'coup' | 'nacht' | 'unfug' | 'hochzeit' | 'adoption' | 'gruender' | 'beirat' | 'klinik' | 'tour' | 'auftrag' | 'gipfel';

type Range = { min?: number; max?: number };

/** Wann eine Frage oder Antwort vorkommt. */
export interface SceneWhen {
  /** Branche der Szene (Bewerbung: Zielbranche, sonst aktueller Job). */
  sectors?: string[];
  jobs?: string[];
  minAge?: number;
  maxAge?: number;
  flags?: string[];
  notFlags?: string[];
  /** Spieler-Geschlecht. */
  gender?: Gender;
  stats?: Partial<Record<StatKey, Range>>;
  /** Mindestguthaben in deutschen Euro. */
  money?: number;
  /** Werte im Szenenkontext, z. B. { "level": { "min": 2 } }. */
  ctx?: Record<string, Range>;
  hasPartner?: boolean;
  /** Nur in diesen Ländern (Ländercode des Wohnorts). */
  countries?: string[];
  /** 18+: Figur und Gegenüber volljährig, Schalter an (volljaehrig.ts). */
  adult?: boolean;
  /** Mindestens einer dieser Wesenszüge (wesen.ts). */
  wesen?: string | string[];
}

export interface SceneChoiceDef {
  label: string;
  when?: SceneWhen;
  score?: number;
  /** Wertprobe: Erfolg hängt vom Wert ab. */
  check?: { stat: StatKey; min: number };
  /** Reines Glück (0 bis 1). */
  chance?: number;
  pass?: number;
  fail?: number;
  reply: string;
  replyFail?: string;
  /** Kosten in deutschen Euro (regional umgerechnet). */
  cost?: number;
  stats?: Partial<Record<StatKey, number>>;
  statsFail?: Partial<Record<StatKey, number>>;
  /** Zahlen im Szenenkontext erhöhen (z. B. Gehaltsaufschlag). */
  ctx?: Record<string, number>;
  ctxFail?: Record<string, number>;
  /** Szene endet nach dieser Antwort. */
  end?: boolean;
  endFail?: boolean;
}

export interface SceneStepDef {
  id: string;
  group: string;
  text: string;
  when?: SceneWhen;
  weight?: number;
  choices: SceneChoiceDef[];
}

export interface SceneDef {
  kind: SceneKind;
  title: string;
  emoji: string;
  /** Gesichter der Gegenseite, je nach Stimmung von schlecht bis gut. */
  moods: string[];
  /** Ablauf: je Eintrag eine Frage aus einer der Gruppen. */
  flow: string[][];
  steps: SceneStepDef[];
}

export interface SceneState {
  kind: SceneKind;
  steps: string[];
  index: number;
  score: number;
  lo: number;
  hi: number;
  ctx: Record<string, number | string>;
  last?: { label: string; reply: string; delta: number; roll?: { p: number; ok: boolean }; before: number };
  result?: { text: string; emoji: string; good: boolean };
  /** Chance beim Start, für den Vergleich in der Anzeige. */
  startChance: number;
  /** Je Frage die gezogenen Antworten (Index in choices), wenn die Frage einen Pool hat. */
  picks?: Record<string, number[]>;
}

export const STAT_ICON: Record<StatKey, string> = { happiness: '😊', smarts: '🧠', looks: '✨', health: '❤️', fitness: '💪' };

const sceneDef = (content: LifeContent, kind: SceneKind) => {
  const d = content.scenes?.find((s) => s.kind === kind);
  if (!d) throw new Error(`Szene "${kind}" fehlt in den Inhalten.`);
  return d;
};

export function currentScene(state: GameState): SceneState | undefined {
  return (state.extra.life as { scene?: SceneState } | undefined)?.scene ?? undefined;
}

function ctxNum(sc: SceneState, key: string): number {
  const v = sc.ctx[key];
  return typeof v === 'number' ? v : 0;
}

function sceneSector(state: GameState, content: LifeContent, sc: SceneState | { ctx: Record<string, number | string> }): string {
  if (typeof sc.ctx.sector === 'string') return sc.ctx.sector;
  const j = life(state).job;
  return j ? jobDef(content, j.id)?.sector ?? '' : '';
}

type SceneCheck = (state: GameState, value: unknown, personId?: string) => boolean;
const whenChecks: Partial<Record<keyof SceneWhen, SceneCheck>> = {};
/** Prüfung für einen Schlüssel in "when" aus einem anderen Modul. */
export function registerSceneWhen(key: keyof SceneWhen, fn: SceneCheck) {
  whenChecks[key] = fn;
}

function meets(state: GameState, content: LifeContent, sc: { ctx: Record<string, number | string> }, w: SceneWhen | undefined): boolean {
  if (!w) return true;
  const ch = state.character;
  if (w.sectors && !w.sectors.includes(sceneSector(state, content, sc))) return false;
  if (w.jobs && !w.jobs.includes(String(sc.ctx.jobId ?? life(state).job?.id ?? ''))) return false;
  if (w.minAge !== undefined && ch.age < w.minAge) return false;
  if (w.maxAge !== undefined && ch.age > w.maxAge) return false;
  if (w.flags && !w.flags.every((f) => ch.flags.includes(f))) return false;
  if (w.notFlags && w.notFlags.some((f) => ch.flags.includes(f))) return false;
  if (w.gender && playerGender(state) !== w.gender) return false;
  if (w.hasPartner !== undefined && !!partnerOf(state) !== w.hasPartner) return false;
  if (w.countries && !w.countries.includes(world.countryId(state))) return false;
  if (w.money !== undefined && ch.money < world.localPrice(state, w.money)) return false;
  for (const [k, r] of Object.entries(w.stats ?? {}) as [StatKey, Range][]) {
    if (r.min !== undefined && ch.stats[k] < r.min) return false;
    if (r.max !== undefined && ch.stats[k] > r.max) return false;
  }
  for (const [k, r] of Object.entries(w.ctx ?? {})) {
    const v = Number(sc.ctx[k] ?? 0);
    if (r.min !== undefined && v < r.min) return false;
    if (r.max !== undefined && v > r.max) return false;
  }
  const personId = typeof sc.ctx.personId === 'string' ? sc.ctx.personId : undefined;
  return (['adult', 'wesen'] as const).every((k) => w[k] === undefined || !!whenChecks[k]?.(state, w[k], personId));
}

/** Erfolgschance einer Antwort mit Wertprobe oder Glück, sonst null. */
export function choiceOddsOf(state: GameState, c: SceneChoiceDef): number | null {
  if (c.check) return clamp(0.5 + (state.character.stats[c.check.stat] - c.check.min) / 50, 0.08, 0.92);
  if (c.chance !== undefined) return c.chance;
  return null;
}

function choiceRange(c: SceneChoiceDef): [number, number] {
  const base = c.score ?? 0;
  if (c.check || c.chance !== undefined) {
    const a = base + (c.pass ?? 0);
    const b = base + (c.fail ?? 0);
    return [Math.min(a, b), Math.max(a, b)];
  }
  return [base, base];
}

type SceneExtrasFn = (state: GameState, sc: SceneState, stepId: string) => SceneChoiceDef[];
type SceneOpenFn = (state: GameState, sc: SceneState) => void;
const extraFns: SceneExtrasFn[] = [];
const openFns: SceneOpenFn[] = [];
/** Zusätzliche Antworten aus anderen Modulen (z. B. Berater in advisors.ts), hinten angehängt. */
export function registerSceneExtras(fn: SceneExtrasFn) {
  extraFns.push(fn);
}
type SceneBlockFn = (state: GameState, label: string) => boolean;
let blockFn: SceneBlockFn | undefined;
/** Sperrt Antworten in der Anzeige (Chaos-Modus: gelogene Antworten). */
export function registerSceneBlock(fn: SceneBlockFn) {
  blockFn = fn;
}
/** Beim Start einer Szene den Kontext anpassen (z. B. Bonus durch Coach oder Hobby). */
export function registerSceneOpen(fn: SceneOpenFn) {
  openFns.push(fn);
}

const affordable = (state: GameState, c: SceneChoiceDef) => !c.cost || state.character.money >= world.localPrice(state, c.cost);

function visibleChoices(state: GameState, content: LifeContent, sc: SceneState, step: SceneStepDef): SceneChoiceDef[] {
  const picked = sc.picks?.[step.id];
  const pool = picked ? picked.map((i) => step.choices[i]).filter((c) => !!c) : step.choices;
  const ok = (c: SceneChoiceDef) => meets(state, content, sc, c.when) && affordable(state, c);
  let base = pool.filter(ok);
  // Passt keine der gezogenen Antworten (z. B. alle kosten Geld, das Konto ist leer), dann aus allen Antworten wählen.
  if (!base.length && picked) base = step.choices.filter(ok).slice(0, Math.max(2, picked.length));
  const extras = extraFns.flatMap((fn) => fn(state, sc, step.id)).filter((c) => meets(state, content, sc, c.when));
  return extras.length ? [...base, ...extras] : base;
}

/** Leistung 0 bis 1. Offene Fragen zählen als Durchschnitt (je Frage 5 Punkte Spanne). */
export function scenePerformance(sc: SceneState): number {
  const open = Math.max(0, sc.steps.length - sc.index) * 5;
  const span = sc.hi - sc.lo + open;
  return span > 0 ? clamp((sc.score - sc.lo + open / 2) / span, 0, 1) : 0.5;
}

// ---------------------------------------------------------------------------
// Arten: Erfolgschance und Ausgang

export interface KindDef {
  /** Beschriftung der Chance in der Anzeige. */
  label: string;
  chance: (state: GameState, sc: SceneState, perf: number) => number;
  finish: (state: GameState, content: LifeContent, sc: SceneState, perf: number, rng: Rng) => { text: string; emoji: string; good: boolean };
}

const KINDS: Record<string, KindDef> = {
  pitch: {
    label: tr`Chance auf den Deal`,
    // Gleiche Formel wie pitchChance (business-finance.ts): Grundchance der Runde und Firmenbonus stehen im Kontext.
    chance: (_s, sc, perf) => clamp(ctxNum(sc, 'base') * (0.3 + 1.4 * perf) + ctxNum(sc, 'firmBonus') + ctxNum(sc, 'bonus'), 0.03, 0.95),
    finish: (state, content, sc, perf, rng) => closePitch(state, content, sc.ctx, perf, rng),
  },
  interview: {
    label: tr`Chance auf Zusage`,
    chance: (_s, sc, perf) => clamp(ctxNum(sc, 'base') * (0.3 + 1.4 * perf) + ctxNum(sc, 'bonus'), 0.02, 0.97),
    finish: (state, content, sc, perf, rng) => {
      const job = jobDef(content, String(sc.ctx.jobId));
      const p = KINDS.interview.chance(state, sc, perf);
      const where = sc.ctx.employer ? tr` bei ${sc.ctx.employerEmoji ?? ''} ${sc.ctx.employer}`.replace('  ', ' ') : '';
      if (!job || !rng.chance(p)) {
        const text = perf < 0.3 ? tr`Absage${where}. Das Gespräch war wohl nichts.` : perf < 0.6 ? tr`Absage${where}. Knapp daneben, sie haben sich für jemand anderen entschieden.` : tr`Absage${where}, obwohl es richtig gut lief. Pech gehabt.`;
        log(state, text);
        return { text, emoji: perf < 0.3 ? '🙈' : '📭', good: false };
      }
      const employer = content.employers.find((e) => e.id === sc.ctx.employerId);
      const text = hire(state, content, job, ctxNum(sc, 'level'), employer, 1 + ctxNum(sc, 'salary'));
      return { text, emoji: '🎉', good: true };
    },
  },
  date: {
    label: tr`Chance auf ein zweites Date`,
    chance: (s, sc, perf) => clamp(0.12 + 0.8 * perf + (s.character.stats.looks - 50) / 300 + ctxNum(sc, 'bonus'), 0.03, 0.95),
    finish: (state, _content, sc, perf, rng) => {
      const pd = people(state);
      const p = pd.list.find((x) => x.id === sc.ctx.personId);
      if (!p) return { text: tr`Das Date ist vorbei.`, emoji: '🌙', good: false };
      if (!rng.chance(KINDS.date.chance(state, sc, perf))) {
        pd.list = pd.list.filter((x) => x.id !== p.id);
        const text = perf < 0.25 ? tr`${p.firstName} hat dich auf allen Kanälen blockiert.` : perf < 0.55 ? tr`${p.firstName} schreibt: „Du bist echt nett, aber …“` : tr`${p.firstName} zieht leider in eine andere Stadt. Schade, es hat gefunkt.`;
        log(state, text);
        addStat(state, 'happiness', perf < 0.25 ? -4 : -1);
        return { text, emoji: perf < 0.25 ? '🚫' : '💨', good: false };
      }
      const current = partnerOf(state);
      if (current && current.id !== p.id) return { text: tr`Du bist ja schon vergeben.`, emoji: '😬', good: false };
      p.role = 'partner';
      p.temp = false;
      p.bond = clamp(Math.round(45 + perf * 35), 0, 100);
      setFlag(state, 'inBeziehung', true);
      addStat(state, 'happiness', 8);
      const text = tr`Es hat gefunkt! Du bist jetzt mit ${p.firstName} zusammen.`;
      log(state, text);
      return { text, emoji: '💘', good: true };
    },
  },
  raise: {
    label: tr`Chance auf mehr Gehalt`,
    chance: (state, sc, perf) => {
      const perfJob = life(state).job?.performance ?? 50;
      return clamp(0.1 + (perfJob - 50) / 60 + (perf - 0.5) * 0.8 + ctxNum(sc, 'bonus'), 0.03, 0.92);
    },
    finish: (state, _content, sc, perf, rng) => {
      const job = life(state).job;
      if (!job) return { text: tr`Das Gespräch ist vorbei.`, emoji: '💼', good: false };
      if (rng.chance(KINDS.raise.chance(state, sc, perf))) {
        const pct = Math.max(1, Math.round(2 + perf * 7 + ctxNum(sc, 'pct')));
        const before = job.salary;
        job.salary = Math.min(job.maxSalary ?? Infinity, Math.round(job.salary * (1 + pct / 100)));
        const real = Math.round(((job.salary - before) / before) * 100);
        const text = real > 0 ? tr`Gehaltserhöhung um ${real} %! Neues Gehalt: ${formatMoney(job.salary, state)}.` : tr`Ja, aber mehr gibt deine Stufe nicht her. Für mehr brauchst du eine Beförderung.`;
        if (ctxNum(sc, 'bonusPay') > 0) state.character.money += Math.round((job.salary * ctxNum(sc, 'bonusPay')) / 100);
        log(state, text);
        return { text, emoji: '💶', good: real > 0 };
      }
      job.performance = clamp(job.performance - 3, 0, 100);
      if (ctxNum(sc, 'bluff') > 0 && rng.chance(0.35)) {
        endJob(state, 'entlassen');
        const text = tr`„Dann nehmen Sie das andere Angebot doch an.“ Du bist deinen Job los.`;
        log(state, text);
        addStat(state, 'happiness', -8);
        return { text, emoji: '🚪', good: false };
      }
      const text = perf < 0.3 ? tr`Abgelehnt. Und die Stimmung im Büro ist jetzt eher frostig.` : tr`Abgelehnt. „Nächstes Jahr reden wir nochmal.“`;
      log(state, text);
      return { text, emoji: '🙅', good: false };
    },
  },
  court: {
    label: tr`Chance auf Freispruch`,
    chance: (s, sc, perf) => courtSceneChance(s, sc, perf),
    finish: (state, content, sc, perf, rng) => finishCourt(state, content, sc, perf, rng),
  },
  verhoer: {
    label: tr`Chance, ohne Anklage freizukommen`,
    chance: (s, sc, perf) => interrogationChance(s, sc, perf),
    finish: (state, content, sc, perf, rng) => finishInterrogation(state, content, sc, perf, rng),
  },
  anhoerung: {
    label: tr`Chance auf vorzeitige Entlassung`,
    chance: (s, sc, perf) => paroleChance(s, sc, perf),
    finish: (state, content, sc, perf, rng) => finishParole(state, content, sc, perf, rng),
  },
  license: {
    label: tr`Chance zu bestehen`,
    chance: (_s, sc, perf) => clamp(0.08 + perf * 1.0 + ctxNum(sc, 'bonus'), 0.04, 0.97),
    finish: (state, _content, sc, perf, rng) => {
      if (rng.chance(KINDS.license.chance(state, sc, perf))) {
        setFlag(state, 'fuehrerschein', true);
        addStat(state, 'happiness', 6);
        const text = tr`Bestanden! ${sc.ctx.speaker} überreicht dir den Führerschein. Ab jetzt bist du mobil.`;
        log(state, text);
        return { text, emoji: '🚗', good: true };
      }
      addStat(state, 'happiness', -3);
      const text = perf < 0.3 ? tr`Durchgefallen. ${sc.ctx.speaker} hat sich die ganze Fahrt am Türgriff festgehalten.` : tr`Durchgefallen, knapp. Nächstes Jahr klappt es bestimmt.`;
      log(state, text);
      return { text, emoji: '🚧', good: false };
    },
  },
  party: {
    label: tr`Partylaune`,
    chance: (_s, sc, perf) => clamp(perf + ctxNum(sc, 'bonus'), 0, 1),
    finish: (state, content, sc, perf, rng) => {
      const parts: string[] = [];
      addStat(state, 'happiness', Math.round(perf * 10 - 2));
      if (ctxNum(sc, 'hangover') > 0) {
        addStat(state, 'health', -ctxNum(sc, 'hangover'));
        parts.push(tr`Der Kater am nächsten Tag ist legendär.`);
      }
      if (ctxNum(sc, 'friend') > 0 && rng.chance(clamp(0.3 + perf * 0.6, 0, 0.95))) {
        const age = state.character.age;
        const f = addPerson(state, content, rng, { role: 'freund', ageRange: [Math.max(14, age - 4), age + 4], origin: 'party', bond: rng.int(45, 70) });
        parts.push(tr`Du hast ${f.firstName} kennengelernt. Ihr bleibt in Kontakt.`);
      }
      if (ctxNum(sc, 'flirt') > 0 && !partnerOf(state) && state.character.age >= 16 && rng.chance(clamp(0.15 + perf * 0.4, 0, 0.7))) {
        const age = state.character.age;
        const gender = people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f');
        const p = addPerson(state, content, rng, { role: 'partner', gender, ageRange: datingAges(age, 4), origin: 'party', bond: rng.int(45, 65), work: true });
        setFlag(state, 'inBeziehung', true);
        parts.push(tr`Aus dem Flirt mit ${p.firstName} wird mehr. Ihr seid zusammen!`);
      }
      if (ctxNum(sc, 'police') > 0) {
        const fine = world.localPrice(state, 150);
        state.character.money -= fine;
        parts.push(tr`Die Polizei verteilt Bußgelder. Dich kostet es ${formatMoney(fine, state)}.`);
      }
      const head = perf >= 0.75 ? tr`Was für eine Nacht! Darüber redet man noch Jahre.` : perf >= 0.45 ? tr`Eine gute Party.` : perf >= 0.2 ? tr`Naja. Du bist früh nach Hause gegangen.` : tr`Ein Abend zum Vergessen. Leider erinnern sich alle.`;
      const text = [head, ...parts].join(' ');
      log(state, text);
      return { text, emoji: perf >= 0.75 ? '🪩' : perf >= 0.45 ? '🎉' : '🫠', good: perf >= 0.45 };
    },
  },
  escape: {
    label: tr`Fluchtchance`,
    chance: (s, sc, perf) => clamp(0.01 + perf * 0.22 + s.character.stats.fitness / 1000 + ctxNum(sc, 'bonus'), 0.02, 0.45),
    finish: (state, _content, sc, perf, rng) => {
      const vars = (life(state).vars ??= {});
      if (rng.chance(KINDS.escape.chance(state, sc, perf))) {
        escaped(state);
        const text = tr`Du bist draußen! Ab jetzt lebst du auf der Flucht.`;
        log(state, text);
        return { text, emoji: '🏃', good: true };
      }
      vars.haftBis = (vars.haftBis ?? state.character.age) + 2;
      vars.haftJahre = (vars.haftJahre ?? 0) + 2;
      vars.haftGesamt = (vars.haftGesamt ?? 0) + 2;
      vars.fuehrung = (vars.fuehrung ?? 0) - 1;
      const pr = (life(state).justice?.prison);
      if (pr) pr.prep = 0;
      const text = tr`Geschnappt. Zwei Jahre mehr und ein Eintrag in die Akte.`;
      log(state, text);
      return { text, emoji: '🚨', good: false };
    },
  },
};

/** Weitere Szenenarten aus anderen Modulen (z. B. Politik: TV-Duell, Pressekonferenz). */
export function registerSceneKind(kind: SceneKind, def: KindDef) {
  KINDS[kind] = def;
}

function kindOf(kind: SceneKind): KindDef {
  const k = KINDS[kind];
  if (!k) throw new Error(`Szenenart "${kind}" ist nicht registriert.`);
  return k;
}

// ---------------------------------------------------------------------------
// Ablauf

/** Startet eine Szene im übergebenen Zustand (verändert ihn direkt). */
export function openScene(state: GameState, content: LifeContent, rng: Rng, kind: SceneKind, ctx: Record<string, number | string> = {}): SceneState {
  const def = sceneDef(content, kind);
  const sc: SceneState = { kind, steps: [], index: 0, score: 0, lo: 0, hi: 0, ctx: { ...ctx }, startChance: 0 };
  for (const fn of openFns) fn(state, sc);
  if (!sc.ctx.speaker) {
    const g = rng.chance(0.5) ? 'f' : 'm';
    sc.ctx.speaker = `${g === 'f' ? tr`Frau` : tr`Herr`} ${rng.pick(content.names.lastNames)}`;
  }
  // Date: Branche und Beruf des Gegenübers stehen im Kontext (Fragen können sich darauf beziehen).
  if (kind === 'date' && typeof sc.ctx.personId === 'string') {
    const p = people(state).list.find((x) => x.id === sc.ctx.personId);
    sc.ctx.sector = p?.sector ?? 'keiner';
    if (p?.occupation) sc.ctx.occupation = p.occupation;
    sc.ctx.olderBy = p?.ageOffset ?? 0;
  }
  // Zuletzt gestellte Fragen kommen deutlich seltener dran, damit sich Dates und Gespräche nicht wiederholen.
  const seenAll = (life(state).sceneSeen ??= {});
  const seen = new Set(seenAll[kind] ?? []);
  for (const slot of def.flow) {
    const pool = def.steps.filter((s) => slot.includes(s.group) && !sc.steps.includes(s.id) && meets(state, content, sc, s.when));
    if (!pool.length) continue;
    const step = pool[rng.weightedIndex(pool.map((s) => (s.weight ?? 1) * (s.when?.sectors || s.when?.jobs || s.when?.countries ? 4 : 1) * (seen.has(s.id) ? 0.08 : 1)))];
    sc.steps.push(step.id);
  }
  // Gedächtnis: etwa die letzten drei Szenen dieser Art.
  seenAll[kind] = [...sc.steps, ...(seenAll[kind] ?? []).filter((id) => !sc.steps.includes(id))].slice(0, def.flow.length * 3);
  sc.startChance = kindOf(kind).chance(state, sc, 0.5);
  life(state).scene = sc;
  drawAnswers(state, content, sc);
  return sc;
}

/** Antworten, die den Verlauf ändern (Schluss machen, gestehen, verraten, Vergleich): Von jeder Richtung steht immer eine da. */
function turnOf(c: SceneChoiceDef): string | undefined {
  if (c.end) return 'ende';
  const key = ['deal', 'confess', 'snitch', 'noWinNoFee'].find((k) => c.ctx?.[k] !== undefined);
  return key && `${key}${c.ctx![key]}`;
}

/** Zieht die sichtbaren Antworten für die Frage, die jetzt dran ist (erst dann stehen alle Bedingungen fest). */
function drawAnswers(state: GameState, content: LifeContent, sc: SceneState) {
  const step = sc.result ? undefined : stepOf(content, sc);
  if (!step || step.choices.length <= SHOWN) return;
  const open = step.choices.map((c, i) => ({ c, i })).filter(({ c }) => meets(state, content, sc, c.when) && affordable(state, c));
  (sc.picks ??= {})[step.id] = pickPool(state, `s:${sc.kind}/${step.id}`, open.map(({ c, i }) => ({ i, zweig: turnOf(c), besonders: !!c.when })));
}

function stepOf(content: LifeContent, sc: SceneState): SceneStepDef | undefined {
  const id = sc.steps[sc.index];
  return id ? sceneDef(content, sc.kind).steps.find((s) => s.id === id) : undefined;
}

function sceneText(state: GameState, sc: SceneState, text: string): string {
  const t = text
    .replace(/\{sprecher\}/g, String(sc.ctx.speaker ?? tr`Jemand`))
    .replace(/\{stelle\}/g, String(sc.ctx.title ?? tr`die Stelle`))
    .replace(/\{firma\}/g, String(sc.ctx.employer ?? sc.ctx.firma ?? life(state).job?.employer ?? tr`die Firma`))
    .replace(/\{tat\}/g, String(sc.ctx.crime ?? tr`die Tat`))
    .replace(/\{gericht\}/g, String(sc.ctx.court ?? tr`Gericht`))
    .replace(/\{gegner\}/g, String(sc.ctx.opponent ?? tr`die Gegenseite`))
    .replace(/\{streitwert\}/g, String(sc.ctx.claimText ?? ''))
    .replace(/\{anstalt\}/g, String(sc.ctx.prison ?? tr`Haftanstalt`))
    .replace(/\{investor\}/g, String(sc.ctx.investor ?? tr`die Investoren`))
    .replace(/\{runde\}/g, String(sc.ctx.roundName ?? tr`die Runde`))
    .replace(/\{beruf\}/g, String(sc.ctx.occupation ?? sc.ctx.title ?? ''));
  return formatLifeText(typeof sc.ctx.personId === 'string' ? { ...state, subjectId: sc.ctx.personId } : state, t);
}

export interface SceneChoiceView {
  index: number;
  label: string;
  /** Erfolgschance einer Probe, sonst null. */
  odds: number | null;
  /** Emoji des geprüften Werts (🎲 bei reinem Glück). */
  oddsIcon?: string;
  oddsLabel?: string;
  cost?: number;
  /** Von einer Sonderregel gesperrt. */
  blocked?: boolean;
}

export interface SceneView {
  kind: SceneKind;
  title: string;
  emoji: string;
  mood: string;
  speaker: string;
  /** Gegenüber, wenn es eine Person aus dem eigenen Leben ist. */
  personId?: string;
  /** Leistung bisher, 0 bis 1: Stimmung des Gegenübers. */
  perf: number;
  /** Aktuelle Frage, null wenn die Szene vorbei ist. */
  text: string | null;
  choices: SceneChoiceView[];
  step: number;
  steps: number;
  chanceLabel: string;
  chance: number;
  startChance: number;
  last?: SceneState['last'];
  result?: SceneState['result'];
}

export function sceneView(state: GameState, content: LifeContent): SceneView | null {
  const sc = currentScene(state);
  if (!sc) return null;
  const def = sceneDef(content, sc.kind);
  const perf = scenePerformance(sc);
  const step = sc.result ? undefined : stepOf(content, sc);
  const moods = def.moods;
  const mood = moods[Math.min(moods.length - 1, Math.floor(perf * moods.length))];
  const open = step ? visibleChoices(state, content, sc, step) : [];
  const blocked = open.map((c) => !!blockFn?.(state, c.label));
  const free = blocked.includes(false);
  return {
    kind: sc.kind,
    title: String(sc.ctx.sceneTitle ?? def.title),
    emoji: def.emoji,
    mood,
    speaker: String(sc.ctx.speaker ?? ''),
    ...(typeof sc.ctx.personId === 'string' ? { personId: sc.ctx.personId } : {}),
    perf,
    text: step ? sceneText(state, sc, step.text) : null,
    choices: open.map((c, index) => {
      const odds = choiceOddsOf(state, c);
      return {
        index,
        label: sceneText(state, sc, c.label),
        odds,
        ...(odds !== null ? { oddsIcon: c.check ? STAT_ICON[c.check.stat] : '🎲', oddsLabel: c.check ? STAT_LABEL[c.check.stat] : tr`Zufall` } : {}),
        ...(c.cost ? { cost: world.localPrice(state, c.cost) } : {}),
        ...(blocked[index] && free ? { blocked: true } : {}),
      };
    }),
    step: Math.min(sc.index + 1, sc.steps.length),
    steps: sc.steps.length,
    chanceLabel: kindOf(sc.kind).label,
    chance: kindOf(sc.kind).chance(state, sc, perf),
    startChance: sc.startChance,
    last: sc.last,
    result: sc.result,
  };
}

/** Antwort wählen. Nach der letzten Frage steht das Ergebnis fest. */
export function answerScene(state: GameState, content: LifeContent, choiceIndex: number): GameState {
  const sc0 = currentScene(state);
  if (!sc0 || sc0.result) throw new Error('Gerade läuft keine Szene.');
  const next = clone(state);
  const sc = currentScene(next)!;
  const step = stepOf(content, sc);
  if (!step) throw new Error('Szene ohne Frage.');
  const choices = visibleChoices(next, content, sc, step);
  const c = choices[choiceIndex];
  if (!c) throw new Error('Diese Antwort gibt es nicht.');

  withRng(next, (rng) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of choices) {
      const [a, b] = choiceRange(x);
      lo = Math.min(lo, a);
      hi = Math.max(hi, b);
    }
    const before = kindOf(sc.kind).chance(next, sc, scenePerformance(sc));
    sc.lo += lo;
    sc.hi += hi;
    if (c.cost) next.character.money -= world.localPrice(next, c.cost);
    const p = choiceOddsOf(next, c);
    const ok = p === null ? true : rng.chance(p);
    const delta = (c.score ?? 0) + (p === null ? 0 : ok ? c.pass ?? 0 : c.fail ?? 0);
    sc.score += delta;
    const stats = ok ? c.stats : c.statsFail ?? c.stats;
    for (const [k, v] of Object.entries(stats ?? {}) as [StatKey, number][]) addStat(next, k, v);
    for (const [k, v] of Object.entries((ok ? c.ctx : c.ctxFail) ?? {})) sc.ctx[k] = (Number(sc.ctx[k]) || 0) + v;
    sc.last = {
      label: sceneText(next, sc, c.label),
      reply: sceneText(next, sc, ok ? c.reply : c.replyFail ?? c.reply),
      delta,
      before,
      ...(p !== null ? { roll: { p, ok } } : {}),
    };
    sc.index += 1;
    if (ok ? c.end : c.endFail ?? c.end) sc.index = sc.steps.length;
    if (sc.index >= sc.steps.length) {
      // Übersprungene Fragen zählen als mittelmäßig, damit ein früher Abbruch nicht automatisch perfekt ist.
      sc.result = kindOf(sc.kind).finish(next, content, sc, scenePerformance({ ...sc, index: sc.steps.length }), rng);
    }
  });
  drawAnswers(next, content, sc);
  return next;
}

/** Ergebnis gelesen: Szene schließen. Mit content kann eine Folgeszene starten (Anklage nach dem Verhör). */
export function closeScene(state: GameState, content?: LifeContent): GameState {
  if (!currentScene(state)) return state;
  const next = clone(state);
  delete life(next).scene;
  afterSceneClosed(next, content);
  return next;
}

/**
 * Szene ohne Spieler zu Ende spielen (Simulation, Tests oder wenn trotzdem weitergespielt wird).
 * "best" wählt die Antwort mit dem höchsten Erwartungswert, "random" eine zufällige.
 */
export function autoScene(state: GameState, content: LifeContent, mode: 'best' | 'random' | 'first' = 'random', pick?: (n: number) => number): GameState {
  let s = state;
  let guard = 0;
  while (currentScene(s) && !currentScene(s)!.result && guard++ < 20) {
    const sc = currentScene(s)!;
    const step = stepOf(content, sc);
    if (!step) break;
    const choices = visibleChoices(s, content, sc, step);
    if (!choices.length) break;
    let i = 0;
    if (mode === 'best') {
      const ev = choices.map((c) => {
        const p = choiceOddsOf(s, c);
        return (c.score ?? 0) + (p === null ? 0 : p * (c.pass ?? 0) + (1 - p) * (c.fail ?? 0)) - (c.cost ? 0.5 : 0);
      });
      i = ev.indexOf(Math.max(...ev));
    } else if (mode === 'random') i = pick ? pick(choices.length) : withRng(s, (rng) => rng.int(0, choices.length - 1));
    s = answerScene(s, content, i);
  }
  return closeScene(s, content);
}

/** Effekt für Ereignisse: { "scene": "license" } oder { "scene": { "kind": "date", ... } }. */
export function sceneEffect(content: LifeContent) {
  return (state: GameState, value: unknown, rng: Rng) => {
    const v = typeof value === 'string' ? { kind: value } : (value as { kind: SceneKind; [k: string]: unknown });
    const ctx: Record<string, number | string> = {};
    for (const [k, x] of Object.entries(v)) if (k !== 'kind' && (typeof x === 'number' || typeof x === 'string')) ctx[k] = x;
    if (v.kind === 'date') {
      // Die beteiligte Person ist das Date. Ohne Person wird eine neue angelegt.
      const subj = state.subjectId && people(state).list.find((p) => p.id === state.subjectId);
      if (subj && (subj.role === 'bekannt' || subj.temp)) ctx.personId = subj.id;
      else ctx.personId = newDatePerson(state, content, rng).id;
    }
    openScene(state, content, rng, v.kind as SceneKind, ctx);
  };
}

function newDatePerson(state: GameState, content: LifeContent, rng: Rng) {
  const age = state.character.age;
  const gender = people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f');
  return addPerson(state, content, rng, {
    role: 'bekannt',
    gender,
    ageRange: datingAges(age, 5),
    origin: 'dating',
    temp: true,
    work: true,
  });
}

// ---------------------------------------------------------------------------
// Einstiege aus der UI (je einmal pro Jahr, wie die Sofort-Varianten)

export interface SceneStart {
  state: GameState;
  success: boolean;
  text: string;
}

/**
 * Bewerbung mit Gespräch: Zuerst entscheiden die Unterlagen über die Einladung (screeningChance),
 * dann das Gespräch als Szene. Bei mittelmäßigem Gespräch ist die Gesamtchance wie bei applyForJob.
 */
export function startApplication(state: GameState, content: LifeContent, jobId: string): SceneStart {
  const offer = jobOffers(state, content).find((o) => o.job.id === jobId);
  if (!offer) throw new Error(`Unbekannter Job "${jobId}".`);
  if (!offer.eligible) return { state, success: false, text: offer.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push(`bewerbung:${jobId}`);
  const text = withRng(next, (rng) => {
    const employer = pickEmployer(content, offer.job, rng);
    const total = employerChance(offer.chance, employer);
    const invite = screeningChance(total);
    const where = employer ? tr` bei ${employer.emoji} ${employer.name}` : '';
    if (!rng.chance(invite)) return tr`Absage ohne Gespräch${where}. Deine Unterlagen haben nicht überzeugt.`;
    openScene(next, content, rng, 'interview', {
      jobId,
      level: offer.level,
      title: offer.title,
      sector: offer.job.sector,
      base: total / invite,
      ...(employer ? { employerId: employer.id, employer: employer.name, employerEmoji: employer.emoji, prestige: employer.prestige } : {}),
    });
    return tr`Einladung zum Vorstellungsgespräch als ${offer.title}${where}!`;
  });
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

/** Date statt Sofort-Partnersuche: erst ein Match, dann das Date als Szene. */
export function startDate(state: GameState, content: LifeContent, via: 'ausgehen' | 'app'): SceneStart {
  const ch = state.character;
  if (ch.age < 16) return { state, success: false, text: tr`Dafür bist du noch zu jung.` };
  if (partnerOf(state)) return { state, success: false, text: tr`Du bist schon vergeben.` };
  if (life(state).actionsThisYear.includes('dating')) return { state, success: false, text: tr`Dieses Jahr hast du schon gesucht.` };
  const next = clone(state);
  life(next).actionsThisYear.push('dating');
  const text = withRng(next, (rng) => {
    const appeal = ch.stats.looks * 0.6 + ch.stats.happiness * 0.25 + Math.min(100, Math.max(0, ch.money / 1000)) * 0.15;
    const match = clamp(0.35 + appeal / 140 - (ch.age > 50 ? 0.15 : 0), 0.1, 0.95);
    if (!rng.chance(match)) return via === 'app' ? tr`Viel geswiped, kein Match. Morgen vielleicht.` : tr`Ein netter Abend, aber niemand hat dich angesprochen.`;
    const p = newDatePerson(next, content, rng);
    openScene(next, content, rng, 'date', { personId: p.id, via });
    return via === 'app' ? tr`Match mit ${p.firstName}! Ihr trefft euch auf ein erstes Date.` : tr`Du kommst mit ${p.firstName} ins Gespräch. Ihr verabredet euch.`;
  });
  log(next, text);
  return { state: next, success: !!currentScene(next), text };
}

/** Gehaltsgespräch als Szene. */
export function openRaiseTalk(state: GameState, content: LifeContent): SceneStart {
  const l = life(state);
  if (!l.job) throw new Error('Du hast keinen Job.');
  if (l.actionsThisYear.includes('job:gehalt')) return { state, success: false, text: tr`Dieses Jahr schon gefragt.` };
  if (l.job.salary >= (l.job.maxSalary ?? Infinity)) return { state, success: false, text: tr`Mehr ist auf deiner Stufe nicht drin. Dafür brauchst du eine Beförderung.` };
  const next = clone(state);
  life(next).actionsThisYear.push('job:gehalt');
  const boss = people(next).list.find((p) => p.alive && p.role === 'chef');
  withRng(next, (rng) => openScene(next, content, rng, 'raise', boss ? { personId: boss.id, speaker: `${boss.firstName} ${boss.lastName}` } : {}));
  return { state: next, success: true, text: tr`Termin beim Chef. Jetzt gilt es.` };
}

export const LICENSE_COST = 2800;

export function licenseOption(state: GameState): { eligible: boolean; reason?: string; cost: number } {
  const ch = state.character;
  // Eltern zahlen mit (elternhilfe.ts): costFactor < 1.
  const cost = Math.round(world.localPrice(state, LICENSE_COST) * costFactor(state, 'fuehrerschein'));
  if (hasFlag(state, 'fuehrerschein')) return { eligible: false, reason: tr`Hast du schon.`, cost };
  if (ch.age < 17) return { eligible: false, reason: tr`Ab 17.`, cost };
  if (hasFlag(state, 'inHaft')) return { eligible: false, reason: tr`Nicht aus der Haft.`, cost };
  if (life(state).actionsThisYear.includes('fuehrerschein')) return { eligible: false, reason: tr`Dieses Jahr schon versucht.`, cost };
  if (ch.money < cost) return { eligible: false, reason: tr`Kostet ${formatMoney(cost, state)}.`, cost };
  return { eligible: true, cost };
}

/** Führerscheinprüfung als Szene. */
export function startLicense(state: GameState, content: LifeContent): SceneStart {
  const o = licenseOption(state);
  if (!o.eligible) return { state, success: false, text: o.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push('fuehrerschein');
  next.character.money -= o.cost;
  withRng(next, (rng) => openScene(next, content, rng, 'license'));
  return { state: next, success: true, text: o.cost > 0 ? tr`Fahrschule bezahlt (${formatMoney(o.cost, next)}). Heute ist Prüfung.` : tr`Deine Eltern haben die Fahrschule bezahlt. Heute ist Prüfung.` };
}

export function partyOption(state: GameState): { eligible: boolean; reason?: string } {
  if (state.character.age < 14) return { eligible: false, reason: tr`Ab 14.` };
  if (hasFlag(state, 'inHaft')) return { eligible: false, reason: tr`Nicht aus der Haft.` };
  if (life(state).actionsThisYear.includes('party')) return { eligible: false, reason: tr`Dieses Jahr schon gefeiert.` };
  return { eligible: true };
}

/** Auf eine Party gehen. */
export function startParty(state: GameState, content: LifeContent): SceneStart {
  const o = partyOption(state);
  if (!o.eligible) return { state, success: false, text: o.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  life(next).actionsThisYear.push('party');
  withRng(next, (rng) => openScene(next, content, rng, 'party'));
  return { state: next, success: true, text: tr`Ab auf die Party!` };
}

/** Ausbruch als Szene. */
export function startEscape(state: GameState, content: LifeContent): SceneStart {
  if (!hasFlag(state, 'inHaft')) throw new Error('Du bist nicht in Haft.');
  if (life(state).actionsThisYear.includes('ausbruch')) return { state, success: false, text: tr`Dieses Jahr schon versucht.` };
  const next = clone(state);
  life(next).actionsThisYear.push('ausbruch');
  const prep = life(next).justice?.prison?.prep ?? 0;
  withRng(next, (rng) => openScene(next, content, rng, 'escape', { bonus: prep * 0.06, prep }));
  return { state: next, success: true, text: tr`Der Plan steht. Heute Nacht.` };
}

