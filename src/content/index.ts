import { createCatalog } from '../core';
import events from './de/events.json';

/** Ereigniskatalog. Wird beim Laden geprüft; fehlerhafte Daten fallen sofort auf. */
export const catalog = createCatalog(events);
