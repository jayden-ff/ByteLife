/* Kopf der Hauptansicht: Gesicht, Name, Pegel der Werte und Geld. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { STAT_KEYS, type GameState, type StatKey, type Stats } from '../../../core';
import { chaosRule, chaosStatus, fameTier, hasFlag, life, peekFame, worthSeries, faceWork } from '../../../life';
import { tr } from '../../../i18n';
import { useT } from '../../../i18n/useT';
import { formatLocalMoney, place } from '../../../world';
import { Portrait } from '../../symbols/Face';
import { playerLook } from '../../symbols/person';
import { Sym } from '../../symbols/Sym';
import type { ShapeId } from '../../symbols/shapes';

export function statShape(key: StatKey, value: number): ShapeId {
  switch (key) {
    case 'happiness': return value >= 70 ? 'happy' : value >= 45 ? 'okay' : value >= 25 ? 'flat' : 'sad';
    case 'smarts': return 'brain';
    case 'looks': return 'sparkle';
    case 'health': return value >= 35 ? 'heart' : 'heartmend';
    case 'fitness': return value >= 35 ? 'dumbbell' : 'sofa';
  }
}

/** Gesicht der eigenen Figur. */
export function PlayerFace({ state, className }: { state: GameState; className?: string }) {
  const { character } = state;
  const look = useMemo(() => playerLook(state), [state]);
  const work = useMemo(() => faceWork(state), [state]);
  return <Portrait className={className} look={look} alive={character.alive} mood={character.stats.happiness} work={work} />;
}

/** Eine Zeile: was die Figur gerade ist, z. B. „45, Zollbeamter in Berlin“. */
function statusLine(state: GameState, none: string): string {
  const { character } = state;
  const l = life(state);
  const city = place(state).city.name;
  const role = hasFlag(state, 'inHaft') ? tr`in Haft` : l.job?.title ?? (l.retired ? tr`in Rente` : '');
  if (!character.alive) return none;
  return role ? tr`${character.age}, ${role}, ${city}` : `${character.age}, ${city}`;
}

interface Props {
  state: GameState;
  compact: boolean;
  unseen: number;
  onStat: (key: StatKey) => void;
  onMoney: () => void;
  onMenu: () => void;
}

/** Kopf: wer du bist, wie es dir geht, was du hast. */
export function Header({ state, compact, unseen, onStat, onMoney, onMenu }: Props) {
  const t = useT();
  const { character } = state;
  const fame = peekFame(state)?.fame ?? 0;
  const rule = chaosRule(state);
  const tier = fame >= 25 ? fameTier(state, fame) : null;
  return (
    <header className={`head${compact ? ' is-compact' : ''}`}>
      {!compact && (
        <div className="who">
          <button type="button" className="who-main" onClick={onMenu} aria-label={tr`Steckbrief und Menü öffnen`}>
            <PlayerFace state={state} className="who-face" />
            <span className="who-text">
              <strong className="who-name">{character.firstName} {character.lastName}</strong>
              <span className="who-line">{statusLine(state, t('label.dead', { age: character.age }))}{tier ? `, ${tier.name}` : ''}</span>
              {rule && <span className="who-line who-rule">{rule.emoji} {chaosStatus(state)}</span>}
            </span>
          </button>
          <button type="button" className="btn-round" onClick={onMenu} aria-label={unseen > 0 ? tr`Menü, ${unseen} neue Erfolge` : tr`Menü`}>
            <Sym id="menu" />
            {unseen > 0 && <span className="count" aria-hidden="true">{unseen > 99 ? '99+' : unseen}</span>}
          </button>
        </div>
      )}
      <div className="gauges">
        <Gauges stats={character.stats} onStat={onStat} />
        <MoneyGauge state={state} onOpen={onMoney} />
      </div>
    </header>
  );
}

/** Fünf Pegel. Das Symbol schwimmt auf dem Füllstand, Änderungen steigen kurz als Zahl auf. */
function Gauges({ stats, onStat }: { stats: Stats; onStat: (key: StatKey) => void }) {
  const t = useT();
  const prev = useRef(stats);
  const counter = useRef(0);
  const [deltas, setDeltas] = useState<Partial<Record<StatKey, { value: number; id: number }>>>({});
  useEffect(() => {
    const next: typeof deltas = {};
    for (const key of STAT_KEYS) {
      const diff = stats[key] - prev.current[key];
      if (diff !== 0) next[key] = { value: diff, id: ++counter.current };
    }
    prev.current = stats;
    if (Object.keys(next).length) setDeltas((d) => ({ ...d, ...next }));
  }, [stats]);

  return STAT_KEYS.map((key) => {
    const value = stats[key];
    const delta = deltas[key];
    return (
      <button
        key={key}
        type="button"
        className={`gauge${value < 30 ? ' is-low' : ''}`}
        style={{ '--v': value / 100 } as CSSProperties}
        onClick={() => onStat(key)}
        aria-label={tr`${t(`stat.${key}`)} ${value} von 100, Details`}
      >
        <span className="gauge-fill" aria-hidden="true" />
        <span className="gauge-float" aria-hidden="true"><Sym id={statShape(key, value)} /></span>
        <strong className="gauge-value">{value}</strong>
        <span className="gauge-label">{t(`stat.${key}`)}</span>
        {delta && (
          <span key={delta.id} className={`gauge-delta${delta.value < 0 ? ' is-down' : ''}`} aria-hidden="true" onAnimationEnd={() => setDeltas((d) => (d[key]?.id === delta.id ? { ...d, [key]: undefined } : d))}>
            {delta.value > 0 ? `+${delta.value}` : `−${-delta.value}`}
          </span>
        )}
      </button>
    );
  });
}

/** Kontostand, dahinter der Verlauf des Vermögens als gefüllte Kurve. */
function MoneyGauge({ state, onOpen }: { state: GameState; onOpen: () => void }) {
  const t = useT();
  const { money } = state.character;
  const { values } = worthSeries(state);
  const text = formatLocalMoney(state, money);
  // Große Beträge werden schmaler gesetzt statt abgeschnitten.
  const stretch = Math.max(50, Math.min(100, 128 - text.length * 6));
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const y = (v: number) => 40 - ((v - min) / (max - min || 1)) * 34;
  const path = values.length > 1 ? `M0 40${values.map((v, i) => `L${((i / (values.length - 1)) * 100).toFixed(1)} ${y(v).toFixed(1)}`).join('')}L100 40Z` : '';
  return (
    <button type="button" className={`gauge gauge-money${money < 0 ? ' is-low' : ''}`} onClick={onOpen} aria-label={tr`${t('label.money')} ${text}, Details`}>
      {path && <svg className="gauge-curve" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg>}
      <strong className="gauge-value" style={{ fontStretch: `${stretch}%` }}>{text}</strong>
      <span className="gauge-label">{t('label.money')}</span>
    </button>
  );
}
