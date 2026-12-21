/* Wendet Wirkungen (effects) auf den Zustand an, Zusatzschlüssel über EffectHandler. */
import type { Rng } from './rng';
import { STAT_KEYS, STAT_MAX, STAT_MIN, type Amount, type Character, type Effects, type GameState } from './types';
import { tr } from '../i18n';

/** Kernschlüssel in effects. Alles andere muss als EffectHandler registriert sein. */
export const CORE_EFFECT_KEYS = ['stats', 'money', 'setFlags', 'clearFlags', 'death', 'followUp'] as const;

/**
 * Erweiterung für Effekte außerhalb des Kerns. Wird mit dem Rohwert aus den Daten aufgerufen
 * und darf state (z. B. state.extra) direkt verändern.
 */
export type EffectHandler = (state: GameState, value: unknown, rng: Rng) => void;
export type EffectHandlers = Readonly<Record<string, EffectHandler>>;

export function clampStat(value: number): number {
  return Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(value)));
}

export function rollAmount(amount: Amount, rng: Rng): number {
  return Array.isArray(amount) ? rng.int(amount[0], amount[1]) : amount;
}

/** Wendet Folgen auf den Zustand an (verändert ihn direkt). Zusatzeffekte laufen nach den Kerneffekten. */
export function applyEffects(state: GameState, effects: Effects | undefined, rng: Rng, handlers: EffectHandlers = {}): void {
  if (!effects) return;
  const ch = state.character;
  if (effects.stats) {
    for (const key of STAT_KEYS) {
      const delta = effects.stats[key];
      if (delta !== undefined) ch.stats[key] = clampStat(ch.stats[key] + rollAmount(delta, rng));
    }
  }
  if (effects.money !== undefined) ch.money += rollAmount(effects.money, rng);
  if (effects.clearFlags) ch.flags = ch.flags.filter((f) => !effects.clearFlags!.includes(f));
  if (effects.setFlags) {
    for (const f of effects.setFlags) if (!ch.flags.includes(f)) ch.flags.push(f);
  }
  for (const [key, value] of Object.entries(effects)) {
    if ((CORE_EFFECT_KEYS as readonly string[]).includes(key) || value === undefined) continue;
    const handler = handlers[key];
    if (!handler) throw new Error(`Kein EffectHandler für "${key}" registriert.`);
    handler(state, value, rng);
  }
  if (effects.followUp) {
    const list = Array.isArray(effects.followUp) ? effects.followUp : [effects.followUp];
    state.scheduled ??= [];
    for (const f of list) {
      state.scheduled.push({
        eventId: f.event,
        atAge: ch.age + Math.max(1, rollAmount(f.inYears, rng)),
        ...(f.keepSubject && state.subjectId ? { subjectId: state.subjectId } : {}),
      });
    }
  }
  if (effects.death) kill(ch, typeof effects.death === 'string' ? effects.death : tr`unbekannte Ursache`);
}

export function kill(ch: Character, cause: string): void {
  if (!ch.alive) return;
  ch.alive = false;
  ch.causeOfDeath = cause;
}
