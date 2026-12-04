import { useState } from 'react';
import type { Game } from '../../app/useGame';
import { canDropOut, canRetire, jobOffers, life, quickActions } from '../../life';
import { useT } from '../../i18n/useT';
import { QUICK_ACTION_EMOJI } from '../emoji';
import { formatMoney } from '../format';

/** Alles, was man außer Altern tun kann: Schnellaktionen, Bildung, Karriere. */
export function ActivitiesSheet({ game, onClose }: { game: Game; onClose: () => void }) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const { state, content } = game;
  const l = life(state);
  const actions = quickActions(state);
  const offers = jobOffers(state, content);
  const eligible = offers.filter((o) => o.eligible);
  const shown = showAll ? offers : eligible;
  const stage = l.stage ? content.stages.find((s) => s.id === l.stage!.id) : null;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet sheet-tall"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activities-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2 id="activities-title" className="sheet-title">{t('action.activities')}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('action.close')}</button>
        </div>

        {game.notice && <p className="notice" role="status">{game.notice}</p>}

        <section className="activity-section">
          <h3 className="section-title">🌟 {t('label.quickActions')}</h3>
          <div className="action-grid">
            {actions.map((a) => (
              <button key={a.id} type="button" className={`btn btn-choice btn-tile${a.used ? ' is-done' : ''}`} disabled={!a.enabled} onClick={() => game.quickAction(a.id)}>
                <span className="tile-emoji" aria-hidden="true">{a.used ? '✅' : QUICK_ACTION_EMOJI[a.id] ?? '⭐'}</span>
                {a.label}
                <span className="btn-hint">{a.used ? 'Erledigt' : a.hint}</span>
              </button>
            ))}
          </div>
          <p className="muted small">{t('label.quickActionsHint')}</p>
        </section>

        {stage && canDropOut(state, content) && (
          <section className="activity-section">
            <h3 className="section-title">🎓 {t('label.education')}</h3>
            <div className="row">
              <span>{stage.emoji} {stage.title}</span>
              <button type="button" className="btn btn-ghost btn-danger" onClick={game.dropOut}>{t('action.dropOut')}</button>
            </div>
          </section>
        )}

        <section className="activity-section">
          <h3 className="section-title">💼 {t('label.career')}</h3>
          {l.job && (
            <div className="row">
              <span>{l.job.title}</span>
              <button type="button" className="btn btn-ghost btn-danger" onClick={game.quitJob}>{t('action.quitJob')}</button>
            </div>
          )}
          {canRetire(state) && (
            <div className="row">
              <span className="muted">{t('label.retired')}?</span>
              <button type="button" className="btn btn-ghost" onClick={game.retire}>{t('action.retire')}</button>
            </div>
          )}
          {state.character.age < 16 ? (
            <p className="muted small">{t('label.noJobsYet')}</p>
          ) : (
            <>
              <ul className="job-list">
                {shown.map(({ job, eligible: ok, reason, title, salary, chance }) => (
                  <li key={job.id} className="job">
                    <span className="job-emoji" aria-hidden="true">{job.emoji ?? '💼'}</span>
                    <div className="job-info">
                      <span className="job-title">{title}</span>
                      <span className="muted small">{job.title} · {ok ? `${formatMoney(salary)} · ${chanceLabel(chance)}` : reason}</span>
                    </div>
                    <button type="button" className="btn btn-primary btn-small" disabled={!ok} onClick={() => game.applyForJob(job.id)}>
                      {t('action.apply')}
                    </button>
                  </li>
                ))}
              </ul>
              {offers.length !== eligible.length && (
                <button type="button" className="btn btn-ghost" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? t('action.showEligibleJobs') : t('action.showAllJobs')}
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function chanceLabel(chance: number): string {
  if (chance >= 0.6) return 'gute Chancen';
  if (chance >= 0.3) return 'mittlere Chancen';
  if (chance >= 0.12) return 'geringe Chancen';
  return 'kaum Chancen';
}
