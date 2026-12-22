/*
 * Schnapsidee: Knopf im Thema Ich. Zieht auf Wunsch ein zufälliges verrücktes Ereignis, höchstens dreimal im Jahr.
 * Topf: events-ideen.json (weight 0, kommen nur hier) und noch nicht Erlebtes aus events-verrueckt, events-nacht und die Anfänge der Lebenswege.
 */
import { availableChoiceIndexes, conditionContext, isEligible, type EventCatalog, type GameEvent, type GameState } from '../core';
import { tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import type { LifeData } from './types';
import { clone, hasFlag, life, withRng } from './util';

export const IDEAS_PER_YEAR = 3;
const MIN_AGE = 8;
/** So viele Jahre Pause, bis dieselbe Idee wiederkommt. */
const PAUSE = 12;
const OWN = /^idee_/;
const POOL = /^(idee|irre|krimi|unfug|nacht|pfad)_/;

const used = (state: GameState) => life(state).actionsThisYear.filter((a) => a.startsWith('idee')).length;
export const ideasLeft = (state: GameState) => IDEAS_PER_YEAR - used(state);

export function ideaBlocker(state: GameState): string | undefined {
  if (state.character.age < MIN_AGE) return tr`Ab ${MIN_AGE}.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (ideasLeft(state) <= 0) return tr`Für dieses Jahr reicht es.`;
  return undefined;
}

function candidates(state: GameState, catalog: EventCatalog): GameEvent[] {
  const ctx = conditionContext(catalog, state);
  const { age } = state.character;
  return catalog.list.filter((e) => {
    if (!POOL.test(e.id) || (e.weight === 0 && !OWN.test(e.id))) return false;
    const last = state.eventAges?.[e.id];
    if (last !== undefined && (!OWN.test(e.id) || age - last < PAUSE)) return false;
    return isEligible({ ...e, once: false }, state.character, state.seenEvents, ctx);
  });
}

export function startIdea(state: GameState, catalog: EventCatalog): { state: GameState; success: boolean; text: string } {
  const b = ideaBlocker(state);
  if (b || state.pendingEvent) return { state, success: false, text: b ?? '' };
  const next = clone(state);
  let event: GameEvent | undefined;
  withRng(next, (rng) => {
    let pool = candidates(next, catalog);
    while (!event && pool.length) {
      // Eigene Ideen kommen doppelt so oft wie der Rest, damit der normale Jahreslauf auch noch etwas übrig hat.
      const e = pool[rng.weightedIndex(pool.map((x) => (OWN.test(x.id) ? 2 : 1)))];
      next.subjectId = e.subject === undefined ? null : catalog.subjectResolver?.(next, e.subject, rng) ?? null;
      const ok = (e.subject === undefined || next.subjectId) && availableChoiceIndexes(e, next.character, conditionContext(catalog, next)).length;
      if (ok) event = e;
      else pool = pool.filter((x) => x !== e);
    }
  });
  if (!event) return { state, success: false, text: tr`Dir fällt gerade nichts Dümmeres ein.` };
  life(next).actionsThisYear.push(`idee${used(next) + 1}`);
  const vars = (life(next).vars ??= {});
  vars.ideen = (vars.ideen ?? 0) + 1;
  if (!next.seenEvents.includes(event.id)) next.seenEvents.push(event.id);
  next.eventAges = { ...next.eventAges, [event.id]: next.character.age };
  next.eventCounts = { ...next.eventCounts, [event.id]: (next.eventCounts?.[event.id] ?? 0) + 1 };
  next.pendingEvent = {
    eventId: event.id,
    choiceIndexes: availableChoiceIndexes(event, next.character, conditionContext(catalog, next)),
    ...(next.subjectId ? { subjectId: next.subjectId } : {}),
  };
  return { state: next, success: true, text: '' };
}

registerMetric('ideen', (c) => (c.state.extra.life as LifeData | undefined)?.vars?.ideen ?? 0);
