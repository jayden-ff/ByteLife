/* Duell zu zweit, Abrechnung: dieselben fünf Teile wie beim Leben des Tages, dazu die Punkte aus dem Duell selbst. */
import type { GameState } from '../core';
import { beideLeben, duell, duellTeil, type Platz } from '../life';
import { tr } from '../i18n';
import { DAILY_PARTS, dailyResult, dailyScore, type DailyResult } from './tag';

export const DUELL_TEILE = [...DAILY_PARTS, tr`Duell`];

export interface DuellSeite { platz: Platz; state: GameState; ergebnis: DailyResult; punkte: number }

/** Beide Leben mit Punkten, nach Plätzen. sieger null = Gleichstand. */
export function duellErgebnis(state: GameState, content: unknown): { seiten: [DuellSeite, DuellSeite]; sieger: Platz | null } {
  const d = duell(state);
  const seiten = beideLeben(state).map((s, platz) => {
    const r = dailyResult(s, content, 0);
    const ergebnis = { ...r, name: s.character.firstName, parts: [...r.parts, duellTeil(d.punkte[platz])] };
    return { platz: platz as Platz, state: s, ergebnis, punkte: dailyScore(ergebnis) };
  }) as [DuellSeite, DuellSeite];
  const [a, b] = seiten;
  return { seiten, sieger: a.punkte === b.punkte ? null : a.punkte > b.punkte ? 0 : 1 };
}
