import type { AfterSchoolChoice } from '../../life';
import { useT } from '../../i18n/useT';
import { AFTER_SCHOOL_EMOJI } from '../emoji';

interface Props {
  options: { id: AfterSchoolChoice; label: string; hint: string; enabled: boolean }[];
  onChoose: (choice: AfterSchoolChoice) => void;
}

export function AfterSchoolSheet({ options, onChoose }: Props) {
  const t = useT();
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="after-school-title">
        <div className="sheet-emoji" aria-hidden="true">🎓</div>
        <p className="sheet-kicker">{t('label.decision')} · {t('label.afterSchool')}</p>
        <h2 id="after-school-title" className="sheet-text">{t('label.afterSchoolText')}</h2>
        <div className="sheet-choices">
          {options.map((o, i) => (
            <button
              key={o.id}
              type="button"
              className="btn btn-choice btn-choice-icon"
              style={{ animationDelay: `${80 + i * 40}ms` }}
              disabled={!o.enabled}
              onClick={() => onChoose(o.id)}
            >
              <span className="choice-emoji" aria-hidden="true">{AFTER_SCHOOL_EMOJI[o.id] ?? '➡️'}</span>
              <span>
                {o.label}
                <span className="btn-hint">{o.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
