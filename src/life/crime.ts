import type { GameState, Rng } from '../core';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { sendToPrison } from './rules';
import { world } from './world';
import { partnerOf } from './people';
import { openTrial } from './scenes';

/*
 * Kriminalität und Justiz, angelehnt an das deutsche Strafrecht (stark vereinfacht):
 * - Unter 14 strafunmündig: Die Eltern werden informiert, es gibt eine Jugendakte.
 * - 14 bis 17: Jugendstrafrecht. Leichte Taten: Sozialstunden. Schwere: Jugendstrafe, oft auf Bewährung.
 * - Ab 18: Geldstrafe bei leichten Taten, sonst Freiheitsstrafe. Bis 2 Jahre beim ersten Mal meist auf Bewährung.
 *   Vorstrafen verlängern die Strafe um ein Jahr je Vorstrafe. Vorbestraft ist, wer zu Haft verurteilt wird.
 * - In Haft: nach zwei Dritteln bei guter Führung frei (50 % Chance pro Jahr ab dann).
 * Eine Tat pro Jahr.
 */

export interface CrimeDef {
  id: string;
  name: string;
  emoji: string;
  minAge: number;
  loot?: [number, number];
  lootSalary?: number;
  success: number;
  skill?: 'fitness' | 'smarts';
  minStat?: number;
  caught: number;
  severity: number;
  needsJob?: boolean;
  happiness?: number;
}

export function crimeOptions(state: GameState, content: LifeContent) {
  const ch = state.character;
  const l = life(state);
  const used = l.actionsThisYear.includes('tat');
  return content.crimes.map((c) => {
    let reason: string | undefined;
    if (hasFlag(state, 'inHaft')) reason = 'Nicht aus der Haft.';
    else if (ch.age < c.minAge) reason = `Ab ${c.minAge}.`;
    else if (c.needsJob && !l.job) reason = 'Nur mit Job.';
    else if (c.minStat !== undefined && ch.stats[c.skill ?? 'smarts'] < c.minStat) reason = 'Dafür fehlt dir das Können.';
    else if (used) reason = 'Dieses Jahr schon.';
    return { crime: c, eligible: !reason, reason };
  });
}

/** Urteil nach einer Tat. mult verlängert oder verkürzt die Strafe (Verteidigung, Geständnis). */
export function sentence(state: GameState, severity: number, rng: Rng, mult = 1): string {
  const ch = state.character;
  const l = life(state);
  const vars = (l.vars ??= {});
  const priors = vars.vorstrafen ?? 0;
  vars.kriminell = (vars.kriminell ?? 0) + 1;
  if (ch.age < 14) {
    setFlag(state, 'jugendakte', true);
    addStat(state, 'happiness', -5);
    return 'Die Polizei bringt dich nach Hause. Deine Eltern sind fassungslos.';
  }
  if (ch.age < 18) {
    setFlag(state, 'jugendakte', true);
    if (severity <= 2 && priors === 0) return `Das Jugendgericht verurteilt dich zu ${rng.int(4, 12) * 10} Sozialstunden.`;
    const years = Math.max(1, Math.round((severity / 2 + priors * 0.5) * mult));
    vars.vorstrafen = priors + 1;
    if (years <= 2 && rng.chance(mult < 1 ? 0.85 : 0.7)) {
      setFlag(state, 'bewaehrung', true);
      return `Jugendstrafe von ${years} Jahr${years > 1 ? 'en' : ''} auf Bewährung.`;
    }
    sendToPrison(state, years);
    return `Jugendstrafe: ${years} Jahr${years > 1 ? 'e' : ''} Jugendhaft.`;
  }
  if (severity === 1 || (severity === 2 && priors === 0 && rng.chance(0.7))) {
    const fine = world.localPrice(state, Math.round(severity * rng.int(300, 1200) * mult));
    ch.money -= fine;
    return `Geldstrafe: ${formatMoney(fine, state)}.`;
  }
  const base = severity <= 2 ? rng.int(1, 2) : severity === 3 ? rng.int(1, 4) : rng.int(3, 4 + severity);
  const years = Math.max(1, Math.round((base + priors) * mult));
  vars.vorstrafen = priors + 1;
  if (years <= 2 && priors === 0 && rng.chance(mult < 1 ? 0.8 : 0.65)) {
    setFlag(state, 'vorbestraft', true);
    setFlag(state, 'bewaehrung', true);
    return `${years} Jahr${years > 1 ? 'e' : ''} auf Bewährung. Du bist jetzt vorbestraft.`;
  }
  sendToPrison(state, years);
  return `Urteil: ${years} Jahre Haft.`;
}

/**
 * Tat begehen. Mit trial: true kommt es bei Erwischen ab 14 zur Gerichtsverhandlung als Szene
 * (scenes.ts), sonst fällt das Urteil sofort.
 */
export function commitCrime(state: GameState, content: LifeContent, id: string, opts: { trial?: boolean } = {}): { state: GameState; success: boolean; text: string } {
  const opt = crimeOptions(state, content).find((o) => o.crime.id === id);
  if (!opt) throw new Error(`Unbekannte Tat "${id}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? 'Nicht möglich.' };
  const c = opt.crime;
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('tat');
  const text = withRng(next, (rng) => {
    const stat = next.character.stats[c.skill ?? 'smarts'];
    const success = rng.chance(clamp(c.success * (0.7 + (0.6 * stat) / 100), 0.05, 0.95));
    let text: string;
    if (success) {
      const loot = c.lootSalary && l.job ? Math.round(l.job.salary * c.lootSalary) : c.loot ? world.localPrice(next, rng.int(c.loot[0], c.loot[1])) : 0;
      next.character.money += loot;
      if (c.happiness) addStat(next, 'happiness', c.happiness);
      text = loot > 0 ? `${c.emoji} ${c.name}: Es hat geklappt. Beute: ${formatMoney(loot, next)}.` : `${c.emoji} ${c.name}: Niemand hat dich gesehen.`;
    } else text = `${c.emoji} ${c.name}: Es ging schief.`;
    const caught = rng.chance(success ? c.caught / 3 : c.caught);
    if (caught) {
      if (opts.trial && next.character.age >= 14 && c.severity >= 2) {
        text += ' Du wirst erwischt. Es kommt zur Verhandlung.';
        openTrial(next, content, rng, c.severity, c.name);
      } else text += ` Du wirst erwischt. ${sentence(next, c.severity, rng)}`;
      const partner = partnerOf(next);
      if (partner) partner.bond = Math.max(0, partner.bond - 20);
    }
    return text;
  });
  log(next, text);
  return { state: next, success: !text.includes('erwischt'), text };
}

/** Jährlich in Haft: Entlassung nach Ablauf oder vorzeitig bei guter Führung. */
export function yearPrison(state: GameState, rng: Rng, age: number) {
  const l = life(state);
  if (!hasFlag(state, 'inHaft')) {
    if (hasFlag(state, 'bewaehrung') && rng.chance(0.4)) setFlag(state, 'bewaehrung', false);
    return;
  }
  const vars = (l.vars ??= {});
  const until = vars.haftBis ?? age;
  const total = vars.haftJahre ?? 1;
  addStat(state, 'happiness', -3);
  const twoThirds = until - Math.ceil(total / 3);
  if (age >= until || (age >= twoThirds && (vars.fuehrung ?? 0) >= 0 && rng.chance(0.5))) {
    setFlag(state, 'inHaft', false);
    vars.haftJahre = 0;
    log(state, age >= until ? 'Du hast deine Strafe abgesessen und bist wieder frei.' : 'Wegen guter Führung wirst du vorzeitig entlassen.', age);
  }
}

export function prisonRemaining(state: GameState): number {
  const l = life(state);
  return hasFlag(state, 'inHaft') ? Math.max(0, (l.vars?.haftBis ?? 0) - state.character.age) : 0;
}

/** Ausbruchsversuch: selten erfolgreich, sonst mehr Haft. */
export function attemptEscape(state: GameState): { state: GameState; success: boolean; text: string } {
  if (!hasFlag(state, 'inHaft')) throw new Error('Du bist nicht in Haft.');
  if (life(state).actionsThisYear.includes('ausbruch')) return { state, success: false, text: 'Dieses Jahr schon versucht.' };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('ausbruch');
  const vars = (l.vars ??= {});
  const ok = withRng(next, (rng) => rng.chance(0.06 + next.character.stats.fitness / 1000));
  let text: string;
  if (ok) {
    setFlag(next, 'inHaft', false);
    setFlag(next, 'gesucht', true);
    text = 'Ausbruch geglückt! Ab jetzt lebst du auf der Flucht.';
  } else {
    vars.haftBis = (vars.haftBis ?? next.character.age) + 2;
    vars.haftJahre = (vars.haftJahre ?? 0) + 2;
    vars.fuehrung = (vars.fuehrung ?? 0) - 1;
    text = 'Der Ausbruch scheitert. Zwei Jahre mehr.';
  }
  log(next, text);
  return { state: next, success: ok, text };
}
