import type { LogEntry, StatKey } from '../core';
import { catalog } from '../content';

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

/** Figur nach Lebensphase. */
export function avatarEmoji(age: number, alive: boolean): string {
  if (!alive) return '🪦';
  if (age < 3) return '👶';
  if (age < 13) return '🧒';
  if (age < 65) return '🧑';
  return '🧓';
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
