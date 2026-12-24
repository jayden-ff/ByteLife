import { kill, type GameState, type Rng } from '../core';
import { jobDef } from './career';
import { people } from './people';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { bodyAge, costFactor } from './hooks';
import { tr } from '../i18n';

/*
 * Gesundheit: Krankheiten mit Risikofaktoren, Behandlung, Sucht und Lebensstil.
 * Daten: content/de/diseases.json. Rechenweg pro Jahr und Krankheit:
 *   Chance = base · 2^((Alter − ageFrom) / ageDouble) · Risikofaktoren (höchstens 50 %).
 * Akute Krankheiten (duration 1) wirken einmal, chronische jedes Jahr, bis sie geheilt sind.
 * Behandelt sinkt das Sterberisiko auf ein Drittel und der jährliche Schaden auf die Hälfte.
 * In Ländern ohne gesetzliche Krankenversicherung (USA) kostet Behandlung das Zwölffache.
 * Der Körper erholt sich: Liegt die Gesundheit unter dem Richtwert fürs Alter (90 bis 40, ab 40 jährlich
 * 0,8 weniger), holt sie jedes Jahr 15 % des Abstands auf. Chronische Krankheiten arbeiten dagegen.
 */

export function healthBaseline(age: number): number {
  return Math.max(35, 90 - Math.max(0, age - 40) * 0.8);
}

export interface DiseaseDef {
  id: string;
  name: string;
  emoji: string;
  minAge: number;
  maxAge?: number;
  base: number;
  ageFrom?: number;
  ageDouble?: number;
  gender?: 'f' | 'm';
  risks?: Record<string, number | Record<string, number>>;
  onset: number;
  yearly?: number;
  happiness?: number;
  smarts?: number;
  fitness?: number;
  duration?: number;
  chronic?: boolean;
  /** Behandlung lindert nur, heilt nicht (z. B. Bluthochdruck). */
  manage?: boolean;
  fatal?: number;
  fatalAge?: number;
  needsJob?: boolean;
  treat?: { cost: number; success: number; label: string };
}

export interface Illness {
  id: string;
  sinceAge: number;
  treated: boolean;
}

const MANAGED = ['bluthochdruck', 'diabetes', 'asthma', 'migraene', 'alzheimer'];

function illnesses(state: GameState): Illness[] {
  const l = life(state);
  l.illnesses ??= [];
  return l.illnesses;
}

export function activeIllnesses(state: GameState, content: LifeContent) {
  return illnesses(state).map((i) => ({ ...i, def: content.diseases.find((d) => d.id === i.id)! })).filter((i) => i.def);
}

function riskFactor(state: GameState, content: LifeContent, def: DiseaseDef): number {
  const ch = state.character;
  const l = life(state);
  let f = 1;
  const active = new Set(illnesses(state).map((i) => i.id));
  const stress = l.job ? jobDef(content, l.job.id)?.stress ?? 5 : 0;
  for (const [key, value] of Object.entries(def.risks ?? {})) {
    if (key === 'sectors') {
      const sector = l.job ? jobDef(content, l.job.id)?.sector : undefined;
      if (sector && (value as Record<string, number>)[sector]) f *= (value as Record<string, number>)[sector];
      continue;
    }
    const v = value as number;
    if (key === 'lowFitness' && ch.stats.fitness < 30) f *= v;
    else if (key === 'lowHappiness' && ch.stats.happiness < 30) f *= v;
    else if (key === 'lowSmarts' && ch.stats.smarts < 40) f *= v;
    else if (key === 'stress' && stress >= 7) f *= v;
    else if (key === 'arbeitslos' && ch.age >= 18 && !l.job && !l.stage && !l.retired) f *= v;
    else if (key === 'alkohol') f *= 1 + ((l.vars?.alkohol ?? 0) * v) / 10;
    else if (ch.flags.includes(key) || active.has(key)) f *= v;
  }
  return f;
}

export function diseaseChance(state: GameState, content: LifeContent, def: DiseaseDef, age: number): number {
  if (age < def.minAge || (def.maxAge !== undefined && age > def.maxAge)) return 0;
  if (def.gender && people(state).playerGender !== def.gender) return 0;
  if (def.needsJob && !life(state).job) return 0;
  const ageMul = def.ageFrom !== undefined && def.ageDouble ? Math.pow(2, Math.max(0, age - def.ageFrom) / def.ageDouble) : 1;
  return clamp(def.base * ageMul * riskFactor(state, content, def), 0, 0.5);
}

function applyDamage(state: GameState, def: DiseaseDef, scale: number, onset: boolean) {
  addStat(state, 'health', Math.round((onset ? def.onset : def.yearly ?? 0) * scale));
  if (def.happiness) addStat(state, 'happiness', Math.round(def.happiness * scale * (onset ? 1 : 0.4)));
  if (def.smarts) addStat(state, 'smarts', Math.round(def.smarts * scale));
  if (def.fitness) addStat(state, 'fitness', Math.round(def.fitness * scale));
}

/** Jährlich: neue Diagnosen, Verlauf bestehender Krankheiten, Tod durch Krankheit, Sucht-Folgen. */
export function yearHealth(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const ch = state.character;
  const l = life(state);
  const list = illnesses(state);

  // Wer rückwärts altert, hat als Kind einen alten Körper, für Krankheiten aber höchstens einen von 70.
  const body = Math.min(bodyAge(state, age), Math.max(age, 70));
  const gap = healthBaseline(body) - ch.stats.health;
  if (gap > 0) addStat(state, 'health', Math.round(gap * 0.15));

  for (const ill of [...list]) {
    const def = content.diseases.find((d) => d.id === ill.id);
    if (!def) continue;
    if (def.duration && age - ill.sinceAge >= def.duration) {
      l.illnesses = illnesses(state).filter((i) => i !== ill);
      continue;
    }
    applyDamage(state, def, ill.treated ? 0.5 : 1, false);
    const fatal = (def.fatal ?? 0) * (ill.treated ? 1 / 3 : 1);
    if (fatal > 0 && !def.duration && rng.chance(fatal)) return void kill(ch, def.name);
  }

  for (const def of content.diseases) {
    if (list.some((i) => i.id === def.id)) continue;
    if (!rng.chance(diseaseChance(state, content, def, body))) continue;
    illnesses(state).push({ id: def.id, sinceAge: age, treated: false });
    applyDamage(state, def, 1, true);
    log(state, tr`${def.emoji} Diagnose: ${def.name}.`, age);
    const fatal = def.duration ? (def.fatal ?? 0) * (body >= (def.fatalAge ?? 0) ? 1 : 0.1) : 0;
    if (fatal > 0 && rng.chance(fatal)) return void kill(ch, def.name);
  }

  // Sucht und Lebensstil
  const vars = (l.vars ??= {});
  if (hasFlag(state, 'raucher')) {
    addStat(state, 'health', -1);
    addStat(state, 'fitness', -1);
  }
  if ((vars.alkohol ?? 0) >= 4) addStat(state, 'health', -rng.int(1, 3));
  if ((vars.sucht ?? 0) >= 3) {
    addStat(state, 'health', -rng.int(2, 5));
    if (rng.chance(0.03 * (vars.sucht ?? 0))) return void kill(ch, tr`Überdosis`);
  }
  if (hasFlag(state, 'raucher') && rng.chance(0.03)) {
    setFlag(state, 'raucher', false);
    log(state, tr`Du hast es geschafft, mit dem Rauchen aufzuhören.`, age);
  }
}

export function treatmentCost(state: GameState, base: number): number {
  const factor = world.countryId(state) === 'US' ? 12 : 1;
  // Privatarzt (advisors.ts) erkennt Krankheiten früher, die Behandlung wird günstiger.
  return world.localPrice(state, base * factor * costFactor(state, 'behandlung'));
}

export function treat(state: GameState, content: LifeContent, illnessId: string): { state: GameState; success: boolean; text: string } {
  const ill = illnesses(state).find((i) => i.id === illnessId);
  const def = content.diseases.find((d) => d.id === illnessId);
  if (!ill || !def) throw new Error('Diese Krankheit hast du nicht.');
  if (!def.treat) return { state, success: false, text: tr`Dagegen gibt es keine wirksame Behandlung.` };
  if (ill.treated && (def.manage || MANAGED.includes(def.id))) return { state, success: false, text: tr`Du bist schon in Behandlung.` };
  const slot = `behandlung:${illnessId}`;
  if (life(state).actionsThisYear.includes(slot)) return { state, success: false, text: tr`Dieses Jahr schon versucht.` };
  const cost = treatmentCost(state, def.treat.cost);
  if (state.character.money < cost) return { state, success: false, text: tr`Die Behandlung kostet ${formatMoney(cost, state)}. Das hast du nicht.` };
  const next = clone(state);
  life(next).actionsThisYear.push(slot);
  next.character.money -= cost;
  const ok = withRng(next, (rng) => rng.chance(def.treat!.success));
  const n = illnesses(next).find((i) => i.id === illnessId)!;
  let text: string;
  if (!ok) text = tr`${def.treat.label} hat leider nicht angeschlagen.`;
  else if (def.manage || MANAGED.includes(def.id) || !def.chronic) {
    n.treated = true;
    text = tr`${def.treat.label}: ${def.name} ist jetzt gut eingestellt.`;
  } else {
    life(next).illnesses = illnesses(next).filter((i) => i.id !== illnessId);
    addStat(next, 'health', 8);
    text = tr`${def.treat.label} war erfolgreich. ${def.name} ist geheilt.`;
  }
  log(next, text);
  return { state: next, success: ok, text };
}

/** Lebensstil-Aktionen rund um Gesundheit (je einmal pro Jahr). */
export const HEALTH_ACTIONS = [
  { id: 'rauchstopp', label: tr`Mit dem Rauchen aufhören`, emoji: '🚭', needsFlag: 'raucher' },
  { id: 'entzug', label: tr`Entzugsklinik`, emoji: '🏥', needsVar: 'sucht', cost: 3000 },
  { id: 'weniger_trinken', label: tr`Weniger trinken`, emoji: '🚱', needsVar: 'alkohol' },
  { id: 'therapie', label: tr`Psychotherapie`, emoji: '🛋️', cost: 600, minAge: 14 },
  { id: 'checkup', label: tr`Vorsorgeuntersuchung`, emoji: '🩺', cost: 50, minAge: 18 },
] as const;

export function healthActions(state: GameState) {
  const l = life(state);
  return HEALTH_ACTIONS.filter((a) => {
    if ('needsFlag' in a && !hasFlag(state, a.needsFlag)) return false;
    if ('needsVar' in a && (l.vars?.[a.needsVar] ?? 0) < 1) return false;
    if ('minAge' in a && state.character.age < a.minAge) return false;
    return true;
  }).map((a) => ({ ...a, cost: 'cost' in a ? treatmentCost(state, a.cost) : 0, used: l.actionsThisYear.includes(`gesund:${a.id}`) }));
}

export function doHealthAction(state: GameState, content: LifeContent, id: string): { state: GameState; success: boolean; text: string } {
  const action = healthActions(state).find((a) => a.id === id);
  if (!action) throw new Error('Diese Aktion gibt es gerade nicht.');
  if (action.used) return { state, success: false, text: tr`Dieses Jahr schon gemacht.` };
  if (state.character.money < action.cost) return { state, success: false, text: tr`Dafür reicht dein Geld nicht.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push(`gesund:${id}`);
  next.character.money -= action.cost;
  const vars = (l.vars ??= {});
  const res = withRng(next, (rng): { success: boolean; text: string } => {
    switch (id) {
      case 'rauchstopp':
        if (rng.chance(0.3)) {
          setFlag(next, 'raucher', false);
          addStat(next, 'health', 3);
          return { success: true, text: tr`Rauchfrei! Deine Lunge dankt es dir.` };
        }
        return { success: false, text: tr`Nach drei Wochen hast du wieder angefangen.` };
      case 'entzug':
        if (rng.chance(0.55)) {
          vars.sucht = 0;
          addStat(next, 'happiness', 5);
          return { success: true, text: tr`Die Entzugsklinik war hart, aber du bist clean.` };
        }
        vars.sucht = Math.max(0, (vars.sucht ?? 0) - 1);
        return { success: false, text: tr`Du brichst den Entzug ab.` };
      case 'weniger_trinken':
        vars.alkohol = Math.max(0, (vars.alkohol ?? 0) - rng.int(1, 2));
        return { success: true, text: tr`Du trinkst bewusst weniger.` };
      case 'therapie': {
        addStat(next, 'happiness', rng.int(4, 10));
        const dep = illnesses(next).find((i) => i.id === 'depression' || i.id === 'burnout');
        if (dep && rng.chance(0.4)) {
          l.illnesses = illnesses(next).filter((i) => i !== dep);
          return { success: true, text: tr`Die Therapie hilft dir aus dem Tief.` };
        }
        if (hasFlag(next, 'spielsucht') && rng.chance(0.4)) {
          setFlag(next, 'spielsucht', false);
          vars.spiel = 0;
          return { success: true, text: tr`In der Therapie lernst du, mit dem Spielen aufzuhören.` };
        }
        return { success: true, text: tr`Die Gespräche tun dir gut.` };
      }
      case 'checkup': {
        // Früh erkannt: eine unbehandelte Krankheit gilt als behandelt (halber Schaden, weniger Risiko).
        const ill = activeIllnesses(next, content).find((i) => !i.treated && i.def.treat);
        if (ill) {
          illnesses(next).find((i) => i.id === ill.id)!.treated = true;
          return { success: true, text: tr`Früh erkannt: ${ill.def.name}. Die Behandlung beginnt sofort.` };
        }
        addStat(next, 'health', 1);
        return { success: true, text: tr`Alles in Ordnung.` };
      }
      default:
        throw new Error(`Unbekannte Aktion "${id}".`);
    }
  });
  log(next, res.text);
  return { state: next, ...res };
}
