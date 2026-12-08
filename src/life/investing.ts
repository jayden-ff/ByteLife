import type { GameState, Rng } from '../core';
import { assets, investmentDef, sellFrom, yearAssets, yearSavingsPlan } from './assets';
import { yearBusiness } from './business-year';
import { yearFinance } from './finance';
import { yearMarket } from './market';
import { yearPrompts } from './prompts';
import { book } from './hooks';
import { yearCars } from './cars';
import type { LifeContent } from './types';
import { formatMoney, log } from './util';
import { tr } from '../i18n';

/**
 * Geld im Jahreslauf, in dieser Reihenfolge: Börse bewegt sich, Firma macht Gewinn oder Verlust,
 * Besitz und Depot entwickeln sich, Einkommen und Lebenshaltung, zum Schluss eine mögliche Geld-Entscheidung.
 */
export function yearInvesting(state: GameState, content: LifeContent, rng: Rng, age: number, workGross: number) {
  yearMarket(state, content.assets.investments, rng, age);
  const businessGross = yearBusiness(state, content, rng, age);
  yearCars(state, rng);
  yearAssets(state, content, rng);
  yearSavingsPlan(state, content);
  yearFinance(state, age, workGross, businessGross);
  coverShortfall(state, content, age);
  yearPrompts(state, content, rng, age);
}

const SAFE_FIRST: Record<string, number> = { cash: 0, bond: 1, gold: 2, fund: 3, stock: 4, crypto: 5 };

/**
 * Konto im Minus, aber Geld im Depot: Wie im echten Leben verkauft man Anlagen, statt teure Schulden zu machen.
 * Sichere Anlagen zuerst. Verändert state direkt.
 */
export function coverShortfall(state: GameState, content: LifeContent, age: number) {
  if (state.character.money >= 0) return;
  const a = (state.extra.life as { assets?: unknown }).assets ? assets(state) : null;
  if (!a || !a.investments.length) return;
  const order = [...a.investments].sort((x, y) => (SAFE_FIRST[investmentDef(content, x.id)?.kind ?? 'fund'] ?? 3) - (SAFE_FIRST[investmentDef(content, y.id)?.kind ?? 'fund'] ?? 3));
  let sold = 0;
  for (const h of order) {
    if (state.character.money >= 0) break;
    // Etwas mehr verkaufen als nötig, wegen der Steuer.
    const need = Math.ceil(-state.character.money * 1.35);
    const q = sellFrom(state, h.id, Math.min(h.value, need));
    sold += q.take;
    book(state, 'anlagen', q.payout);
  }
  if (sold > 0) log(state, tr`💳 Das Konto war im Minus. Du verkaufst Anlagen für ${formatMoney(sold, state)}.`, age);
}
