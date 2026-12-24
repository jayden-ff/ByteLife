/*
 * Knospen: bis zu vier Orte, die direkt an der Lebensscheibe hängen. Laufendes (Firma, Projekte, Amt …) und oft
 * Besuchtes wächst von selbst, alles andere lässt sich über den Spross im Kopf eines Themas anheften oder lösen.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GameState } from '../core';
import { activeBahn, currentBusiness, isPro, life, militaryData, peekFame, projectTiles, samtly } from '../life';
import { tr } from '../i18n';
import { AREAS, areaOfTopic, type AreaId, type TopicId } from './areas';
import { keepFor } from './kept';
import { shapeFor } from './symbols/Sym';
import type { ShapeId } from './symbols/shapes';

/** Ein Thema oder ein einzelnes Projekt, z. B. „firma“ oder „projekte:zoo“. */
export type PlaceId = TopicId | `projekte:${string}`;
export interface Place { id: PlaceId; label: string; name: string; shape: ShapeId }

export const BUDS = 4;
/** So viele Knospen dürfen allein durch häufige Besuche wachsen. */
const HABITS = 2;
/** Besuchswert, ab dem ein Ort eine Knospe bekommt, und unter dem er sie wieder verliert. */
const GROW = 4;
const WILT = 1.5;
const FADE = 0.96;

export const topicOf = (place: PlaceId): TopicId => place.split(':')[0] as TopicId;
export const projectOf = (place: PlaceId): string | null => place.split(':')[1] ?? null;

const TOPIC_SHAPE: Record<TopicId, ShapeId> = {
  du: 'person', menschen: 'people', karriere: 'briefcase', firma: 'office', sport: 'ball', militaer: 'helmet', besitz: 'coins',
  anlegen: 'chartup', berater: 'handshake', wohnen: 'house', projekte: 'balloon', ruhm: 'star', politik: 'vote', risiko: 'die',
};

/** Kurze Namen, die in eine Knospe passen. */
const SHORT: Record<string, string> = {
  agent: tr`Agent`, sammlung: tr`Sammlung`, beteiligungen: tr`Start-ups`, luxus: tr`Luxus`, staat: tr`Staat`,
};

/** Bereiche mit nur einem Thema sind schon einen Tipp entfernt und brauchen keine Knospe. */
export const canPin = (place: PlaceId): boolean => areaOfTopic(topicOf(place)).topics.length > 1;

export function describePlace(state: GameState, id: PlaceId): Place {
  const project = projectOf(id);
  const tile = project && projectTiles(state).find((t) => t.id === project);
  if (tile) return { id, label: SHORT[tile.id] ?? tile.name, name: tile.name, shape: shapeFor(tile.emoji) ?? 'balloon' };
  const topic = topicOf(id);
  const { label } = areaOfTopic(topic).topics.find((t) => t.id === topic)!;
  const business = topic === 'firma' ? currentBusiness(state) : null;
  return { id, label, name: business?.name ?? label, shape: (business && shapeFor(business.emoji)) || TOPIC_SHAPE[topic] };
}

function isOpen(state: GameState, id: PlaceId): boolean {
  const topic = topicOf(id);
  const project = projectOf(id);
  const def = AREAS.flatMap((a) => a.topics).find((t) => t.id === topic);
  if (!def || state.character.age < def.minAge) return false;
  return !project || !!projectTiles(state).find((t) => t.id === project)?.status;
}

/** Was gerade läuft und deshalb jedes Jahr Aufmerksamkeit braucht, Wichtigstes zuerst. */
function running(state: GameState): PlaceId[] {
  const { politics } = life(state);
  const fame = peekFame(state);
  const list: PlaceId[] = [];
  if (currentBusiness(state)) list.push('firma');
  for (const t of projectTiles(state)) if (t.active && !t.jump) list.push(`projekte:${t.id}`);
  if (politics?.office || politics?.campaign) list.push('politik');
  if (militaryData(state)?.status === 'aktiv') list.push('militaer');
  if (activeBahn(state)) list.push('risiko');
  if (isPro(state)) list.push('sport');
  if (samtly(state) || (fame && (fame.deals.length || fame.management))) list.push('ruhm');
  return list;
}

export interface PlacePrefs {
  /** Seed des Lebens, zu dem Besuche und Gelöstes gehören. Angeheftetes gilt über alle Leben. */
  seed: number;
  slots: (PlaceId | null)[];
  pins: PlaceId[];
  hidden: PlaceId[];
  visits: Partial<Record<PlaceId, number>>;
  last: Partial<Record<AreaId, PlaceId>>;
}

/**
 * Belegt die vier Plätze neu. Was schon hängt, behält seinen Platz, damit der Daumen es blind findet.
 * Angeheftetes verdrängt notfalls von selbst Gewachsenes, nie umgekehrt.
 */
export function growBuds(prefs: Pick<PlacePrefs, 'slots' | 'pins' | 'hidden' | 'visits'>, runs: PlaceId[], open: (id: PlaceId) => boolean): (PlaceId | null)[] {
  const free = (id: PlaceId) => !prefs.hidden.includes(id) && !prefs.pins.includes(id) && open(id);
  const pins = prefs.pins.filter(open).slice(0, BUDS);
  const auto = runs.filter(free);
  const had = (id: PlaceId) => prefs.slots.includes(id);
  const habits = (Object.entries(prefs.visits) as [PlaceId, number][])
    .filter(([id, n]) => n >= (had(id) ? WILT : GROW) && id !== 'besitz' && id !== 'projekte' && canPin(id) && free(id) && !auto.includes(id))
    .sort((a, b) => Number(had(b[0])) - Number(had(a[0])) || b[1] - a[1])
    .slice(0, HABITS)
    .map(([id]) => id);
  const want = [...pins, ...auto, ...habits].slice(0, BUDS);
  const slots = Array.from({ length: BUDS }, (_, i) => { const id = prefs.slots[i]; return id && want.includes(id) ? id : null; });
  for (const id of want) if (!slots.includes(id)) slots[slots.indexOf(null)] = id;
  return slots;
}

const KEY = 'bytelife.places.v1';

function load(seed: number): PlacePrefs {
  const empty: PlacePrefs = { seed, slots: [], pins: [], hidden: [], visits: {}, last: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlacePrefs>;
    // Ids aus älteren Versionen, die es nicht mehr gibt, fallen heraus.
    const known = (id: PlaceId | null) => !!id && AREAS.some((a) => a.topics.some((t) => t.id === topicOf(id)));
    const pins = (saved.pins ?? []).filter(known);
    if (saved.seed !== seed) return { ...empty, pins };
    return { ...empty, ...saved, pins, slots: (saved.slots ?? []).map((id) => (known(id) ? id : null)) };
  } catch {
    return empty;
  }
}

export function usePlaces(state: GameState) {
  const { seed } = state;
  const [prefs, setPrefs] = useState<PlacePrefs>(() => { keepFor(seed); return load(seed); });
  const slots = useMemo(() => growBuds(prefs, running(state), (id) => isOpen(state, id)), [prefs, state]);
  const buds = useMemo(() => slots.map((id) => id && describePlace(state, id)), [slots, state]);

  useEffect(() => {
    if (slots.join() !== prefs.slots.join()) return setPrefs((p) => ({ ...p, slots }));
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // Speichern ist Komfort; die Knospen gelten dann nur bis zum Neuladen.
    }
  }, [prefs, slots]);

  const visit = useCallback((id: PlaceId) => {
    setPrefs((p) => {
      const visits = Object.fromEntries((Object.entries(p.visits) as [PlaceId, number][]).map(([k, n]) => [k, n * FADE])) as PlacePrefs['visits'];
      visits[id] = (visits[id] ?? 0) + 1;
      return { ...p, visits, last: { ...p.last, [areaOfTopic(topicOf(id)).id]: id } };
    });
  }, []);

  /** Heftet einen Ort an oder löst ihn. Rückgabe: Rückmeldung für die Echo-Zeile. */
  const toggle = (id: PlaceId): string => {
    const { name } = describePlace(state, id);
    if (slots.includes(id)) {
      setPrefs((p) => ({ ...p, pins: p.pins.filter((x) => x !== id), hidden: [...p.hidden.filter((x) => x !== id), id] }));
      return tr`${name} hängt nicht mehr an deiner Scheibe.`;
    }
    if (slots.every((x) => x && prefs.pins.includes(x))) return tr`An deiner Scheibe ist kein Platz mehr. Löse zuerst einen anderen Ort.`;
    setPrefs((p) => ({ ...p, pins: [...p.pins, id], hidden: p.hidden.filter((x) => x !== id) }));
    return tr`${name} hängt jetzt an deiner Scheibe. Ein Tipp genügt.`;
  };

  const last = (area: AreaId): PlaceId | null => { const id = prefs.last[area]; return id && isOpen(state, id) ? id : null; };
  return { buds, visit, toggle, last, isBud: (id: PlaceId) => slots.includes(id) };
}
