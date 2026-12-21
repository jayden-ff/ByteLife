import type { GameState, Rng } from '../core';
import weltlageRaw from '../content/de/weltlage.json';
import { localize, tr } from '../i18n';
import { endJob, jobDef } from './career';
import { ownCareer, registerContactBonus, registerHouseholdCost, registerTravelBlock, registerYearHook, runDismissalHooks } from './hooks';
import { registerLifeCondition } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, hasFlag, life, log } from './util';
import { world } from './world';

/*
 * Weltlage: Etwa alle zehn Jahre verändert ein großes Ereignis für ein bis drei Jahre das ganze Spiel
 * (Pandemie, Teuerung, KI-Umbruch, Weltturnier …). Nie laufen zwei zugleich. Zustand in life.weltlage.
 *
 * Die Wirkungen stehen als Zahlen in content/de/weltlage.json, die Ereignisse dazu in events-weltlage.json
 * (Bedingung weltlage). Das erste Ereignis einer Lage hat ein sehr hohes Gewicht und kommt deshalb gleich im ersten Jahr.
 * Echte Kriege, Politiker und Krankheiten kommen nicht vor.
 */

export interface WeltlageDef {
  id: string;
  emoji: string;
  title: string;
  /** Was sich gerade ändert (Lebenslauf am Anfang). */
  hint: string;
  /** Hinweis auf der Hauptansicht, höchstens etwa 30 Zeichen. */
  short: string;
  /** Lebenslauf am Ende. */
  end: string;
  /** Dauer in Jahren. */
  years: number[];
  weight: number;
  /** Thema, zu dem der Hinweis führt. */
  topic: string;
  /** Mehrkosten als Anteil der einfachen Lebenshaltung. */
  living?: number;
  /** Feste Mehrkosten im Jahr in deutschen Euro. */
  cost?: number;
  /** Faktor auf Bewerbungschancen je Sektor, "*" für alle übrigen. */
  jobs?: Record<string, number>;
  /** Gehaltsplus pro Jahr in Prozent je Sektor. */
  salary?: Record<string, number>;
  /** Risiko pro Jahr, den Job zu verlieren, je Sektor. Gute Leistung halbiert es. */
  layoff?: Record<string, number>;
  /** Risiko pro Jahr, krank zu werden. */
  illness?: number;
  noTravel?: boolean;
  notIn?: string[];
}

/** Liegt in life.weltlage. Reines JSON. */
export interface WeltlageData {
  id: string | null;
  /** Lebensjahr, in dem die Lage begonnen hat. */
  since: number;
  /** Letztes Lebensjahr der Lage. */
  until: number;
  /** Schon erlebte Lagen, die letzte zuletzt. */
  seen: string[];
}

export const WELTLAGEN = localize(weltlageRaw).weltlagen as unknown as WeltlageDef[];

/** Ab diesem Alter, mit so vielen ruhigen Jahren dazwischen und dieser Chance pro Jahr. Ergibt etwa alle zehn Jahre eine Lage. */
const FIRST_AGE = 6;
const QUIET_YEARS = 3;
const START_CHANCE = 0.18;

const data = (state: GameState): WeltlageData | undefined => (state.extra.life as LifeData | undefined)?.weltlage;

/** Die laufende Weltlage oder undefined. */
export function weltlage(state: GameState): (WeltlageDef & { since: number; until: number }) | undefined {
  const d = data(state);
  const def = d?.id ? WELTLAGEN.find((w) => w.id === d.id) : undefined;
  return def && { ...def, since: d!.since, until: d!.until };
}

const bySector = (map: Record<string, number> | undefined, sector: string | undefined) => map?.[sector ?? ''] ?? map?.['*'];

/** Startet eine Lage im Lebensjahr age. */
export function startWeltlage(state: GameState, rng: Rng, id: string, age: number) {
  const def = WELTLAGEN.find((w) => w.id === id);
  if (!def) throw new Error(`Unbekannte Weltlage "${id}".`);
  const l = life(state);
  l.weltlage = { id, since: age, until: age + rng.int(def.years[0], def.years[1]) - 1, seen: [...(l.weltlage?.seen ?? []), id] };
  log(state, tr`${def.emoji} ${def.title}: ${def.hint}`, age);
}

registerYearHook((state, content, rng, age) => {
  const d = data(state);
  if (d?.id && age > d.until) {
    const def = WELTLAGEN.find((w) => w.id === d.id);
    d.id = null;
    if (def) log(state, `${def.emoji} ${def.end}`, age);
  }
  const now = weltlage(state);
  if (now) return affect(state, content, rng, age, now);
  if (age < FIRST_AGE || (d && age - d.until <= QUIET_YEARS) || !rng.chance(START_CHANCE)) return;
  const country = world.countryId(state);
  const options = WELTLAGEN.filter((w) => w.id !== d?.seen.at(-1) && !w.notIn?.includes(country));
  // Schon Erlebtes kommt seltener noch einmal.
  const idx = rng.weightedIndex(options.map((w) => w.weight * Math.pow(0.3, d?.seen.filter((x) => x === w.id).length ?? 0)));
  if (idx < 0) return;
  startWeltlage(state, rng, options[idx].id, age);
  affect(state, content, rng, age, weltlage(state)!);
});

function affect(state: GameState, content: LifeContent, rng: Rng, age: number, w: WeltlageDef) {
  if (w.illness && age >= 6 && rng.chance(w.illness)) {
    // Wer schon angeschlagen oder älter ist, trägt mehr davon.
    const hard = age >= 65 || state.character.stats.health < 40;
    addStat(state, 'health', -(hard ? rng.int(8, 14) : rng.int(3, 6)));
    log(state, hard ? tr`${w.emoji} Es hat dich schlimm erwischt. Du brauchst Wochen, bis du wieder auf den Beinen bist.` : tr`${w.emoji} Es hat dich erwischt. Nach einer Woche Suppe geht es wieder.`, age);
  }
  const job = life(state).job;
  if (!job || hasFlag(state, 'inHaft') || ownCareer(job.id)) return;
  const sector = jobDef(content, job.id)?.sector;
  const plus = bySector(w.salary, sector);
  if (plus) job.salary = Math.round(Math.min(Math.max(job.salary, job.maxSalary ?? Infinity), job.salary * (1 + plus / 100)));
  const risk = bySector(w.layoff, sector);
  if (risk && rng.chance(job.performance >= 60 ? risk / 2 : risk)) {
    const { title } = job;
    runDismissalHooks(state, job, age);
    endJob(state, 'entlassen');
    addStat(state, 'happiness', -8);
    log(state, tr`${w.emoji} ${w.title}: Deine Stelle als ${title} fällt weg.`, age);
  }
}

registerContactBonus((state, sector) => bySector(weltlage(state)?.jobs, sector) ?? 1);

registerHouseholdCost((state, age) => {
  const w = weltlage(state);
  if (!w || age < 18) return 0;
  return Math.round((w.living ?? 0) * world.livingCost(state) + world.localPrice(state, w.cost ?? 0));
}, 'weltlage');

registerTravelBlock((state) => {
  const w = weltlage(state);
  return w?.noTravel ? tr`Reisen geht gerade nicht (${w.title}).` : undefined;
});

/** Es läuft diese Weltlage: Id oder { id, first: true } nur für ihr erstes Jahr. */
registerLifeCondition('weltlage', (state, v) => {
  const want = typeof v === 'string' ? { id: v } : (v as { id: string; first?: boolean });
  const w = weltlage(state);
  return w?.id === want.id && (want.first === undefined || (w.since === state.character.age) === want.first);
});
