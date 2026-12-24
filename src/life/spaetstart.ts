/*
 * Späterer Start: Ein neues Leben kann mit 6, 10, 14 oder 18 beginnen. Die Jahre davor laufen im Zeitraffer mit echten
 * Ereignissen und zufälligen Antworten. So sind Freunde, Noten und Hobbys schon da, und alte Geschichten holen die Figur später ein.
 */
import { pendingChoices, Rng, type EventCatalog, type GameState } from '../core';
import { tr } from '../i18n';
import { blockedChoices } from './chaos';
import { autoAfterSchool } from './dynasty';
import { hobbyOptions, practiceHobby, startHobby } from './hobbies';
import { afterSchoolOptions, decideAfterSchool, doQuickAction, lifeAgeUp, lifeChoose, quickActions, startLife, type StartOptions } from './life';
import { interact, interactionsFor, living } from './people';
import { autoScene } from './scenes';
import type { LifeContent } from './types';
import { hasFlag, life, log } from './util';

export const START_AGES = [0, 6, 10, 14, 18] as const;

/** Ein Jahr wie ein durchschnittliches Kind: etwas lernen oder spielen, Zeit mit der Familie, ein bis zwei Hobbys. */
function freeTime(state: GameState, content: LifeContent, bot: Rng): GameState {
  let s = state;
  const age = s.character.age;
  const want = life(s).stage && bot.chance(0.6) ? 'lernen' : bot.pick(['sport', 'entspannen']);
  if (quickActions(s).some((a) => a.id === want && a.enabled)) s = doQuickAction(s, want).state;
  const family = living(s, 'mutter', 'vater', 'geschwister', 'freund').filter((p) => interactionsFor(s, p).some((a) => a.id === 'zeit'));
  if (family.length && bot.chance(0.5)) s = interact(s, content, bot.pick(family).id, 'zeit').state;
  if (age >= 6 && (life(s).hobbies ?? []).length < 2 && bot.chance(0.25)) {
    const open = hobbyOptions(s, content).filter((o) => o.eligible);
    if (open.length) s = startHobby(s, content, bot.pick(open).hobby.id).state;
  }
  for (const h of life(s).hobbies ?? []) if (bot.chance(0.7)) s = practiceHobby(s, content, h.id).state;
  return s;
}

/** Nach einem Schulabschluss vor dem Einstieg: möglichst weiter zur Schule, damit später alle Wege offen sind. */
function keepLearning(s: GameState, content: LifeContent): GameState {
  const school = afterSchoolOptions(s).find((o) => o.enabled && !o.pick && o.id !== 'arbeiten');
  return school ? decideAfterSchool(s, content, school.id) : autoAfterSchool(s);
}

function childhood(start: GameState, catalog: EventCatalog, content: LifeContent, target: number, bot: Rng): GameState {
  let s = start;
  while (s.character.alive && s.character.age < target) {
    if (life(s).decision) s = keepLearning(s, content);
    s = freeTime(s, content, bot);
    s = lifeAgeUp(s, catalog, content).state;
    // Die Frage des Einstiegsjahres bleibt offen: Damit beginnt das Spiel.
    if (s.character.age >= target) break;
    // Mit einer Sonderregel können zwei Fragen im Jahr kommen oder Antworten gesperrt sein.
    for (let open = pendingChoices(s, catalog); open; open = pendingChoices(s, catalog)) {
      const locked = blockedChoices(s, catalog);
      s = lifeChoose(s, catalog, bot.pick(open.choices.filter((c) => !locked.includes(c.index))).index).state;
    }
    if (life(s).scene) s = autoScene(s, content, 'random', (n) => bot.int(0, n - 1));
  }
  return s;
}

/** Neues Leben ab dem gewählten Alter. Verläufe, die mit Tod, Haft oder Schulden enden, werden neu gewürfelt. */
export function startLifeAt(content: LifeContent, catalog: EventCatalog, options: StartOptions, age: number): GameState {
  const born = startLife(content, options);
  if (age <= 0) return born;
  let s = born;
  for (let i = 0; i < 12; i++) {
    s = childhood(born, catalog, content, age, new Rng((born.seed + 1 + i * 7919) >>> 0));
    if (s.character.alive && !hasFlag(s, 'inHaft') && s.character.money >= 0) break;
  }
  if (!s.character.alive) return born;
  log(s, tr`Ab hier entscheidest du selbst.`);
  return s;
}
