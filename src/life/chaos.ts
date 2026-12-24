/*
 * Chaos-Modus: ein Leben mit einer verrückten Sonderregel, freiwillig beim Anlegen gewählt. Regeln und Sprüche: content/de/chaos.json,
 * eigene Ereignisse: events-chaos.json (Gewicht 0, Id chaos_<regel>_…, eingeplant von planEvent).
 * Ohne Regel passiert hier nichts, normale Leben behalten ihren Seed-Zufall. Im Leben des Tages gibt es nie eine Regel.
 */
import raw from '../content/de/chaos.json';
import {
  applyEffects, availableChoiceIndexes, checkConditions, choose, conditionContext, drawEvent, formatText, isEligible, kill, openEvent, Rng, STAT_KEYS,
  type Conditions, type Effects, type EventCatalog, type GameState, type Outcome,
} from '../core';
import { german, localize, numberLocale, tr } from '../i18n';
import { registerAlbum, registerCheck, registerMetric } from '../meta/registry';
import { getCountry, localPrice, world } from '../world';
import { canWork, hire, pickEmployer, STAT_LABEL } from './career';
import { ownCareer, registerBodyAge, registerDismissalHook, registerFameSource, registerHeirHook, registerIncome, registerTextWords, registerYearHook } from './hooks';
import { effectScore } from './odds';
import { addPerson, formatLifeText, living, personAge, playerGender, type Role } from './people';
import { lifeConditionHandlers, lifeEffectHandlers } from './rules';
import { answerScene, currentScene, registerSceneBlock, sceneView, type SceneView } from './scenes';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hash, jahre, life, log, niceMoney, setFlag, withRng } from './util';
import { jahr } from './zeit';

export type ChaosId = 'ehrlich' | 'huhn' | 'jung' | 'konto' | 'termin' | 'orakel' | 'jobs' | 'wuerfel' | 'doppelt' | 'pech' | 'star' | 'show';

export interface ChaosRule {
  id: ChaosId;
  emoji: string;
  title: string;
  /** Was die Regel bedeutet (Auswahl und Steckbrief). */
  desc: string;
  /** Vorstellung zu Beginn, mit Namen und Zahlen dieses Lebens. */
  start: string;
}

export interface ChaosData {
  id: ChaosId;
  /** Noch nicht vorgestellt: zufall zeigt vorher die Walze. */
  neu?: 'wahl' | 'zufall';
  /** Name von Huhn oder Star. */
  name?: string;
  /** Alter, in dem es endet (termin, jung), und der Tag im Jahr (1 bis 365). */
  ziel?: number;
  tag?: number;
  /** Zähler der Regel: Entscheidungen des Huhns, Wahrheiten, Berufe, Wendungen, abgewendete Tode. */
  n?: number;
  /** Davon gut ausgegangen (Huhn). */
  gut?: number;
  /** Verpufftes oder mit Pech verdientes Geld in Landeswährung. */
  geld?: number;
  /** Einschaltquote 0 bis 100 (show). */
  quote?: number;
  /** Alter, in dem zuletzt ein zweites Ereignis kam (doppelt). */
  zweites?: number;
  /** Alter beim letzten eigenen Ereignis. */
  letztes?: number;
  /** Schon gezeigte Sprüche. */
  sprueche?: string[];
}

interface Line {
  id: string;
  text: string;
  conditions?: Conditions;
  effects?: Effects;
  /** Der Spruch braucht eine lebende Person in einer dieser Rollen. */
  person?: Role[];
}
interface AgeLine { id: string; text: string; alter?: number; koerper?: number; gleich?: boolean }

const DATA = localize(raw) as unknown as {
  regeln: ChaosRule[];
  wahrheit: Line[]; star: Line[]; wendung: Line[]; jobs: Line[]; silvester: Line[];
  jung: AgeLine[];
  termin: { id: string; text: string }[];
};
export const CHAOS_RULES = DATA.regeln;

const HENS = ['Berta', 'Gudrun', 'Henriette', 'Agathe', 'Rosalinde', 'Edeltraud', 'Hildegard', 'Walburga'];
const STARS = { f: ['Valentina Glanz', 'Cora Fontaine', 'Mila Morgana'], m: ['Rico Diamant', 'Leander Stolz', 'Dante Valmont'] };

/** Chance, dass das Huhn mitredet. In Szenen seltener, weil dort viele Fragen hintereinander kommen. */
const HEN = 0.34;
const HEN_SCENE = 0.2;
/** Höchstes Glück, wenn man die Zukunft kennt. */
const ORACLE_MAX = 69;
const SHOW_START = 55;
/** Darunter greifen die Autoren ein. */
const SHOW_LOW = 20;

export const chaosOf = (state: GameState): ChaosData | undefined => (state.extra.life as LifeData | undefined)?.chaos;
const rule = (id: string) => CHAOS_RULES.find((r) => r.id === id);
export const chaosRule = (state: GameState): ChaosRule | undefined => rule(chaosOf(state)?.id ?? '');
const is = (state: GameState, id: ChaosId) => chaosOf(state)?.id === id;

// --- Beginn ----------------------------------------------------------------

/** Überraschung: am liebsten eine Regel, die noch in keinem Leben dran war. */
export function randomRule(known: readonly string[], rng = new Rng((Math.random() * 2 ** 32) >>> 0)): ChaosId {
  const fresh = CHAOS_RULES.filter((r) => !known.includes(r.id));
  return rng.pick(fresh.length ? fresh : CHAOS_RULES).id;
}

/** Legt die Regel fest. content fehlt bei Erben: Dann kommt niemand Neues zur Welt. */
export function startChaos(state: GameState, id: string, neu: ChaosData['neu'], content?: LifeContent) {
  const def = rule(id);
  if (!def) return;
  // Eigener Zufall, damit das übrige Leben bei gleichem Seed gleich beginnt.
  const rng = new Rng((state.seed ^ hash(`chaos:${id}`)) >>> 0);
  const ch = state.character;
  const c: ChaosData = { id: def.id, neu };
  life(state).chaos = c;
  setFlag(state, 'chaos', true);
  if (id === 'huhn') c.name = rng.pick(HENS);
  if (id === 'star') c.name = rng.pick(STARS[playerGender(state)]);
  if (id === 'show') c.quote = SHOW_START;
  if (id === 'termin' || id === 'jung') {
    const [min, max] = id === 'jung' ? [78, 88] : [31, 97];
    // Zwei Würfe gemittelt: meistens ein normales Alter, sehr früh oder spät bleibt möglich.
    c.ziel = Math.max(ch.age + 6, Math.round((rng.int(min, max) + rng.int(min, max)) / 2));
    c.tag = rng.int(1, 365);
  }
  if (id === 'jung' && ch.age < 40) {
    ch.stats.fitness = Math.min(ch.stats.fitness, 14);
    ch.stats.looks = Math.min(ch.stats.looks, 18);
    ch.stats.health = Math.min(ch.stats.health, 48);
  }
  if (id === 'doppelt' && ch.age === 0 && content) {
    const twin = addPerson(state, content, rng, { role: 'geschwister', age: 0, origin: 'familie', lastName: ch.lastName, bond: rng.int(75, 95) });
    log(state, tr`👯 Du kommst nicht allein: ${twin.firstName} folgt vier Minuten später. Ab jetzt kommt alles doppelt.`, 0);
    return;
  }
  log(state, tr`${def.emoji} Deine Sonderregel: ${def.title}.`);
}

/** Vorstellung der Regel, mit dem Huhn, dem Star oder dem Datum dieses Lebens. */
export const chaosIntro = (state: GameState): string => formatLifeText(state, chaosRule(state)?.start ?? '');
export function chaosSeen(state: GameState): GameState {
  const next = clone(state);
  delete chaosOf(next)!.neu;
  return next;
}

export const deathDay = (state: GameState): string => {
  const c = chaosOf(state);
  return new Date(jahr(state, c?.ziel ?? 0), 0, c?.tag ?? 1).toLocaleDateString(numberLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
};

registerTextWords((state): Record<string, string> => {
  const c = chaosOf(state);
  if (!c) return {};
  const n = c.name ?? '';
  return { huhn: n, star: n, todestag: deathDay(state), ziel: String(c.ziel ?? 0), koerper: String(chaosBody(state, state.character.age)), alter: String(state.character.age) };
});

// Wer weiterspielt, bekommt eine neue Regel. Die alte hat genug angerichtet.
registerHeirHook((old, next) => {
  const c = chaosOf(old);
  if (c) startChaos(next, randomRule([c.id], new Rng((next.seed ^ 0xc4a05) >>> 0)), 'zufall');
});

// --- Körper und Sterben ----------------------------------------------------

function chaosBody(state: GameState, age: number): number {
  const c = chaosOf(state);
  return c?.id === 'jung' ? clamp(c.ziel! - age, 0, 90) : age;
}
registerBodyAge(chaosBody);

/** Natürlicher Tod: Wer einen Termin hat, stirbt nicht vorher (core/game.ts fragt hier nach). */
export const chaosMortality = (state: GameState, chance: number): number => (chaosOf(state)?.ziel === undefined ? chance : 0);

/** Vor dem Abschluss eines Schritts (finishYear): Tod abwenden oder zum Termin eintreten lassen, Obergrenzen einhalten. */
export function chaosGuard(state: GameState) {
  const c = chaosOf(state);
  if (!c) return;
  const ch = state.character;
  const due = c.ziel !== undefined && ch.age >= c.ziel;
  if (!ch.alive) {
    const saved = c.ziel !== undefined ? due || c.id === 'termin' || ch.age < c.ziel - 50 : c.id === 'doppelt' && !c.n;
    if (!saved) return;
    const cause = ch.causeOfDeath ?? '';
    // Die Todeszeile steht immer zuletzt im Lebenslauf.
    ch.log.pop();
    ch.alive = true;
    delete ch.causeOfDeath;
    // Am Tag selbst zählt nur der Termin, egal was sonst noch los war.
    if (due) return chaosGuard(state);
    ch.stats.health = Math.max(30, ch.stats.health);
    c.n = (c.n ?? 0) + 1;
    if (c.id === 'termin') log(state, tr`⏰ Eigentlich war es das (${cause}). Aber dein Termin ist erst am ${deathDay(state)}. Du stehst wieder auf und klopfst dich ab.`);
    else if (c.id === 'jung') log(state, tr`⏪ Fast wärst du gestorben (${cause}). Die Ärzte sagen, für einen Körper von ${chaosBody(state, ch.age)} hältst du dich großartig.`);
    else log(state, tr`👯 Du bist gestorben (${cause}). Das war das erste Mal, und das erste Mal zählt nicht. Beim nächsten Mal schon.`);
    return;
  }
  if (due) {
    state.pendingEvent = null;
    delete life(state).scene;
    const cause = c.id === 'jung' ? tr`eingeschlafen wie ein Baby` : DATA.termin[hash(`${state.seed}:termin`) % DATA.termin.length].text;
    kill(ch, cause);
    log(state, tr`Du bist gestorben (${cause}).`);
    return;
  }
  if (c.id === 'orakel') ch.stats.happiness = Math.min(ORACLE_MAX, ch.stats.happiness);
}

// --- Jahreslauf ------------------------------------------------------------

/** Nächster Spruch einer Liste, der jetzt passt. Schon gezeigte kommen erst wieder, wenn alle dran waren. */
function say(state: GameState, content: LifeContent, rng: Rng, list: Line[], words: Record<string, string> = {}): Line | null {
  const c = chaosOf(state)!;
  const ctx = { state, handlers: lifeConditionHandlers(content) };
  const people = (l: Line) => living(state, ...l.person!).filter((p) => personAge(state, p) >= 4);
  const open = list.filter((l) => checkConditions(l.conditions, state.character, ctx) && (!l.person || people(l).length));
  if (!open.length) return null;
  const seen = (c.sprueche ??= []);
  const fresh = open.filter((l) => !seen.includes(l.id));
  if (!fresh.length) c.sprueche = seen.filter((id) => !open.some((l) => l.id === id));
  const line = rng.pick(fresh.length ? fresh : open);
  c.sprueche!.push(line.id);
  const before = state.subjectId;
  state.subjectId = line.person ? rng.pick(people(line)).id : null;
  const text = Object.entries(words).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, v), line.text);
  // Der Text entsteht vor der Wirkung: Danach heißt der Partner vielleicht schon nicht mehr so.
  log(state, `${rule(c.id)!.emoji} ${formatLifeText(state, text)}`);
  applyEffects(state, line.effects, rng, lifeEffectHandlers(content));
  state.subjectId = before;
  return line;
}

/** Vor dem Jahreswechsel: leeres Konto, eigenes Ereignis einplanen. */
export function chaosNewYear(state: GameState, catalog: EventCatalog, content: LifeContent) {
  const c = chaosOf(state);
  if (!c) return;
  const ch = state.character;
  if (c.id === 'konto' && ch.money > 0) {
    const gone = Math.floor(ch.money);
    ch.money = 0;
    c.geld = (c.geld ?? 0) + gone;
    if (gone >= localPrice(state, 100)) withRng(state, (rng) => say(state, content, rng, DATA.silvester, { betrag: formatMoney(gone, state) }));
  }
  planEvent(state, catalog, c);
}

/** Alle paar Jahre kommt eine Frage, die es nur mit dieser Regel gibt. */
function planEvent(state: GameState, catalog: EventCatalog, c: ChaosData) {
  const ch = state.character;
  const age = ch.age + 1;
  if (age < 5 || (c.letztes !== undefined && age - c.letztes < 5)) return;
  const older = { ...ch, age };
  const ctx = conditionContext(catalog, { ...state, character: older });
  const open = catalog.list.filter((e) => e.id.startsWith(`chaos_${c.id}_`) && isEligible({ ...e, once: true }, older, state.seenEvents, ctx));
  if (!open.length) return;
  withRng(state, (rng) => {
    if (!rng.chance(c.letztes === undefined ? 0.5 : 0.3)) return;
    c.letztes = age;
    (state.scheduled ??= []).unshift({ eventId: rng.pick(open).id, atAge: age });
  });
}

registerYearHook((state, content, rng, age) => {
  const c = chaosOf(state);
  if (!c) return;
  const ch = state.character;
  // Der Jahreslauf rechnet für das neue Alter, die Figur wird erst danach älter.
  const before = ch.age;
  ch.age = age;
  YEAR[c.id]?.(state, content, rng, c);
  ch.age = before;
});

type YearRule = (state: GameState, content: LifeContent, rng: Rng, c: ChaosData) => void;
const YEAR: Partial<Record<ChaosId, YearRule>> = {
  ehrlich(state, content, rng, c) {
    if (state.character.age >= 4 && rng.chance(0.45) && say(state, content, rng, DATA.wahrheit)) c.n = (c.n ?? 0) + 1;
  },
  star(state, content, rng) {
    if (state.character.age >= 6 && rng.chance(0.45)) say(state, content, rng, DATA.star);
  },
  show(state, content, rng, c) {
    c.quote = clamp((c.quote ?? SHOW_START) - 3, 0, 100);
    if (c.quote > SHOW_LOW || state.character.age < 3 || !say(state, content, rng, DATA.wendung)) return;
    c.n = (c.n ?? 0) + 1;
    c.quote = SHOW_START;
  },
  jung(state, content, rng, c) {
    const ch = state.character;
    const { age } = ch;
    const body = chaosBody(state, age);
    // Der Kern zieht ab 30 Fitness und ab 50 Gesundheit ab, das wird hier mehr als ausgeglichen.
    if (body > 12) {
      addStat(state, 'fitness', rng.int(1, 2) + (age > 30 ? 1 : 0));
      addStat(state, 'looks', rng.int(1, 2) + (age > 60 ? 1 : 0));
      addStat(state, 'health', age > 50 || body > 50 ? rng.int(1, 3) : rng.int(0, 1));
    } else {
      addStat(state, 'smarts', -rng.int(2, 4));
      addStat(state, 'happiness', 3);
    }
    const l = life(state);
    const old = (l.illnesses ?? []).filter((i) => age - i.sinceAge >= 2);
    if (body < 45 && old.length && rng.chance(0.3)) {
      const gone = rng.pick(old);
      const name = content.diseases.find((d) => d.id === gone.id)?.name;
      l.illnesses = l.illnesses!.filter((i) => i !== gone);
      if (name) log(state, tr`⏪ Diagnose zurückgenommen: ${name}. Dafür bist du inzwischen zu jung.`);
    }
    const line = DATA.jung.find((x) => (x.alter !== undefined && x.alter === age) || (x.koerper !== undefined && x.koerper === body) || (x.gleich && (body === age || body === age - 1) && !c.sprueche?.includes(x.id)));
    if (!line) return;
    (c.sprueche ??= []).push(line.id);
    log(state, `⏪ ${formatLifeText(state, line.text)}`);
  },
  wuerfel(state, _content, rng) {
    const { stats, age } = state.character;
    if (age < 3) return;
    const old = { ...stats };
    const values = STAT_KEYS.map((k) => old[k]);
    for (let i = values.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [values[i], values[j]] = [values[j], values[i]];
    }
    const min = Math.min(...values);
    const h = STAT_KEYS.indexOf('health');
    if (values[h] === min) [values[h], values[(h + 1) % 5]] = [values[(h + 1) % 5], values[h]];
    STAT_KEYS.forEach((k, i) => { stats[k] = values[i]; });
    const [a, b] = [...STAT_KEYS].sort((x, y) => Math.abs(stats[y] - old[y]) - Math.abs(stats[x] - old[x]));
    log(state, tr`🔀 Neu verteilt: ${STAT_LABEL[a]} ${stats[a]}, ${STAT_LABEL[b]} ${stats[b]}.`);
  },
  jobs(state, content, rng, c) {
    const l = life(state);
    // Wer sich einen eigenen Weg gebaut hat (Sport, Musik, Militär …), bleibt dabei.
    if (state.character.age < 16 || canWork(state) || ownCareer(l.job?.id) || l.politics?.office) return;
    const recent = [l.job?.id, ...l.career.slice(-12).map((x) => x.id)];
    const open = content.jobs.filter((j) => !ownCareer(j.id) && !recent.includes(j.id) && j.levels.length);
    if (!open.length) return;
    const job = rng.pick(open);
    const level = Math.min(job.levels.length - 1, rng.weightedIndex([5, 3, 2, 1]));
    hire(state, content, job, level, pickEmployer(content, job, rng));
    // Ein neuer Job macht sonst jedes Mal glücklich. Beim zwanzigsten legt sich das.
    addStat(state, 'happiness', -4);
    c.n = (c.n ?? 0) + 1;
    state.character.log.pop();
    say(state, content, rng, DATA.jobs);
  },
};

/** Nach dem Jahreswechsel: Regeln, die das fertige Jahr brauchen. */
export function chaosYear(state: GameState, catalog: EventCatalog) {
  const c = chaosOf(state);
  if (!c || !state.character.alive) return;
  if (c.id === 'pech') {
    const fresh = (life(state).illnesses ?? []).filter((i) => i.sinceAge === state.character.age).length;
    if (fresh) luckMoney(state, c, 20000 * fresh, tr`Krank geworden`);
  }
  const open = state.pendingEvent;
  const event = c.id === 'ehrlich' && open ? catalog.byId.get(open.eventId) : undefined;
  if (!event || !open || open.choiceIndexes.some((i) => isLie(event.choices![i].label))) return;
  // Gibt es eine gelogene Antwort, soll man auch sehen, was man nicht sagen kann.
  const lies = availableChoiceIndexes(event, state.character, conditionContext(catalog, state)).filter((i) => isLie(event.choices![i].label));
  if (lies.length && open.choiceIndexes.length > 1) open.choiceIndexes = [...open.choiceIndexes.slice(0, -1), withRng(state, (rng) => rng.pick(lies))];
}

registerFameSource((state) => (is(state, 'star') && state.character.age >= 6 ? Math.min(62, 20 + (state.character.age - 6) * 1.6) : 0));
registerIncome((state, _rng, age) => {
  const c = chaosOf(state);
  return c?.id === 'show' && age >= 12 ? localPrice(state, Math.round(((c.quote ?? 0) ** 2) * 2.4)) : 0;
});
registerDismissalHook((state) => {
  const c = chaosOf(state);
  if (c?.id === 'pech') luckMoney(state, c, 45000, tr`Entlassen worden`);
});

function luckMoney(state: GameState, c: ChaosData, eur: number, why: string) {
  const amount = niceMoney(localPrice(state, eur));
  state.character.money += amount;
  c.geld = (c.geld ?? 0) + amount;
  c.n = (c.n ?? 0) + 1;
  log(state, tr`🍀 ${why}: Das Pech zahlt dir ${formatMoney(amount, state)}.`);
}

// --- Antworten -------------------------------------------------------------

/** Was als Lüge zählt, gelesen am deutschen Text. */
const LIE = /(^|[^a-zäöü])(an|be|vor)?(lüg|geloge|flunker|schwindel|schwindl)|notlüge|behaupt(en|est)|so tun|tu(st)? so,? als|(ab)?leugne|abstreite|streitest .*ab\b|vortäusch|vorgaukel|bluff|ausrede(?!n)|krank ?(melden|spielen|stellen)|(dumm|taub|tot|schlafend|ahnungslos|unwissend) stellen|(dich|euch) als .+ ausgeben|war(st)? (ich|du) nicht|nichts gesehen|falsche[nrms]? (namen?|angaben|pass|bart|adresse|ausweis)|alibi erfinden|ehrenwort/i;
const HONEST = /nicht (mehr )?(lügen|flunkern|schwindeln|abstreiten|leugnen)|ohne zu lügen|zugeben|gestehen|„lüge!|lügendetektor|ehrlich sagen|lügst schlecht/i;
const lieCache = new Map<string, boolean>();
export function isLie(label: string): boolean {
  let v = lieCache.get(label);
  if (v === undefined) {
    const de = german(label);
    v = LIE.test(de) && !HONEST.test(de);
    lieCache.set(label, v);
  }
  return v;
}
registerSceneBlock((state, label) => is(state, 'ehrlich') && isLie(label));

/** Gesperrte Antworten der offenen Frage. Mindestens eine bleibt immer frei. */
export function blockedChoices(state: GameState, catalog: EventCatalog): number[] {
  const p = state.pendingEvent;
  if (!p || !is(state, 'ehrlich')) return [];
  const choices = catalog.byId.get(p.eventId)?.choices ?? [];
  const lies = p.choiceIndexes.filter((i) => isLie(choices[i].label));
  return lies.length < p.choiceIndexes.length ? lies : [];
}

export interface Preview { text: string; good: boolean }
/** Was nach einer Antwort passiert (orakel). Der Zufall hängt am Spielstand, also stimmt die Vorhersage genau. */
export function previewChoice(state: GameState, catalog: EventCatalog, index: number): Preview {
  const r = choose(state, catalog, index);
  return { text: formatText(catalog, { ...state, subjectId: state.pendingEvent?.subjectId ?? null }, r.outcome?.text ?? ''), good: scoreOf(r.outcome) >= 0 };
}

function scoreOf(outcome: Outcome | null): number {
  const e = outcome?.effects;
  if (!e) return 0;
  const local = e.moneyLocal as number | [number, number] | undefined;
  const eur = Array.isArray(local) ? (local[0] + local[1]) / 2 : local ?? 0;
  return effectScore(e) + Math.sign(eur) * Math.min(12, Math.abs(eur) / 400) - (e.fire ? 15 : 0) - (e.breakUp ? 12 : 0) - (typeof e.jail === 'number' ? 25 : 0);
}

const varsOf = (state: GameState) => ({ wild: 0, fies: 0, herz: 0, ...life(state).vars });

/** Antwort auf ein Ereignis mit Sonderregel. text: Hinweis, wenn die Regel eingegriffen hat. */
export function chaosChoose(state: GameState, catalog: EventCatalog, index: number): { state: GameState; text: string | null } {
  const c0 = chaosOf(state);
  if (!c0) return { state: choose(state, catalog, index).state, text: null };
  if (blockedChoices(state, catalog).includes(index)) return { state, text: tr`Du machst den Mund auf, und heraus kommt nichts. Das wäre gelogen.` };

  let from = state;
  let pick = index;
  let text: string | null = null;
  const pending = state.pendingEvent;
  if (c0.id === 'huhn' && pending) {
    from = clone(state);
    withRng(from, (rng) => {
      const others = pending.choiceIndexes.filter((i) => i !== index);
      if (others.length && rng.chance(HEN)) pick = rng.pick(others);
    });
    if (pick !== index) {
      const label = formatText(catalog, { ...from, subjectId: pending.subjectId ?? null }, catalog.byId.get(pending.eventId)!.choices![pick].label);
      text = tr`🐔 ${c0.name} pickt dazwischen: „${label}“`;
      log(from, text);
    }
  }

  const before = varsOf(state);
  const { state: next, outcome } = choose(from, catalog, pick);
  const c = chaosOf(next)!;
  const score = scoreOf(outcome);
  if (pick !== index) {
    c.n = (c.n ?? 0) + 1;
    if (score > 0) c.gut = (c.gut ?? 0) + 1;
  }
  if (c.id === 'pech' && next.character.alive) text = payLuck(next, c, score);
  if (c.id === 'show') {
    const after = varsOf(next);
    const delta = after.wild > before.wild ? 8 : after.fies > before.fies ? 7 : Math.abs(score) >= 12 ? 5 : after.herz > before.herz ? 2 : -3;
    c.quote = clamp((c.quote ?? SHOW_START) + delta, 0, 100);
    text = delta > 0 ? tr`📺 Quote ${c.quote}, plus ${delta}. Das Publikum tobt.` : tr`📺 Quote ${c.quote}, minus ${-delta}. Jemand holt sich ein Brot.`;
  }
  if (c.id === 'doppelt' && next.character.alive) secondEvent(next, catalog, c);
  return { state: next, text };
}

/** pech: Schlechtes bringt Geld, Gutes kostet höchstens ein Zehntel dessen, was da ist. */
function payLuck(state: GameState, c: ChaosData, score: number): string | null {
  const ch = state.character;
  if (score <= -2) {
    const amount = niceMoney(localPrice(state, Math.round(300 * Math.abs(score) ** 1.6)));
    ch.money += amount;
    c.geld = (c.geld ?? 0) + amount;
    c.n = (c.n ?? 0) + 1;
    return tr`🍀 Pech gehabt, zum Glück: ${formatMoney(amount, state)} für dich.`;
  }
  const cost = score < 3 || ch.money <= 0 ? 0 : niceMoney(Math.min(ch.money / 10, localPrice(state, Math.round(45 * score ** 1.3))));
  if (cost < 1) return null;
  ch.money -= cost;
  return tr`🍀 Das lief zu gut: ${formatMoney(cost, state)} weg.`;
}

/** doppelt: Nach der ersten Frage des Jahres kommt gleich eine zweite. */
function secondEvent(state: GameState, catalog: EventCatalog, c: ChaosData) {
  const { character: ch } = state;
  if (state.pendingEvent || life(state).scene || life(state).insel || life(state).decision || c.zweites === ch.age) return;
  c.zweites = ch.age;
  withRng(state, (rng) => {
    for (let i = 0; i < 6; i++) {
      const e = drawEvent(catalog, ch, state.seenEvents, rng, state);
      if (!e?.choices || state.eventAges?.[e.id] === ch.age) continue;
      return openEvent(state, catalog, e);
    }
  });
}
/** Steht gerade das zweite Ereignis des Jahres an? */
export const isSecondEvent = (state: GameState) => is(state, 'doppelt') && !life(state).insel && chaosOf(state)!.zweites === state.character.age;

/** Antwort in einer Szene mit Sonderregel. */
export function chaosAnswer(state: GameState, content: LifeContent, index: number): GameState {
  const view = is(state, 'ehrlich') || is(state, 'huhn') ? sceneView(state, content) : null;
  if (!view) return answerScene(state, content, index);
  if (view.choices[index]?.blocked) return state;
  let from = state;
  let pick = index;
  if (is(state, 'huhn') && view.choices.length > 1) {
    from = clone(state);
    withRng(from, (rng) => {
      if (rng.chance(HEN_SCENE)) pick = rng.pick(view.choices.filter((x) => x.index !== index)).index;
    });
  }
  const next = answerScene(from, content, pick);
  const last = currentScene(next)?.last;
  if (pick !== index && last) {
    const c = chaosOf(next)!;
    last.label = tr`${last.label} (🐔 ${c.name} war schneller)`;
    c.n = (c.n ?? 0) + 1;
    if (last.delta > 0) c.gut = (c.gut ?? 0) + 1;
  }
  return next;
}

/** orakel: In Szenen steht statt der Chance, ob es klappt. */
export function chaosScene(state: GameState, content: LifeContent, view: SceneView | null): SceneView | null {
  if (!view || !is(state, 'orakel')) return view;
  return { ...view, choices: view.choices.map((c) => (c.odds === null ? c : { ...c, odds: currentScene(answerScene(state, content, c.index))?.last?.roll?.ok ? 1 : 0 })) };
}

// --- Anzeige, Sammlung -----------------------------------------------------

/** Eine kurze Zeile zum Stand der Regel, für Kopf und Steckbrief. */
export function chaosStatus(state: GameState): string {
  const c = chaosOf(state);
  if (!c) return '';
  const { age, alive } = state.character;
  const n = c.n ?? 0;
  switch (c.id) {
    case 'ehrlich': return n > 1 ? tr`${n} Wahrheiten zu viel` : rule(c.id)!.title;
    case 'huhn': return n ? tr`${c.name}: ${c.gut ?? 0} von ${n} richtig` : tr`${c.name} entscheidet mit`;
    case 'jung': return tr`Dein Körper ist ${chaosBody(state, age)}`;
    case 'konto': return c.geld ? tr`Schon ${formatMoney(c.geld, state)} verpufft` : rule(c.id)!.title;
    case 'termin': return alive ? tr`Noch ${jahre(c.ziel! - age)} bis zum Termin` : tr`Pünktlich gestorben`;
    case 'jobs': return n > 1 ? tr`Beruf Nummer ${n}` : rule(c.id)!.title;
    case 'doppelt': return n ? tr`Zweites Leben, letztes Leben` : rule(c.id)!.title;
    case 'pech': return c.geld ? tr`${formatMoney(c.geld, state)} durch Pech` : rule(c.id)!.title;
    case 'star': return tr`Alle halten dich für ${c.name}`;
    case 'show': return tr`Auf Sendung, Quote ${Math.round(c.quote ?? 0)}`;
    default: return rule(c.id)!.title;
  }
}

registerAlbum({
  id: 'chaos', emoji: '🌀', title: tr`Chaos-Regeln`, order: 9,
  items: () => CHAOS_RULES.map(({ id, emoji, title }) => ({ id, emoji, title })),
  // Eine Regel gilt als erlebt, wenn man mit ihr erwachsen geworden ist.
  collect: (c) => { const x = chaosOf(c.state); return x && c.state.character.age >= 18 ? [x.id] : []; },
});
registerCheck('chaos', (c, id: string | boolean) => { const x = chaosOf(c.state); return id === true ? !!x : x?.id === id; });
registerMetric('chaosN', (c) => chaosOf(c.state)?.n ?? 0);
registerMetric('chaosGut', (c) => chaosOf(c.state)?.gut ?? 0);
registerMetric('chaosQuote', (c) => chaosOf(c.state)?.quote ?? 0);
registerMetric('chaosEur', (c) => (chaosOf(c.state)?.geld ?? 0) / (getCountry(world(c.state).countryId).eurRate || 1), 'eur');
