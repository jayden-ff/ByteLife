import { useT } from '../../i18n/useT';

interface Props {
  title: string;
  text: string;
  emoji?: string;
  choices: { index: number; label: string }[];
  onChoose: (index: number) => void;
}

/** Entscheidungen als Bottom-Sheet: auf dem Handy im Daumenbereich, auf dem Desktop mittig. */
export function DecisionSheet({ title, text, emoji, choices, onChoose }: Props) {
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
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
