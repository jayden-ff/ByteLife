import { it } from 'vitest';
import { catalog, lifeContent } from '../content';
import { playLife } from './simulate';
import { statSeries } from '../life';
it('x', () => {
  for (const n of [20, 60]) {
  const values: number[] = []; let lives60 = 0;
  for (let seed = 1; seed <= n; seed++) {
    const { state } = playLife(seed, catalog, lifeContent, 'passiv');
    const h = statSeries(state, 'happiness'); if (state.character.age >= 60) lives60++;
    h.ages.forEach((a, i) => a >= 60 && a < 75 && values.push(h.values[i]));
  }
  console.log('AVG', n, lives60, (values.reduce((x, y) => x + y, 0) / values.length).toFixed(1));
  }
}, 600000);
