import type { GameState } from '../../core';
import type { LifeContent } from '../../life';
import { chaosRule, chaosStatus, enrollmentLabel, hasFlag, life, partyDef, politics, prisonRemaining } from '../../life';
import { useT } from '../../i18n/useT';
import { CITY_SIZE_LABEL, citySize, formatLocalMoney, gradeFor, highestQualification, place, qualificationName } from '../../world';
import { tr } from '../../i18n';

/** Kurzüberblick unter den Werten: Wohnort, Bildung, Job. */
export function LifeInfo({ state, content }: { state: GameState; content: LifeContent }) {
  const t = useT();
  const l = life(state);
  const stage = enrollmentLabel(state);
  const { country, city, region } = place(state);
  const best = highestQualification(state);
  const formatMoney = (v: number) => formatLocalMoney(state, v);
  const job = l.job ? content.jobs.find((j) => j.id === l.job!.id) : null;
  const employer = l.job?.employerId ? content.employers.find((e) => e.id === l.job!.employerId) : null;
  const inPrison = hasFlag(state, 'inHaft');
  const pol = politics(state);
  const party = partyDef(content, pol?.party);
  const rule = chaosRule(state);
  const status = chaosStatus(state);

  return (
    <dl className="life-info">
      <div>
        <dt><span className="info-emoji" aria-hidden="true">📍</span>{t('label.city')}</dt>
        <dd>
          {city.name}
          <span className="life-info-sub">{country.emoji} {region.name} · {CITY_SIZE_LABEL[citySize(city.population)]}</span>
        </dd>
      </div>
      <div>
        <dt><span className="info-emoji" aria-hidden="true">{stage?.emoji ?? '🎓'}</span>{t('label.education')}</dt>
        <dd>
          {stage ? stage.title : best ? qualificationName(best.def.id, country.id) : t('education.none')}
          {stage?.sub && <span className="life-info-sub">{stage.sub}</span>}
          {stage && <span className="life-info-sub">{t('label.grades', { grade: gradeFor(state, l.grades) })}</span>}
          {!stage && best?.record.grade !== undefined && (
            <span className="life-info-sub">{t('label.grades', { grade: gradeFor(state, best.record.grade) })}</span>
          )}
        </dd>
      </div>
      <div>
        <dt><span className="info-emoji" aria-hidden="true">{inPrison ? '🔒' : l.retired ? '🌅' : employer?.emoji ?? job?.emoji ?? '💼'}</span>{t('label.job')}</dt>
        <dd>
          {inPrison ? tr`In Haft, noch ${prisonRemaining(state)} J.` : l.job ? l.job.title : l.retired ? t('label.retired') : t('label.noJob')}
          {l.job && employer && <span className="life-info-sub">{employer.name}</span>}
          {l.job && (
            <span className="life-info-sub">
              {t('label.salary', { salary: formatMoney(l.job.salary) })} · {t('label.performance', { value: l.job.performance })}
            </span>
          )}
          {l.retired && l.pension > 0 && <span className="life-info-sub">{t('label.pension', { pension: formatMoney(l.pension) })}</span>}
        </dd>
      </div>
      {(pol?.office || party) && (
        <div>
          <dt><span className="info-emoji" aria-hidden="true">{pol?.office ? '🏛️' : party?.emoji}</span>{tr`Politik`}</dt>
          <dd>
            {pol?.office ? pol.office.title : party?.name}
            <span className="life-info-sub">{pol?.office ? `${pol.office.placeName}${party ? ` · ${party.name}` : ''}` : tr`Beliebtheit ${Math.round(pol?.approval ?? 0)} · Rückhalt ${Math.round(pol?.partyRank ?? 0)}`}</span>
          </dd>
        </div>
      )}
      {rule && (
        <div>
          <dt><span className="info-emoji" aria-hidden="true">{rule.emoji}</span>{tr`Regel`}</dt>
          <dd>
            {rule.title}
            {status !== rule.title && <span className="life-info-sub">{status}</span>}
            <span className="life-info-sub">{rule.desc}</span>
          </dd>
        </div>
      )}
    </dl>
  );
}
