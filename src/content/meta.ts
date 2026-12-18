import { registerAchievements, registerCategories, registerChallenges, registerRanks, type AchievementDef, type CategoryDef, type ChallengeDef, type RankDef } from '../meta';
import { localize } from '../i18n';

/*
 * Erfolge und Wochen-Challenges laden. Jede Datei src/content/de/achievements*.json bzw. challenges*.json wird
 * automatisch angemeldet: Andere Bereiche (z. B. Ruhm oder Sport) legen einfach achievements-<bereich>.json daneben
 * (und die englische Übersetzung in src/content/en/ mit gleichem Namen).
 */

interface AchievementFile {
  categories?: CategoryDef[];
  ranks?: RankDef[];
  achievements?: AchievementDef[];
}
interface ChallengeFile {
  challenges?: ChallengeDef[];
}

const achievementFiles = import.meta.glob<AchievementFile>('./de/achievements*.json', { eager: true, import: 'default' });
const challengeFiles = import.meta.glob<ChallengeFile>('./de/challenges*.json', { eager: true, import: 'default' });

/** Dateiname ohne Pfad, sortiert, damit die Reihenfolge überall gleich ist. */
const sorted = <T>(files: Record<string, T>) => Object.keys(files).sort().map((k) => [k.split('/').pop()!, files[k]] as const);

export const META_FILES = { achievements: sorted(achievementFiles).map(([n]) => n), challenges: sorted(challengeFiles).map(([n]) => n) };

for (const [, raw] of sorted(achievementFiles)) {
  const data = localize(raw);
  if (data.categories) registerCategories(data.categories);
  if (data.ranks) registerRanks(data.ranks);
  registerAchievements(data.achievements ?? []);
}
for (const [, raw] of sorted(challengeFiles)) registerChallenges(localize(raw).challenges ?? []);
