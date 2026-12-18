import type { GameState } from '../core';
import { tr } from '../i18n';
import { conditionProgress, testCondition, type Progress } from './conditions';
import { emptyMemory, updateMemory } from './life-metrics';
import { allAchievements, allCategories, RARITY_POINTS, type AchievementDef, type MetaContext, type MetaMemory } from './registry';

/*
 * Erfolge eines Lebens. Liegen in state.extra.achievements (reines JSON) und werden nach jedem Schritt geprüft
 * (useGame nach jeder Aktion, die Simulation einmal pro Jahr). Neue Erfolge bekommen das Alter und eine Zeile im Lebenslauf.
 */

export interface LifeAchievements {
  /** Erfolg-Id → Alter beim Freischalten. */
  unlocked: Record<string, number>;
  mem: MetaMemory;
}

export function peekAchievements(state: GameState): LifeAchievements | undefined {
  return state.extra.achievements as LifeAchievements | undefined;
}

function ensure(state: GameState): LifeAchievements {
  const a = peekAchievements(state);
  if (a) return a;
  const fresh: LifeAchievements = { unlocked: {}, mem: emptyMemory() };
  state.extra.achievements = fresh;
  return fresh;
}

export function metaContext(state: GameState, content: unknown, mem?: MetaMemory): MetaContext {
  return { state, content, mem: mem ?? peekAchievements(state)?.mem ?? emptyMemory(), cache: new Map() };
}

const reported = new Set<string>();
/** Bedingung prüfen; ein Fehler in einer Bedingung legt nie das Spiel lahm (wird einmal gemeldet). */
export function safeTest(def: { id: string; when: Record<string, unknown> }, ctx: MetaContext): boolean {
  try {
    return testCondition(def.when, ctx);
  } catch (err) {
    if (!reported.has(def.id)) {
      reported.add(def.id);
      console.warn(`Bedingung von "${def.id}" fehlerhaft:`, err);
    }
    return false;
  }
}

/** Prüft alle Erfolge und trägt neue ein. Verändert state direkt. Gibt die Ids der neuen Erfolge zurück. */
export function trackAchievements(state: GameState, content: unknown): string[] {
  if (!state.extra.life) return [];
  const a = ensure(state);
  updateMemory(state, a.mem);
  const ctx = metaContext(state, content, a.mem);
  const fresh: AchievementDef[] = [];
  for (const def of allAchievements()) {
    if (a.unlocked[def.id] !== undefined) continue;
    if (safeTest(def, ctx)) {
      a.unlocked[def.id] = state.character.age;
      fresh.push(def);
    }
  }
  if (fresh.length > 0 && fresh.length <= 3) {
    for (const def of fresh) state.character.log.push({ age: state.character.age, text: tr`Erfolg freigeschaltet: ${def.emoji} ${def.title}` });
  } else if (fresh.length > 3) {
    const names = fresh.slice(0, 3).map((d) => `${d.emoji} ${d.title}`).join(', ');
    state.character.log.push({ age: state.character.age, text: tr`Erfolg freigeschaltet: ${fresh.length} auf einmal, darunter ${names}` });
  }
  return fresh.map((d) => d.id);
}

/** Wie trackAchievements, aber ohne den übergebenen Zustand zu verändern (für Tests und reine Aufrufer). */
export function withAchievements(state: GameState, content: unknown): GameState {
  const next = structuredClone(state);
  trackAchievements(next, content);
  return next;
}

export interface AchievementView extends AchievementDef {
  points: number;
  /** Alter, in dem der Erfolg in diesem Leben freigeschaltet wurde. */
  unlockedAge?: number;
  /** Fortschritt im laufenden Leben (nur bei Zielen mit einer Zahl). */
  progress?: Progress | null;
}

/** Erfolge dieses Lebens in der Reihenfolge des Freischaltens. */
export function lifeAchievementList(state: GameState): AchievementView[] {
  const unlocked = peekAchievements(state)?.unlocked ?? {};
  return allAchievements()
    .filter((d) => unlocked[d.id] !== undefined)
    .map((d) => ({ ...d, points: RARITY_POINTS[d.rarity], unlockedAge: unlocked[d.id] }))
    .sort((x, y) => x.unlockedAge! - y.unlockedAge!);
}

/** Alle Erfolge mit Stand im laufenden Leben (für die Übersicht). */
export function achievementViews(state: GameState | null, content: unknown): AchievementView[] {
  const unlocked = (state && peekAchievements(state)?.unlocked) || {};
  const ctx = state?.extra.life && state.character.alive ? metaContext(state, content) : null;
  return allAchievements().map((d) => {
    const unlockedAge = unlocked[d.id];
    let progress: Progress | null = null;
    if (ctx && unlockedAge === undefined && !d.secret) {
      try {
        progress = conditionProgress(d.when, ctx);
      } catch {
        progress = null;
      }
    }
    return { ...d, points: RARITY_POINTS[d.rarity], unlockedAge, progress };
  });
}

/** Kategorie-Infos für die Übersicht (unbekannte Kategorien landen unter „Sonstiges“). */
export function categoryOf(id: string) {
  return allCategories().find((c) => c.id === id) ?? { id, emoji: '✨', title: tr`Sonstiges`, order: 999 };
}
