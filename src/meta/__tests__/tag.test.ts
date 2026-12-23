import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../../content';
import { people, startLifeAt } from '../../life';
import { dailyNr, dailyResult, dailyScore, dailyStart, decodeDaily, encodeDaily } from '..';

describe('Leben des Tages', () => {
  it('ist für alle gleich und beginnt am 23.12.2026 arm in Brasilien', () => {
    expect(dailyNr(new Date(2026, 11, 23, 23, 59))).toBe(1);
    expect(dailyNr(new Date(2027, 0, 1))).toBe(10);
    expect(dailyStart(1)).toMatchObject({ countryId: 'BR', wealth: 'arm' });
    const a = startLifeAt(lifeContent, catalog, dailyStart(1), 0);
    const b = startLifeAt(lifeContent, catalog, dailyStart(1), 0);
    expect(a).toEqual(b);
    expect(people(a).wealth).toBe('arm');
  });

  it('übersteht den Weg durch den Link und lehnt Unsinn ab', () => {
    const s = startLifeAt(lifeContent, catalog, dailyStart(2), 0);
    const r = { ...dailyResult(s, lifeContent, 2), name: 'Zoë B. 🌳' };
    expect(dailyScore(r)).toBeLessThanOrEqual(1000);
    expect(decodeDaily(`Schau mal: https://x.y/#tag=${encodeDaily(r)} ok?`)).toEqual(r);
    expect(decodeDaily('https://jayden-ff.github.io/ByteLife/')).toBeNull();
    expect(decodeDaily('1.zz-0-0-0-0.0.AAAA.x')).toBeNull();
  });
});
