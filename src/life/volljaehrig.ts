/*
 * Altersgrenze für 18+ Inhalte. Alles Anzügliche läuft über adultOk(): Die Figur und jede beteiligte Person
 * müssen volljährig sein, und der Schalter in den Einstellungen darf nicht aus sein.
 * Ereignisse tragen die Bedingung "adult": true. checkAdultEvents prüft beim Laden, dass die Altersgrenzen dazu stimmen.
 */
import type { GameEvent, GameState } from '../core';
import { partnerOf, personAge, personById, type Person } from './people';
import { registerLifeCondition } from './rules';
import { registerSceneWhen } from './scenes';

export const ADULT_AGE = 18;
const KEY = 'bytelife.adult';

let enabled = read();
function read(): boolean {
  try { return globalThis.localStorage?.getItem(KEY) !== 'aus'; } catch { return true; }
}
/** Schalter in den Einstellungen, gilt für alle Leben auf diesem Gerät. Standard: an. */
export const adultContent = () => enabled;
export function setAdultContent(on: boolean) {
  enabled = on;
  try { globalThis.localStorage?.setItem(KEY, on ? 'an' : 'aus'); } catch { /* ohne Speicher gilt es bis zum Neuladen */ }
}

export const isAdult = (state: GameState, p?: Person): boolean => (p ? personAge(state, p) : state.character.age) >= ADULT_AGE;

/** Dürfen gerade 18+ Inhalte kommen? Prüft die Figur, die Beziehung und alle genannten Personen. */
export function adultOk(state: GameState, ...persons: (Person | undefined)[]): boolean {
  if (!enabled || !isAdult(state)) return false;
  return [partnerOf(state), ...persons].every((p) => !p || isAdult(state, p));
}

registerLifeCondition('adult', (s, v) => adultOk(s, personById(s, s.subjectId)) === Boolean(v));
registerSceneWhen('adult', (s, v, personId) => adultOk(s, personById(s, personId)) === Boolean(v));

/** Beim Laden: Ein 18+ Ereignis ohne Altersgrenze für Figur und Person ist ein Fehler, kein Hinweis. */
export function checkAdultEvents(events: unknown): void {
  const bad = (events as GameEvent[]).filter((e) => {
    if (!e.conditions?.adult) return false;
    const sub = e.subject as { minAge?: number } | undefined;
    return (e.conditions.minAge ?? 0) < ADULT_AGE || (e.subject !== undefined && (sub?.minAge ?? 0) < ADULT_AGE);
  });
  if (bad.length) throw new Error(`18+ Ereignisse ohne Altersgrenze (conditions.minAge und subject.minAge ab ${ADULT_AGE}): ${bad.map((e) => e.id).join(', ')}`);
}
