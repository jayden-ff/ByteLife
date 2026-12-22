/* Holzart eines Lebens: Am Ende zeigt sich, aus welchem Holz die Figur war. Alle gefundenen Arten stehen im Sammelalbum. */
import type { GameState } from '../core';
import { life, statSeries, type LifeContent } from '../life';
import { tr } from '../i18n';
import { metaContext } from './achievements';
import { metricValue } from './conditions';
import { registerAlbum, type MetaContext } from './registry';

export type TreeShape = 'rund' | 'hoch' | 'spitz' | 'haengend' | 'palme' | 'dorn' | 'bonsai' | 'treibholz' | 'kahl' | 'birke';

export interface Wood {
  id: string;
  name: string;
  /** Warum dieses Holz, in ein bis zwei Sätzen. */
  text: string;
  shape: TreeShape;
  /** Blätter und Stamm. */
  leaf: string;
  bark: string;
  /** Punkte in der Krone (Blüten, Früchte). */
  dots?: string;
}

interface WoodDef extends Wood {
  /** 0 = passt nicht, je höher, desto prägender. Das höchste gewinnt. */
  score: (m: (metric: string) => number, state: GameState) => number;
}

const when = (ok: boolean, v: number) => (ok ? v : 0);
const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 60);

const WOODS: WoodDef[] = [
  { id: 'kiefer', name: tr`Kiefer`, text: tr`Steht überall, fällt niemandem auf und trägt jedes Dach. Ohne Leute wie dich würde nichts halten.`, shape: 'spitz', leaf: '#3f9a6c', bark: '#b9713f', score: () => 30 },
  { id: 'mammutbaum', name: tr`Mammutbaum`, text: tr`Überragt alles ringsum und nimmt den anderen dabei ein wenig Licht. Man sieht dich noch von der Autobahn.`, shape: 'hoch', leaf: '#4fae7a', bark: '#a8452c', score: (m) => { const top = Math.max(m('peakMoneyEur'), m('companyValueEur')); return when(top >= 2_000_000, Math.min(94, 46 + 16 * Math.log10(top / 1_000_000) + when(m('employees') >= 50, 8))); } },
  { id: 'schlehdorn', name: tr`Schlehdorn`, text: tr`Hübsche Blüten, lange Dornen. Wer durch deine Hecke wollte, kam mit Kratzern wieder heraus, meistens auch die Polizei.`, shape: 'dorn', leaf: '#8d7bd8', bark: '#5b4a8a', dots: '#ffffff', score: (m) => when(m('convictions') >= 1 && m('crimes') >= 3, Math.min(93, 50 + m('crimes') * 1.5 + m('prisonYears') * 2 + m('escapes') * 8)) },
  { id: 'eibe', name: tr`Eibe`, text: tr`In allen Teilen giftig, trotzdem unter Schutz. Nachweisen konnte man dir nie etwas.`, shape: 'rund', leaf: '#2f7d5b', bark: '#7a3b2e', dots: '#ff4d5e', score: (m) => when(m('convictions') === 0 && m('crimes') >= 5, Math.min(90, 56 + m('crimes') * 2)) },
  { id: 'palme', name: tr`Palme`, text: tr`Auf jedem Foto drauf und immer im besten Licht. Dass du bei Sturm auch gewackelt hast, sah man auf den Bildern nicht.`, shape: 'palme', leaf: '#3fc08a', bark: '#c98b4e', score: (_m, s) => { const peak = (life(s).fame?.peakFame ?? 0); return when(peak >= 40, 34 + peak * 0.6); } },
  { id: 'linde', name: tr`Linde`, text: tr`Unter der Dorflinde wurde früher Recht gesprochen und gestritten. Du hast das hauptberuflich gemacht.`, shape: 'rund', leaf: '#a4d65e', bark: '#8a6b4a', score: (_m, s) => { const p = life(s).politics; const n = (p?.history.length ?? 0) + (p?.office ? 1 : 0); return when(n > 0, Math.min(90, 66 + n * 5)); } },
  { id: 'buche', name: tr`Buche`, text: tr`Aus Buchenholz waren die ersten Buchstaben. Du hast die meisten davon gelesen und viele davon ungefragt erklärt.`, shape: 'rund', leaf: '#e08a3c', bark: '#9aa0a8', score: (m) => (m('isced') >= 8 ? 73 : when(m('isced') === 7, 52)) },
  { id: 'apfelbaum', name: tr`Apfelbaum`, text: tr`Reiche Ernte. Der Apfel fällt nicht weit vom Stamm, bei dir lagen gleich mehrere in der Küche herum.`, shape: 'rund', leaf: '#5fbf5a', bark: '#8b5a3c', dots: '#ff5b4a', score: (m) => when(m('children') >= 3, Math.min(88, 40 + m('children') * 7)) },
  { id: 'kirschbaum', name: tr`Kirschbaum`, text: tr`Blüht jedes Mal, als wäre es das erste Mal. Danach fegt immer jemand die Blätter weg.`, shape: 'rund', leaf: '#ff9fc4', bark: '#7c4438', dots: '#ffffff', score: (m) => when(m('partners') >= 4, Math.min(88, 42 + m('partners') * 6)) },
  { id: 'treibholz', name: tr`Treibholz`, text: tr`Nirgends angewachsen, überall gewesen. Jede Küste hat dich ein Stück runder geschliffen.`, shape: 'treibholz', leaf: '#7fd3e8', bark: '#cdb79a', score: (m) => when(m('countries') >= 3, Math.min(90, 48 + m('countries') * 7)) },
  { id: 'esche', name: tr`Esche`, text: tr`Aus Esche baut man Schläger, Barren und Speere. Zäh, federnd und morgens um sechs schon draußen.`, shape: 'hoch', leaf: '#9bd36a', bark: '#a8a38f', score: (m) => Math.min(86, when(m('sportTitles') + m('sportCaps') > 0, 62 + m('sportTitles') * 4 + m('sportCaps') * 0.3) || when(m('missions') > 0, 58 + m('medals') * 5)) },
  { id: 'eiche', name: tr`Eiche`, text: tr`Langsam gewachsen, nie umgezogen, wenn es sich vermeiden ließ. An dich haben sich andere angelehnt.`, shape: 'rund', leaf: '#4f9d4a', bark: '#7a5638', score: (m) => Math.max(when(m('marriageYears') >= 35, 50 + (m('marriageYears') - 35) * 0.8), when(m('longestJob') >= 35, 50)) },
  { id: 'olivenbaum', name: tr`Olivenbaum`, text: tr`Knorrig, zäh und offenbar unsterblich. Mehrere Ärzte sind vor dir gegangen.`, shape: 'kahl', leaf: '#a9bd8a', bark: '#8d7f6a', score: (m) => when(m('age') >= 93, Math.min(92, 58 + (m('age') - 93) * 4)) },
  { id: 'birke', name: tr`Birke`, text: tr`Kommt als Erste, leuchtet am hellsten und bleibt nicht lange. Wo du standst, ist es jetzt dunkler.`, shape: 'birke', leaf: '#c6e36b', bark: '#f3efe6', score: (m) => when(m('age') < 45, 66 + (45 - m('age')) * 0.6) },
  { id: 'weide', name: tr`Weide`, text: tr`Bis zum Boden gebogen und wieder aufgestanden. Andere Bäume brechen, du hast geschwungen.`, shape: 'haengend', leaf: '#8fcf7c', bark: '#8a7350', score: (_m, s) => { const v = statSeries(s, 'happiness').values; return when(v.length > 10 && Math.min(...v) <= 20 && s.character.stats.happiness >= 65, 57); } },
  { id: 'bonsai', name: tr`Bonsai`, text: tr`Klein, aber jahrzehntelang mit der Nagelschere gepflegt. Was du gemacht hast, hast du richtig gemacht.`, shape: 'bonsai', leaf: '#4bb07a', bark: '#9a5b3a', score: (m) => when(m('hobbyMasters') >= 1, Math.min(68, 40 + m('hobbyMasters') * 5 + m('hobbyWins') * 0.12)) },
  { id: 'balsa', name: tr`Balsaholz`, text: tr`Das leichteste Holz der Welt. Gearbeitet hast du nie, untergegangen bist du auch nicht.`, shape: 'hoch', leaf: '#ffd98a', bark: '#ead9b8', score: (m) => when(m('jobs') === 0 && m('businesses') === 0 && m('age') >= 40, 72) },
  { id: 'totholz', name: tr`Totholz`, text: tr`Klingt schlimmer, als es ist: In keinem anderen Holz wohnt so viel Leben. Leicht hattest du es trotzdem nicht.`, shape: 'kahl', leaf: '#8a86a8', bark: '#6d6685', score: (_m, s) => when(s.character.age >= 20 && avg(statSeries(s, 'happiness').values) < 42, 70) },
];

/** Die Holzart, die am besten zu diesem Leben passt. */
export function woodOf(ctx: MetaContext): Wood {
  let hit = WOODS[0];
  let top = 0;
  for (const w of WOODS) {
    const v = w.score((id) => metricValue(ctx, id), ctx.state);
    if (v > top) (hit = w), (top = v);
  }
  return hit;
}

export const lifeWood = (state: GameState, content: LifeContent) => woodOf(metaContext(state, content));
export const WOOD_COUNT = WOODS.length;

registerAlbum({
  id: 'holz', emoji: '🌳', title: tr`Holzarten`, order: 7,
  items: () => WOODS.map((w) => ({ id: w.id, emoji: '🌳', title: w.name })),
  collect: (c) => (c.state.character.alive ? [] : [woodOf(c).id]),
});
