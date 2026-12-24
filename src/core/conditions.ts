/* Prüft die Bedingungen von Ereignissen (conditions), Zusatzschlüssel über ConditionHandler. */
import { STAT_KEYS, type Character, type Conditions, type GameState, type Range } from './types';

/** Zusätzliche Bedingung außerhalb des Kerns (z. B. job, partner). Bekommt den ganzen Zustand. */
export type ConditionHandler = (state: GameState, value: unknown) => boolean;
export type ConditionHandlers = Readonly<Record<string, ConditionHandler>>;

export const CORE_CONDITION_KEYS = ['minAge', 'maxAge', 'stats', 'money', 'flagsAll', 'flagsNone', 'flagsAny', 'inSchool', 'hasJob'] as const;

/** Kontext für Zusatzbedingungen. Ohne Kontext gelten Zusatzbedingungen als nicht erfüllt. */
export interface ConditionContext {
  state: GameState;
  handlers: ConditionHandlers;
  /** Kalenderjahr, für ab an Ereignissen und Antworten. */
  year?: number;
}

export function inRange(value: number, range: Range | undefined): boolean {
  if (!range) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

/** Prüft, ob alle angegebenen Bedingungen auf die Figur zutreffen. Fehlende Bedingungen gelten als erfüllt. */
export function checkConditions(c: Conditions | undefined, ch: Character, ctx?: ConditionContext): boolean {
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
  if (c.flagsAny && !c.flagsAny.some((f) => ch.flags.includes(f))) return false;
  if (c.inSchool !== undefined && ch.flags.includes('inSchool') !== c.inSchool) return false;
  if (c.hasJob !== undefined && ch.flags.includes('hasJob') !== c.hasJob) return false;
  for (const [key, value] of Object.entries(c)) {
    if ((CORE_CONDITION_KEYS as readonly string[]).includes(key) || value === undefined) continue;
    const handler = ctx?.handlers[key];
    if (!handler || !handler(ctx.state, value)) return false;
  }
  return true;
}
