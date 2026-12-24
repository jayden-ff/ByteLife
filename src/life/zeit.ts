/*
 * Kalender: Jedes Leben hat einen Jahrgang, das Spieljahr ist Jahrgang plus Alter. Darauf bauen die Ereignisse aus der
 * echten Welt auf (events-zeit, Bedingung jahr in weltlage.ts) und die festen Weltlagen (weltlage.ts). Ohne Angabe beginnt ein Leben HEUTE.
 *
 * epoche() liest aus einem deutschen Text, ab welchem Jahr er möglich ist (Handy, Streaming, KI). src/content/index.ts
 * setzt daraus ab an Ereignissen und Antworten, damit 1969 niemand sein Smartphone ins Klo fallen lässt.
 */
import { inRange, Rng, type GameState, type Range } from '../core';
import { tr } from '../i18n';
import type { LifeData } from './types';

/** Das Jahr, in dem ein Leben ohne Angabe beginnt. */
export const HEUTE = 2026;
export const ERSTER_JAHRGANG = 1950;

/** Kalenderjahr, in dem die Figur age Jahre alt ist. */
export function jahr(state: GameState, age = state.character.age): number {
  return ((state.extra.life as LifeData | undefined)?.jahrgang ?? HEUTE) + age;
}

/** Gewürfelter Jahrgang: meist die letzten vierzig Jahre, selten älter. */
export function randomJahrgang(seed: number): number {
  const rng = new Rng((seed ^ 0x2f6e2b1) >>> 0);
  const [from, to] = [[1990, HEUTE], [1970, 1989], [ERSTER_JAHRGANG, 1969]][rng.weightedIndex([72, 19, 9])];
  return rng.int(from, to);
}

/** Was man je nach Jahrgang miterlebt, für die Auswahl beim neuen Leben. */
const MARKEN: [number, string][] = [
  [1969, tr`Mondlandung`], [1989, tr`Mauerfall`], [2001, tr`11. September`], [2007, tr`Telefon ohne Tasten`],
  [2020, tr`Pandemie`], [2023, tr`KI für alle`], [2029, tr`Asteroid ganz nah`], [2061, tr`Halleyscher Komet`],
];

/** Bis zu fünf Ereignisse mit dem Alter, das die Figur dann hat. */
export function zeitmarken(jahrgang: number): { jahr: number; text: string; age: number }[] {
  return MARKEN.map(([j, text]) => ({ jahr: j, text, age: j - jahrgang })).filter((m) => m.age >= 3 && m.age <= 85).slice(0, 5);
}

/** Jahr passt zu: Zahl, Liste von Jahren oder { min, max, alle } (alle: 4 = nur jedes vierte Jahr ab min). */
export type JahrBedingung = number | number[] | (Range & { alle?: number });

export function jahrPasst(now: number, want: JahrBedingung): boolean {
  if (typeof want === 'number') return now === want;
  if (Array.isArray(want)) return want.includes(now);
  return inRange(now, want) && (!want.alle || (now - (want.min ?? 0)) % want.alle === 0);
}

const EPOCHEN: [RegExp, number][] = [
  [/\bKI\b|\bKI-|Chatbot|Deepfake|Sprachmodell/, 2022],
  [/E-Scooter|Videocall|Videokonferenz|Homeoffice|auf stumm/i, 2015],
  [/Drohne|Krypto|Bitcoin|Coins?\b/, 2013],
  [/Influenc|[Ss]tream|Podcast|Follower|Hashtag|Selfie|\bviral|\bLikes?\b|Sprachnachricht|Emoji|QR-Code|\bApps?\b|Smartphone|Tablet|Gruppenchat|Klassenchat|\bMemes?\b|\bPosts?\b|[Gg]epostet/, 2009],
  [/Internet|[Oo]nline|\bE-?Mails?\b|\bMails?\b|Website|Webseite|Suchmaschine|[Gg]oogel|\bChats?\b|WLAN|\bNavi\b|Kommentarspalte/, 1998],
  [/Handy|\bSMS\b|Klingelton|Laptop/, 1997],
  [/Computer|Videospiel|Konsole/, 1983],
];

/** Frühestes Jahr, in das ein deutscher Text passt, oder undefined für zeitlose Texte. */
export function epoche(text: string): number | undefined {
  const words = EPOCHEN.find(([re]) => re.test(text))?.[1] ?? 0;
  const years = [...text.matchAll(/\b(?:19|20)\d\d\b/g)].map((m) => Number(m[0])).filter((y) => y <= HEUTE);
  return Math.max(words, ...years) || undefined;
}
