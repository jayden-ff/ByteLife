/* Lebensbilanz am Ende: Eckdaten für LifeSummaryView. */
import type { GameState, Stats } from '../core';
import { netWorth } from './assets';
import { EDUCATION_LABEL, life } from './life';
import type { CareerEntry } from './types';

/* Erfolge eines Lebens liegen im Meta-Modul (src/meta, state.extra.achievements). */

export interface LifeSummary {
  name: string;
  city: string;
  age: number;
  causeOfDeath: string;
  stats: Stats;
  money: number;
  peakMoney: number;
  education: string;
  career: CareerEntry[];
  eventsExperienced: number;
  /** Ein paar markante Momente aus dem Lebenslauf (Ereignisse mit Ausgang). */
  highlights: { age: number; text: string }[];
}

export function summarizeLife(state: GameState): LifeSummary {
  const ch = state.character;
  const l = life(state);
  const eventLog = ch.log.filter((e) => e.eventId);
  const step = Math.max(1, Math.ceil(eventLog.length / 6));
  return {
    name: `${ch.firstName} ${ch.lastName}`,
    city: l.city,
    age: ch.age,
    causeOfDeath: ch.causeOfDeath ?? 'unbekannt',
    stats: { ...ch.stats },
    money: netWorth(state),
    peakMoney: l.peakMoney,
    education: EDUCATION_LABEL[l.education],
    career: [...l.career],
    eventsExperienced: eventLog.length,
    highlights: eventLog.filter((_, i) => i % step === 0).slice(0, 6).map(({ age, text }) => ({ age, text })),
  };
}
