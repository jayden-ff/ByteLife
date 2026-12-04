import { world as worldState } from '../world';
import type { GameState, Stats } from '../core';
import { EDUCATION_LABEL, life } from './life';
import type { CareerEntry, LifeData } from './types';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  check: (state: GameState, l: LifeData) => boolean;
}

/** Erfolge am Lebensende. Eigene Ideen, leicht um weitere ergänzbar. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'achtzig', title: 'Goldene Jahre', description: 'Mindestens 80 Jahre alt geworden.', check: (s) => s.character.age >= 80 },
  { id: 'hundert', title: 'Ein Jahrhundert', description: 'Den 100. Geburtstag gefeiert.', check: (s) => s.character.age >= 100 },
  { id: 'abschluss', title: 'Schule geschafft', description: 'Die Schule mit Abschluss beendet.', check: (_s, l) => l.completedStages.includes('weiterfuehrend') },
  { id: 'einserschnitt', title: 'Musterschüler', description: 'Die Schule mit sehr guten Noten beendet.', check: (s) => schoolLeavingGrade(s) >= 85 },
  { id: 'ausbildung', title: 'Handwerk mit Zukunft', description: 'Eine Ausbildung abgeschlossen.', check: (_s, l) => l.completedStages.includes('ausbildung') },
  { id: 'studium', title: 'Akademische Würden', description: 'Ein Studium abgeschlossen.', check: (_s, l) => l.completedStages.includes('studium') },
  { id: 'treue', title: 'Treue Seele', description: '20 Jahre oder länger im selben Job.', check: (_s, l) => allJobs(l).some((j) => j.toAge - j.fromAge >= 20) },
  { id: 'jobhopper', title: 'Viel gesehen', description: 'In mindestens vier verschiedenen Jobs gearbeitet.', check: (_s, l) => new Set(allJobs(l).map((j) => j.id)).size >= 4 },
  { id: 'aerztin', title: 'Halbgott in Weiß', description: 'Als Ärztin oder Arzt gearbeitet.', check: (_s, l) => allJobs(l).some((j) => j.id === 'aerztin') },
  { id: 'sparfuchs', title: 'Sparfuchs', description: 'Mindestens 100.000 € auf dem Konto gehabt.', check: (_s, l) => l.peakMoney >= 100_000 },
  { id: 'millionaer', title: 'Siebenstellig', description: 'Eine Million € auf dem Konto gehabt.', check: (_s, l) => l.peakMoney >= 1_000_000 },
  { id: 'lotto', title: 'Glückspilz', description: 'Den großen Rubbellos-Gewinn gezogen.', check: (s) => s.character.flags.includes('lottogewinn') },
  { id: 'haustier', title: 'Tierfreund', description: 'Ein eigenes Haustier gehabt.', check: (s) => s.character.flags.includes('hat_haustier') },
  { id: 'sonnenschein', title: 'Sonnenschein', description: 'Mit Glück über 85 gestorben.', check: (s) => s.character.stats.happiness >= 85 },
  { id: 'sportskanone', title: 'Sportskanone', description: 'Mit Fitness über 75 gestorben.', check: (s) => s.character.stats.fitness >= 75 },
  { id: 'saubere_weste', title: 'Saubere Weste', description: 'Nie vorbestraft gewesen und mindestens 40 geworden.', check: (s) => s.character.age >= 40 && !s.character.flags.includes('vorbestraft') },
];

function allJobs(l: LifeData): Pick<CareerEntry, 'id' | 'title' | 'fromAge' | 'toAge'>[] {
  return l.career;
}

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
  achievements: { id: string; title: string; description: string }[];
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
    money: ch.money,
    peakMoney: l.peakMoney,
    education: EDUCATION_LABEL[l.education],
    career: [...l.career],
    eventsExperienced: state.seenEvents.length,
    achievements: ACHIEVEMENTS.filter((a) => a.check(state, l)).map(({ id, title, description }) => ({ id, title, description })),
    highlights: eventLog.filter((_, i) => i % step === 0).slice(0, 6).map(({ age, text }) => ({ age, text })),
  };
}

/** Note des Schulabschlusses (Hochschulreife oder sonst höchster Schulabschluss), -1 ohne Abschluss. */
function schoolLeavingGrade(state: GameState): number {
  const quals = (state.extra.world ? worldState(state).qualifications : []).filter((q) =>
    ['hochschulreife', 'fachhochschulreife', 'mittlere_reife', 'pflichtschule'].includes(q.id),
  );
  return Math.max(-1, ...quals.map((q) => q.grade ?? -1));
}
