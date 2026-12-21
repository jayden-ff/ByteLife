import { useEffect, useState } from 'react';
import { tr } from '../i18n';

/**
 * Farbwelt nach Lebensphase. Die ganze Oberfläche trägt die Farbe der Phase, in der die Figur gerade ist,
 * und jeder Jahresring behält die Farbe der Phase, in der er gewachsen ist.
 * ground = Fläche, strong = kräftiger Ton für Ringe, Füllstände und Symbole, ink = Text.
 */
export interface Tone { ground: string; strong: string; ink: string }
export interface Phase { id: string; from: number; name: string; light: Tone; dark: Tone }

export const PHASES: readonly Phase[] = [
  { id: 'anfang', from: 0, name: tr`Anfang`, light: { ground: '#ffd640', strong: '#f28a00', ink: '#3a2300' }, dark: { ground: '#2f2300', strong: '#f5a800', ink: '#fff0c4' } },
  { id: 'kindheit', from: 6, name: tr`Kindheit`, light: { ground: '#86d3f8', strong: '#0f8bd6', ink: '#06263b' }, dark: { ground: '#062539', strong: '#35a9ea', ink: '#d9f1ff' } },
  { id: 'jugend', from: 13, name: tr`Jugend`, light: { ground: '#ff9fc4', strong: '#e8207a', ink: '#46001f' }, dark: { ground: '#390a21', strong: '#f7549a', ink: '#ffe1ed' } },
  { id: 'aufbruch', from: 18, name: tr`Aufbruch`, light: { ground: '#a2e08d', strong: '#219a45', ink: '#0b2d12' }, dark: { ground: '#0b2913', strong: '#43c05b', ink: '#def7d9' } },
  { id: 'mitte', from: 30, name: tr`Lebensmitte`, light: { ground: '#a6baff', strong: '#4058ea', ink: '#0e1552' }, dark: { ground: '#111a4b', strong: '#7f95ff', ink: '#e3e9ff' } },
  { id: 'ernte', from: 50, name: tr`Erntezeit`, light: { ground: '#ffb680', strong: '#e8590c', ink: '#431500' }, dark: { ground: '#381904', strong: '#ff8a3d', ink: '#ffe7d4' } },
  { id: 'abend', from: 67, name: tr`Lebensabend`, light: { ground: '#cdaff7', strong: '#8145dc', ink: '#280a50' }, dark: { ground: '#230c43', strong: '#a974ff', ink: '#f0e5ff' } },
];

/** Nach dem Tod wird es Nacht, damit die Ringe leuchten. */
export const NIGHT: Phase = { id: 'nacht', from: 999, name: tr`Nacht`, light: { ground: '#1d1747', strong: '#9a86ff', ink: '#f4f0ff' }, dark: { ground: '#1d1747', strong: '#9a86ff', ink: '#f4f0ff' } };

export function phaseOf(age: number): Phase {
  let hit = PHASES[0];
  for (const p of PHASES) if (age >= p.from) hit = p;
  return hit;
}

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Mischt zwei Hex-Farben, t = Anteil der zweiten. */
export function mix(a: string, b: string, t: number): string {
  const x = channels(a);
  const y = channels(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Farbe eines Jahresrings: Ton der Lebensphase, bei Glück heller, in schweren Jahren dunkler. */
export function ringColor(age: number, mood: number): string {
  const { ground, strong, ink } = phaseOf(age).light;
  const m = Math.max(0, Math.min(100, mood));
  return m >= 55 ? mix(strong, ground, ((m - 55) / 45) * 0.62) : mix(strong, ink, ((55 - m) / 55) * 0.72);
}

/** Lesbare Schriftfarbe auf einem Ring. */
export function onRing(color: string, age: number): string {
  const [r, g, b] = channels(color);
  return (r * 299 + g * 587 + b * 114) / 1000 > 128 ? phaseOf(age).light.ink : '#ffffff';
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}

/** Breiter Bildschirm: Leben links, Bereiche dauerhaft rechts. */
export const useWide = () => useMedia('(min-width: 900px)');

/** Setzt die Farben der Phase auf die Seite. */
export function useTheme(phase: Phase): Tone {
  const dark = useMedia('(prefers-color-scheme: dark)');
  const tone = dark ? phase.dark : phase.light;
  useEffect(() => {
    const root = document.documentElement;
    const night = phase === NIGHT;
    root.dataset.scheme = dark || night ? 'dark' : 'light';
    for (const key of ['ground', 'strong', 'ink'] as const) root.style.setProperty(`--${key}`, tone[key]);
    // Statusleiste und Browserrahmen in Tinte: die weiße iOS-Uhr bleibt auf jeder Phasenfarbe lesbar.
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark || night ? tone.ground : tone.ink));
  }, [phase, dark, tone]);
  return tone;
}
