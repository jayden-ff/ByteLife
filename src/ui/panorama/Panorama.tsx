/* Szene oben in einem Bereich. Zeichnet, was szenen.ts beschreibt, und hält alles an, sobald es aus dem Bild gescrollt ist. */
import { memo, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { GameState } from '../../core';
import type { LifeContent } from '../../life';
import type { PlaceId } from '../places';
import { Portrait } from '../symbols/Face';
import { SHAPES } from '../symbols/shapes';
import { jetzt, szeneFuer, type Stehend, type Szene, type Teil } from './szenen';

const proz = (v: number, von: number) => `${((v / von) * 100).toFixed(2)}%`;
/** Sichtbare Höhe im Raster der Szenen. */
export const SICHT = 128;

const Stueck = memo(function Stueck({ t }: { t: Teil }) {
  const style = {
    left: proz(t.x - t.w / 2, 390), bottom: proz((t.y ?? 0) + 6, SICHT), width: proz(t.w, 390), height: proz(t.h, SICHT),
    ...(t.s ? { animationDuration: `${t.s}s` } : {}), ...(t.ab ? { animationDelay: `${t.ab}s` } : {}),
  } as CSSProperties;
  const html = t.sym ? `<svg class="sym" viewBox="0 0 24 24">${SHAPES[t.sym]}</svg>` : t.svg!;
  return <i className={`pano-teil${t.tut ? ` tut-${t.tut}` : ''}${t.ton ? ' kulisse-ton' : ''}${t.tafel ? ' auf-tafel' : ''}`} style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}, (a, b) => a.t.id === b.t.id && JSON.stringify(a.t) === JSON.stringify(b.t));

/** Erwachsene sind 104 Einheiten hoch. */
const Mensch = ({ d, i }: { d: Stehend; i: number }) => {
  const h = 104 * d.hoehe * (d.g ?? 1);
  const w = (h * 54) / 81;
  return (
    <i className="pano-mensch" style={{ left: proz(d.x - w / 2, 390), bottom: proz((d.y ?? 0) + 2, SICHT), width: proz(w, 390), height: proz(h, SICHT), '--i': i } as CSSProperties}>
      <Portrait ganz look={d.look} mood={d.mood} blick={d.blick} />
    </i>
  );
};

function sicher(place: PlaceId, state: GameState, content: LifeContent): Szene | null {
  // Ein Bild darf nie das Spiel aufhalten, auch nicht bei einem sehr alten Spielstand.
  // Im Dunkelmodus ist es immer Nacht, eine Sonne vor schwarzem Himmel sähe falsch aus.
  const u = jetzt();
  if (document.documentElement.dataset.scheme === 'dark') u.stunde = 22;
  try { return szeneFuer(place, state, content, u); } catch (e) { console.warn('Szene', place, e); return null; }
}

export function Panorama({ state, content, place }: { state: GameState; content: LifeContent; place: PlaceId }) {
  const ref = useRef<HTMLDivElement>(null);
  const szene = useMemo(() => sicher(place, state, content), [place, state, content]);
  const da = !!szene;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => el.toggleAttribute('data-ruht', !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [da]);
  if (!szene) return null;
  // Antippen lässt alle einmal hüpfen.
  const hops = () => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.querySelectorAll<HTMLElement>('.pano-mensch > .figur').forEach((f, i) => f.animate([{ transform: 'none' }, { transform: 'translateY(-9%) rotate(-2deg)', offset: 0.35 }, { transform: 'none', offset: 0.7 }, { transform: 'translateY(-3%)', offset: 0.82 }, { transform: 'none' }], { duration: 620, delay: i * 70, easing: 'ease-out' }));
  };
  return (
    <div ref={ref} className="pano" data-licht={szene.licht} data-drinnen={szene.drinnen || undefined} aria-hidden="true" onClick={hops}>
      <Schichten szene={szene} />
    </div>
  );
}

const Schichten = ({ szene }: { szene: Szene }) => (
  <>
    <svg className="pano-hinten kulisse-ton" viewBox={`0 ${150 - SICHT} 390 ${SICHT}`} preserveAspectRatio="xMidYMax slice" focusable="false" dangerouslySetInnerHTML={{ __html: szene.hinten }} />
    {szene.teile.map((t) => !t.vorn && <Stueck key={t.id} t={t} />)}
    {szene.leute.map((d, i) => <Mensch key={d.key} d={d} i={i} />)}
    {szene.teile.map((t) => t.vorn && <Stueck key={t.id} t={t} />)}
  </>
);

/** Unbewegtes Erinnerungsbild im Lebenslauf, in der Farbe seines Jahres. */
export const Erinnerung = memo(function Erinnerung({ bau, farbe }: { bau: () => Szene; farbe?: string }) {
  const szene = useMemo(() => { try { return bau(); } catch (e) { console.warn('Erinnerung', e); return null; } }, [bau]);
  if (!szene) return null;
  return <div className="pano erinnerung" data-licht="tag" aria-hidden="true" style={{ '--jahr': farbe } as CSSProperties}><Schichten szene={szene} /></div>;
});
