import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  askForPromotion,
  askForRaise,
  canRetire,
  jobDef,
  jobOffers,
  life,
  promotionReady,
  quitSideJob,
  sideJobOffers,
  takeSideJob,
  WORK_MIN_AGE,
  workHard,
} from '../../../life';
import { useT } from '../../../i18n/useT';
import { formatMoney } from '../../format';

/** Job, Aufstieg, Nebenjob und Bewerbungen. */
export function CareerTab({ game }: { game: Game }) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const { state, content } = game;
  const l = life(state);
  const age = state.character.age;
  const job = l.job;
  const def = job ? jobDef(content, job.id) : undefined;
  const employer = job?.employerId ? content.employers.find((e) => e.id === job.employerId) : undefined;
  const done = (id: string) => l.actionsThisYear.includes(id);
  const ready = job ? promotionReady(state, content) : null;
  const atTop = !def || (job?.level ?? 0) >= def.levels.length - 1;
  const offers = age >= WORK_MIN_AGE ? jobOffers(state, content) : [];
  const eligible = offers.filter((o) => o.eligible);
  const shown = showAll ? offers : eligible;
  const sideJobs = !job && age >= 13 ? sideJobOffers(state, content).filter((o) => o.eligible) : [];

  return (
    <>
      {job && (
        <section className="activity-section">
          <h3 className="section-title">💼 Dein Job</h3>
          <div className="person">
            <div className="person-head">
              <span className="job-emoji" aria-hidden="true">{employer?.emoji ?? def?.emoji ?? '💼'}</span>
              <span className="job-info">
                <span className="job-title">{job.title}</span>
                <span className="muted small">
                  {job.employer ?? def?.title ?? ''} · {formatMoney(job.salary)} brutto · seit {age - job.sinceAge} J.
                </span>
                {def && def.levels.length > 1 && (
                  <span className="muted small">Stufe {(job.level ?? 0) + 1} von {def.levels.length}{ready && !ready.ok ? ` · ${ready.reason}` : ready?.ok ? ' · bereit für mehr' : ''}</span>
                )}
                <span className="bond" aria-label={`Leistung ${job.performance} von 100`}><span style={{ transform: `scaleX(${job.performance / 100})` }} /></span>
              </span>
            </div>
            <div className="chip-row">
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:hart')} onClick={() => game.run(workHard)}>💪 Reinhängen</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:gehalt')} onClick={() => game.run(askForRaise)}>💶 Mehr Gehalt</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={atTop || done('job:befoerderung')} onClick={() => game.run((s) => askForPromotion(s, content))}>📈 Beförderung</button>
              <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={game.quitJob}>{t('action.quitJob')}</button>
            </div>
          </div>
        </section>
      )}

      {canRetire(state) && (
        <section className="activity-section">
          <div className="row">
            <span>🏖️ Du kannst in Rente gehen{age < 67 ? ' (mit Abschlag)' : ''}.</span>
            <button type="button" className="btn btn-ghost" onClick={game.retire}>{t('action.retire')}</button>
          </div>
        </section>
      )}

      {(l.sideJob || sideJobs.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">🧃 Nebenjob</h3>
          {l.sideJob && (
            <div className="row">
              <span>{l.sideJob.title} · {formatMoney(l.sideJob.salary)} im Jahr</span>
              <button type="button" className="btn btn-ghost btn-danger" onClick={() => game.apply(quitSideJob)}>Aufhören</button>
            </div>
          )}
          {!l.sideJob && (
            <div className="chip-row">
              {sideJobs.map(({ job: sj }) => (
                <button key={sj.id} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => takeSideJob(s, content, sj.id))}>
                  {sj.emoji ?? '🧃'} {sj.title} · {formatMoney(sj.salary)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">📨 Bewerben</h3>
        {age < WORK_MIN_AGE ? (
          <p className="muted small">{t('label.noJobsYet')}</p>
        ) : (
          <>
            <ul className="job-list">
              {shown.map(({ job: j, eligible: ok, reason, title, salary, chance }) => (
                <li key={j.id} className="job">
                  <span className="job-emoji" aria-hidden="true">{j.emoji ?? '💼'}</span>
                  <div className="job-info">
                    <span className="job-title">{title}</span>
                    <span className="muted small">{j.title} · {ok ? `${formatMoney(salary)} · ${chanceLabel(chance)}` : reason}</span>
                  </div>
                  <button type="button" className="btn btn-primary btn-small" disabled={!ok} onClick={() => game.applyForJob(j.id)}>
                    {t('action.apply')}
                  </button>
                </li>
              ))}
            </ul>
            {shown.length === 0 && <p className="muted small">Gerade passt kein Job. Mit Abschluss, Erfahrung oder besseren Werten öffnen sich neue Türen.</p>}
            {offers.length !== eligible.length && (
              <button type="button" className="btn btn-ghost" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t('action.showEligibleJobs') : t('action.showAllJobs')}
              </button>
            )}
          </>
        )}
      </section>
    </>
  );
}

function chanceLabel(chance: number): string {
  if (chance >= 0.6) return 'gute Chancen';
  if (chance >= 0.3) return 'mittlere Chancen';
  if (chance >= 0.12) return 'geringe Chancen';
  return 'kaum Chancen';
}
