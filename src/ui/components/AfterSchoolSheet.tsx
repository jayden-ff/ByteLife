import type { Game } from '../../app/useGame';
import { useT } from '../../i18n/useT';
import { highestQualification, gradeFor, qualificationName, world } from '../../world';
import { EducationPicker } from './EducationPicker';
import { tr } from '../../i18n';

/** Entscheidung nach der Schule: Bildungsweg des Landes oder direkt arbeiten. */
export function AfterSchoolSheet({ game }: { game: Game }) {
  const t = useT();
  const { state } = game;
  const best = highestQualification(state);
  return (
    <div className="sheet-backdrop">
      <div className="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="after-school-title">
        <div className="sheet-emoji" aria-hidden="true">🎓</div>
        <p className="sheet-kicker">{t('label.decision')} · {t('label.afterSchool')}</p>
        <h2 id="after-school-title" className="sheet-text">
          {best
            ? tr`Du hast ${qualificationName(best.def.id, world(state).countryId)}${best.record.grade !== undefined ? tr` (Note ${gradeFor(state, best.record.grade)})` : ''}. Wie geht es weiter?`
            : t('label.afterSchoolText')}
        </h2>
        {game.notice && <p className="notice" role="status">{game.notice}</p>}
        <EducationPicker
          state={state}
          showWork
          onStart={(stageId, vocationId) => game.afterSchool(stageId, vocationId)}
          onApply={game.applyToUniversity}
          onWork={() => game.afterSchool('arbeiten')}
        />
      </div>
    </div>
  );
}
