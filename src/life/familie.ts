import type { GameState } from '../core';
import { tr } from '../i18n';
import type { Will } from './dynasty';
import { advisorTier, registerYearHook } from './hooks';
import { openLawCase, registerCaseWon } from './law';
import { life, clone, formatMoney, hasFlag, log, clamp } from './util';
import { people, personAge, personById, type Person } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { world } from './world';

/*
 * Testament und Sorgerecht. Das Testament (life.testament) entscheidet nach dem Tod, wie der Nachlass verteilt wird
 * (estatePlan in dynasty.ts). Ohne Testament teilt das Gesetz gleichmäßig.
 * Nach einer Trennung mit minderjährigen Kindern plant breakUp das Ereignis sorge_start; bei wem die Kinder leben,
 * steht an der Person (custody).
 */

export type Custody = 'ich' | 'ex' | 'beide';
/** heirId null: ausdrücklich gleich teilen. */
export interface Testament {
  heirId: string | null;
  age: number;
}

const minors = (state: GameState): Person[] => people(state).list.filter((p) => p.role === 'kind' && p.alive && !p.temp && personAge(state, p) >= 0 && personAge(state, p) < 18);
export const willKids = (state: GameState): Person[] => people(state).list.filter((p) => p.role === 'kind' && p.alive && !p.temp && personAge(state, p) >= 0);
export const WILL_AGE = 30;

/** Kosten beim Notar, oder undefined, wenn ein Testament (noch) nichts bringt. */
export function willCost(state: GameState): number | undefined {
  return state.character.age >= WILL_AGE && willKids(state).length >= 2 ? world.localPrice(state, 400) : undefined;
}

export function setWill(state: GameState, heirId: string | null): { state: GameState; success: boolean; text: string } {
  const cost = willCost(state);
  if (cost === undefined || state.character.money < cost) return { state, success: false, text: tr`Dafür fehlt gerade das Geld.` };
  const next = clone(state);
  next.character.money -= cost;
  const kid = personById(next, heirId);
  life(next).testament = { heirId: kid?.id ?? null, age: next.character.age };
  const text = kid ? tr`📜 Testament beim Notar: ${kid.firstName} soll alles bekommen. Den anderen bleibt der Pflichtteil.` : tr`📜 Testament beim Notar: Alle Kinder bekommen gleich viel.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Was das Testament für dieses Kind bedeutet. Ohne Testament oder wenn das bedachte Kind tot ist, gilt das Gesetz. */
export function willFor(state: GameState, heirId: string): Will {
  const chosen = life(state).testament?.heirId;
  if (!chosen || !willKids(state).some((k) => k.id === chosen)) return 'gerecht';
  return chosen === heirId ? 'alleinerbe' : 'pflicht';
}

registerLifeEffect('testament', () => (s, v) => {
  if (s.extra.life) life(s).testament = { heirId: v === 'subject' ? s.subjectId ?? null : null, age: s.character.age };
});

// ---------------------------------------------------------------------------
// Sorgerecht

/** Bei wem die minderjährigen Kinder leben, oder undefined ohne Regelung. */
export const custodyOf = (state: GameState): Custody | undefined => minors(state).find((k) => k.custody)?.custody;

function setCustody(state: GameState, custody: Custody) {
  for (const k of minors(state)) k.custody = custody;
}

/** Chance vor dem Familiengericht: Bindung zu den Kindern, Anwalt, geordnetes Leben. */
function custodyChance(state: GameState): number {
  const kids = minors(state);
  const bond = kids.reduce((sum, k) => sum + k.bond, 0) / Math.max(1, kids.length);
  return clamp(0.15 + bond / 160 + 0.08 * advisorTier(state, 'anwalt') + (life(state).job ? 0.05 : 0) - (hasFlag(state, 'vorbestraft') ? 0.25 : 0), 0.05, 0.9);
}

/** "ich", "ex", "beide" oder "gericht" (Entscheidung nach Bindung, Anwalt und Lebenslage; bei Niederlage ein Fall in der Akte). */
registerLifeEffect('custody', () => (s, v, rng) => {
  if (!s.extra.life || !minors(s).length) return;
  if (v !== 'gericht') return setCustody(s, v as Custody);
  const fee = advisorTier(s, 'anwalt') ? 0 : world.localPrice(s, 1800);
  s.character.money -= fee;
  if (rng.chance(custodyChance(s))) {
    setCustody(s, 'ich');
    log(s, tr`⚖️ Das Familiengericht entscheidet: Die Kinder leben bei dir.`);
  } else {
    setCustody(s, 'ex');
    openLawCase(s, rng, { kind: 'sorgerecht' });
    log(s, tr`⚖️ Das Familiengericht entscheidet gegen dich. Der Fall liegt in deiner Akte, du kannst noch einmal klagen.`);
  }
  if (fee) log(s, tr`Der Anwalt kostet dich ${formatMoney(fee, s)}.`);
});

registerCaseWon('sorgerecht', (s) => {
  if (!minors(s).length) return;
  setCustody(s, 'beide');
  log(s, tr`Die Kinder wohnen jetzt abwechselnd bei euch.`);
});

registerLifeCondition('custody', (s, v) => {
  const c = custodyOf(s);
  return typeof v === 'boolean' ? !!c === v : c === v;
});

registerYearHook((state, _content, _rng, age) => {
  for (const k of people(state).list) {
    if (!k.custody) continue;
    if (!k.alive || age + k.ageOffset >= 18) {
      delete k.custody;
      continue;
    }
    // Stirbt der andere Elternteil, ziehen die Kinder zu dir.
    if (k.custody !== 'ich' && personById(state, k.otherParentId)?.alive === false) {
      k.custody = 'ich';
      log(state, tr`${k.firstName} zieht ganz zu dir.`, age);
    }
    if (k.custody === 'ex') k.bond = clamp(k.bond - 3, 0, 100);
    if (k.custody === 'ich') k.bond = clamp(k.bond + 2, 0, 100);
  }
});
