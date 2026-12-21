import type { GameState } from '../core';
import { tr } from '../i18n';
import { netWorth } from './assets';
import { jobDef } from './career';
import { fameScore, registerMoveHook, registerYearHook } from './hooks';
import { hobbyLevel } from './hobbies';
import { living } from './people';
import { reiseziele } from './reisen';
import type { LifeContent } from './types';
import { addStat, clone, hasFlag, life, log } from './util';
import { world } from './world';

/*
 * Lebensziele: Ab 18 wählt man eins bis drei Ziele. Jedes Ziel nennt den nächsten Schritt (Hinweis auf der Hauptansicht)
 * und gibt beim Erreichen Glück. Zustand in life.ziele. Neues Ziel: Eintrag in GOALS, fertig.
 */

export interface GoalStep {
  /** Nächster Schritt, höchstens etwa 30 Zeichen. */
  text: string;
  /** Thema in der Oberfläche (TopicId). */
  topic: string;
}

interface GoalDef {
  id: string;
  emoji: string;
  title: string;
  /** Fortschritt 0 bis 1, ab 1 erreicht. */
  progress: (s: GameState, content: LifeContent) => number;
  step: (s: GameState) => GoalStep;
}

export interface GoalData {
  active: string[];
  /** Erreichte Ziele mit Alter. */
  done: { id: string; age: number }[];
  /** Länder, in denen man gelebt hat. */
  lived?: string[];
}

export const MAX_GOALS = 3;
export const GOAL_AGE = 18;

const step = (text: string, topic: string): GoalStep => ({ text, topic });
const share = (n: number, of: number) => Math.min(1, n / of);
const partnerRole = (s: GameState) => living(s, 'ehepartner').length ? 1 : living(s, 'partner').length ? 0.5 : 0;
const closeFriends = (s: GameState) => living(s, 'freund').filter((p) => p.bond >= 80).length;
const livedIn = (s: GameState) => new Set([...(life(s).ziele?.lived ?? []), world.countryId(s)]).size;

const GOALS: GoalDef[] = [
  { id: 'haus', emoji: '🏡', title: tr`Ein eigenes Zuhause`, progress: (s) => (life(s).assets?.homes.length ? 1 : share(s.character.money, world.localPrice(s, 60_000)) * 0.9), step: (s) => (s.character.money < world.localPrice(s, 60_000) ? step(tr`Ziel: für ein Zuhause sparen`, 'besitz') : step(tr`Ziel: ein Zuhause kaufen`, 'wohnen')) },
  { id: 'familie', emoji: '👨‍👩‍👧', title: tr`Eine eigene Familie`, progress: (s) => (partnerRole(s) + (living(s, 'kind').length ? 1 : 0)) / 2, step: (s) => step(!partnerRole(s) ? tr`Ziel: jemanden kennenlernen` : partnerRole(s) < 1 ? tr`Ziel: heiraten` : tr`Ziel: ein Kind bekommen`, 'menschen') },
  { id: 'spitze', emoji: '🏔️', title: tr`Im Beruf ganz nach oben`, progress: (s, c) => { const j = life(s).job; const n = j ? jobDef(c, j.id)?.levels.length ?? 0 : 0; return j && n > 1 ? share((j.level ?? 0) + 1, n) : 0; }, step: (s) => step(life(s).job ? tr`Ziel: die nächste Beförderung` : tr`Ziel: einen Job finden`, 'karriere') },
  { id: 'million', emoji: '💎', title: tr`Die erste Million`, progress: (s) => Math.max(0, share(netWorth(s), world.localPrice(s, 1_000_000))), step: () => step(tr`Ziel: Geld anlegen`, 'anlegen') },
  { id: 'laender', emoji: '🗺️', title: tr`In drei Ländern leben`, progress: (s) => share(livedIn(s), 3), step: () => step(tr`Ziel: ins Ausland ziehen`, 'wohnen') },
  { id: 'reisen', emoji: '✈️', title: tr`Acht Länder bereisen`, progress: (s) => share(reiseziele(s).length, 8), step: () => step(tr`Ziel: wieder verreisen`, 'du') },
  { id: 'freunde', emoji: '🫂', title: tr`Drei Freunde fürs Leben`, progress: (s) => share(closeFriends(s), 3), step: () => step(tr`Ziel: Zeit mit Freunden`, 'menschen') },
  { id: 'studium', emoji: '🎓', title: tr`Ein Studienabschluss`, progress: (s) => (world.iscedLevel(s) >= 6 ? 1 : hasFlag(s, 'inStudium') ? 0.5 : 0), step: (s) => step(hasFlag(s, 'inStudium') ? tr`Ziel: das Studium schaffen` : tr`Ziel: ein Studium beginnen`, 'du') },
  { id: 'meister', emoji: '🎨', title: tr`Ein Hobby meistern`, progress: (s) => Math.max(0, ...(life(s).hobbies ?? []).map((h) => share(hobbyLevel(h.skill), 4))), step: (s) => step(life(s).hobbies?.length ? tr`Ziel: dein Hobby üben` : tr`Ziel: ein Hobby anfangen`, 'du') },
  { id: 'firma', emoji: '🏢', title: tr`Eine eigene Firma`, progress: (s) => (life(s).business ? 1 : 0), step: () => step(tr`Ziel: eine Firma gründen`, 'firma') },
  { id: 'ruhm', emoji: '🌟', title: tr`Berühmt werden`, progress: (s) => share(fameScore(s), 60), step: () => step(tr`Ziel: bekannter werden`, 'ruhm') },
  { id: 'amt', emoji: '🏛️', title: tr`Ein politisches Amt`, progress: (s) => { const p = life(s).politics; return p?.office || p?.history.length ? 1 : p?.party ? 0.4 : 0; }, step: (s) => step(life(s).politics?.party ? tr`Ziel: für ein Amt antreten` : tr`Ziel: einer Partei beitreten`, 'politik') },
];

export interface GoalView {
  id: string;
  emoji: string;
  title: string;
  /** 0 bis 1. */
  progress: number;
  active: boolean;
  doneAge?: number;
  step: GoalStep;
}

/** Alle Ziele in fester Reihenfolge. Schon Erreichtes, das nie gewählt war, fehlt. */
export function goalViews(state: GameState, content: LifeContent): GoalView[] {
  const d = life(state).ziele;
  return GOALS.map((g) => ({
    id: g.id, emoji: g.emoji, title: g.title, progress: g.progress(state, content), step: g.step(state),
    active: !!d?.active.includes(g.id), doneAge: d?.done.find((x) => x.id === g.id)?.age,
  }))
    .filter((g) => g.active || g.doneAge !== undefined || g.progress < 1);
}

/** Ziel wählen oder wieder loslassen. */
export function toggleGoal(state: GameState, id: string): GameState {
  if (!GOALS.some((g) => g.id === id)) throw new Error(`Unbekanntes Ziel "${id}".`);
  const next = clone(state);
  const d = (life(next).ziele ??= { active: [], done: [] });
  if (d.active.includes(id)) d.active = d.active.filter((x) => x !== id);
  else if (d.active.length < MAX_GOALS && !d.done.some((x) => x.id === id)) d.active.push(id);
  return next;
}

/** Der eine Hinweis zu den Zielen: erst wählen, später der nächste Schritt des am weitesten fortgeschrittenen Ziels. */
export function goalHint(state: GameState, content: LifeContent): (GoalStep & { choose: boolean }) | undefined {
  const age = state.character.age;
  if (age < GOAL_AGE || hasFlag(state, 'inHaft')) return undefined;
  const d = life(state).ziele;
  if (!d?.active.length) return d?.done.length || age > 25 ? undefined : { ...step(tr`Wähle deine Lebensziele`, 'du'), choose: true };
  const best = goalViews(state, content).filter((g) => g.active && g.progress < 1).sort((a, b) => b.progress - a.progress)[0];
  return best && { ...best.step, choose: false };
}

registerYearHook((state, content, _rng, age) => {
  const d = life(state).ziele;
  if (!d) return;
  for (const id of [...d.active]) {
    const g = GOALS.find((x) => x.id === id);
    if (!g || g.progress(state, content) < 1) continue;
    d.active = d.active.filter((x) => x !== id);
    d.done.push({ id, age });
    addStat(state, 'happiness', 15);
    log(state, tr`${g.emoji} Lebensziel erreicht: ${g.title}. Du sitzt eine Weile einfach nur da und grinst.`, age);
  }
});

registerMoveHook((state, move) => {
  if (move.fromCountry === move.toCountry) return;
  const d = (life(state).ziele ??= { active: [], done: [] });
  d.lived = [...new Set([...(d.lived ?? []), move.fromCountry, move.toCountry])];
});
