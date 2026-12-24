import type { ReactNode } from 'react';
import { tr } from '../../i18n';
import { Hills } from './Hills';

interface Props {
  title: string;
  text: string;
  emoji?: string;
  /** chance: Erfolgschance in Prozent (Füllstand des Hügels), hint: kurze Erklärung darunter. */
  choices: { index: number; label: string; chance?: number; hint?: string }[];
  /** Bezeichnung für die Chance, z. B. "geht gut". */
  chanceLabel?: string;
  onChoose: (index: number) => void;
  /** Leiste ganz oben, z. B. die Vorräte auf der Insel. */
  top?: ReactNode;
}

/** Entscheidung: Frage groß in der Mitte, Antworten als Hügel im Daumenbereich. Die Werte bleiben oben sichtbar. */
export function DecisionSheet({ title, text, emoji, choices, onChoose, chanceLabel = tr`Chance`, top }: Props) {
  return (
    <div className="decide" role="dialog" aria-modal="true" aria-labelledby="decide-text">
      {top}
      <div className="decide-main">
        <div className="decide-sym" aria-hidden="true">{emoji ?? '❓'}</div>
        <p className="decide-title">{title}</p>
        <h2 id="decide-text" className={`decide-text${text.length > 150 ? ' is-long' : ''}`}>{text}</h2>
      </div>
      <Hills
        step={title + text}
        choices={choices.map((c) => ({
          key: c.index,
          label: c.label,
          fill: c.chance,
          meta: c.chance !== undefined || c.hint ? (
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
