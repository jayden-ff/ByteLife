import { withRng, addStat, clone, formatMoney, hasFlag, life, log, clamp } from './util';
import { availableChoiceIndexes, conditionContext, type EventCatalog, type GameState } from '../core';
import { getCountry, WORLD } from '../world';
import reisenRaw from '../content/de/reisen.json';
import { tr } from '../i18n';
import { book, travelBlock } from './hooks';
import { partnerOf } from './people';
import { world } from './world';

/*
 * Reisen: einmal im Jahr eine Woche in ein anderes Land. Dort passiert eins der Länder-Ereignisse
 * (Liste in content/de/reisen.json). Zustand in life.reisen: besuchte Länder.
 */

const REGIONS = reisenRaw.regions as Record<string, string[]>;
const EVENTS = reisenRaw.events as Record<string, string[]>;
export const TRAVEL_AGE = 16;
const regionOf = (id: string) => Object.keys(REGIONS).find((r) => REGIONS[r].includes(id));

/** Schon besuchte Länder (Ids). */
export const reiseziele = (state: GameState): string[] => life(state).reisen ?? [];

export interface TripOption {
  countryId: string;
  name: string;
  emoji: string;
  cost: number;
  visited: boolean;
  affordable: boolean;
}

export function tripOptions(state: GameState): TripOption[] {
  const here = world.countryId(state);
  const seen = reiseziele(state);
  return WORLD.countries
    .filter((c) => c.id !== here && EVENTS[c.id])
    .map((c) => {
      const cost = world.localPrice(state, regionOf(c.id) === regionOf(here) ? 700 : 1900);
      return { countryId: c.id, name: c.name, emoji: c.emoji, cost, visited: seen.includes(c.id), affordable: state.character.money >= cost };
    })
    .sort((a, b) => Number(a.visited) - Number(b.visited) || a.cost - b.cost || a.name.localeCompare(b.name));
}

/** Grund, warum gerade keine Reise geht, oder undefined. */
export function tripBlocker(state: GameState): string | undefined {
  if (state.character.age < TRAVEL_AGE) return tr`Ab ${TRAVEL_AGE}`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (life(state).actionsThisYear.includes('reise')) return tr`Dieses Jahr warst du schon weg.`;
  return travelBlock(state);
}

export function takeTrip(state: GameState, catalog: EventCatalog, countryId: string): GameState {
  const option = tripOptions(state).find((t) => t.countryId === countryId);
  if (!option) throw new Error(`Kein Reiseziel "${countryId}".`);
  if (tripBlocker(state) || !option.affordable || state.pendingEvent) return state;
  const next = clone(state);
  const first = !option.visited;
  const partner = partnerOf(next);
  next.character.money -= option.cost;
  book(next, 'reisen', -option.cost);
  life(next).actionsThisYear.push('reise');
  life(next).reisen = [...new Set([...reiseziele(next), countryId])];
  addStat(next, 'happiness', first ? 9 : 6);
  addStat(next, 'health', 1);
  if (partner) partner.bond = clamp(partner.bond + 8, 0, 100);
  const name = getCountry(countryId).name;
  const cost = formatMoney(option.cost, next);
  log(next, partner ? tr`${option.emoji} Reise: ${name}, eine Woche mit ${partner.firstName}, für ${cost}.` : tr`${option.emoji} Reise: ${name}, eine Woche für ${cost}.`);
  // Ein Erlebnis vor Ort, möglichst eins, das man noch nicht kennt.
  const known = new Set(next.character.log.map((e) => e.eventId));
  const pool = EVENTS[countryId].filter((id) => !known.has(id));
  const event = pool.length ? catalog.byId.get(withRng(next, (rng) => rng.pick(pool))) : undefined;
  if (event) next.pendingEvent = { eventId: event.id, choiceIndexes: availableChoiceIndexes(event, next.character, conditionContext(catalog, next)) };
  return next;
}
