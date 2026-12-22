/*
 * Adoption, Leihmutter und Kinderwunschklinik. Adoption: Antrag im Thema Menschen, Hausbesuch als Szene, dann Warteliste
 * (Flag adoption_liste) und nach ein bis drei Jahren der Anruf (Ereignis adoption_anruf, Effekt adopt mit dem Alter der Kinder).
 */
import { clampStat, type GameState } from '../core';
import { tr } from '../i18n';
import { registerYearHook } from './hooks';
import { addPerson, childChance, haveChild, partnerOf, registerInteractions } from './people';
import { registerLifeEffect } from './rules';
import { openScene, registerSceneKind, type SceneStart } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

const WAIT = 'adoption_liste';
export const ADOPTION_AGE = { min: 25, max: 58 };

export interface AdoptionView { cost: number; waiting: boolean; blocker?: string }
export function adoptionView(state: GameState): AdoptionView | null {
  const age = state.character.age;
  if (age < ADOPTION_AGE.min || age > ADOPTION_AGE.max) return null;
  const cost = world.localPrice(state, 1500);
  const blocker = hasFlag(state, 'inHaft') ? tr`Nicht aus der Haft.` : life(state).actionsThisYear.includes('adoption') ? tr`Dieses Jahr war das Amt schon da.` : undefined;
  return { cost, waiting: hasFlag(state, WAIT), ...(blocker ? { blocker } : {}) };
}

export function startAdoption(state: GameState, content: LifeContent): SceneStart {
  const v = adoptionView(state);
  if (!v || v.blocker || v.waiting) return { state, success: false, text: v?.blocker ?? '' };
  if (state.character.money < v.cost) return { state, success: false, text: tr`Dafür reicht dein Geld nicht.` };
  const next = clone(state);
  next.character.money -= v.cost;
  life(next).actionsThisYear.push('adoption');
  withRng(next, (rng) => openScene(next, content, rng, 'adoption'));
  const text = tr`Du stellst einen Antrag auf Adoption. Das Jugendamt kündigt sich an.`;
  log(next, text);
  return { state: next, success: true, text };
}

const plan = (state: GameState, inYears: number) => (state.scheduled ??= []).push({ eventId: 'adoption_anruf', atAge: state.character.age + inYears });

const suitable = (state: GameState, perf: number) =>
  clamp(0.25 + perf * 0.65 + (partnerOf(state) ? 0.08 : 0) + (life(state).job ? 0.05 : 0) - (hasFlag(state, 'vorbestraft') ? 0.3 : 0), 0.05, 0.95);

registerSceneKind('adoption', {
  label: tr`Eignung`,
  chance: (state, _sc, perf) => suitable(state, perf),
  finish: (state, _content, _sc, perf, rng) => {
    if (rng.chance(suitable(state, perf))) {
      setFlag(state, WAIT, true);
      plan(state, rng.int(1, 3));
      addStat(state, 'happiness', 6);
      const text = tr`Geeignet! Du stehst auf der Liste. Ab jetzt erschrickst du bei jedem Klingeln.`;
      log(state, `🧸 ${text}`);
      return { text, emoji: '🧸', good: true };
    }
    addStat(state, 'happiness', -6);
    const text = tr`Diesmal nicht. Im Bericht steht „bemüht“. Nächstes Jahr darfst du es wieder versuchen.`;
    log(state, `🧸 ${text}`);
    return { text, emoji: '📋', good: false };
  },
});

// Ging der Anruf verloren (etwa wegen Haft), wird er neu geplant. Wer zu alt ist, fällt von der Liste.
registerYearHook((state, _content, rng, age) => {
  if (!hasFlag(state, WAIT) || state.scheduled?.some((s) => s.eventId === 'adoption_anruf')) return;
  if (age > ADOPTION_AGE.max + 4) setFlag(state, WAIT, false);
  else plan(state, rng.int(1, 2));
});

/** Kinder adoptieren: Liste der Alter, z. B. [0] oder [4, 7]. */
registerLifeEffect('adopt', (content) => (state, v, rng) => {
  const age = state.character.age;
  const partner = partnerOf(state);
  const names = (v as number[]).map((a) => {
    const kid = addPerson(state, content, rng, { role: 'kind', age: a, origin: 'adoption', lastName: state.character.lastName, bond: a < 2 ? rng.int(70, 90) : rng.int(35, 60) });
    kid.ageOffset = a - age;
    if (partner) kid.otherParentId = partner.id;
    return kid.firstName;
  });
  if (partner) partner.bond = clampStat(partner.bond + 8);
  setFlag(state, WAIT, false);
  setFlag(state, 'elternteil', true);
  log(state, tr`🧸 Willkommen in der Familie: ${names.join(' & ')}.`);
});

const clinicChance = (natural: number) => Math.min(0.6, natural * 1.5 + 0.12);
registerInteractions({
  options: (state, p) => {
    const age = state.character.age;
    if ((p.role !== 'partner' && p.role !== 'ehepartner') || age < 25 || age > 55) return [];
    const natural = childChance(state, p);
    if (natural < 0.1) return [{ id: 'leihmutter', emoji: '🤰', label: tr`Leihmutter im Ausland`, cost: world.localPrice(state, 70000), chance: 0.75 }];
    if (natural <= 0.3) return [{ id: 'klinik', emoji: '🧪', label: tr`Kinderwunschklinik`, cost: world.localPrice(state, 5000), chance: clinicChance(natural) }];
    return [];
  },
  run: (state, content, p, action, rng) => {
    if (p.bond < 40) return { success: false, text: tr`${p.firstName} will mit dir gerade kein Kind.` };
    if (rng.chance(action.chance ?? 0.5)) return { success: true, text: haveChild(state, content, rng, p, 0.16) };
    addStat(state, 'happiness', -5);
    return { success: false, text: tr`Es hat nicht geklappt. Ihr haltet euch lange an den Händen.` };
  },
});
