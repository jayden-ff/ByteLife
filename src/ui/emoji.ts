import type { LogEntry, StatKey } from '../core';
import { catalog } from '../content';
import type { Appearance } from '../world';

/** Emojis als Bildsprache der Oberfläche. Ereignisse, Jobs und Schulstufen bringen ihr Emoji aus den Inhaltsdaten mit. */

/** Werte bekommen je nach Höhe ein passendes Gesicht bzw. Symbol. */
const STAT_EMOJI: Record<StatKey, [high: string, mid: string, low: string]> = {
  happiness: ['😄', '🙂', '😞'],
  smarts: ['🧠', '🧠', '🧠'],
  looks: ['✨', '✨', '✨'],
  health: ['❤️', '❤️‍🩹', '🤕'],
  fitness: ['💪', '💪', '🛋️'],
};

export function statEmoji(key: StatKey, value: number): string {
  const [high, mid, low] = STAT_EMOJI[key];
  return value >= 70 ? high : value >= 35 ? mid : low;
}

const SKIN = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'];
const ZWJ = '\u200D';

/**
 * Figur nach Lebensphase, Geschlecht, Haarfarbe und Hautton (Emoji-Hautton-Modifikatoren).
 * Ohne Aussehen (alte Spielstände) neutral.
 */
export function avatarEmoji(age: number, alive: boolean, look?: Appearance): string {
  if (!alive) return '🪦';
  const tone = SKIN[look?.skinTone ?? 0] ?? '';
  const g = look?.gender ?? 'diverse';
  const pick = (f: string, m: string, d: string) => (g === 'female' ? f : g === 'male' ? m : d);
  if (age < 3) return `👶${tone}`;
  if (age < 13) return pick('👧', '👦', '🧒') + tone;
  if (age >= 65) return pick('👵', '👴', '🧓') + tone;
  const hair = age >= 55 ? 'grau' : look?.hair;
  const base = pick('👩', '👨', '🧑');
  if (hair === 'blond') return `👱${tone}${g === 'female' ? `${ZWJ}♀️` : g === 'male' ? `${ZWJ}♂️` : ''}`;
  if (hair === 'rot') return `${base}${tone}${ZWJ}🦰`;
  if (hair === 'grau') return `${base}${tone}${ZWJ}🦳`;
  return base + tone;
}

/** Lebensphase für die Zeitleiste. */
export function phaseEmoji(age: number): string {
  if (age < 3) return '🍼';
  if (age < 6) return '🧸';
  if (age < 18) return '🎒';
  if (age < 30) return '🌱';
  if (age < 65) return '🌳';
  return '🍂';
}

/** Einträge ohne Ereignis (Geburt, Schule, Job, Tod) werden am Text erkannt. */
const TEXT_EMOJI: [RegExp, string][] = [
  [/^Erfolg freigeschaltet|^Achievement unlocked/, '🏆'],
  [/geboren/i, '🐣'],
  [/gestorben/i, '🪦'],
  [/Rente/i, '🌅'],
  [/entlassen/i, '📦'],
  [/gekündigt/i, '🚪'],
  [/abgebrochen/i, '🚫'],
  [/Abschluss geschafft|Schule abgeschlossen/i, '🎉'],
  [/Absage/i, '📭'],
  [/Zusage/i, '🤝'],
  [/Studium/i, '🎓'],
  [/Ausbildung/i, '🛠️'],
  [/Grundschule/i, '✏️'],
  [/Schule/i, '🎒'],
  [/Geld verdienen|Job|arbeitest/i, '💼'],
  [/Sport/i, '🏃'],
  [/gelernt/i, '📚'],
  [/Zeit für dich/i, '🧘'],
  [/Frisur/i, '💇'],
  [/Ärztin|Arzt/i, '🩺'],
];

export function logEmoji(entry: LogEntry): string {
  if (entry.eventId) {
    const emoji = catalog.byId.get(entry.eventId)?.emoji;
    if (emoji) return emoji;
  }
  for (const [re, emoji] of TEXT_EMOJI) if (re.test(entry.text)) return emoji;
  return '•';
}

export const QUICK_ACTION_EMOJI: Record<string, string> = {
  lernen: '📚',
  sport: '🏃',
  entspannen: '🧘',
  styling: '💇',
  arzt: '🩺',
};

export const AFTER_SCHOOL_EMOJI: Record<string, string> = {
  ausbildung: '🛠️',
  studium: '🎓',
  arbeiten: '💼',
};
