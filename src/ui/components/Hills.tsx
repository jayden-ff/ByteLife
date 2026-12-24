/* Antworten als Hügel im Daumenbereich, Füllung = Chance. */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

export interface HillChoice {
  key: string | number;
  label: ReactNode;
  /** Kleines Bild links neben der Antwort: Symbol oder Gesicht. */
  bild?: ReactNode;
  /** Zeile unter der Antwort, z. B. Chance, Kosten oder Erklärung. */
  meta?: ReactNode;
  /** Chance 0 bis 100: so weit ist der Hügel gefüllt. */
  fill?: number;
  /** Gesperrt: durchgestrichen und nicht wählbar. */
  blocked?: boolean;
  onChoose: () => void;
}

/** Zweizeilige Antworten mit Bild: Breite nach Textlänge, damit Bild und Text zusammen in der Mitte stehen. */
function breite(label: ReactNode): CSSProperties | undefined {
  if (typeof label !== 'string' || label.length <= 31) return undefined;
  return { maxWidth: `${Math.ceil(label.length / Math.ceil(label.length / 31)) + 4}ch` };
}

/** So lange zählt ein Tipp nicht, damit ein doppeltes Tippen auf „älter werden“ keine Antwort auslöst. */
const GUARD_MS = 320;

/**
 * Antworten als hintereinander liegende Hügel über die ganze Breite. Der Füllstand eines Hügels zeigt die Chance.
 * Zifferntasten 1 bis 9 wählen auf dem Computer.
 */
export function Hills({ choices, step }: { choices: HillChoice[]; step?: string | number }) {
  const since = useRef(0);
  const list = useRef(choices);
  useEffect(() => { list.current = choices; });
  useEffect(() => { since.current = performance.now(); }, [step]);
  const pick = (c?: HillChoice) => {
    if (c && !c.blocked && performance.now() - since.current > GUARD_MS) c.onChoose();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key) || document.querySelector('.sheet')) return;
      pick(list.current[Number(e.key) - 1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const n = choices.length;
  return (
    <div className="hills">
      {choices.map((c, i) => (
        <button
          key={`${step ?? ''}-${c.key}`}
          type="button"
          className={`hill${c.blocked ? ' is-blocked' : ''}`}
          disabled={c.blocked}
          style={{ '--i': i, '--depth': n > 1 ? i / (n - 1) : 1, '--fill': c.fill === undefined ? 0 : c.fill / 100 } as CSSProperties}
          onClick={() => pick(c)}
        >
          {c.fill !== undefined && <span className="hill-fill" aria-hidden="true" />}
          <span className={c.bild ? 'hill-zeile has-bild' : 'hill-zeile'}>
            {c.bild && <span className="hill-bild" aria-hidden="true">{c.bild}</span>}
            {c.blocked ? <s className="hill-label">{c.label}</s> : <span className="hill-label" style={c.bild ? breite(c.label) : undefined}>{c.label}</span>}
          </span>
          {c.meta && <span className="hill-meta">{c.meta}</span>}
        </button>
      ))}
    </div>
  );
}
