import type { AfterSchoolChoice } from '../../life';
import { useT } from '../../i18n/useT';

interface Props {
  options: { id: AfterSchoolChoice; label: string; hint: string; enabled: boolean }[];
  onChoose: (choice: AfterSchoolChoice) => void;
}

export function AfterSchoolSheet({ options, onChoose }: Props) {
  const t = useT();
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="after-school-title">
        <p className="sheet-kicker">{t('label.decision')} · {t('label.afterSchool')}</p>
        <h2 id="after-school-title" className="sheet-text">{t('label.afterSchoolText')}</h2>
        <div className="sheet-choices">
          {options.map((o) => (
            <button key={o.id} type="button" className="btn btn-choice" disabled={!o.enabled} onClick={() => onChoose(o.id)}>
              {o.label}
              <span className="btn-hint">{o.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
