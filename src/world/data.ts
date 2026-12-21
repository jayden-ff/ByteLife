/* Lädt alle Länderdaten aus content/world als WORLD. */
import countriesRaw from '../content/world/countries.json';
import citiesRaw from '../content/world/cities.json';
import schoolsRaw from '../content/world/schools.json';
import universitiesRaw from '../content/world/universities.json';
import carsRaw from '../content/world/cars.json';
import namesRaw from '../content/world/names.json';
import type { WorldData } from './types';
import { localize } from '../i18n';

const countries = localize(countriesRaw);
const cities = localize(citiesRaw, ['name']);
const schools = localize(schoolsRaw);
const universities = localize(universitiesRaw, ['name', 'short']);
const cars = localize(carsRaw);
const names = namesRaw;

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
