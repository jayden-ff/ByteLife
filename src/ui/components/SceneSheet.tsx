import type { SceneView } from '../../life';
import { formatMoney } from '../../life';
import type { GameState } from '../../core';
import { tr } from '../../i18n';

interface Props {
  view: SceneView;
  state: GameState;
  onAnswer: (index: number) => void;
  onClose: () => void;
}

const pct = (v: number) => `${Math.round(v * 100)} %`;

/**
 * Interaktive Szene (Bewerbungsgespräch, Date, Gericht ...): Frage für Frage, mit Stimmung des Gegenübers,
 * Live-Chance und Würfelchance bei riskanten Antworten.
 */
export function SceneSheet({ view, state, onAnswer, onClose }: Props) {
  const last = view.last;
  const diff = last ? view.chance - last.before : 0;
  const done = !!view.result;

  return (
    <div className="sheet-backdrop scene-backdrop">
      <div className="sheet sheet-tall scene" role="dialog" aria-modal="true" aria-labelledby="scene-title">
        <p className="sheet-kicker">
          {view.emoji} {view.title}
          {!done && <> · {view.step} {tr`von`} {view.steps}</>}
        </p>

        <div className="scene-top">
          <div className="scene-face" aria-hidden="true">
            <span key={done ? view.result!.emoji : view.mood} className="scene-mood">{done ? view.result!.emoji : view.mood}</span>
          </div>
          <div className="scene-meter">
            <span className="muted small">{view.chanceLabel}</span>
            <strong className="scene-chance">
              {pct(view.chance)}
              {last && Math.abs(diff) >= 0.005 && (
                <span key={`${view.step}-${diff}`} className={`scene-delta ${diff > 0 ? 'is-up' : 'is-down'}`}>
                  {diff > 0 ? '▲' : '▼'} {Math.abs(Math.round(diff * 100))}
                </span>
              )}
            </strong>
            <span className="scene-bar" aria-hidden="true"><span style={{ transform: `scaleX(${view.chance})` }} /></span>
            {view.speaker && !done && <span className="muted small">{view.speaker}</span>}
          </div>
        </div>

        {view.steps > 1 && (
          <div className="scene-dots" aria-hidden="true">
            {Array.from({ length: view.steps }, (_, i) => (
              <span key={i} className={done || i < view.step - 1 ? 'is-done' : i === view.step - 1 ? 'is-now' : ''} />
            ))}
          </div>
        )}

        {last && (
          <div key={`${view.step}-${last.label}`} className="scene-reply">
            <p className="muted small">{tr`Du:`} {last.label}</p>
            <p>
              {last.roll && (
                <span className={`scene-roll ${last.roll.ok ? 'is-ok' : 'is-fail'}`}>
                  🎲 {pct(last.roll.p)} {last.roll.ok ? '✓' : '✗'}
                </span>
              )}{' '}
              {last.reply}
            </p>
          </div>
        )}

        {done ? (
          <>
            <h2 id="scene-title" className="sheet-text scene-result">{view.result!.text}</h2>
            <button type="button" className="btn btn-primary scene-next" onClick={onClose}>{tr`Weiter`}</button>
          </>
        ) : (
          <>
            <h2 id="scene-title" key={view.step} className="sheet-text scene-question">{view.text}</h2>
            <div className="sheet-choices">
              {view.choices.map((c, i) => (
                <button key={`${view.step}-${c.index}`} type="button" className="btn btn-choice scene-choice" style={{ animationDelay: `${60 + i * 40}ms` }} onClick={() => onAnswer(c.index)}>
                  <span className="scene-choice-label">{c.label}</span>
                  {(c.odds !== null || c.cost) && (
                    <span className="scene-badges">
                      {c.cost ? <span className="scene-badge is-cost">−{formatMoney(c.cost, state)}</span> : null}
                      {c.odds !== null && (
                        <span className={`scene-badge ${c.odds >= 0.6 ? 'is-good' : c.odds >= 0.35 ? 'is-mid' : 'is-bad'}`} title={c.oddsLabel}>
                          {c.oddsIcon} {pct(c.odds)}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <p className="muted small scene-hint">{tr`Antworten mit % sind riskant: Sie hängen von deinen Werten oder vom Zufall ab.`}</p>
          </>
        )}
      </div>
    </div>
  );
}
