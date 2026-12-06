import { useT } from '../../i18n/useT';
import { tr } from '../../i18n';

interface Props {
  title: string;
  text: string;
  emoji?: string;
  /** chance: Erfolgschance in Prozent (wird als Balken angezeigt), hint: kurze Erklärung darunter. */
  choices: { index: number; label: string; chance?: number; hint?: string }[];
  /** Bezeichnung für die Chance, z. B. "geht gut". */
  chanceLabel?: string;
  onChoose: (index: number) => void;
}

/** Entscheidungen als Bottom-Sheet: auf dem Handy im Daumenbereich, auf dem Desktop mittig. */
export function DecisionSheet({ title, text, emoji, choices, onChoose, chanceLabel = tr`Chance` }: Props) {
  const t = useT();
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div className="sheet-emoji" aria-hidden="true">{emoji ?? '🤔'}</div>
        <p className="sheet-kicker">{t('label.decision')} · {title}</p>
        <h2 id="sheet-title" className="sheet-text">{text}</h2>
        <div className="sheet-choices">
          {choices.map((choice, i) => (
            <button
              key={choice.index}
              type="button"
              className="btn btn-choice"
              style={{ animationDelay: `${80 + i * 40}ms` }}
              onClick={() => onChoose(choice.index)}
            >
              <span className="choice-label">{choice.label}</span>
              {(choice.chance !== undefined || choice.hint) && (
                <span className="choice-meta">
                  {choice.chance !== undefined && (
                    <span className={`choice-chance chance-${choice.chance >= 65 ? 'good' : choice.chance >= 40 ? 'mid' : 'low'}`}>
                      <span className="chance-track" aria-hidden="true"><span style={{ transform: `scaleX(${choice.chance / 100})` }} /></span>
                      🎲 {choice.chance} % {chanceLabel}
                    </span>
                  )}
                  {choice.hint && <span className="btn-hint">{choice.hint}</span>}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
