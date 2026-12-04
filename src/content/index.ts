import { createLifeCatalog, type EducationLevel, type LifeContent } from '../life';
import events from './de/events.json';
import jobEvents from './de/events-job.json';
import peopleEvents from './de/events-people.json';
import miscEvents from './de/events-misc.json';
import socialEvents from './de/events-social.json';
import dynastyEvents from './de/events-dynasty.json';
import crimeEvents from './de/events-crime.json';
import jobs from './de/jobs.json';
import education from './de/education.json';
import names from './de/names.json';
import fields from './de/fields.json';
import employers from './de/employers.json';
import diseases from './de/diseases.json';
import crimes from './de/crimes.json';
import hobbies from './de/hobbies.json';
import assets from './de/assets.json';
import scenes from './de/scenes.json';
import business from './de/business.json';
import businessEvents from './de/events-business.json';
import politics from './de/politics.json';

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
  scenes: [...scenes.scenes, ...politics.scenes] as LifeContent['scenes'],
  politics: politics as unknown as LifeContent['politics'],
};

/** Ereigniskatalog inklusive Zusatzeffekten und -bedingungen. Wird beim Laden geprüft. */
export const allEvents: unknown[] = [...events.events, ...jobEvents.events, ...peopleEvents.events, ...miscEvents.events, ...socialEvents.events, ...dynastyEvents.events, ...crimeEvents.events];

export const catalog = createLifeCatalog(allEvents, lifeContent);
