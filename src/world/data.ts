import countries from '../content/world/countries.json';
import cities from '../content/world/cities.json';
import schools from '../content/world/schools.json';
import universities from '../content/world/universities.json';
import cars from '../content/world/cars.json';
import names from '../content/world/names.json';
import type { WorldData } from './types';

/** Alle Weltdaten. Funktionen nehmen sie als optionalen letzten Parameter, Standard ist dieser Datensatz. */
export const WORLD: WorldData = {
  countries: countries.countries as WorldData['countries'],
  cities: cities.cities as WorldData['cities'],
  qualifications: schools.qualifications as WorldData['qualifications'],
  systems: schools.systems as unknown as WorldData['systems'],
  vocations: schools.vocations as WorldData['vocations'],
  fields: universities.fields as unknown as WorldData['fields'],
  universityKinds: universities.kinds as WorldData['universityKinds'],
  universities: universities.universities as WorldData['universities'],
  strictness: universities.strictness,
  bachelorYears: universities.bachelorYears,
  cars: cars as unknown as WorldData['cars'],
  names: names.names as WorldData['names'],
};
