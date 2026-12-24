/* Steuerung unten: Lebensscheibe, Knopf zum Altern und die sechs Bereiche. */
import { useEffect, useRef, type CSSProperties } from 'react';
import { tr } from '../../../i18n';
import type { AgendaItem } from '../../agenda';
import { AREAS, areaMinAge, type AreaId } from '../../areas';
import type { Place, PlaceId } from '../../places';
import { Sym } from '../../symbols/Sym';
import { Disc, type Ring } from './Disc';

/** Maße für 390 px Breite; auf schmaleren Geräten skaliert CSS die ganze Steuerung. */
const DISC = 224;
/** Größter Radius der Ringe, damit die Bereichsnamen frei stehen. */
const EDGE = 98;
const CORE = 45;
const ORBIT = 139;
const ANGLES = [170, 138, 106, 74, 42, 10];
/** Knospen am Rand der Platte, in den Lücken zwischen den Bereichen. Reihenfolge = Reihenfolge der Plätze. */
const BUD_ANGLES = [123, 57, 151, 29];
const BUD_ORBIT = 191;
/** Plätze der Knospen über dem flachen Bogen, wenn ein Bereich offen ist. */
const BUD_SLOTS = [-1.5, 1.5, -2.5, 2.5];

interface Props {
  mode: 'life' | 'area' | 'hidden';
  age: number;
  rings: Ring[];
  line: string;
  active: AreaId | null;
  /** Bereiche mit etwas Dringendem. */
  alerts: ReadonlySet<AreaId>;
  /** Schnelle Wege, siehe places.ts. Leere Plätze sind null. */
  buds: (Place | null)[];
  place: PlaceId | null;
  urgent: AgendaItem[];
  onBud: (id: PlaceId) => void;
  /** Hauptknopf, wenn die Figur nicht mehr lebt. */
  blocked: boolean;
  highlight: number | null;
  /** Kurztext zum Jahr, über das der Finger gerade fährt. */
  caption: string | null;
  onAge: () => void;
  onArea: (id: AreaId) => void;
  onLocked: (text: string) => void;
  onHome: () => void;
  onScrub: (age: number | null) => void;
  /** Duell zu zweit: Der Zug ist vorbei, der Hauptknopf gibt das Handy an diese Person weiter. */
  pass?: { name: string; onPass: () => void };
}

/**
 * Steuerung im Daumenbereich. In der Mitte die Lebensscheibe mit dem Knopf fürs nächste Jahr, außen herum die sechs
 * Bereiche. Ist ein Bereich offen, legt sich der Bogen flach und die Scheibe wird zum Rückweg.
 */
export function Dial({ mode, age, rings, line, active, alerts, buds, place, urgent, onBud, blocked, highlight, caption, onAge, onArea, onLocked, onHome, onScrub, pass }: Props) {
  const hold = useRef<{ start?: number; tick?: number; ran: boolean }>({ ran: false });
  const ageRef = useRef(onAge);
  const blockedRef = useRef(blocked);
  const passAt = useRef(0);
  const passing = !!pass;
  useEffect(() => { passAt.current = passing ? performance.now() : 0; }, [passing]);
  useEffect(() => {
    ageRef.current = onAge;
    blockedRef.current = blocked;
    // Beim Vorspulen ist an der Übergabe Schluss.
    if (blocked || pass) stop();
  });

  const stop = () => {
    window.clearTimeout(hold.current.start);
    window.clearInterval(hold.current.tick);
  };
  useEffect(() => stop, []);

  // Gedrückt halten spult Jahr für Jahr vor, bis etwas zu entscheiden ist oder der Finger loslässt.
  const press = () => {
    if (mode !== 'life' || pass) return;
    hold.current.ran = false;
    stop();
    hold.current.start = window.setTimeout(() => {
      hold.current.ran = true;
      const step = () => (blockedRef.current ? stop() : ageRef.current());
      step();
      hold.current.tick = window.setInterval(step, 480);
    }, 550);
  };

  return (
    <nav className="dial" data-mode={mode} aria-label={tr`Lebensbereiche`} inert={mode === 'hidden'}>
      <span className="dial-plate" aria-hidden="true" />
      {buds.map((bud, i) => {
        if (!bud) return null;
        const rad = (BUD_ANGLES[i] * Math.PI) / 180;
        const style = {
          '--ax': (Math.cos(rad) * BUD_ORBIT).toFixed(1),
          '--ay': (-Math.sin(rad) * BUD_ORBIT).toFixed(1),
          '--slot': BUD_SLOTS[i],
          '--dip': `calc(${(Math.abs(BUD_SLOTS[i]) ** 2 * 1.3 - 41).toFixed(1)} * var(--u))`,
        } as CSSProperties;
        return (
          <button key={bud.id} type="button" className={`dial-bud${place === bud.id ? ' is-active' : ''}`} style={style} aria-pressed={place === bud.id} aria-label={bud.name} onClick={() => onBud(bud.id)}>
            <span className="bud-body">
              <Sym id={bud.shape} />
              <span className="bud-label">{bud.label}</span>
            </span>
            {urgent.some((a) => a.weight >= 50 && a.topic === bud.id) && <span className="dial-dot" aria-label={tr`Hier steht etwas an`} />}
          </button>
        );
      })}
      <div className="dial-disc">
        <Disc rings={rings} size={DISC} inner={CORE} outer={EDGE} line={line} highlight={highlight} onScrub={mode === 'life' ? onScrub : undefined} label={tr`Deine Lebensscheibe mit ${age} Jahresringen`} />
      </div>
      {caption && mode === 'life' && <p className="dial-caption" role="status">{caption}</p>}
      <button
        type="button"
        className={`dial-core${pass && mode === 'life' ? ' is-pass' : ''}`}
        disabled={mode === 'life' && blocked}
        aria-label={mode === 'area' ? tr`Zurück zum Leben` : pass ? tr`Handy an ${pass.name} weitergeben` : tr`${age + 1} werden`}
        onPointerDown={press}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (mode === 'area') onHome();
          else if (pass) {
            // Ein doppeltes Tippen aufs letzte Jahr soll den Zug nicht gleich beenden.
            if (!hold.current.ran && performance.now() - passAt.current > 500) pass.onPass();
          } else if (!hold.current.ran) onAge();
          hold.current.ran = false;
        }}
      >
        {mode === 'area' ? (
          <strong>{age}</strong>
        ) : pass ? (
          <>
            <Sym id="swap" />
            <span>{pass.name}</span>
          </>
        ) : (
          <>
            <strong key={age} className="dial-next">{age + 1}</strong>
            <span>{tr`werden`}</span>
          </>
        )}
      </button>
      {AREAS.map((a, i) => {
        const from = areaMinAge(a);
        const locked = age < from;
        const rad = (ANGLES[i] * Math.PI) / 180;
        const slot = i < 3 ? i - 3 : i - 2;
        const style = {
          '--ax': (Math.cos(rad) * ORBIT).toFixed(1),
          '--ay': (-Math.sin(rad) * ORBIT).toFixed(1),
          '--slot': slot,
          '--dip': `calc(${(Math.abs(slot) ** 2 * 1.3).toFixed(1)} * var(--u))`,
        } as CSSProperties;
        return (
          <button
            key={a.id}
            type="button"
            className={`dial-area${active === a.id ? ' is-active' : ''}${locked ? ' is-locked' : ''}`}
            style={style}
            aria-pressed={active === a.id}
            aria-label={locked ? tr`${a.label}, ab ${from}` : a.label}
            onClick={() => (locked ? onLocked(tr`${a.label} gibt es ab ${from} Jahren.`) : onArea(a.id))}
          >
            {locked ? <span className="dial-seed" aria-hidden="true" /> : <Sym id={a.shape} />}
            <span className="dial-label">{locked ? tr`ab ${from}` : a.label}</span>
            {!locked && alerts.has(a.id) && <span className="dial-dot" aria-label={tr`Hier steht etwas an`} />}
          </button>
        );
      })}
    </nav>
  );
}
