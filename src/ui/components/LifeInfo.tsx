import type { GameState } from '../../core';
import type { LifeContent } from '../../life';
import { gradeLabel, hasFlag, life, prisonRemaining } from '../../life';
import { useT } from '../../i18n/useT';
import { formatMoney } from '../format';

/** Kurzüberblick unter den Werten: Wohnort, Bildung, Job. */
export function LifeInfo({ state, content }: { state: GameState; content: LifeContent }) {
  const t = useT();
  const l = life(state);
  const stage = l.stage ? content.stages.find((s) => s.id === l.stage!.id) : null;
  const job = l.job ? content.jobs.find((j) => j.id === l.job!.id) : null;
  const employer = l.job?.employerId ? content.employers.find((e) => e.id === l.job!.employerId) : null;
  const inPrison = hasFlag(state, 'inHaft');

  return (
    <dl className="life-info">
      <div>
        <dt><span className="info-emoji" aria-hidden="true">📍</span>{t('label.city')}</dt>
        <dd>{l.city}</dd>
      </div>
      <div>
        <dt><span className="info-emoji" aria-hidden="true">{stage?.emoji ?? '🎓'}</span>{t('label.education')}</dt>
        <dd>
          {stage ? `${stage.title}, ${l.stage!.yearsDone + 1}. Jahr` : t(`education.${l.education}`)}
          {stage && <span className="life-info-sub">{t('label.grades', { grade: gradeLabel(l.grades) })}</span>}
        </dd>
      </div>
      <div>
        <dt><span className="info-emoji" aria-hidden="true">{inPrison ? '🔒' : l.retired ? '🌅' : employer?.emoji ?? job?.emoji ?? '💼'}</span>{t('label.job')}</dt>
        <dd>
          {inPrison ? `In Haft, noch ${prisonRemaining(state)} J.` : l.job ? l.job.title : l.retired ? t('label.retired') : t('label.noJob')}
          {l.job && employer && <span className="life-info-sub">{employer.name}</span>}
          {l.job && (
            <span className="life-info-sub">
              {t('label.salary', { salary: formatMoney(l.job.salary) })} · {t('label.performance', { value: l.job.performance })}
            </span>
          )}
          {l.retired && l.pension > 0 && <span className="life-info-sub">{t('label.pension', { pension: formatMoney(l.pension) })}</span>}
        </dd>
      </div>
    </dl>
  );
}
