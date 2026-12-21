import type { LogEntry, StatKey } from '../core';
import { catalog } from '../content';

/** Emojis als Kürzel in Daten und Code. Beim Anzeigen macht src/ui/jsx daraus die eigenen Symbole (siehe symbols/map.ts). */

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
