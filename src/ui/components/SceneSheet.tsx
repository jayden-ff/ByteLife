import type { CSSProperties } from 'react';
import type { SceneView } from '../../life';
import { formatMoney } from '../../life';
import type { GameState } from '../../core';
import { tr } from '../../i18n';
import { antwortBildFuer } from '../buehne/AntwortBild';
import { Gegenueber, hatGesicht } from '../buehne/Gegenueber';
import { Hills } from './Hills';

interface Props {
  view: SceneView;
  state: GameState;
  onAnswer: (index: number) => void;
  onClose: () => void;
}

const pct = (v: number) => `${Math.round(v * 100)} %`;

/**
 * Interaktive Szene (Bewerbungsgespräch, Date, Gericht ...): Frage für Frage. Links steht der Pegel mit der
 * Erfolgschance, darauf schwimmt die Stimmung des Gegenübers.
 */
export function SceneSheet({ view, state, onAnswer, onClose }: Props) {
  const last = view.last;
  const diff = last ? Math.round((view.chance - last.before) * 100) : 0;
  const done = !!view.result;
  const face = done ? view.result!.emoji : view.mood;
  return (
    <div className="decide is-scene" role="dialog" aria-modal="true" aria-labelledby="scene-title">
      <div className="scene-head">
        <span className="scene-name">{view.title}</span>
        {view.steps > 1 && (
          <span className="scene-steps" role="img" aria-label={tr`Schritt ${Math.min(view.step, view.steps)} von ${view.steps}`}>
            {Array.from({ length: view.steps }, (_, i) => <span key={i} className={done || i < view.step - 1 ? 'is-done' : i === view.step - 1 ? 'is-now' : ''} />)}
          </span>
        )}
      </div>
      <div className="scene-main">
        <div className="scene-tank" style={{ '--v': view.chance } as CSSProperties} role="img" aria-label={`${view.chanceLabel} ${pct(view.chance)}`}>
          <span className="scene-level" />
          <span className="scene-mood">{!done && hatGesicht(view) ? <span><Gegenueber view={view} state={state} /></span> : <span key={face}>{face}</span>}</span>
          <strong>{pct(view.chance)}</strong>
          {diff !== 0 && <span key={`${view.step}-${diff}`} className={`gauge-delta${diff < 0 ? ' is-down' : ''}`}>{diff > 0 ? `+${diff}` : `−${-diff}`}</span>}
        </div>
        <div className="scene-talk">
          {last && (
            <div key={`${view.step}-${last.label}`} className="scene-last">
              <p className="muted small">{tr`Du:`} {last.label}</p>
              <p>{last.roll && <strong className={last.roll.ok ? 'up' : 'down'}>{last.roll.ok ? tr`Geklappt.` : tr`Danebengegangen.`} </strong>}{last.reply}</p>
            </div>
          )}
          {!last && <p className="muted small">{view.chanceLabel}{view.speaker && !['beirat', 'auftrag', 'coup'].includes(view.kind) ? `, ${view.speaker}` : ''}</p>}
          <h2 id="scene-title" key={view.step} className="decide-text is-long">{done ? view.result!.text : view.text}</h2>
        </div>
      </div>
      <Hills
        step={done ? 'ende' : view.step}
        choices={done
          ? [{ key: 'weiter', label: tr`Weiter`, onChoose: onClose }]
          : view.choices.map((c) => ({
              key: c.index,
              label: c.label,
              bild: antwortBildFuer(state, c.label),
              fill: c.odds === null || c.blocked ? undefined : Math.round(c.odds * 100),
              blocked: c.blocked,
              meta: c.blocked ? <span>{tr`wäre gelogen`}</span> : c.odds !== null || c.cost ? (
                <>
                  {c.odds !== null && <span className="hill-chance" title={c.oddsLabel}>{c.oddsIcon} {pct(c.odds)}</span>}
                  {c.cost ? <span>{tr`kostet ${formatMoney(c.cost, state)}`}</span> : null}
                </>
              ) : undefined,
              onChoose: () => onAnswer(c.index),
            }))}
      />
    </div>
  );
}
