import { clampStat, type GameState, type Rng, type StatKey } from '../core';
import { registerHouseholdCost } from './hooks';
import { people } from './people';
import type { LifeContent } from './types';
import { addStat, clone, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Hobbys: höchstens drei gleichzeitig. Üben (einmal pro Jahr und Hobby) steigert Können und Werte.
 * Können 0 bis 100; ab 70 gilt man als Talent (Flag talent_<id>), was Jobs und Ereignisse öffnet.
 * Ungeübt sinkt das Können um 2 pro Jahr. Kosten pro Jahr zahlen bis 18 die Eltern; in armen Familien
 * gehen Hobbys über 300 € im Jahr nicht.
 */

export interface HobbyDef {
  id: string;
  name: string;
  emoji: string;
  minAge: number;
  cost: number;
  stats: Partial<Record<StatKey, number>>;
  flag?: string;
}

export interface Hobby {
  id: string;
  skill: number;
  sinceAge: number;
  practiced?: boolean;
  /** Kosten pro Jahr in Landeswährung (beim Start festgelegt). */
  cost?: number;
}

export const MAX_HOBBIES = 3;

function hobbies(state: GameState): Hobby[] {
  const l = life(state);
  l.hobbies ??= [];
  return l.hobbies;
}

function syncFlags(state: GameState, content: LifeContent) {
  const active = hobbies(state).map((h) => content.hobbies.find((d) => d.id === h.id)).filter(Boolean) as HobbyDef[];
  const flags = new Set(content.hobbies.map((d) => d.flag).filter(Boolean) as string[]);
  for (const f of flags) setFlag(state, f, active.some((d) => d.flag === f));
  for (const d of content.hobbies) setFlag(state, `talent_${d.id}`, hobbies(state).some((h) => h.id === d.id && h.skill >= 70));
}

export function hobbyOptions(state: GameState, content: LifeContent) {
  const ch = state.character;
  const mine = hobbies(state);
  const poor = ch.age < 18 && people(state).wealth === 'arm';
  return content.hobbies.map((h) => {
    const own = mine.find((m) => m.id === h.id);
    let reason: string | undefined;
    if (own) reason = undefined;
    else if (ch.age < h.minAge) reason = `Ab ${h.minAge}.`;
    else if (mine.length >= MAX_HOBBIES) reason = tr`Höchstens ${MAX_HOBBIES} Hobbys.`;
    else if (poor && h.cost > 300) reason = tr`Zu teuer für deine Familie.`;
    else if (ch.age >= 18 && ch.money < world.localPrice(state, h.cost)) reason = tr`Zu teuer.`;
    else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
    return { hobby: h, own, eligible: !own && !reason, reason, cost: world.localPrice(state, h.cost) };
  });
}

export function startHobby(state: GameState, content: LifeContent, id: string) {
  const opt = hobbyOptions(state, content).find((o) => o.hobby.id === id);
  if (!opt) throw new Error(`Unbekanntes Hobby "${id}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Schon dabei.` };
  const next = clone(state);
  hobbies(next).push({ id, skill: 5, sinceAge: next.character.age, cost: opt.cost });
  syncFlags(next, content);
  const text = tr`${opt.hobby.emoji} Neues Hobby: ${opt.hobby.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function stopHobby(state: GameState, content: LifeContent, id: string): GameState {
  const next = clone(state);
  const l = life(next);
  const def = content.hobbies.find((h) => h.id === id);
  l.hobbies = hobbies(next).filter((h) => h.id !== id);
  syncFlags(next, content);
  if (def) log(next, tr`Du hörst mit ${def.name} auf.`);
  return next;
}

export function practiceHobby(state: GameState, content: LifeContent, id: string) {
  const own = hobbies(state).find((h) => h.id === id);
  const def = content.hobbies.find((h) => h.id === id);
  if (!own || !def) throw new Error('Dieses Hobby hast du nicht.');
  if (own.practiced) return { state, success: false, text: tr`Dieses Jahr schon geübt.` };
  const next = clone(state);
  const h = hobbies(next).find((x) => x.id === id)!;
  h.practiced = true;
  const text = withRng(next, (rng) => {
    const gain = rng.int(4, 10) + Math.round(next.character.stats.smarts / 30);
    h.skill = clampStat(h.skill + gain);
    for (const [k, v] of Object.entries(def.stats) as [StatKey, number][]) addStat(next, k, v > 0 ? rng.int(1, v) : v);
    return h.skill >= 70 ? tr`${def.emoji} ${def.name}: Du gehörst zu den Besten (Können ${h.skill}).` : tr`${def.emoji} ${def.name} geübt (Können ${h.skill}).`;
  });
  syncFlags(next, content);
  log(next, text);
  return { state: next, success: true, text };
}

export function yearHobbies(state: GameState, content: LifeContent, _rng: Rng) {
  for (const h of hobbies(state)) {
    if (!h.practiced) h.skill = clampStat(h.skill - 2);
    h.practiced = false;
  }
  syncFlags(state, content);
}

registerHouseholdCost((state, age) => {
  if (age < 18) return 0;
  const l = state.extra.life as { hobbies?: Hobby[] } | undefined;
  return (l?.hobbies ?? []).reduce((sum, h) => sum + (h.cost ?? 0), 0);
}, 'hobbys');
