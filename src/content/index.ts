/* Lädt alle Inhalte: lifeContent (Daten der Systeme), allEvents und catalog (Ereignisse). */
import { ADOPTION_SCENES, CLINIC_SCENES, COUP_SCENES, createLifeCatalog, FOUNDER_SCENES, MILITARY_SCENES, MUSIC_SCENES, NACHT_SCENES, SPORT_SCENES, UNFUG_SCENES, WEDDING_SCENES, type LifeContent } from '../life';
import jobsRaw from './de/jobs.json';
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
import antwortenRaw from './de/antworten.json';
import { localize } from '../i18n';
import './meta';

const jobs = localize(jobsRaw);
const names = namesRaw;
const fields = localize(fieldsRaw);
const employers = localize(employersRaw, ['name']);
const diseases = localize(diseasesRaw);
const crimes = localize(crimesRaw);
const hobbies = localize(hobbiesRaw);
const assets = localize(assetsRaw);
const scenes = localize(scenesRaw);
const business = localize(businessRaw);
const businessTypes = business.types.map((t) => ({
  ...t,
  offers: business.offers.filter((o) => o.type === t.id),
  rivals: business.rivals.find((r) => r.id === t.id)?.names,
}));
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
  assets: { ...(assets as unknown as LifeContent['assets']), businesses: businessTypes as LifeContent['assets']['businesses'] },
  business: {
    types: businessTypes as unknown as NonNullable<LifeContent['business']>['types'],
    rounds: business.rounds as NonNullable<LifeContent['business']>['rounds'],
    roles: business.roles as NonNullable<LifeContent['business']>['roles'],
    events: businessEvents.events as unknown as NonNullable<LifeContent['business']>['events'],
  },
  names,
  scenes: [...scenes.scenes, ...politics.scenes, ...SPORT_SCENES, ...MILITARY_SCENES, ...COUP_SCENES, ...NACHT_SCENES, ...UNFUG_SCENES, ...ADOPTION_SCENES, ...WEDDING_SCENES, ...FOUNDER_SCENES, ...CLINIC_SCENES, ...MUSIC_SCENES] as LifeContent['scenes'],
  politics: politics as unknown as LifeContent['politics'],
};

/*
 * Jede Datei de/events*.json wird automatisch geladen (events-business.json hat ein eigenes Format, siehe oben).
 * Die Reihenfolge bestimmt den Seed-Zufall: Bekannte Dateien behalten ihren Platz, neue kommen alphabetisch dahinter.
 */
const EVENT_ORDER = ['events', 'job', 'people', 'misc', 'social', 'dynasty', 'crime', 'sport', 'military', 'chains', 'germany', 'world', 'law', 'weltlage', 'reisen', 'familie', 'tiere'];
const eventFiles = import.meta.glob<{ events: unknown[] }>(['./de/events*.json', '!./de/events-business.json'], { eager: true, import: 'default' });
const eventRank = (file: string) => (EVENT_ORDER.indexOf(file.replace(/^.*\/(events-)?|\.json$/g, '')) + 1 || 99);

const baseEvents = Object.keys(eventFiles)
  .sort((a, b) => eventRank(a) - eventRank(b) || a.localeCompare(b))
  .flatMap((file) => localize(eventFiles[file]).events) as { id: string; choices?: unknown[] }[];

/** Zusätzliche Antworten (antworten.json) hängen hinten an, damit die Reihenfolge in alten Spielständen stimmt. */
const extra = new Map((localize(antwortenRaw).answers as { id: string; choices: unknown[] }[]).map((a) => [a.id, a.choices]));
for (const id of extra.keys()) if (!baseEvents.find((e) => e.id === id)?.choices) throw new Error(`antworten.json: Ereignis "${id}" fehlt oder hat keine Auswahl`);

export const allEvents: unknown[] = baseEvents.map((e) => (extra.has(e.id) ? { ...e, extraFrom: e.choices!.length, choices: [...e.choices!, ...extra.get(e.id)!] } : e));

/** Ereigniskatalog inklusive Zusatzeffekten und -bedingungen. Wird beim Laden geprüft. */
export const catalog = createLifeCatalog(allEvents, lifeContent);
