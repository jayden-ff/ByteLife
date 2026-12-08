import { world as worldState } from '../world';
import type { GameState, Stats } from '../core';
import { netWorth } from './assets';
import { EDUCATION_LABEL, life } from './life';
import { people } from './people';
import { world as lifeWorld } from './world';
import type { CareerEntry, LifeData } from './types';
import { heldOffice } from './politics';
import { tr } from '../i18n';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  check: (state: GameState, l: LifeData) => boolean;
}

/** Erfolge am Lebensende. Eigene Ideen, leicht um weitere ergänzbar. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'achtzig', title: tr`Goldene Jahre`, description: tr`Mindestens 80 Jahre alt geworden.`, check: (s) => s.character.age >= 80 },
  { id: 'hundert', title: tr`Ein Jahrhundert`, description: tr`Den 100. Geburtstag gefeiert.`, check: (s) => s.character.age >= 100 },
  { id: 'abschluss', title: tr`Schule geschafft`, description: tr`Die Schule mit Abschluss beendet.`, check: (s) => hasQual(s, ['pflichtschule', 'mittlere_reife', 'fachhochschulreife', 'hochschulreife', 'ged']) },
  { id: 'einserschnitt', title: tr`Musterschüler`, description: tr`Die Schule mit sehr guten Noten beendet.`, check: (s) => schoolLeavingGrade(s) >= 85 },
  { id: 'ausbildung', title: tr`Handwerk mit Zukunft`, description: tr`Eine Ausbildung abgeschlossen.`, check: (s) => hasQual(s, ['ausbildung', 'meister']) },
  { id: 'studium', title: tr`Akademische Würden`, description: tr`Ein Studium abgeschlossen.`, check: (s) => hasQual(s, ['associate', 'bachelor', 'master', 'staatsexamen', 'mba', 'jd', 'md', 'doktor']) },
  { id: 'doktor', title: tr`Doktorhut`, description: tr`Promoviert.`, check: (s) => hasQual(s, ['doktor']) },
  { id: 'treue', title: tr`Treue Seele`, description: tr`20 Jahre oder länger im selben Job.`, check: (_s, l) => allJobs(l).some((j) => j.toAge - j.fromAge >= 20) },
  { id: 'jobhopper', title: tr`Viel gesehen`, description: tr`In mindestens vier verschiedenen Jobs gearbeitet.`, check: (_s, l) => new Set(allJobs(l).map((j) => j.id)).size >= 4 },
  { id: 'aerztin', title: tr`Halbgott in Weiß`, description: tr`Als Ärztin oder Arzt gearbeitet.`, check: (_s, l) => allJobs(l).some((j) => j.id === 'medizin') },
  { id: 'spitze', title: tr`Ganz oben`, description: tr`Die höchste Stufe einer Karriere erreicht.`, check: (s) => s.character.flags.includes('karrierespitze') },
  { id: 'sparfuchs', title: tr`Sparfuchs`, description: tr`Mindestens 100.000 € Vermögen gehabt.`, check: (_s, l) => l.peakMoney >= 100_000 },
  { id: 'millionaer', title: tr`Siebenstellig`, description: tr`Eine Million € Vermögen gehabt.`, check: (_s, l) => l.peakMoney >= 1_000_000 },
  { id: 'eigenheim', title: tr`Eigene vier Wände`, description: tr`Eine Immobilie besessen.`, check: (s) => s.character.flags.includes('immobilieGekauft') },
  { id: 'lotto', title: tr`Glückspilz`, description: tr`Einen großen Gewinn im Glücksspiel gemacht.`, check: (s) => s.character.flags.includes('lottogewinn') },
  { id: 'ehe', title: tr`Ja, ich will`, description: tr`Geheiratet.`, check: (s) => s.character.flags.includes('warVerheiratet') || s.character.flags.includes('verheiratet') },
  { id: 'grossfamilie', title: tr`Großfamilie`, description: tr`Drei oder mehr Kinder bekommen.`, check: (s) => people(s).list.filter((p) => p.role === 'kind').length >= 3 },
  { id: 'freundeskreis', title: tr`Nie allein`, description: tr`Mit mindestens fünf engen Freunden.`, check: (s) => people(s).list.filter((p) => p.alive && p.role === 'freund' && p.bond >= 60).length >= 5 },
  { id: 'talent', title: tr`Naturtalent`, description: tr`In einem Hobby richtig gut geworden.`, check: (s) => s.character.flags.some((f) => f.startsWith('talent_')) },
  { id: 'hobbymeister', title: tr`Meisterhaft`, description: tr`In einem Hobby die Stufe Meister erreicht.`, check: (s) => s.character.flags.includes('hobby_meister') },
  { id: 'hobbysieg', title: tr`Siegertyp`, description: tr`Einen Hobby-Wettbewerb gewonnen.`, check: (s) => s.character.flags.includes('hobby_sieg') },
  { id: 'hobbyprofi', title: tr`Leidenschaft, die sich lohnt`, description: tr`Mit einem Hobby über 20.000 verdient.`, check: (s) => s.character.flags.includes('hobby_verdienst') },
  { id: 'beraterteam', title: tr`Gut beraten`, description: tr`Drei Berater gleichzeitig unter Vertrag gehabt.`, check: (s) => s.character.flags.includes('beraterteam') },
  { id: 'erbe', title: tr`Das Erbe`, description: tr`Ein Erbe angetreten.`, check: (s) => s.character.flags.includes('geerbt') },
  { id: 'knast', title: tr`Hinter Gittern`, description: tr`Im Gefängnis gesessen.`, check: (_s, l) => (l.vars?.haftGesamt ?? 0) > 0 },
  { id: 'haustier', title: tr`Tierfreund`, description: tr`Ein eigenes Haustier gehabt.`, check: (s) => s.character.flags.includes('hat_haustier') },
  { id: 'sonnenschein', title: tr`Sonnenschein`, description: tr`Mit Glück über 85 gestorben.`, check: (s) => s.character.stats.happiness >= 85 },
  { id: 'sportskanone', title: tr`Sportskanone`, description: tr`Mit Fitness über 75 gestorben.`, check: (s) => s.character.stats.fitness >= 75 },
  { id: 'mandat', title: tr`Volksvertreter`, description: tr`Ein politisches Amt gewonnen.`, check: (s) => s.character.flags.includes('warImAmt') },
  { id: 'rathaus', title: tr`Chef im Rathaus`, description: tr`Bürgermeister geworden.`, check: (s) => heldOffice(s, ['buergermeister']) },
  { id: 'parlament', title: tr`Hohes Haus`, description: tr`Ins nationale Parlament gewählt.`, check: (s) => heldOffice(s, ['parlament', 'senat']) },
  { id: 'kabinett', title: tr`Am Kabinettstisch`, description: tr`Ministerin oder Minister gewesen.`, check: (s) => heldOffice(s, ['minister']) },
  { id: 'regierungschef', title: tr`Regierungsspitze`, description: tr`Ein Land regiert.`, check: (s) => heldOffice(s, ['regierungschef', 'landeschef']) },
  { id: 'staatsoberhaupt', title: tr`Staatsoberhaupt`, description: tr`Präsidentin oder Präsident geworden.`, check: (s) => heldOffice(s, ['praesident']) },
  { id: 'korrupt', title: tr`Hand aufgehalten`, description: tr`Im Amt Geld angenommen.`, check: (s) => s.character.flags.includes('bestechlich') },
  { id: 'saubere_weste', title: tr`Saubere Weste`, description: tr`Nie vorbestraft gewesen und mindestens 40 geworden.`, check: (s) => s.character.age >= 40 && !s.character.flags.includes('vorbestraft') && !s.character.flags.includes('warVorbestraft') },
  { id: 'freispruch', title: tr`Im Zweifel für dich`, description: tr`Vor Gericht freigesprochen worden.`, check: (_s, l) => (l.justice?.stats.acquittals ?? 0) > 0 },
  { id: 'phantom', title: tr`Phantom`, description: tr`Zehn Taten gelungen und nie verurteilt.`, check: (_s, l) => (l.justice?.stats.success ?? 0) >= 10 && (l.justice?.stats.convictions ?? 0) === 0 },
  { id: 'ausbrecher', title: tr`Über alle Mauern`, description: tr`Aus dem Gefängnis ausgebrochen.`, check: (_s, l) => (l.justice?.stats.escapes ?? 0) > 0 },
  { id: 'pate', title: tr`Ganz oben in der Unterwelt`, description: tr`Boss einer Organisation geworden.`, check: (s) => s.character.flags.includes('pate') },
  { id: 'kronzeuge', title: tr`Kronzeuge`, description: tr`Im Verhör ausgepackt.`, check: (_s, l) => (l.justice?.stats.snitched ?? 0) > 0 },
  { id: 'zweite_chance', title: tr`Zweite Chance`, description: tr`Vorzeitig auf Bewährung entlassen worden.`, check: (_s, l) => (l.justice?.stats.paroles ?? 0) > 0 },
];

/** Abschluss vorhanden (Welt-Abschlüsse oder alte Bildungsstufen). */
function hasQual(state: GameState, ids: string[]): boolean {
  return lifeWorld.qualifications(state).some((q) => ids.includes(q.id));
}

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
    money: netWorth(state),
    peakMoney: l.peakMoney,
    education: EDUCATION_LABEL[l.education],
    career: [...l.career],
    eventsExperienced: eventLog.length,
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
