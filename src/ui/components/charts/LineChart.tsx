import { useId, useMemo, useState, type PointerEvent } from 'react';
import { tr } from '../../../i18n';

/*
 * Leichter Liniengraph als SVG, ohne Bibliothek. Eine Reihe, optional Nulllinie.
 * Das SVG streckt sich auf die volle Breite (preserveAspectRatio="none"), die Linie bleibt dank
 * vector-effect 2px dick. Punkte, Beschriftung und Tooltip liegen als HTML darüber und verzerren nicht.
 * Antippen oder Überfahren zeigt Alter und Wert.
 */

export type ChartTone = 'accent' | 'good' | 'low' | 'mid' | 'muted';

interface Props {
  ages: number[];
  values: number[];
  format: (v: number) => string;
  height?: number;
  tone?: ChartTone;
  /** Fläche unter der Linie füllen. */
  area?: boolean;
  /** Feste Skala, z. B. [0, 100] für Werte. Sonst aus den Daten. */
  domain?: [number, number];
  /** Beschriftung für Screenreader. */
  label: string;
  /** Kleine Ansicht ohne Achsen und ohne Tooltip. */
  compact?: boolean;
  /** Beschriftung der x-Werte, Standard "mit 30" (Tooltip) und "30 J." (Achse). */
  xLabel?: (x: number, where: 'tip' | 'axis') => string;
}

const W = 320;

export function LineChart({ ages, values, format, height = 140, tone = 'accent', area = true, domain, label, compact = false, xLabel }: Props) {
  const gradId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const n = values.length;

  const geo = useMemo(() => {
    if (n === 0) return null;
    let min = domain ? domain[0] : Math.min(...values);
    let max = domain ? domain[1] : Math.max(...values);
    if (!domain) {
      // Etwas Luft, und die Null bleibt sichtbar, wenn sie nah ist.
      if (min > 0 && min < max * 0.35) min = 0;
      const pad = (max - min) * 0.08 || Math.abs(max) * 0.1 || 1;
      max += pad;
      if (min !== 0) min -= pad;
    }
    const pad = compact ? 2 : 6;
    const H = height;
    const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
    const y = (v: number) => pad + (1 - (v - min) / (max - min || 1)) * (H - pad * 2);
    const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const line = `M${pts.join('L')}`;
    const base = y(Math.max(min, Math.min(max, 0)));
    const fill = `${line}L${x(n - 1).toFixed(1)},${base.toFixed(1)}L${x(0).toFixed(1)},${base.toFixed(1)}Z`;
    return { x, y, line, fill, min, max, zero: min < 0 && max > 0 ? y(0) : null, H };
  }, [values, n, height, domain, compact]);

  if (!geo) return null;

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (compact) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const last = n - 1;
  const shown = hover ?? last;
  const pctX = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const pctY = (v: number) => (geo.y(v) / geo.H) * 100;

  return (
    <figure className={`chart chart-${tone}${compact ? ' chart-compact' : ''}`} aria-label={label} style={{ height }}>
      <div className="chart-plot" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {geo.zero !== null && <line className="chart-zero" x1="0" x2={W} y1={geo.zero} y2={geo.zero} vectorEffect="non-scaling-stroke" />}
          {area && <path d={geo.fill} fill={`url(#${gradId})`} />}
          <path className="chart-line" d={geo.line} vectorEffect="non-scaling-stroke" />
        </svg>
        {!compact && (
          <>
            {hover !== null && <span className="chart-cross" style={{ left: `${pctX(hover)}%` }} />}
            <span className="chart-dot" style={{ left: `${pctX(shown)}%`, top: `${pctY(values[shown])}%` }} />
            <span className={`chart-tip${pctX(shown) > 60 ? ' is-left' : ''}`} style={{ left: `${pctX(shown)}%`, top: `${pctY(values[shown])}%` }}>
              <strong>{format(values[shown])}</strong> {xLabel ? xLabel(ages[shown], 'tip') : `mit ${ages[shown]}`}
            </span>
          </>
        )}
      </div>
      {!compact && n > 1 && (
        <figcaption className="chart-axis">
          <span>{xLabel ? xLabel(ages[0], 'axis') : `${ages[0]} J.`}</span>
          <span>{xLabel ? xLabel(ages[last], 'axis') : `${ages[last]} J.`}</span>
        </figcaption>
      )}
    </figure>
  );
}

/** Balken für Gewinne und Verluste (z. B. Firma), grün über null, rot darunter. */
export function BarChart({ labels, values, format, height = 90, label }: { labels: number[]; values: number[]; format: (v: number) => string; height?: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = values.length;
  if (!n) return null;
  const max = Math.max(1, ...values.map(Math.abs));
  const hasNeg = values.some((v) => v < 0);
  const zero = hasNeg ? 50 : 100;
  const shown = hover ?? n - 1;
  return (
    <figure className="bars" aria-label={label} style={{ height }} onPointerLeave={() => setHover(null)}>
      <div className="bars-plot">
        {values.map((v, i) => {
          const h = (Math.abs(v) / max) * (hasNeg ? 50 : 100);
          return (
            <span key={i} className="bar-col" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <span
                className={`bar ${v >= 0 ? 'is-up' : 'is-down'}${i === shown ? ' is-active' : ''}`}
                style={v >= 0 ? { height: `${Math.max(h, 1)}%`, bottom: `${100 - zero}%` } : { height: `${Math.max(h, 1)}%`, top: `${zero}%` }}
              />
            </span>
          );
        })}
      </div>
      <figcaption className="bars-caption">
        <span className="muted">{tr`Mit`} {labels[shown]}:</span> <strong>{format(values[shown])}</strong>
      </figcaption>
    </figure>
  );
}

/** Wahrscheinlichkeit als kurzer Balken mit Zahl, z. B. "Chance auf Plus 62 %". */
export function ChanceBar({ percent, label }: { percent: number; label: string }) {
  const tone = percent >= 65 ? 'good' : percent >= 40 ? 'mid' : 'low';
  return (
    <span className={`chance chance-${tone}`}>
      <span className="chance-label">{label}</span>
      <span className="chance-track" aria-hidden="true"><span style={{ transform: `scaleX(${percent / 100})` }} /></span>
      <strong className="chance-value">{percent} %</strong>
    </span>
  );
}

/** Risiko 1 bis 5 als Punkte. */
export function RiskDots({ risk }: { risk: number }) {
  return (
    <span className="risk-dots" aria-label={tr`Risiko ${risk} von 5`} title={tr`Risiko ${risk} von 5`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= risk ? `on r${risk}` : ''} />)}
    </span>
  );
}
