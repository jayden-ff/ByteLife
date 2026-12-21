/* Lebensscheibe aus Jahresringen. */
import { useEffect, useMemo, useRef } from 'react';
import type { GameState } from '../../../core';
import { statSeries } from '../../../life';
import { ringColor } from '../../theme';

/** Ein Lebensjahr als Ring: Farbe aus Phase und Glück, Breite aus der Zahl der Erlebnisse. */
export interface Ring { age: number; color: string; weight: number }

export function ringsOf(state: GameState): Ring[] {
  const { character } = state;
  const mood = new Map<number, number>();
  const s = statSeries(state, 'happiness');
  s.ages.forEach((a, i) => mood.set(a, s.values[i]));
  const count = new Map<number, number>();
  for (const e of character.log) count.set(e.age, (count.get(e.age) ?? 0) + 1);
  let last = 60;
  return Array.from({ length: character.age + 1 }, (_, age) => {
    last = age === character.age ? character.stats.happiness : mood.get(age) ?? last;
    return { age, color: ringColor(age, last), weight: 0.75 + Math.min(5, count.get(age) ?? 0) * 0.22 };
  });
}

/** Die Scheibe wächst mit: als Kind klein, ab der Lebensmitte fast voll. */
export function discRadius(age: number, inner: number, outer: number): number {
  return inner + (outer - inner) * (0.34 + 0.66 * (1 - Math.exp(-age / 16)));
}

/** Außenradius jedes Rings in Pixeln, von innen nach außen. */
export function ringRadii(rings: Ring[], inner: number, edge: number, grow = 1): number[] {
  const n = rings.length;
  const total = rings.reduce((sum, r, i) => sum + r.weight * (i === n - 1 ? grow : 1), 0) || 1;
  let r = inner;
  return rings.map((ring, i) => (r += ((edge - inner) * ring.weight * (i === n - 1 ? grow : 1)) / total));
}

interface DrawOptions { inner: number; outer: number; grow?: number; highlight?: number | null; line: string; sweepFrom?: number }

/** Zeichnet die Ringe um (cx, cy). Außen zuerst, jeder Kreis überdeckt die Mitte des vorigen. */
export function drawDisc(ctx: CanvasRenderingContext2D, cx: number, cy: number, rings: Ring[], o: DrawOptions) {
  const n = rings.length;
  if (!n) return;
  const age = rings[n - 1].age;
  const grow = o.grow ?? 1;
  const edge = discRadius(age - 1 + grow, o.inner, o.outer);
  const radii = ringRadii(rings, o.inner, edge, grow);
  const TAU = Math.PI * 2;
  for (let i = n - 1; i >= 0; i--) {
    ctx.beginPath();
    if (i === n - 1 && grow < 1) {
      const from = o.sweepFrom ?? Math.PI;
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radii[i], from, from + TAU * grow);
    } else {
      ctx.arc(cx, cy, radii[i], 0, TAU);
    }
    ctx.globalAlpha = o.highlight != null && rings[i].age !== o.highlight ? 0.38 : 1;
    if (o.highlight != null) {
      // Beim Suchen treten alle anderen Jahre zurück; Untergrund erst freiräumen, sonst mischen sich die Kreise.
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = o.line;
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = rings[i].color;
    ctx.fill();
    ctx.globalAlpha = 1;
    const width = radii[i] - (i ? radii[i - 1] : o.inner);
    if (width > 3 && i > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radii[i - 1] + 0.5, 0, TAU);
      ctx.strokeStyle = o.line;
      ctx.lineWidth = Math.min(1.5, width / 5);
      ctx.stroke();
    }
  }
}

interface Props {
  rings: Ring[];
  /** Kantenlänge in CSS-Pixeln. */
  size: number;
  inner: number;
  outer: number;
  line: string;
  highlight?: number | null;
  /** Wird beim Ziehen über die Ringe mit dem Alter aufgerufen, null beim Loslassen. */
  onScrub?: (age: number | null) => void;
  /** replay = alle Ringe von innen nach außen wachsen lassen (Lebensende). */
  replay?: boolean;
  label: string;
}

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Lebensscheibe als Canvas. Der neueste Ring läuft beim Altern einmal um die Scheibe. */
export function Disc({ rings, size, inner, outer, line, highlight = null, onScrub, replay = false, label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const seen = useRef<number | null>(null);
  const age = rings.length ? rings[rings.length - 1].age : 0;
  const radii = useMemo(() => ringRadii(rings, inner, discRadius(age, inner, outer)), [rings, inner, outer, age]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(size * dpr)) canvas.width = canvas.height = Math.round(size * dpr);
    const paint = (list: Ring[], grow: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      drawDisc(ctx, size / 2, size / 2, list, { inner, outer, grow, highlight, line });
    };
    const before = seen.current;
    seen.current = age;
    const aged = before !== null && age === before + 1;
    const first = before === null && replay;
    if (still() || highlight !== null || (!aged && !first)) {
      paint(rings, 1);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = first ? Math.min(2600, 500 + rings.length * 28) : 420;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - p) ** 3;
      if (first) {
        const at = eased * rings.length;
        const n = Math.max(1, Math.ceil(at));
        paint(rings.slice(0, n), p === 1 ? 1 : Math.max(0.02, at - (n - 1)));
      } else paint(rings, Math.max(0.02, eased));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      paint(rings, 1);
    };
  }, [rings, size, inner, outer, line, highlight, age, replay]);

  const find = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = box.width / size;
    const d = Math.hypot(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2) / scale;
    if (d < inner - 6 || d > radii[radii.length - 1] + 16) return null;
    const i = radii.findIndex((r) => d <= r);
    return rings[i < 0 ? rings.length - 1 : i].age;
  };

  return (
    <canvas
      ref={ref}
      className="disc"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      onPointerDown={onScrub && ((e) => {
        const hit = find(e);
        if (hit === null) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        onScrub(hit);
      })}
      onPointerMove={onScrub && ((e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const hit = find(e);
        if (hit !== null) onScrub(hit);
      })}
      onPointerUp={onScrub && (() => onScrub(null))}
      onPointerCancel={onScrub && (() => onScrub(null))}
    />
  );
}
