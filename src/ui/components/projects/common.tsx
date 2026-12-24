/* Gemeinsame Bausteine der Projekt-Ansichten. */
import type { ReactNode } from 'react';
import { numberLocale, tr } from '../../../i18n';

/** Balken 0 bis 100 mit Beschriftung (Ruf, Wohl, Hingabe …). */
export function Meter({ label, value, emoji, hint, gesicht }: { label: string; value: number; emoji: string; hint?: string; /** Gesicht der Person, um die es geht. */ gesicht?: ReactNode }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  if (gesicht) return <div className="meter-gesicht">{gesicht}<Meter label={label} value={value} emoji={emoji} hint={hint} /></div>;
  return (
    <span className="job-info">
      <span className="muted small">{emoji} {label} · {v}{hint ? ` · ${hint}` : ''}</span>
      <span className="bond" aria-label={tr`${label} ${v} von 100`}><span style={{ transform: `scaleX(${v / 100})` }} /></span>
    </span>
  );
}

export function Kpis({ items }: { items: { label: string; value: ReactNode; tone?: 'up' | 'down' }[] }) {
  return (
    <dl className="kpi-grid">
      {items.map((k) => (
        <div key={k.label}><dt>{k.label}</dt><dd className={k.tone}>{k.value}</dd></div>
      ))}
    </dl>
  );
}

/** Kopf eines laufenden Projekts. */
export function ProjectHero({ emoji, title, sub, children }: { emoji: string; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="person">
      <div className="person-head project-hero">
        <span className="job-emoji project-badge" aria-hidden="true">{emoji}</span>
        <span className="job-info">
          <span className="job-title">{title}</span>
          {sub && <span className="muted small">{sub}</span>}
        </span>
      </div>
      {children}
    </div>
  );
}

/** Zeile mit Emoji, Titel, Untertitel und Aktionen rechts oder darunter. */
export function Row({ emoji, title, sub, children, action }: { emoji: string; title: ReactNode; sub?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className="job">
      <span className="job-emoji" aria-hidden="true">{emoji}</span>
      <span className="job-info">
        <span className="job-title">{title}</span>
        {sub && <span className="muted small">{sub}</span>}
        {children}
      </span>
      {action}
    </li>
  );
}

/** Auswahl aus wenigen Stufen (Pflege, Preis, Sicherheit …). */
export function Choice<T extends string>({ value, options, onPick, label }: { value: T; options: { id: T; label: string; emoji?: string }[]; onPick: (id: T) => void; label?: string }) {
  return (
    <div className="plan-row">
      {label && <span className="muted small">{label}</span>}
      <div className="segmented compact" role="tablist">
        {options.map((o) => (
          <button key={o.id} type="button" role="tab" aria-selected={value === o.id} className={value === o.id ? 'is-active' : ''} onClick={() => onPick(o.id)}>
            {o.emoji ? `${o.emoji} ` : ''}{o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString(numberLocale());
}
