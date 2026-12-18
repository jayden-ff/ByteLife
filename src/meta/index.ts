/*
 * Meta-Spiel über alle Leben: Erfolge, Wochen-Challenges, Sammlung, Ränge und Rekorde.
 * Inhalte liegen in src/content/de/achievements*.json und challenges*.json; src/content/index.ts meldet sie an.
 */
import './life-metrics';

export * from './registry';
export * from './conditions';
export * from './achievements';
export * from './challenges';
export * from './collection';
export { emptyMemory, updateMemory, eurRate, HOBBY_MASTER_SKILL } from './life-metrics';
