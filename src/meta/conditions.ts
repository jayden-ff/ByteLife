import { getCheck, getMetric, type Condition, type MetaContext, type MetricUnit } from './registry';

/*
 * Bedingungen für Erfolge und Challenges auswerten.
 *
 * Eingebaute Schlüssel:
 * - all: [Bedingung, …]   alle müssen zutreffen
 * - any: [Bedingung, …]   mindestens eine
 * - not: Bedingung        darf nicht zutreffen
 * - byAge: n              nur bis zu diesem Alter (für Ziele wie „Millionär vor 30“: byAge 29)
 * - fromAge: n            erst ab diesem Alter
 * - dead: true/false      nur nach dem Tod (Bilanz am Lebensende) bzw. nur zu Lebzeiten
 * Jeder andere Schlüssel ist eine Metrik (Zahl) oder eine Prüfung aus dem Register.
 */

const BUILTIN = new Set(['all', 'any', 'not', 'byAge', 'fromAge', 'dead']);

export type Range = { min?: number; max?: number };

export function metricValue(ctx: MetaContext, id: string): number {
  const cached = ctx.cache.get(id);
  if (cached !== undefined) return cached;
  const m = getMetric(id);
  if (!m) throw new Error(`Unbekannte Metrik "${id}".`);
  const v = m.fn(ctx);
  ctx.cache.set(id, v);
  return v;
}

function inRange(v: number, target: unknown): boolean {
  if (typeof target === 'number') return v >= target;
  const r = target as Range;
  return (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max);
}

/** Trifft die Bedingung gerade zu? */
export function testCondition(cond: Condition, ctx: MetaContext): boolean {
  const ch = ctx.state.character;
  for (const [key, arg] of Object.entries(cond)) {
    switch (key) {
      case 'all':
        if (!(arg as Condition[]).every((c) => testCondition(c, ctx))) return false;
        break;
      case 'any':
        if (!(arg as Condition[]).some((c) => testCondition(c, ctx))) return false;
        break;
      case 'not':
        if (testCondition(arg as Condition, ctx)) return false;
        break;
      case 'byAge':
        if (ch.age > (arg as number)) return false;
        break;
      case 'fromAge':
        if (ch.age < (arg as number)) return false;
        break;
      case 'dead':
        if (ch.alive === (arg as boolean)) return false;
        break;
      default: {
        if (getMetric(key)) {
          if (!inRange(metricValue(ctx, key), arg)) return false;
          break;
        }
        const check = getCheck(key);
        if (!check) throw new Error(`Unbekannte Bedingung "${key}".`);
        if (!check(ctx, arg)) return false;
      }
    }
  }
  return true;
}

/** Fehlerliste für eine Bedingung (unbekannte Schlüssel, falsche Werte). Leer = gültig. */
export function validateCondition(cond: unknown, path = 'when'): string[] {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return [`${path}: Bedingung muss ein Objekt sein`];
  const errors: string[] = [];
  const entries = Object.entries(cond as Condition);
  if (entries.length === 0) errors.push(`${path}: leere Bedingung`);
  for (const [key, arg] of entries) {
    const p = `${path}.${key}`;
    if (key === 'all' || key === 'any') {
      if (!Array.isArray(arg) || arg.length === 0) errors.push(`${p}: braucht eine Liste`);
      else arg.forEach((c, i) => errors.push(...validateCondition(c, `${p}[${i}]`)));
    } else if (key === 'not') {
      errors.push(...validateCondition(arg, p));
    } else if (key === 'byAge' || key === 'fromAge') {
      if (typeof arg !== 'number') errors.push(`${p}: braucht eine Zahl`);
    } else if (key === 'dead') {
      if (typeof arg !== 'boolean') errors.push(`${p}: braucht true oder false`);
    } else if (getMetric(key)) {
      const ok = typeof arg === 'number' || (!!arg && typeof arg === 'object' && Object.keys(arg).every((k) => k === 'min' || k === 'max'));
      if (!ok) errors.push(`${p}: Metrik braucht eine Zahl oder { min, max }`);
    } else if (!getCheck(key) && !BUILTIN.has(key)) {
      errors.push(`${p}: unbekannte Metrik oder Prüfung`);
    }
  }
  return errors;
}

export interface Progress {
  value: number;
  target: number;
  unit: MetricUnit;
  /** 0 bis 1. */
  share: number;
}

/**
 * Fortschritt für Bedingungen mit genau einer „mindestens“-Metrik (z. B. { "peakMoneyEur": 1000000 }).
 * Altersgrenzen und Flags daneben stören nicht; abgelaufene Altersgrenzen ergeben null.
 */
export function conditionProgress(cond: Condition, ctx: MetaContext): Progress | null {
  const ch = ctx.state.character;
  if (typeof cond.byAge === 'number' && ch.age > cond.byAge) return null;
  const metricKeys = Object.keys(cond).filter((k) => !BUILTIN.has(k) && getMetric(k) && typeof cond[k] === 'number');
  if (metricKeys.length !== 1) return null;
  const key = metricKeys[0];
  const target = cond[key] as number;
  if (target <= 1) return null;
  const value = metricValue(ctx, key);
  return { value, target, unit: getMetric(key)!.unit, share: Math.max(0, Math.min(1, value / target)) };
}
