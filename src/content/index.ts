import { createLifeCatalog, type EducationLevel, type LifeContent } from '../life';
import events from './de/events.json';
import jobs from './de/jobs.json';
import education from './de/education.json';
import names from './de/names.json';

/** Ereigniskatalog inklusive Zusatzeffekten für Schule und Job. Wird beim Laden geprüft. */
export const catalog = createLifeCatalog(events.events);

/** Jobs, Bildungsstufen und Namen für das Lebensmodul. */
export const lifeContent: LifeContent = {
  jobs: jobs.jobs as LifeContent['jobs'],
  stages: education.stages as LifeContent['stages'],
  levels: education.levels as EducationLevel[],
  names,
};
