import { useEffect, useRef, useState } from 'react';
import { STAT_KEYS, type StatKey, type Stats } from '../../core';
import { useT } from '../../i18n/useT';
import { statEmoji } from '../emoji';

function tone(value: number): string {
  if (value >= 70) return 'good';
  if (value >= 35) return 'mid';
  return 'low';
}

type Deltas = Partial<Record<StatKey, { value: number; id: number }>>;

/** Werte als Emoji-Kacheln. Änderungen steigen kurz als +/- über der Kachel auf. */
export function StatPanel({ stats }: { stats: Stats }) {
  const t = useT();
  const prev = useRef(stats);
  const counter = useRef(0);
  const [deltas, setDeltas] = useState<Deltas>({});

  useEffect(() => {
    const next: Deltas = {};
    for (const key of STAT_KEYS) {
      const diff = stats[key] - prev.current[key];
      if (diff !== 0) next[key] = { value: diff, id: ++counter.current };
    }
    prev.current = stats;
    if (Object.keys(next).length > 0) setDeltas((d) => ({ ...d, ...next }));
  }, [stats]);

  return (
    <ul className="stats">
      {STAT_KEYS.map((key) => {
        const value = stats[key];
        const emoji = statEmoji(key, value);
        const delta = deltas[key];
        return (
          <li key={key} className={`stat stat-${tone(value)}`}>
            <span key={emoji} className="stat-emoji" aria-hidden="true">{emoji}</span>
            <span className="stat-value">{value}</span>
            <span className="stat-label">{t(`stat.${key}`)}</span>
            <div
              className="stat-bar"
              role="meter"
              aria-label={t(`stat.${key}`)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={value}
            >
              <div className="stat-fill" style={{ transform: `scaleX(${value / 100})` }} />
            </div>
            {delta && (
              <span
                key={delta.id}
                className={`stat-delta ${delta.value > 0 ? 'up' : 'down'}`}
                aria-hidden="true"
                onAnimationEnd={() => setDeltas((d) => (d[key]?.id === delta.id ? { ...d, [key]: undefined } : d))}
              >
                {delta.value > 0 ? `+${delta.value}` : delta.value}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
