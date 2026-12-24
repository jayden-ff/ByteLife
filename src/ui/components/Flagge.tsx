import { useId } from 'react';
import type { Flagge as FlaggeData } from '../../life/staat';
import { SHAPES, type ShapeId } from '../symbols/shapes';

/** Helligkeit 0 bis 1, für ein Wappen, das sich vom Grund abhebt. */
function hell(hex: string): number {
  const n = parseInt(hex, 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
const kontrast = (grund: string, farben: string[]) => [...farben, 'f6f1e3', '1d2129'].reduce((best, c) => (Math.abs(hell(c) - hell(grund)) > Math.abs(hell(best) - hell(grund)) + 0.12 ? c : best), farben[0]);

/** Wo das Wappen sitzt und auf welcher Farbe es liegt. */
const WAPPEN: Record<string, { x: number; y: number; r: number; grund: number }> = {
  hoch3: { x: 18, y: 12, r: 10, grund: 1 },
  quer3: { x: 18, y: 12, r: 7, grund: 1 },
  quer2: { x: 9, y: 6, r: 9, grund: 0 },
  kreuz: { x: 24.5, y: 5, r: 7, grund: 0 },
  schraeg: { x: 7.5, y: 6.5, r: 9, grund: 0 },
  keil: { x: 6, y: 12, r: 9, grund: 2 },
  halb: { x: 11, y: 8, r: 11, grund: 0 },
  ringe: { x: 18, y: 12, r: 9, grund: 2 },
  wellen: { x: 18, y: 6.4, r: 9.5, grund: 0 },
  schach: { x: 18, y: 12, r: 11, grund: 2 },
};

function Muster({ m, c }: { m: string; c: string[] }) {
  const [a, b, d] = c.map((x) => `#${x}`);
  switch (m) {
    case 'hoch3': return <><path fill={a} d="M0 0h12v24H0z" /><path fill={b} d="M12 0h12v24H12z" /><path fill={d} d="M24 0h12v24H24z" /></>;
    case 'quer2': return <><path fill={a} d="M0 0h36v12H0z" /><path fill={b} d="M0 12h36v12H0z" /><path fill={d} d="M0 11h36v2H0z" /></>;
    case 'kreuz': return <><path fill={a} d="M0 0h36v24H0z" /><path fill={b} d="M10 0h7v24h-7zM0 8.5h36v7H0z" /><path fill={d} d="M12.2 0h2.6v24h-2.6zM0 10.7h36v2.6H0z" /></>;
    case 'schraeg': return <><path fill={a} d="M0 0h36v24H0z" /><path fill={d} d="M0 25V15L26 0h10v9L10 25z" /><path fill={b} d="M2 25L36 4.6V0h-5L0 18.6V25z" /></>;
    case 'keil': return <><path fill={a} d="M0 0h36v12H0z" /><path fill={b} d="M0 12h36v12H0z" /><path fill={d} d="M0 0l18 12L0 24z" /></>;
    case 'halb': return <><path fill={a} d="M0 0h36L0 24z" /><path fill={b} d="M36 0v24H0z" /><path stroke={d} strokeWidth="1.8" d="M0 24L36 0" /></>;
    case 'ringe': return <><path fill={a} d="M0 0h36v24H0z" /><circle fill={b} cx="18" cy="12" r="10" /><circle fill={a} cx="18" cy="12" r="8" /><circle fill={d} cx="18" cy="12" r="6.4" /></>;
    case 'wellen': return <><path fill={a} d="M0 0h36v24H0z" /><path fill={b} d="M0 13c3-2 6-2 9 0s6 2 9 0 6-2 9 0 6 2 9 0v11H0z" /><path fill={d} d="M0 18.5c3-2 6-2 9 0s6 2 9 0 6-2 9 0 6 2 9 0V24H0z" /></>;
    case 'schach': return <><path fill={a} d="M0 0h36v24H0z" /><path fill={b} d="M9 0h9v12H9zM27 0h9v12h-9zM0 12h9v12H0zM18 12h9v12h-9z" /><circle fill={d} cx="18" cy="12" r="7.6" /></>;
    default: return <><path fill={a} d="M0 0h36v8H0z" /><path fill={b} d="M0 8h36v8H0z" /><path fill={d} d="M0 16h36v8H0z" /></>;
  }
}

/** Zeichnung einer Flagge im Raster 36 × 24, auch innerhalb anderer SVGs. */
export function FlaggeBild({ f }: { f: FlaggeData }) {
  const id = useId();
  const w = WAPPEN[f.m] ?? WAPPEN.quer3;
  const grund = f.c[w.grund] ?? f.c[0];
  const shape = f.e in SHAPES ? SHAPES[f.e as ShapeId] : '';
  return (
    <>
      <clipPath id={id}><path d="M0 0h36v24H0z" /></clipPath>
      <g clipPath={`url(#${id})`}>
        <Muster m={f.m} c={f.c} />
        {shape && (
          <svg className="wappen" x={w.x - w.r / 2} y={w.y - w.r / 2} width={w.r} height={w.r} viewBox="0 0 24 24" style={{ ['--w' as string]: `#${kontrast(grund, f.c.filter((x) => x !== grund))}`, ['--g' as string]: `#${grund}` }} dangerouslySetInnerHTML={{ __html: shape }} />
        )}
      </g>
    </>
  );
}

export function Flagge({ f, className = '', label }: { f: FlaggeData; className?: string; label?: string }) {
  return <svg className={`flagge ${className}`} viewBox="0 0 36 24" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}><FlaggeBild f={f} /></svg>;
}
