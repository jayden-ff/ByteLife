import { describe, expect, it } from 'vitest';
import type { GameState } from '../../core';
import { lifeContent as content } from '../../content';
import { activeMusic, autoScene, currentScene, drawer, goFullTime, isMusician, life, lifeAgeUp, musicHistory, musicMates, musicTours, peekMusic, playGig, projectPrompt, recordAlbum, releaseSingle, splitUp, startLife, startMusic, startTour, tryComeback, writeSong } from '..';
import { catalog } from '../../content';

function band(seed = 3): GameState {
  const s = startLife(content, { seed, countryId: 'DE' });
  s.character.age = 24;
  s.character.money = 50_000;
  return startMusic(s, content, { genre: 'punk', part: 'gitarre', name: 'Testkapelle', solo: false }).state;
}

describe('Musikkarriere', () => {
  it('Band, Songs, Single, Album und Auftritt', () => {
    let s = band();
    expect(musicMates(s)).toHaveLength(3);
    for (let i = 0; i < 6; i++) s = writeSong(s, 'wut').state;
    s = releaseSingle(s, drawer(peekMusic(s)!)[0].id).state;
    const fans = peekMusic(s)!.fans;
    expect(fans).toBeGreaterThan(0);
    s = recordAlbum(s, 'zimmer').state;
    expect(peekMusic(s)!.albums[0].tracks.length).toBeGreaterThanOrEqual(5);
    s = playGig(s, 'strasse').state;
    expect(playGig(s, 'strasse').success).toBe(false);
    expect(musicHistory(s)[0].albums).toBe(1);
  });

  it('Tour läuft als Szene und hinterlässt Fans', () => {
    let s = band();
    Object.assign(peekMusic(s)!, { fans: 2000, skill: 60 });
    expect(musicTours(s)[0].reason).toBeUndefined();
    s = startTour(s, content, 'bulli').state;
    expect(currentScene(s)?.kind).toBe('tour');
    s = autoScene(s, content, 'best');
    expect(peekMusic(s)!.tours).toHaveLength(1);
    expect(peekMusic(s)!.fans).toBeGreaterThan(2000);
  });

  it('Beruf, Trennung und Comeback', () => {
    let s = band();
    Object.assign(peekMusic(s)!, { fans: 9000, peak: 9000, skill: 60 });
    s = goFullTime(s).state;
    expect(isMusician(s)).toBe(true);
    s = splitUp(s).state;
    expect(isMusician(s)).toBe(false);
    expect(activeMusic(s)).toBeUndefined();
    s.character.age += 5;
    for (let i = 0; i < 30 && !activeMusic(s); i++) { peekMusic(s)!.done = []; s = tryComeback(s, content).state; }
    expect(activeMusic(s)?.name).toBe('Testkapelle');
    expect(musicMates(s)).toHaveLength(3);
  });

  it('ein Jahr später: Zähler zurück, Stand bleibt JSON', () => {
    let s = band();
    s = writeSong(s, 'party').state;
    s = lifeAgeUp(s, catalog, content).state;
    expect(peekMusic(s)!.written).toBe(0);
    expect(JSON.parse(JSON.stringify(life(s).musik))).toEqual(life(s).musik);
    expect(projectPrompt(s) === null || !!projectPrompt(s)!.title).toBe(true);
  });
});
