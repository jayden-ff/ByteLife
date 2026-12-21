import type { GameState, Rng } from '../core';
import raw from '../content/de/haustiere.json';
import { localize, tr } from '../i18n';
import { registerHouseholdCost, registerYearHook } from './hooks';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeData } from './types';
import { addStat, clamp, clone, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

/*
 * Haustiere: bis zu zwei Tiere mit Namen, Eigenart und eigenem Lebenslauf (life.pets). Arten, Eigenarten und Sätze
 * stehen in content/de/haustiere.json, Ereignisse in events-tiere.json (Bedingung pet, Platzhalter {tier}).
 */

interface PetKind {
  id: string;
  emoji: string;
  label: string;
  /** Anschaffung und Kosten im Jahr in deutschen Euro. */
  price: number;
  yearly: number;
  /** Lebenserwartung in Jahren. */
  years: number[];
  /** Glück und Fitness pro Jahr. */
  happiness: number;
  fitness?: number;
}
interface PetTrait {
  id: string;
  label: string;
  lines: string[];
}

export interface Pet {
  id: number;
  kind: string;
  name: string;
  trait: string;
  /** Alter des Tiers = Alter der Figur + ageOffset. */
  ageOffset: number;
  /** Alter, das das Tier höchstens erreicht. */
  span: number;
  bond: number;
  alive: boolean;
  /** Gelernte Tricks. */
  tricks: number;
}

const DATA = localize(raw) as unknown as { kinds: PetKind[]; traits: PetTrait[]; names: string[]; tricks: string[] };
export const PET_KINDS = DATA.kinds;
export const MAX_PETS = 2;

const petsOf = (state: GameState): Pet[] => (state.extra.life as LifeData | undefined)?.pets ?? [];
const kindOf = (p: Pet) => PET_KINDS.find((k) => k.id === p.kind)!;
export const livingPets = (state: GameState) => petsOf(state).filter((p) => p.alive);

export interface PetView extends Pet {
  emoji: string;
  label: string;
  traitLabel: string;
  age: number;
}
export const petViews = (state: GameState): PetView[] =>
  petsOf(state).map((p) => ({ ...p, emoji: kindOf(p).emoji, label: kindOf(p).label, traitLabel: DATA.traits.find((t) => t.id === p.trait)?.label ?? '', age: state.character.age + p.ageOffset }));

function addPet(state: GameState, rng: Rng, kind: string, name?: string): Pet | null {
  const def = PET_KINDS.find((k) => k.id === kind);
  if (!def) throw new Error(`Unbekanntes Tier "${kind}".`);
  if (livingPets(state).length >= MAX_PETS) return null;
  const list = (life(state).pets ??= []);
  const taken = list.map((p) => p.name);
  const age = Math.min(rng.int(0, 3), Math.floor(def.years[0] / 3));
  const pet: Pet = {
    id: Math.max(0, ...list.map((p) => p.id)) + 1, kind, name: name ?? rng.pick(DATA.names.filter((n) => !taken.includes(n))),
    trait: rng.pick(DATA.traits).id, ageOffset: age - state.character.age, span: rng.int(def.years[0], def.years[1]), bond: rng.int(45, 65), alive: true, tricks: 0,
  };
  list.push(pet);
  setFlag(state, 'hat_haustier', true);
  return pet;
}

export const petPrice = (state: GameState, kind: PetKind) => world.localPrice(state, kind.price);

/** Grund, warum gerade kein Tier dazukommen kann. Kinder bekommen Tiere nur über Ereignisse. */
export function petBlocker(state: GameState): string | undefined {
  if (state.character.age < 18) return tr`Ab ${18}`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (livingPets(state).length >= MAX_PETS) return tr`Mehr als ${MAX_PETS} Tiere passen nicht aufs Sofa.`;
  return undefined;
}

export function adoptPet(state: GameState, kind: string): { state: GameState; success: boolean; text: string } {
  const def = PET_KINDS.find((k) => k.id === kind);
  const price = def ? petPrice(state, def) : 0;
  const blocker = petBlocker(state) ?? (state.character.money < price ? tr`Zu teuer.` : undefined);
  if (!def || blocker) return { state, success: false, text: blocker ?? '' };
  const next = clone(state);
  next.character.money -= price;
  const pet = withRng(next, (rng) => addPet(next, rng, kind))!;
  addStat(next, 'happiness', 6);
  const text = tr`${def.emoji} ${pet.name} zieht ein. Eigenart: ${DATA.traits.find((t) => t.id === pet.trait)!.label}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Einmal im Jahr je Tier: Zeit verbringen oder einen Trick üben. */
export function playWithPet(state: GameState, petId: number, what: 'zeit' | 'trick'): { state: GameState; success: boolean; text: string } {
  const key = `tier:${petId}`;
  const next = clone(state);
  const pet = livingPets(next).find((p) => p.id === petId);
  if (!pet || life(next).actionsThisYear.includes(key)) return { state, success: false, text: tr`Dieses Jahr schon etwas zusammen gemacht.` };
  life(next).actionsThisYear.push(key);
  const { emoji, fitness } = kindOf(pet);
  const res = withRng(next, (rng) => {
    if (what === 'trick') {
      const trick = DATA.tricks[Math.min(pet.tricks, DATA.tricks.length - 1)];
      pet.bond = clamp(pet.bond + 5, 0, 100);
      if (!rng.chance(0.35 + pet.bond / 200)) return { success: false, text: tr`${emoji} ${pet.name} schaut dich lange an und geht. Vielleicht nächstes Jahr.` };
      pet.tricks += 1;
      addStat(next, 'happiness', 4);
      return { success: true, text: tr`${emoji} ${pet.name} kann jetzt: ${trick}.` };
    }
    pet.bond = clamp(pet.bond + rng.int(8, 14), 0, 100);
    addStat(next, 'happiness', 3);
    if (fitness) addStat(next, 'fitness', fitness);
    return { success: true, text: tr`${emoji} Ein ganzer Tag nur mit ${pet.name}. Das Handy blieb in der Schublade.` };
  });
  log(next, res.text);
  return { state: next, ...res };
}

registerYearHook((state, _content, rng, age) => {
  for (const pet of livingPets(state)) {
    const def = kindOf(pet);
    const petAge = age + pet.ageOffset;
    if (petAge >= pet.span) {
      pet.alive = false;
      addStat(state, 'happiness', -Math.round(4 + pet.bond / 12));
      log(state, tr`${def.emoji} ${pet.name} ist mit ${petAge} Jahren friedlich eingeschlafen. Der Napf bleibt noch lange stehen.`, age);
      continue;
    }
    pet.bond = clamp(pet.bond - rng.int(1, 5), 0, 100);
    addStat(state, 'happiness', Math.round((def.happiness * pet.bond) / 70));
    if (def.fitness) addStat(state, 'fitness', def.fitness);
    if (rng.chance(0.3)) log(state, `${def.emoji} ${rng.pick(DATA.traits.find((t) => t.id === pet.trait)!.lines).replaceAll('{tier}', pet.name)}`, age);
  }
});

registerHouseholdCost((state, age) => (age < 18 ? 0 : livingPets(state).reduce((sum, p) => sum + world.localPrice(state, kindOf(p).yearly), 0)), 'haustier');

/** pet: true (irgendeins), false (keins), "hund" oder ["hund", "katze"]: Art des ersten lebenden Tiers ({tier}). */
registerLifeCondition('pet', (s, v) => {
  const first = livingPets(s)[0];
  if (typeof v === 'boolean') return !!first === v;
  return !!first && (Array.isArray(v) ? v : [v]).includes(first.kind);
});
/** Neues Tier: Art oder { kind, name }. */
registerLifeEffect('pet', () => (s, v, rng) => {
  if (!s.extra.life) return;
  const o = typeof v === 'string' ? { kind: v } : (v as { kind: string; name?: string });
  addPet(s, rng, o.kind, o.name);
});
registerLifeEffect('petBond', () => (s, v) => {
  const p = livingPets(s)[0];
  if (p) p.bond = clamp(p.bond + Number(v), 0, 100);
});
/** Das erste Tier zieht aus (weggelaufen, abgegeben). */
registerLifeEffect('petGone', () => (s) => {
  const p = livingPets(s)[0];
  if (p) life(s).pets = petsOf(s).filter((x) => x !== p);
});
