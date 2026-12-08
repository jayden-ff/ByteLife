import { useEffect, useRef, useState } from 'react';
import { STAT_KEYS, type StatKey, type Stats } from '../../core';
import { useT } from '../../i18n/useT';
import { statEmoji } from '../emoji';
import type { HappinessFactor } from '../../life';
import { tr } from '../../i18n';

function tone(value: number): string {
  if (value >= 70) return 'good';
  if (value >= 35) return 'mid';
  return 'low';
}

type Deltas = Partial<Record<StatKey, { value: number; id: number }>>;

/** Werte als Emoji-Kacheln. Änderungen steigen kurz als +/- über der Kachel auf. */
export function StatPanel({ stats, factors, contentment }: { stats: Stats; factors?: HappinessFactor[]; contentment?: number }) {
  const t = useT();
  const [whyOpen, setWhyOpen] = useState(false);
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
    <>
    <ul className="stats">
      {STAT_KEYS.map((key) => {
        const value = stats[key];
        const emoji = statEmoji(key, value);
        const delta = deltas[key];
        return (
          <li
            key={key}
            className={`stat stat-${tone(value)}${key === 'happiness' && factors ? ' stat-tappable' : ''}`}
            {...(key === 'happiness' && factors
              ? { role: 'button', tabIndex: 0, 'aria-haspopup': 'dialog' as const, onClick: () => setWhyOpen(true), onKeyDown: (e: React.KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && setWhyOpen(true) }
              : {})}
          >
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
    {whyOpen && factors && (
      <div className="sheet-backdrop" onClick={() => setWhyOpen(false)}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="why-title" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-head">
            <h2 id="why-title" className="sheet-title">{tr`😊 Was dein Glück bestimmt`}</h2>
            <button type="button" className="btn btn-ghost" onClick={() => setWhyOpen(false)}>{t('action.close')}</button>
          </div>
          <p className="muted small">
            {contentment !== undefined ? tr`Deine Grundzufriedenheit liegt bei ${contentment}. Liegt dein Glück darunter, steigt es jedes Jahr ein Stück in diese Richtung. Darüber hinaus helfen Entspannen, Hobbys, Zeit mit Menschen und schöne Erlebnisse.` : ''}
          </p>
          {factors.length === 0 ? (
            <p className="muted">{tr`Als Kind bist du einfach glücklich, wenn es dir gut geht.`}</p>
          ) : (
            <ul className="why-list">
              {factors.map((f) => (
                <li key={f.id} className="why-row">
                  <span aria-hidden="true">{f.emoji}</span>
                  <span className="why-label">
                    {f.label}
                    {f.tip && <span className="muted small why-tip">💡 {f.tip}</span>}
                  </span>
                  <strong className={f.value > 0 ? 'why-up' : f.value < 0 ? 'why-down' : 'muted'}>{f.value > 0 ? `+${f.value}` : f.value === 0 ? '±0' : f.value}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )}
    </>
  );
}
