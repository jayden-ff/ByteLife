import type { GameState } from '../core';
import { netWorth } from './assets';
import { advisorTier } from './hooks';
import { living, partnerOf } from './people';
import type { Hobby } from './hobbies';
import type { LifeContent } from './types';
import { addStat, life } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Grundzufriedenheit: Glück pendelt sich langsam auf einen Wert ein, der vom Leben abhängt
 * (Beziehungen, Freunde, Hobbys, finanzielle Sicherheit, Gesundheit, Stress).
 *
 * Warum: Ohne diesen Ausgleich summierten sich kleine Abzüge (Einsamkeit, Jobstress, Krankheiten, Todesfälle)
 * über Jahrzehnte, und viele Leben endeten ab 60 bei Glück 0 bis 10, selbst mit viel Vermögen.
 * Jetzt zieht die Grundzufriedenheit ein tiefes Glück jedes Jahr ein Stück nach oben (35 % des Abstands, höchstens +8).
 * Was darüber liegt, bleibt: Aktivitäten, Hobbys und schöne Ereignisse können Glück weiter heben.
 *
 * happinessFactors() liefert die Gründe als Liste, damit die Anzeige erklären kann, wie man gegensteuert.
 */

export interface HappinessFactor {
  id: string;
  emoji: string;
  label: string;
  /** Beitrag zur Grundzufriedenheit (positiv oder negativ). */
  value: number;
  /** Tipp zum Gegensteuern (nur bei fehlenden oder negativen Faktoren). */
  tip?: string;
}

export const BASE_CONTENTMENT = 45;
/** Anteil des Abstands zur Grundzufriedenheit, der jedes Jahr aufgeholt wird. */
export const CONTENTMENT_PULL = 0.35;
export const CONTENTMENT_MAX_STEP = 8;

function hobbyList(state: GameState): Hobby[] {
  return (state.extra.life as { hobbies?: Hobby[] } | undefined)?.hobbies ?? [];
}

export function happinessFactors(state: GameState, content?: LifeContent): HappinessFactor[] {
  const ch = state.character;
  const age = ch.age;
  const l = life(state);
  const out: HappinessFactor[] = [];
  if (age < 14) return out;

  const partner = partnerOf(state);
  if (partner && partner.bond >= 50) out.push({ id: 'partner', emoji: '💞', label: tr`Glückliche Beziehung`, value: 8 });
  else if (partner) out.push({ id: 'partner', emoji: '💔', label: tr`Beziehung kriselt`, value: 0, tip: tr`Zeit mit ${partner.firstName} verbringen` });

  const close = living(state, 'freund').filter((p) => p.bond >= 60).length;
  if (close > 0) out.push({ id: 'freunde', emoji: '🫂', label: close === 1 ? tr`Eine enge Freundschaft` : tr`${close} enge Freunde`, value: Math.min(12, close * 4) });
  const lonely = !partner && !living(state, 'freund').some((p) => p.bond >= 40);
  if (lonely) out.push({ id: 'einsam', emoji: '🥀', label: tr`Einsamkeit`, value: -10, tip: tr`Freunde treffen, ein Hobby mit anderen anfangen oder ausgehen` });

  const kids = living(state, 'kind').length;
  if (kids > 0 && age >= 20) out.push({ id: 'kinder', emoji: '👨‍👧', label: tr`Familie`, value: Math.min(6, kids * 3) });

  const active = hobbyList(state).filter((h) => h.practiced || h.skill >= 30).length;
  if (active > 0) out.push({ id: 'hobbys', emoji: '🎨', label: active === 1 ? tr`Ein Hobby` : tr`${active} Hobbys`, value: Math.min(8, active * 4) });
  else if (age >= 18) out.push({ id: 'hobbys', emoji: '🎨', label: tr`Kein Hobby`, value: 0, tip: tr`Ein Hobby anfangen und regelmäßig üben` });

  if (age >= 18) {
    const need = Math.max(1, world.livingCost(state));
    const worth = netWorth(state);
    if (ch.money < 0) out.push({ id: 'geld', emoji: '😰', label: tr`Konto im Minus`, value: -8, tip: tr`Ausgaben senken (Lebensstil) oder Anlagen verkaufen` });
    else if (worth >= need * 15) out.push({ id: 'geld', emoji: '🛡️', label: tr`Finanziell abgesichert`, value: 10 });
    else if (worth >= need * 3) out.push({ id: 'geld', emoji: '💶', label: tr`Rücklagen`, value: 5 });
  }

  if (l.retired) out.push({ id: 'rente', emoji: '🏖️', label: tr`Ruhestand und freie Zeit`, value: 5 });
  const stress = l.job ? (content?.jobs.find((j) => j.id === l.job!.id)?.stress ?? 5) : 0;
  if (stress >= 7) out.push({ id: 'stress', emoji: '😵', label: tr`Stressiger Job`, value: -6, tip: tr`Einen ruhigeren Job suchen oder öfter entspannen` });

  if (ch.stats.health < 25) out.push({ id: 'gesundheit', emoji: '🤒', label: tr`Schlechte Gesundheit`, value: -12, tip: tr`Zum Arzt gehen, Sport, eine Ärztin als Beraterin` });
  else if (ch.stats.health < 45) out.push({ id: 'gesundheit', emoji: '🤕', label: tr`Angeschlagene Gesundheit`, value: -5, tip: tr`Zum Arzt gehen und Sport treiben` });

  if (advisorTier(state, 'coach') > 0) out.push({ id: 'coach', emoji: '🧘', label: tr`Coaching`, value: 3 + 2 * advisorTier(state, 'coach') });

  return out;
}

/** Wert, auf den sich Glück langfristig von unten einpendelt (15 bis 90). */
export function contentment(state: GameState, content?: LifeContent): number {
  const sum = happinessFactors(state, content).reduce((s, f) => s + f.value, 0);
  return Math.max(15, Math.min(90, BASE_CONTENTMENT + sum));
}

/** Im Jahreslauf: tiefes Glück ein Stück Richtung Grundzufriedenheit ziehen. */
export function yearWellbeing(state: GameState, content: LifeContent, age: number) {
  if (age < 14 || !state.character.alive) return;
  const target = contentment(state, content);
  const h = state.character.stats.happiness;
  if (h >= target) return;
  const step = Math.min(CONTENTMENT_MAX_STEP, Math.round((target - h) * CONTENTMENT_PULL));
  if (step > 0) addStat(state, 'happiness', step);
}
