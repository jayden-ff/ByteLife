/*
 * Meta-Spiel über alle Leben: Erfolge, Wochen-Challenges, Sammlung, Ränge und Rekorde.
 * Inhalte liegen in src/content/de/achievements*.json und challenges*.json; src/content/index.ts meldet sie an.
 */
import './life-metrics';

export * from './registry';
export * from './conditions';
export * from './achievements';
export { challengeFor, weekInfo, weeklyChallenges, type WeekInfo } from './challenges';
export * from './tag';
export * from './duell';
export * from './collection';
export { lifeWood, WOOD_COUNT, type TreeShape, type Wood } from './holz';
export { emptyMemory, updateMemory, eurRate, HOBBY_MASTER_SKILL } from './life-metrics';
