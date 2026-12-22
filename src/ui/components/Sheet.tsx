import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../../i18n';
import { Sym } from '../symbols/Sym';

interface Props {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Zusätzliche Klasse für Inhalte mit eigenem Aufbau. */
  className?: string;
}

/**
 * Hügel, der von unten hereinschiebt: für Details, Menü und Auswahl. Schließt über das Kreuz, die Fläche dahinter,
 * Escape oder Wischen nach unten am Kopf.
 */
export function Sheet({ title, onClose, children, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const drag = useRef<number | null>(null);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Direkt an den body: Bereiche sind animiert und würden das Blatt sonst einsperren (halb verdeckt, falsch platziert).
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={ref} className={`sheet${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div
          className="sheet-head"
          onPointerDown={(e) => { drag.current = e.clientY; }}
          onPointerUp={(e) => {
            if (drag.current !== null && e.clientY - drag.current > 50) onClose();
            drag.current = null;
          }}
        >
          <h2 id="sheet-title" className="sheet-title">{title}</h2>
          <button type="button" className="btn-round sheet-close" onClick={onClose} aria-label={tr`Schließen`}><Sym id="close" /></button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
