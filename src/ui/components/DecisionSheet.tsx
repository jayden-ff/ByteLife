import { useT } from '../../i18n/useT';

interface Props {
  title: string;
  text: string;
  choices: { index: number; label: string }[];
  onChoose: (index: number) => void;
}

/** Entscheidungen als Bottom-Sheet: auf dem Handy im Daumenbereich, auf dem Desktop mittig. */
export function DecisionSheet({ title, text, choices, onChoose }: Props) {
  const t = useT();
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <p className="sheet-kicker">{t('label.decision')} · {title}</p>
        <h2 id="sheet-title" className="sheet-text">{text}</h2>
        <div className="sheet-choices">
          {choices.map((choice) => (
            <button key={choice.index} type="button" className="btn btn-choice" onClick={() => onChoose(choice.index)}>
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
