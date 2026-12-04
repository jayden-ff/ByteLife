import { STAT_KEYS, type Character, type Conditions, type Range } from './types';

function inRange(value: number, range: Range | undefined): boolean {
  if (!range) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

/** Prüft, ob alle angegebenen Bedingungen auf die Figur zutreffen. Fehlende Bedingungen gelten als erfüllt. */
export function checkConditions(c: Conditions | undefined, ch: Character): boolean {
  if (!c) return true;
  if (c.minAge !== undefined && ch.age < c.minAge) return false;
  if (c.maxAge !== undefined && ch.age > c.maxAge) return false;
  if (c.stats) {
    for (const key of STAT_KEYS) {
      if (!inRange(ch.stats[key], c.stats[key])) return false;
    }
  }
  if (!inRange(ch.money, c.money)) return false;
  if (c.flagsAll && !c.flagsAll.every((f) => ch.flags.includes(f))) return false;
  if (c.flagsNone && c.flagsNone.some((f) => ch.flags.includes(f))) return false;
  if (c.inSchool !== undefined && ch.flags.includes('inSchool') !== c.inSchool) return false;
  if (c.hasJob !== undefined && ch.flags.includes('hasJob') !== c.hasJob) return false;
  return true;
}
