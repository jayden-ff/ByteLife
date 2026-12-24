import type { GameState } from '../core';
import { WORLD } from './data';
import type { CityDef, CountryDef, QualificationDef, RegionDef, WorldData, WorldState } from './types';
import { tr, decimalSep } from '../i18n';

/*
 * Welt: Ort, Preise, Löhne, Abschlüsse. Zustand liegt in state.extra.world.
 * Alle Geldbeträge im Spielstand sind in der Landeswährung der Figur.
 * Beträge in den Inhaltsdaten (Jobs, Ausbildungsvergütung, Kosten) sind Euro auf deutschem Niveau
 * und werden über localWage/localPrice umgerechnet.
 */

export function world(state: GameState): WorldState {
  const w = state.extra.world as WorldState | undefined;
  if (!w) throw new Error('Kein Weltzustand im Spielstand. Wurde createCharacter() benutzt?');
  return w;
}

export function hasWorld(state: GameState): boolean {
  return !!state.extra.world;
}

/** Nachschlagen per Id, je Liste einmal aufgebaut (Orte werden in Simulationen tausendfach gelesen). */
const indexes = new WeakMap<object, Map<string, unknown>>();
function byId<T extends { id: string }>(list: T[], id: string, what: string): T {
  let index = indexes.get(list) as Map<string, T> | undefined;
  if (!index || index.size !== list.length) indexes.set(list, (index = new Map(list.map((x) => [x.id, x]))));
  const item = index.get(id);
  if (!item) throw new Error(`Unbekannte ${what} "${id}".`);
  return item;
}

export const getCountry = (id: string, data: WorldData = WORLD): CountryDef => byId(data.countries, id, tr`Land`);
export const getCity = (id: string, data: WorldData = WORLD): CityDef => byId(data.cities, id, tr`Stadt`);
export const getQualification = (id: string, data: WorldData = WORLD): QualificationDef => byId(data.qualifications, id, tr`Abschluss`);

export function getRegion(countryId: string, regionId: string, data: WorldData = WORLD): RegionDef {
  return byId(getCountry(countryId, data).regions, regionId, tr`Region`);
}

export function citiesOf(countryId: string, data: WorldData = WORLD): CityDef[] {
  return data.cities.filter((c) => c.country === countryId).sort((a, b) => b.population - a.population);
}

/** Land, Region und Stadt der Figur. */
export function place(state: GameState, data: WorldData = WORLD) {
  const w = world(state);
  const country = getCountry(w.countryId, data);
  return { country, region: getRegion(w.countryId, w.regionId, data), city: getCity(w.cityId, data) };
}

export type CitySize = 'metropole' | 'grossstadt' | 'mittelstadt' | 'kleinstadt' | 'dorf';

export function citySize(population: number): CitySize {
  if (population >= 1_000_000) return 'metropole';
  if (population >= 100_000) return 'grossstadt';
  if (population >= 20_000) return 'mittelstadt';
  if (population >= 5_000) return 'kleinstadt';
  return 'dorf';
}

export const CITY_SIZE_LABEL: Record<CitySize, string> = {
  metropole: tr`Metropole`,
  grossstadt: tr`Großstadt`,
  mittelstadt: tr`Mittelstadt`,
  kleinstadt: tr`Kleinstadt`,
  dorf: tr`Dorf`,
};

// ---------------------------------------------------------------------------
// Abschlüsse

/** Abschluss-Ids, die die Figur erfüllt (eigene plus deren Gruppen). */
export function qualificationSet(state: GameState, data: WorldData = WORLD): Set<string> {
  const set = new Set<string>();
  for (const r of world(state).qualifications) {
    set.add(r.id);
    for (const g of getQualification(r.id, data).groups ?? []) set.add(g);
  }
  return set;
}

/** Hat die Figur diesen Abschluss (oder einen höheren, der ihn einschließt)? */
export function hasQualification(state: GameState, id: string, data: WorldData = WORLD): boolean {
  return qualificationSet(state, data).has(id);
}

/** Höchster Abschluss als ISCED-Stufe (0 = keiner, 2 = Sek I, 3 = Abitur/Ausbildung, 6 = Bachelor, 7 = Master, 8 = Doktor). */
export function iscedLevel(state: GameState, data: WorldData = WORLD): number {
  return world(state).qualifications.reduce((max, r) => Math.max(max, getQualification(r.id, data).isced), 0);
}

/** Höchster Abschluss (nach ISCED, bei Gleichstand der zuletzt erworbene). */
export function highestQualification(state: GameState, data: WorldData = WORLD) {
  let best: { record: WorldState['qualifications'][number]; def: QualificationDef } | null = null;
  for (const record of world(state).qualifications) {
    const def = getQualification(record.id, data);
    if (!best || def.isced >= best.def.isced) best = { record, def };
  }
  return best;
}

/** Anzeigename eines Abschlusses im Land der Figur (z. B. hochschulreife → "Abitur" bzw. "A-Levels"). */
export function qualificationName(id: string, countryId: string, data: WorldData = WORLD): string {
  const def = getQualification(id, data);
  return def.names[countryId] ?? def.name;
}

// ---------------------------------------------------------------------------
// Noten

/** Note im Landesformat aus dem internen Wert 0 bis 100 (höher ist besser). */
export function formatGrade(grades: number, scale: string): string {
  const g = Math.max(0, Math.min(100, grades));
  const comma = (n: number, d = 1) => n.toFixed(d).replace('.', decimalSep());
  switch (scale) {
    case 'de':
      return comma(Math.min(6, Math.max(1, 1 + (100 - g) / 20)));
    case 'at':
      return comma(Math.min(5, Math.max(1, 1 + (100 - g) / 25)));
    case 'ch':
      return comma(Math.min(6, Math.max(1, 1 + g / 20)));
    case 'us':
      return `GPA ${(Math.min(4, Math.max(0, g / 25))).toFixed(1)}`;
    case 'gb': {
      const letters: [number, string][] = [[90, 'A*'], [78, 'A'], [65, 'B'], [52, 'C'], [40, 'D'], [28, 'E']];
      return letters.find(([min]) => g >= min)?.[1] ?? 'U';
    }
    case 'fr':
      return `${comma(g / 5)}/20`;
    case 'it':
      return `${Math.round(60 + g * 0.4)}/100`;
    case 'es':
    case 'nl':
      return comma(g / 10);
    case 'pl':
      return `${Math.round(g)} %`;
    case 'tr':
    case 'hundred':
      return `${Math.round(g)}/100`;
    case 'pct':
      return `${Math.round(g)} %`;
    case 'dec':
      return comma(g / 10);
    case 'jp':
      return `${Math.min(5, Math.max(1, Math.round(1 + g / 25)))}/5`;
    default:
      return String(Math.round(g));
  }
}

export function gradeFor(state: GameState, grades: number, data: WorldData = WORLD): string {
  return formatGrade(grades, getCountry(world(state).countryId, data).gradeScale);
}

// ---------------------------------------------------------------------------
// Flags für Ereignisse und Jobs

const WORLD_FLAG_PREFIXES = ['country:', 'region:', 'city:', 'citysize:', 'qual:', 'field:'];

/**
 * Spiegelt Ort und Abschlüsse als Flags auf die Figur, damit Ereignisse mit flagsAll/flagsNone/flagsAny darauf reagieren:
 * country:DE, region:DE-BY, city:muenchen, citysize:metropole, qual:hochschulreife (inkl. Gruppen), field:informatik.
 */
export function syncWorldFlags(state: GameState, data: WorldData = WORLD) {
  const w = world(state);
  const flags = state.character.flags.filter((f) => !WORLD_FLAG_PREFIXES.some((p) => f.startsWith(p)));
  const city = getCity(w.cityId, data);
  flags.push(`country:${w.countryId}`, `region:${w.regionId}`, `city:${w.cityId}`, `citysize:${citySize(city.population)}`);
  for (const q of qualificationSet(state, data)) flags.push(`qual:${q}`);
  for (const f of new Set(w.qualifications.map((r) => r.field).filter(Boolean))) flags.push(`field:${f}`);
  state.character.flags = flags;
}
