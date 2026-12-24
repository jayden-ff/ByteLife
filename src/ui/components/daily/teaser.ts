/* Kurzbeschreibungen zum Leben des Tages. */
import { randomCharacterOptions } from '../../../life';
import { dailyDate, dailyStart, WEALTH_LABEL } from '../../../meta';
import { numberLocale } from '../../../i18n';
import { getCity, getCountry } from '../../../world';

/** Figur eines Tages, wie sie das Spiel anlegt. */
export function dailyFigure(nr: number) {
  const start = dailyStart(nr);
  const o = randomCharacterOptions(start.seed, start);
  return { name: `${o.firstName} ${o.lastName}`, city: getCity(o.cityId).name, country: getCountry(o.countryId).name, wealth: WEALTH_LABEL[start.wealth], look: o.appearance, seed: o.seed };
}

/** „Salvador, Brasilien, arm“ */
export function dailyTeaser(nr: number): string {
  const f = dailyFigure(nr);
  return `${f.city}, ${f.country}, ${f.wealth}`;
}

export const dayLabel = (nr: number): string => dailyDate(nr).toLocaleDateString(numberLocale(), { day: 'numeric', month: 'long' });
