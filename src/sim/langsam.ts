import { it } from 'vitest';

/** Test, der viele ganze Leben spielt. Läuft nur mit LANGSAM=1 (npm run test:alles, Workflow „Balance“), nicht vor jeder Veröffentlichung. */
export const langsam = it.runIf(process.env.LANGSAM);
