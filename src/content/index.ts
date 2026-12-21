import { createLifeCatalog, MILITARY_SCENES, SPORT_SCENES, type EducationLevel, type LifeContent } from '../life';
import eventsRaw from './de/events.json';
import jobEventsRaw from './de/events-job.json';
import peopleEventsRaw from './de/events-people.json';
import miscEventsRaw from './de/events-misc.json';
import socialEventsRaw from './de/events-social.json';
import dynastyEventsRaw from './de/events-dynasty.json';
import crimeEventsRaw from './de/events-crime.json';
import sportEventsRaw from './de/events-sport.json';
import militaryEventsRaw from './de/events-military.json';
import chainEventsRaw from './de/events-chains.json';
import germanyEventsRaw from './de/events-germany.json';
import worldEventsRaw from './de/events-world.json';
import lawEventsRaw from './de/events-law.json';
import weltlageEventsRaw from './de/events-weltlage.json';
import reisenEventsRaw from './de/events-reisen.json';
import familieEventsRaw from './de/events-familie.json';
import tiereEventsRaw from './de/events-tiere.json';
import jobsRaw from './de/jobs.json';
import educationRaw from './de/education.json';
import namesRaw from './de/names.json';
import fieldsRaw from './de/fields.json';
import employersRaw from './de/employers.json';
import diseasesRaw from './de/diseases.json';
import crimesRaw from './de/crimes.json';
import hobbiesRaw from './de/hobbies.json';
import assetsRaw from './de/assets.json';
import scenesRaw from './de/scenes.json';
import businessRaw from './de/business.json';
import businessEventsRaw from './de/events-business.json';
import politicsRaw from './de/politics.json';
import { localize } from '../i18n';
import './meta';

const events = localize(eventsRaw);
const jobEvents = localize(jobEventsRaw);
const peopleEvents = localize(peopleEventsRaw);
const miscEvents = localize(miscEventsRaw);
const socialEvents = localize(socialEventsRaw);
const dynastyEvents = localize(dynastyEventsRaw);
const crimeEvents = localize(crimeEventsRaw);
const sportEvents = localize(sportEventsRaw);
const militaryEvents = localize(militaryEventsRaw);
const chainEvents = localize(chainEventsRaw);
const germanyEvents = localize(germanyEventsRaw);
const worldEvents = localize(worldEventsRaw);
const lawEvents = localize(lawEventsRaw);
const weltlageEvents = localize(weltlageEventsRaw);
const reisenEvents = localize(reisenEventsRaw);
const familieEvents = localize(familieEventsRaw);
const tiereEvents = localize(tiereEventsRaw);
const jobs = localize(jobsRaw);
const education = localize(educationRaw);
const names = namesRaw;
const fields = localize(fieldsRaw);
const employers = localize(employersRaw, ['name']);
const diseases = localize(diseasesRaw);
const crimes = localize(crimesRaw);
const hobbies = localize(hobbiesRaw);
const assets = localize(assetsRaw);
const scenes = localize(scenesRaw);
const business = localize(businessRaw);
const businessEvents = localize(businessEventsRaw);
const politics = localize(politicsRaw);

/** Jobs, Bildungsstufen, Namen, Fächer und Arbeitgeber für das Lebensmodul. */
export const lifeContent: LifeContent = {
  jobs: (jobs.jobs as LifeContent['jobs']).map((j) => ({ ...j, salary: j.levels[0].salary })),
  sideJobs: jobs.sideJobs as LifeContent['sideJobs'],
  jobCategories: jobs.categories,
  employers: employers.employers,
  fields: { study: fields.study, apprenticeship: fields.apprenticeship },
  diseases: diseases.diseases as LifeContent['diseases'],
  crimes: crimes.crimes as LifeContent['crimes'],
  crimeData: { categories: crimes.categories, organizations: crimes.organizations, ranks: crimes.ranks, factions: crimes.factions } as LifeContent['crimeData'],
  hobbies: hobbies.hobbies as LifeContent['hobbies'],
  assets: { ...(assets as unknown as LifeContent['assets']), businesses: business.types as LifeContent['assets']['businesses'] },
  business: {
    types: business.types as NonNullable<LifeContent['business']>['types'],
    rounds: business.rounds as NonNullable<LifeContent['business']>['rounds'],
    roles: business.roles as NonNullable<LifeContent['business']>['roles'],
    events: businessEvents.events as unknown as NonNullable<LifeContent['business']>['events'],
  },
  stages: education.stages as LifeContent['stages'],
  levels: education.levels as EducationLevel[],
  names,
  scenes: [...scenes.scenes, ...politics.scenes, ...SPORT_SCENES, ...MILITARY_SCENES] as LifeContent['scenes'],
  politics: politics as unknown as LifeContent['politics'],
};

/** Ereigniskatalog inklusive Zusatzeffekten und -bedingungen. Wird beim Laden geprüft. */
export const allEvents: unknown[] = [...events.events, ...jobEvents.events, ...peopleEvents.events, ...miscEvents.events, ...socialEvents.events, ...dynastyEvents.events, ...crimeEvents.events, ...sportEvents.events, ...militaryEvents.events, ...chainEvents.events, ...germanyEvents.events, ...worldEvents.events, ...lawEvents.events, ...weltlageEvents.events, ...reisenEvents.events, ...familieEvents.events, ...tiereEvents.events];

export const catalog = createLifeCatalog(allEvents, lifeContent);
