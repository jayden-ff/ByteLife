import type { GameState, Rng } from '../core';
import { registerHouseholdCost } from './hooks';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Glücksspiel mit echten Gewinnwahrscheinlichkeiten (die Bank gewinnt auf Dauer):
 * - Lotto 6 aus 49: 10 € für acht Tipps. Gewinnklassen grob nach den echten Quoten.
 * - Roulette: Farbe 18/37 zahlt doppelt, Zahl 1/37 zahlt 36-fach.
 * - Blackjack: 43 % Sieg, 9 % Unentschieden, 48 % Niederlage.
 * - Automat: Rückzahlquote 90 %, selten große Gewinne.
 * - Sportwette: Favorit (60 %, Quote 1,55) oder Außenseiter (25 %, Quote 3,6).
 * Jedes Spiel erhöht den Zähler "spiel" um 1, er sinkt jährlich um 2. Ab 8 droht Spielsucht (Kosten, Ereignisse).
 * Höchstens drei Spiele pro Jahr.
 */

export type Game = 'lotto' | 'roulette_farbe' | 'roulette_zahl' | 'blackjack' | 'automat' | 'wette_favorit' | 'wette_aussenseiter';

export const GAMES: { id: Game; label: string; emoji: string; minAge: number; fixedStake?: number }[] = [
  { id: 'lotto', label: tr`Lotto (8 Tipps)`, emoji: '🎱', minAge: 18, fixedStake: 10 },
  { id: 'roulette_farbe', label: tr`Roulette: Rot`, emoji: '🔴', minAge: 18 },
  { id: 'roulette_zahl', label: tr`Roulette: Glückszahl`, emoji: '🎯', minAge: 18 },
  { id: 'blackjack', label: tr`Blackjack`, emoji: '🃏', minAge: 18 },
  { id: 'automat', label: tr`Spielautomat`, emoji: '🎰', minAge: 18 },
  { id: 'wette_favorit', label: tr`Sportwette: Favorit`, emoji: '⚽', minAge: 18 },
  { id: 'wette_aussenseiter', label: tr`Sportwette: Außenseiter`, emoji: '🐎', minAge: 18 },
];

export const MAX_GAMES_PER_YEAR = 3;

export function gamesLeft(state: GameState): number {
  return MAX_GAMES_PER_YEAR - life(state).actionsThisYear.filter((a) => a.startsWith('spiel:')).length;
}

function lottoWin(rng: Rng): number {
  let win = 0;
  for (let t = 0; t < 8; t++) {
    const r = rng.next();
    if (r < 1 / 140_000_000) win += 9_000_000;
    else if (r < 1 / 15_000_000) win += 800_000;
    else if (r < 1 / 540_000) win += 10_000;
    else if (r < 1 / 60_000) win += 3_500;
    else if (r < 1 / 1_000) win += 45;
    else if (r < 1 / 60) win += 11;
  }
  return win;
}

function payout(game: Game, stake: number, rng: Rng): number {
  switch (game) {
    case 'lotto':
      return lottoWin(rng);
    case 'roulette_farbe':
      return rng.next() < 18 / 37 ? stake * 2 : 0;
    case 'roulette_zahl':
      return rng.next() < 1 / 37 ? stake * 36 : 0;
    case 'blackjack': {
      const r = rng.next();
      if (r < 0.045) return stake * 2.5;
      if (r < 0.43) return stake * 2;
      if (r < 0.52) return stake;
      return 0;
    }
    case 'automat': {
      const r = rng.next();
      if (r < 0.001) return stake * 250;
      if (r < 0.02) return stake * 10;
      if (r < 0.2) return stake * 2;
      if (r < 0.45) return stake * 0.6;
      return 0;
    }
    case 'wette_favorit':
      return rng.next() < 0.6 ? stake * 1.55 : 0;
    case 'wette_aussenseiter':
      return rng.next() < 0.25 ? stake * 3.6 : 0;
  }
}

export function gamble(state: GameState, game: Game, stake: number): { state: GameState; success: boolean; text: string } {
  const def = GAMES.find((g) => g.id === game);
  if (!def) throw new Error(`Unbekanntes Spiel "${game}".`);
  const ch = state.character;
  if (ch.age < def.minAge) return { state, success: false, text: tr`Glücksspiel erst ab ${def.minAge}.` };
  if (hasFlag(state, 'inHaft')) return { state, success: false, text: tr`Nicht im Gefängnis.` };
  if (gamesLeft(state) <= 0) return { state, success: false, text: tr`Für dieses Jahr hast du genug gespielt.` };
  const amount = def.fixedStake ? world.localPrice(state, def.fixedStake) : Math.round(stake);
  if (amount <= 0) return { state, success: false, text: tr`Einsatz fehlt.` };
  if (ch.money < amount) return { state, success: false, text: tr`So viel Geld hast du nicht.` };

  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push(`spiel:${game}`);
  const vars = (l.vars ??= {});
  vars.spiel = (vars.spiel ?? 0) + 1;
  next.character.money -= amount;
  const won = Math.round(withRng(next, (rng) => payout(game, amount, rng)));
  next.character.money += won;
  let text: string;
  if (won > amount * 20) {
    addStat(next, 'happiness', 20);
    setFlag(next, 'lottogewinn', true);
    text = tr`${def.emoji} JACKPOT! Du gewinnst ${formatMoney(won, next)}.`;
  } else if (won > amount) {
    addStat(next, 'happiness', 4);
    text = tr`${def.emoji} Gewonnen: ${formatMoney(won, next)}.`;
  } else if (won > 0) text = tr`${def.emoji} Ein kleiner Gewinn: ${formatMoney(won, next)}.`;
  else {
    addStat(next, 'happiness', -2);
    text = tr`${def.emoji} Verloren: ${formatMoney(amount, next)}.`;
  }
  if (vars.spiel >= 8 && !hasFlag(next, 'spielsucht')) {
    setFlag(next, 'spielsucht', true);
    text += tr` Du merkst, dass du nicht mehr aufhören kannst.`;
  }
  log(next, text);
  return { state: next, success: won > amount, text };
}

/** Jährlich: Spieldrang lässt nach; Spielsucht kostet Geld, bis sie überwunden ist. */
export function yearGambling(state: GameState, rng: Rng) {
  const l = life(state);
  const vars = (l.vars ??= {});
  vars.spiel = Math.max(0, (vars.spiel ?? 0) - 2);
  if (hasFlag(state, 'spielsucht') && vars.spiel === 0 && rng.chance(0.35)) {
    setFlag(state, 'spielsucht', false);
    log(state, tr`Du hast die Spielsucht hinter dir gelassen.`);
  }
}

registerHouseholdCost((state) => (state.character.flags.includes('spielsucht') ? world.localPrice(state, 4000) : 0), 'sucht');
