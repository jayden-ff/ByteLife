import { STAT_KEYS, type Stats } from '../../core';
import { useT } from '../../i18n/useT';

function tone(value: number): string {
  if (value >= 70) return 'good';
  if (value >= 35) return 'mid';
  return 'low';
}

export function StatPanel({ stats }: { stats: Stats }) {
  const t = useT();
  return (
    <ul className="stats">
      {STAT_KEYS.map((key) => (
        <li key={key} className="stat">
          <span className="stat-label">{t(`stat.${key}`)}</span>
          <span className="stat-value">{stats[key]}%</span>
          <div
            className="stat-bar"
            role="meter"
            aria-label={t(`stat.${key}`)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stats[key]}
          >
            <div className={`stat-fill stat-${tone(stats[key])}`} style={{ width: `${stats[key]}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
