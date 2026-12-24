import { clampStat, newLife, Rng, randomSeed, type GameState } from '../core';
import {
  WORLD,
  citiesOf,
  getCity,
  getCountry,
  syncWorldFlags,
  type Appearance,
  type Gender,
  type HairColor,
  type SkinTone,
  type WorldData,
  type WorldState,
} from '../world';
import { educationStart, enrollStage } from './education';
import type { LifeData } from './types';
import { tr } from '../i18n';

/*
 * Charaktererstellung: Name, Aussehen und Geburtsort vor dem Spielstart.
 * Die Werte (Glück, Intelligenz, ...) würfelt weiterhin der Spielkern, damit niemand sich eine perfekte Figur baut.
 */

export interface CharacterOptions {
  seed?: number;
  firstName?: string;
  lastName?: string;
  countryId?: string;
  cityId?: string;
  appearance?: Partial<Appearance>;
  /** Im Königshaus geboren (krone.ts). Ohne Angabe entscheidet der Zufall. */
  royal?: boolean;
  /** Geburtsjahr (zeit.ts). Ohne Angabe HEUTE. */
  jahrgang?: number;
  /** Sonderregel im Chaos-Modus (chaos.ts), auf Wunsch als Überraschung vorgestellt. */
  chaos?: { id: string; zufall?: boolean };
}

export const HAIR_COLORS: HairColor[] = ['schwarz', 'braun', 'blond', 'rot', 'grau'];
export const EYE_COLORS: Appearance['eyes'][] = ['braun', 'blau', 'grün', 'grau'];

/** Mittlere Körpergröße Erwachsener in cm (Frauen, Männer), gerundet nach NCD-RisC. */
const HEIGHT: Record<string, [number, number]> = {
  DE: [166, 180], AT: [166, 179], CH: [165, 178], US: [163, 177], GB: [164, 178], FR: [164, 176],
  IT: [163, 177], ES: [163, 176], NL: [170, 183], PL: [165, 179], TR: [161, 175],
  CA: [164, 178], MX: [157, 170], BR: [160, 173], AR: [160, 174], JP: [158, 171], KR: [163, 175],
  CN: [161, 173], IN: [153, 166], AE: [158, 171], ZA: [159, 167], NG: [157, 168], AU: [165, 179],
};

/** Polnische Nachnamen auf -ski/-cki/-dzki werden für Frauen zu -ska/-cka/-dzka. */
export function genderedLastName(lastName: string, gender: Gender, countryId: string): string {
  if (countryId !== 'PL' || gender !== 'female') return lastName;
  return lastName.replace(/(sk|ck|dzk)i$/, '$1a');
}

/** Zufällige, aber plausible Angaben für den Start (auch Grundlage für den Würfel-Knopf). */
export function randomCharacterOptions(seed = randomSeed(), partial: CharacterOptions = {}, data: WorldData = WORLD): Required<Omit<CharacterOptions, 'appearance' | 'royal' | 'jahrgang' | 'chaos'>> & { appearance: Appearance } {
  const rng = new Rng((seed ^ 0x9e3779b9) >>> 0);
  const countryId = partial.countryId ?? 'DE';
  const cities = citiesOf(countryId, data);
  // Größere Städte sind wahrscheinlicher (Gewicht ~ Wurzel der Einwohnerzahl), kleine Orte bleiben möglich.
  const cityId = partial.cityId ?? cities[rng.weightedIndex(cities.map((c) => Math.sqrt(c.population)))].id;
  const gender: Gender = partial.appearance?.gender ?? (rng.chance(0.5) ? 'female' : 'male');
  const names = data.names[countryId] ?? data.names.DE;
  const pool = gender === 'diverse' ? [...names.female, ...names.male] : names[gender];
  const [fMean, mMean] = HEIGHT[countryId] ?? [165, 178];
  const mean = gender === 'female' ? fMean : gender === 'male' ? mMean : (fMean + mMean) / 2;
  const appearance: Appearance = {
    gender,
    skinTone: (partial.appearance?.skinTone ?? rng.int(1, 5)) as SkinTone,
    hair: partial.appearance?.hair ?? HAIR_COLORS[rng.weightedIndex([30, 40, 22, 8, 0])],
    eyes: partial.appearance?.eyes ?? EYE_COLORS[rng.weightedIndex([45, 30, 12, 13])],
    height: partial.appearance?.height ?? Math.round(mean + (rng.next() + rng.next() + rng.next() - 1.5) * 9),
    ...(partial.appearance?.stil ? { stil: partial.appearance.stil } : {}),
  };
  return {
    seed: seed >>> 0,
    firstName: partial.firstName ?? rng.pick(pool),
    lastName: partial.lastName ?? genderedLastName(rng.pick(names.last), gender, countryId),
    countryId,
    cityId,
    appearance,
  };
}

/** Eigener Stil aus dem Kleiderschrank. Reine Anzeige, wirkt auf nichts anderes. */
export function setStil(state: GameState, stil: Appearance['stil']): GameState {
  const w = state.extra.world as WorldState;
  return { ...state, extra: { ...state.extra, world: { ...w, appearance: { ...w.appearance, stil } } } };
}

/** Neues Leben aus den Angaben der Charaktererstellung. Fehlende Angaben werden gewürfelt. */
export function createCharacter(options: CharacterOptions = {}, data: WorldData = WORLD): GameState {
  const seed = (options.seed ?? randomSeed()) >>> 0;
  const o = randomCharacterOptions(seed, options, data);
  const city = getCity(o.cityId, data);
  if (city.country !== o.countryId) throw new Error(`${city.name} liegt nicht in ${getCountry(o.countryId, data).name}.`);
  const firstName = o.firstName.trim() || tr`Alex`;
  const lastName = o.lastName.trim() || tr`Muster`;

  const state = newLife({ seed, firstName, lastName });
  const lifeData: LifeData = {
    ...(options.jahrgang === undefined ? {} : { jahrgang: options.jahrgang }),
    city: city.name,
    education: 'none',
    stage: null,
    grades: clampStat(state.character.stats.smarts),
    job: null,
    career: [],
    retired: false,
    pension: 0,
    decision: null,
    actionsThisYear: [],
    peakMoney: 0,
    completedStages: [],
  };
  const worldState: WorldState = {
    countryId: o.countryId,
    regionId: city.region,
    cityId: city.id,
    birthCityId: city.id,
    appearance: o.appearance,
    qualifications: [],
    schoolYears: 0,
    enrollment: null,
    tests: {},
    applicationsThisYear: [],
  };
  state.extra.life = lifeData;
  state.extra.world = worldState;
  syncWorldFlags(state, data);
  educationStart(state, data);
  const country = getCountry(o.countryId, data);
  state.character.log[0] = { age: 0, text: tr`Du wurdest in ${city.name} (${country.emoji} ${country.name}) geboren. Dein Name ist ${firstName} ${lastName}.` };
  return state;
}

/**
 * Ältere Spielstände ohne Weltzustand bekommen nachträglich einen: Deutschland, Stadt nach Namen (sonst Berlin),
 * Abschlüsse aus der alten Bildungsstufe.
 */
export function migrateWorld(state: GameState, data: WorldData = WORLD): GameState {
  if (state.extra.world) return state;
  const next = structuredClone(state);
  const l = next.extra.life as LifeData;
  const city = data.cities.find((c) => c.country === 'DE' && c.name === l.city) ?? getCity('berlin', data);
  const age = next.character.age;
  const quals: WorldState['qualifications'] = [];
  const add = (id: string) => quals.push({ id, age, countryId: 'DE', grade: l.grades });
  if (l.education !== 'none') add('mittlere_reife');
  if (l.education === 'ausbildung') add('ausbildung');
  if (l.education === 'studium') add('hochschulreife'), add('bachelor');
  next.extra.world = {
    countryId: 'DE',
    regionId: city.region,
    cityId: city.id,
    birthCityId: city.id,
    appearance: { gender: 'diverse', skinTone: 0, hair: 'braun', eyes: 'braun', height: 172 },
    qualifications: quals,
    schoolYears: Math.max(0, Math.min(12, age - 6)),
    enrollment: null,
    tests: {},
    applicationsThisYear: [],
  } satisfies WorldState;
  // Laufende alte Stufen werden beendet; die neuen Schulformen greifen ab dem nächsten Bildungsweg.
  const oldStage = l.stage?.id;
  if (oldStage) {
    l.stage = null;
    next.character.flags = next.character.flags.filter((f) => !['inSchool', 'inAusbildung', 'inStudium'].includes(f));
  }
  syncWorldFlags(next, data);
  if (oldStage === 'grundschule') enrollStage(next, 'grundschule', {}, data);
  else if (oldStage === 'weiterfuehrend') enrollStage(next, l.grades >= 58 ? 'gymnasium' : 'realschule', {}, data);
  return next;
}
