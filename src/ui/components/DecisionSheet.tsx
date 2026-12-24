import type { ReactNode } from 'react';
import { tr } from '../../i18n';
import { Hills } from './Hills';

interface Props {
  title: string;
  text: string;
  emoji?: string;
  /**
   * chance: Erfolgschance in Prozent (Füllstand des Hügels), hint: kurze Erklärung darunter.
   * blocked: gesperrt mit diesem Grund, preview: was dann passiert (beides nur im Chaos-Modus).
   */
  choices: { index: number; label: string; chance?: number; hint?: string; blocked?: string; preview?: { text: string; good: boolean } }[];
  /** Bezeichnung für die Chance, z. B. "geht gut". */
  chanceLabel?: string;
  /** Was gerade eben passiert ist, wenn mehrere Fragen direkt aufeinander folgen. */
  before?: string | null;
  onChoose: (index: number) => void;
  /** Leiste ganz oben, z. B. die Vorräte auf der Insel. */
  top?: ReactNode;
}

/** Entscheidung: Frage groß in der Mitte, Antworten als Hügel im Daumenbereich. Die Werte bleiben oben sichtbar. */
export function DecisionSheet({ title, text, emoji, choices, onChoose, chanceLabel = tr`Chance`, before, top }: Props) {
  const preview = choices.some((c) => c.preview);
  return (
    <div className={`decide${preview ? ' has-preview' : ''}`} role="dialog" aria-modal="true" aria-labelledby="decide-text">
      {top}
      <div className="decide-main">
        {before && <p className="decide-before" role="status">{before}</p>}
        <div className="decide-sym" aria-hidden="true">{emoji ?? '❓'}</div>
        <p className="decide-title">{title}</p>
        <h2 id="decide-text" className={`decide-text${text.length > 150 ? ' is-long' : ''}`}>{text}</h2>
      </div>
      <Hills
        step={title + text}
        choices={choices.map((c) => ({
          key: c.index,
          label: c.label,
          fill: c.preview ? (c.preview.good ? 100 : 0) : c.blocked ? undefined : c.chance,
          blocked: !!c.blocked,
          meta: c.blocked ? <span>{c.blocked}</span> : c.preview?.text ? <span>{c.preview.text}</span> : c.chance !== undefined || c.hint ? (
            <>
              {c.chance !== undefined && <span className="hill-chance">{c.chance} % {chanceLabel}</span>}
              {c.hint && <span>{c.hint}</span>}
            </>
          ) : undefined,
          onChoose: () => onChoose(c.index),
        }))}
      />
    </div>
  );
}
