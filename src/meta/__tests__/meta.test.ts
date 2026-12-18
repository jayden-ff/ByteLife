import { describe, expect, it } from 'vitest';
import type { GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import { life, startLife } from '../../life';
import { playLife } from '../../sim/simulate';
import {
  achievementViews,
  allAchievements,
  allAlbums,
  allCategories,
  allChallenges,
  allRanks,
  CHALLENGE_LEVELS,
  challengeFor,
  collectionPoints,
  conditionProgress,
  emptyCollection,
  emptyMemory,
  lifeAchievementList,
  metaContext,
  rankFor,
  registerMetric,
  syncCollection,
  testCondition,
  trackAchievements,
  validateCondition,
  weekInfo,
  weeklyChallenges,
} from '..';

/*
 * Erfolge, Wochen-Challenges und Sammlung (src/meta). Inhalte kommen aus src/content/de/achievements*.json und
 * challenges*.json; diese Tests halten die Daten gültig und die Mechanik (Bedingungen, Wochenwahl, Sammlung) stabil.
 */

function adult(seed = 7, age = 30): GameState {
  const s = startLife(lifeContent, { seed, countryId: 'DE', cityId: 'hannover', firstName: 'Mila' });
  s.character.age = age;
  life(s).stage = null;
  life(s).decision = null;
  return s;
}

describe('Inhalte', () => {
  it('haben eindeutige Ids, bekannte Kategorien und gültige Bedingungen', () => {
    const ids = new Set<string>();
    const cats = new Set(allCategories().map((c) => c.id));
    const errors: string[] = [];
    for (const a of allAchievements()) {
      expect(ids.has(a.id), `doppelte Id ${a.id}`).toBe(false);
      ids.add(a.id);
      if (!cats.has(a.category)) errors.push(`${a.id}: unbekannte Kategorie ${a.category}`);
      if (!a.emoji || !a.title || !a.description) errors.push(`${a.id}: Emoji, Titel oder Beschreibung fehlt`);
      errors.push(...validateCondition(a.when, a.id));
    }
    for (const c of allChallenges()) {
      if (!CHALLENGE_LEVELS.includes(c.level)) errors.push(`${c.id}: unbekannte Stufe ${c.level}`);
      errors.push(...validateCondition(c.when, c.id));
    }
    expect(errors).toEqual([]);
  });

  it('bieten Hunderte Erfolge und für jede Stufe genug Challenges', () => {
    expect(allAchievements().length).toBeGreaterThanOrEqual(300);
    for (const lvl of CHALLENGE_LEVELS) expect(allChallenges().filter((c) => c.level === lvl).length).toBeGreaterThanOrEqual(15);
    // Jede Kategorie hat Erfolge, jede Seltenheit kommt vor.
    for (const cat of allCategories()) expect(allAchievements().some((a) => a.category === cat.id), cat.id).toBe(true);
    for (const r of ['bronze', 'silber', 'gold', 'platin']) expect(allAchievements().some((a) => a.rarity === r), r).toBe(true);
  });

  it('haben aufsteigende Ränge ab 0 Punkten', () => {
    const ranks = allRanks();
    expect(ranks[0].points).toBe(0);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i].points).toBeGreaterThan(ranks[i - 1].points);
  });

  it('Alben haben eindeutige Einträge', () => {
    for (const album of allAlbums()) {
      const items = album.items(lifeContent);
      expect(items.length, album.id).toBeGreaterThan(0);
      expect(new Set(items.map((x) => x.id)).size, album.id).toBe(items.length);
    }
  });
});

describe('Bedingungen', () => {
  it('verstehen Mindestwerte, Spannen, Alter, all/any/not und Tod', () => {
    const s = adult(7, 30);
    s.character.stats.smarts = 80;
    const ctx = metaContext(s, lifeContent);
    expect(testCondition({ smarts: 80 }, ctx)).toBe(true);
    expect(testCondition({ smarts: 81 }, ctx)).toBe(false);
    expect(testCondition({ smarts: { min: 50, max: 90 } }, ctx)).toBe(true);
    expect(testCondition({ smarts: { max: 79 } }, ctx)).toBe(false);
    expect(testCondition({ smarts: 50, byAge: 30 }, ctx)).toBe(true);
    expect(testCondition({ smarts: 50, byAge: 29 }, ctx)).toBe(false);
    expect(testCondition({ fromAge: 31 }, ctx)).toBe(false);
    expect(testCondition({ any: [{ smarts: 99 }, { age: 30 }] }, ctx)).toBe(true);
    expect(testCondition({ all: [{ smarts: 99 }, { age: 30 }] }, ctx)).toBe(false);
    expect(testCondition({ not: { smarts: 99 } }, ctx)).toBe(true);
    expect(testCondition({ dead: true }, ctx)).toBe(false);
    expect(testCondition({ dead: false }, ctx)).toBe(true);
  });

  it('melden unbekannte Schlüssel', () => {
    expect(validateCondition({ gibtsNicht: 3 })).not.toEqual([]);
    expect(validateCondition({ all: [{ smarts: 'viel' }] })).not.toEqual([]);
    expect(() => testCondition({ gibtsNicht: 3 }, metaContext(adult(), lifeContent))).toThrow();
  });

  it('zeigen Fortschritt bei einem Zahlenziel', () => {
    const s = adult(7, 30);
    s.character.stats.fitness = 40;
    const p = conditionProgress({ fitness: 80 }, metaContext(s, lifeContent));
    expect(p).toMatchObject({ value: 40, target: 80, share: 0.5 });
    // Abgelaufene Altersgrenze: kein Fortschritt mehr.
    expect(conditionProgress({ fitness: 80, byAge: 25 }, metaContext(s, lifeContent))).toBeNull();
  });

  it('nehmen eigene Metriken anderer Bereiche auf', () => {
    registerMetric('testMetrikMeta', (ctx) => ctx.state.character.age * 2);
    expect(testCondition({ testMetrikMeta: 60 }, metaContext(adult(7, 30), lifeContent))).toBe(true);
  });
});

describe('Erfolge im Leben', () => {
  it('schalten beim Spielen frei, jeweils nur einmal, mit Eintrag im Lebenslauf', () => {
    const { state } = playLife(321, catalog, lifeContent, 'aktiv', undefined, (s) => {
      trackAchievements(s, lifeContent);
      return s;
    });
    trackAchievements(state, lifeContent);
    const list = lifeAchievementList(state);
    expect(list.length).toBeGreaterThan(20);
    expect(new Set(list.map((a) => a.id)).size).toBe(list.length);
    expect(state.character.log.some((e) => e.text.startsWith('Erfolg freigeschaltet'))).toBe(true);
    // Zweiter Durchlauf ändert nichts mehr.
    expect(trackAchievements(state, lifeContent)).toEqual([]);
  });

  it('übersteht Bot-Leben aller Spielweisen ohne Fehler in Bedingungen', () => {
    for (const [i, policy] of (['aktiv', 'passiv', 'kriminell'] as const).entries()) {
      const { state } = playLife(900 + i, catalog, lifeContent, policy);
      const ctx = metaContext(state, lifeContent);
      for (const a of allAchievements()) expect(() => testCondition(a.when, ctx), a.id).not.toThrow();
      for (const c of allChallenges()) expect(() => testCondition(c.when, ctx), c.id).not.toThrow();
      expect(achievementViews(state, lifeContent).length).toBe(allAchievements().length);
    }
  });
});

describe('Wochen-Challenges', () => {
  it('wählen je Woche eine leichte, mittlere und schwere, auf jedem Gerät gleich', () => {
    const now = new Date(2026, 11, 16, 15, 0);
    const a = weeklyChallenges(now).map((c) => c.id);
    const b = weeklyChallenges(new Date(2026, 11, 16, 9, 0)).map((c) => c.id);
    expect(a).toEqual(b);
    expect(weeklyChallenges(now).map((c) => c.level)).toEqual(['leicht', 'mittel', 'schwer']);
  });

  it('wechseln am Montag um Mitternacht', () => {
    const sunday = weekInfo(new Date(2026, 11, 20, 23, 59));
    const monday = weekInfo(new Date(2026, 11, 21, 0, 1));
    expect(monday.index).toBe(sunday.index + 1);
    expect(sunday.daysLeft).toBe(1);
    expect(monday.daysLeft).toBe(7);
    expect(monday.start.getDay()).toBe(1);
    expect(monday.isoWeek).toBe(52);
    expect(weekInfo(new Date(2027, 0, 4)).isoWeek).toBe(1);
  });

  it('wiederholen sich innerhalb eines Durchlaufs durch den Pool nicht', () => {
    for (const lvl of CHALLENGE_LEVELS) {
      const n = allChallenges().filter((c) => c.level === lvl).length;
      const start = Math.ceil(2900 / n) * n;
      const seen = new Set<string>();
      for (let w = start; w < start + n; w++) seen.add(challengeFor(lvl, w)!.id);
      expect(seen.size, lvl).toBe(n);
    }
  });
});

describe('Sammlung über alle Leben', () => {
  it('übernimmt Erfolge, zählt Leben und Rekorde einmal und vergibt Ränge', () => {
    const now = new Date(2026, 11, 16, 12, 0);
    const { state } = playLife(77, catalog, lifeContent, 'aktiv', undefined, (s) => {
      trackAchievements(s, lifeContent);
      return s;
    });
    trackAchievements(state, lifeContent);
    const first = syncCollection(emptyCollection(), state, lifeContent, now);
    const c = first.collection;
    expect(Object.keys(c.achievements).length).toBe(lifeAchievementList(state).length);
    expect(c.lives).toBe(1);
    expect(c.records.alter.value).toBe(state.character.age);
    expect(Object.values(c.albums).flat().length).toBeGreaterThan(0);
    expect(first.events.some((e) => e.kind === 'achievement' && e.isNew)).toBe(true);
    expect(first.events.some((e) => e.kind === 'rank')).toBe(true);

    // Gleicher Zustand noch einmal: nichts Neues, gleiche Sammlung.
    const again = syncCollection(c, state, lifeContent, now);
    expect(again.collection).toBe(c);
    expect(again.events).toEqual([]);

    // Punkte passen zum Rang.
    const pts = collectionPoints(c);
    expect(pts.total).toBe(pts.achievements + pts.challenges + pts.albums);
    expect(rankFor(pts.total).rank.points).toBeLessThanOrEqual(pts.total);
  });

  it('zählt einen wiederholten Erfolg im nächsten Leben als Wiederholung', () => {
    const now = new Date(2026, 11, 16, 12, 0);
    const known = allAchievements()[0].id;
    const a = adult(1, 20);
    a.extra.achievements = { unlocked: { [known]: 5 }, mem: emptyMemory() };
    const one = syncCollection(emptyCollection(), a, lifeContent, now).collection;
    const b = adult(2, 20);
    b.character.firstName = 'Ole';
    b.extra.achievements = { unlocked: { [known]: 6 }, mem: emptyMemory() };
    const two = syncCollection(one, b, lifeContent, now);
    expect(two.collection.achievements[known].times).toBe(2);
    expect(two.collection.achievements[known].name).toBe(`Mila ${a.character.lastName}`);
    expect(two.events.find((e) => e.kind === 'achievement')).toMatchObject({ id: known, isNew: false });
  });

  it('trägt geschaffte Wochen-Challenges mit Wochenschlüssel ein', () => {
    const now = new Date(2026, 11, 16, 12, 0);
    const easy = weeklyChallenges(now)[0];
    // Ein Leben, das die leichte Challenge sicher schafft, gibt es nicht für jede Woche; hier wird geprüft,
    // dass ein Treffer genau einmal zählt.
    const { state } = playLife(5, catalog, lifeContent, 'aktiv');
    const hit = testCondition(easy.when, metaContext(state, lifeContent));
    const r = syncCollection(emptyCollection(), state, lifeContent, now);
    const key = weekInfo(now).key;
    expect((r.collection.challenges[key] ?? []).includes(easy.id)).toBe(hit);
    const again = syncCollection(r.collection, state, lifeContent, now);
    expect(again.events.filter((e) => e.kind === 'challenge')).toEqual([]);
  });
});
