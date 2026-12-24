/*
 * Kurze Effekte bei Veränderungen: Münzen fliegen zum Geld, Herzen zum Glück, Verluste fallen herunter, Konfetti an besonderen Geburtstagen.
 * Vergleicht nur zwei Spielstände, ändert nichts am Spiel. Höchstens ein Effekt auf einmal, 16 Teilchen, rund eine Sekunde, danach ist alles wieder weg.
 */
import { memo, useEffect, useRef } from 'react';
import type { GameState } from '../../core';
import { localFactors } from '../../life';
import { phaseOf } from '../theme';

export type Effekt = 'konfetti' | 'geld' | 'verlust' | 'herzen' | 'tropfen';
interface Stand { wer: string; alter: number; geld: number; glueck: number; k: number }

const standVon = (s: GameState): Stand => ({ wer: `${s.seed}${s.character.firstName}`, alter: s.character.age, geld: s.character.money, glueck: s.character.stats.happiness, k: localFactors(s).k });

/** Welcher Effekt passt zum Schritt von a nach b? Kleine Änderungen bleiben still. */
export function effektFuer(a: Stand, b: Stand): Effekt | null {
  if (a.wer !== b.wer || b.alter < a.alter || b.alter - a.alter > 1) return null;
  if (b.alter > a.alter && b.alter > 0 && (phaseOf(b.alter) !== phaseOf(a.alter) || b.alter % 10 === 0)) return 'konfetti';
  const mehr = b.geld - a.geld;
  // Merklich ist ein Zehntel des Kontos, mindestens aber ein kleiner Betrag.
  const merklich = Math.max((b.alter < 16 ? 20 : 400) * b.k, Math.abs(a.geld) * 0.1);
  if (mehr >= merklich) return 'geld';
  const laune = b.glueck - a.glueck;
  if (laune >= 6) return 'herzen';
  if (-mehr >= merklich * 1.5) return 'verlust';
  return laune <= -8 ? 'tropfen' : null;
}

const svg = (box: string, s: string) => `<svg viewBox="${box}" width="100%" height="100%">${s}</svg>`;
const MUENZE = svg('0 0 20 20', '<circle cx="10" cy="10" r="10" fill="#dca521"/><circle cx="10" cy="10" r="7.200" fill="#f7cf45"/><path d="M10 5.500v9" stroke="#b9831a" stroke-width="2.200" stroke-linecap="round"/>');
const HERZ = svg('0 0 20 18', '<path d="M10 17L1.500 8.500A4.800 4.800 0 0 1 10 3.500a4.800 4.800 0 0 1 8.500 5z" fill="#ee4e6b"/>');
const TROPFEN = svg('0 0 14 20', '<path d="M7 0q7 9 7 13a7 7 0 0 1-14 0Q0 9 7 0z" fill="#5aa9e6"/>');
const BUNT = ['#ff5d7a', '#ffd75e', '#6fd08c', '#6fb7ff', '#a77bff'];

export function spiele(box: HTMLElement, art: Effekt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const ziel = document.querySelector(art === 'geld' || art === 'verlust' ? '.gauge-money' : '.gauge')?.getBoundingClientRect();
  if (!ziel && art !== 'konfetti') return;
  const zx = ziel ? ziel.left + ziel.width / 2 : 0;
  const zy = ziel ? ziel.top + ziel.height / 2 : 0;
  const n = art === 'konfetti' ? 16 : art === 'geld' || art === 'herzen' ? 9 : 6;
  // Kein Spielzufall: feste Streuung aus der Nummer des Teilchens.
  const streu = (i: number, m: number) => ((i * 37 + 11) % m) - m / 2;
  let offen = n;
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    const gross = art === 'konfetti' ? 9 : art === 'tropfen' ? 13 : 18 + (i % 3) * 3;
    el.style.cssText = `width:${gross}px;height:${art === 'konfetti' ? 14 : gross}px`;
    if (art === 'konfetti') { el.style.background = BUNT[i % BUNT.length]; el.style.borderRadius = i % 3 ? '2px' : '50%'; } else el.innerHTML = art === 'herzen' ? HERZ : art === 'tropfen' ? TROPFEN : MUENZE;
    const t = (x: number, y: number, r: number, s = 1) => `translate3d(${x.toFixed(0)}px,${y.toFixed(0)}px,0) rotate(${r}deg) scale(${s})`;
    let bilder: Keyframe[];
    let dauer = 760;
    if (art === 'konfetti') {
      const x = w / 2 + streu(i, 60);
      const sx = x + streu(i, 7) * (w / 8);
      bilder = [{ transform: t(x, h * 0.62, 0, 0.4), opacity: 1 }, { transform: t(sx, h * (0.2 + (i % 5) * 0.05), 200 + i * 40), opacity: 1, offset: 0.42, easing: 'ease-in' }, { transform: t(sx + streu(i, 50), h * 0.8, 520 + i * 60), opacity: 0 }];
      dauer = 1500;
    } else if (art === 'geld' || art === 'herzen') {
      const x = w / 2 + streu(i, 150);
      const y = h * 0.56 + streu(i, 70);
      bilder = [{ transform: t(x, y, 0, 0.3), opacity: 0 }, { transform: t(x + streu(i, 40), y - 34, 20, 1.1), opacity: 1, offset: 0.3, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: t(zx, zy, 160, 0.6), opacity: 0.9 }];
    } else {
      const x = zx + streu(i, 60);
      bilder = [{ transform: t(x, zy, 0, 0.7), opacity: 1 }, { transform: t(x + streu(i, 50), zy + 110 + (i % 3) * 40, art === 'tropfen' ? 0 : 220), opacity: 0 }];
    }
    box.append(el);
    const a = el.animate(bilder, { duration: dauer, delay: i * (art === 'konfetti' ? 12 : 46), easing: art === 'konfetti' ? 'cubic-bezier(.2,.7,.4,1)' : 'ease-in', fill: 'both' });
    a.onfinish = a.oncancel = () => { el.remove(); offen -= 1; if (!offen && (art === 'geld' || art === 'herzen')) document.querySelector(art === 'geld' ? '.gauge-money' : '.gauge')?.animate([{ transform: 'none' }, { transform: 'scale(1.07)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' }); };
  }
}

export const Funken = memo(function Funken({ state, ruhig }: { state: GameState; ruhig: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const vorher = useRef<Stand | null>(null);
  const zuletzt = useRef(0);
  const wartet = useRef<Effekt | null>(null);
  useEffect(() => {
    const neu = standVon(state);
    const art = vorher.current && effektFuer(vorher.current, neu);
    vorher.current = neu;
    if (art) wartet.current = art;
    // Solange eine Frage offen ist, wartet der Effekt, bis man die Hauptansicht wieder sieht.
    if (ruhig || !wartet.current || !box.current) return;
    const jetzt = performance.now();
    const spielt = wartet.current;
    wartet.current = null;
    if (jetzt - zuletzt.current < 1100 || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    zuletzt.current = jetzt;
    spiele(box.current, spielt);
  }, [state, ruhig]);
  return <div ref={box} className="funken" aria-hidden="true" />;
});
