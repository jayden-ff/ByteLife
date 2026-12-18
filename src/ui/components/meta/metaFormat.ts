import { numberLocale, tr } from '../../../i18n';
import type { ChallengeLevel, MetricUnit, Rarity } from '../../../meta';

/** Anzeige der Seltenheitsstufen: Medaille, Name, CSS-Klasse. */
export const RARITY_INFO: Record<Rarity, { medal: string; label: string }> = {
  bronze: { medal: '🥉', label: tr`Bronze` },
  silber: { medal: '🥈', label: tr`Silber` },
  gold: { medal: '🥇', label: tr`Gold` },
  platin: { medal: '💎', label: tr`Platin` },
};

export const LEVEL_INFO: Record<ChallengeLevel, { label: string; emoji: string }> = {
  leicht: { label: tr`Leicht`, emoji: '🟢' },
  mittel: { label: tr`Mittel`, emoji: '🟡' },
  schwer: { label: tr`Schwer`, emoji: '🔴' },
};

const eur = new Intl.NumberFormat(numberLocale(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eurCompact = new Intl.NumberFormat(numberLocale(), { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
const num = new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: 0 });

/** Wert einer Metrik für Fortschritt und Rekorde. */
export function formatMetric(value: number, unit: MetricUnit): string {
  switch (unit) {
    case 'eur':
      return Math.abs(value) >= 1_000_000 ? eurCompact.format(value) : eur.format(value);
    case 'years':
      return tr`${num.format(value)} J.`;
    case 'percent':
      return `${num.format(value)} %`;
    default:
      return num.format(value);
  }
}

export const formatPoints = (p: number) => num.format(p);

/** Datum JJJJ-MM-TT kurz in der Sprache der Oberfläche. */
export function formatDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(numberLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}
