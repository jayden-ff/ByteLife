import type { Game } from '../../../app/useGame';
import { useState } from 'react';
import { licenseOption, partyOption, startLicense, startParty, activeIllnesses, canDropOut, doHealthAction, enrollmentLabel, formatMoney, healthActions, hobbyOptions, practiceHobby, quickActions, startHobby, stopHobby, treat, treatmentCost } from '../../../life';
import { useT } from '../../../i18n/useT';
import { QUICK_ACTION_EMOJI } from '../../emoji';
import { EducationPicker } from '../EducationPicker';
import { tr } from '../../../i18n';

export function SelfTab({ game }: { game: Game }) {
  const t = useT();
  const { state, content } = game;
  const [showEducation, setShowEducation] = useState(false);
  const actions = quickActions(state);
  const stage = enrollmentLabel(state);
  const ills = activeIllnesses(state, content);
  const health = healthActions(state);
  const hobbies = hobbyOptions(state, content);
  const mine = hobbies.filter((h) => h.own);
  const available = hobbies.filter((h) => !h.own && h.eligible);
  const party = partyOption(state);
  const license = licenseOption(state);
  const showLicense = state.character.age >= 17 && !state.character.flags.includes('fuehrerschein');

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">🌟 {t('label.quickActions')}</h3>
        <div className="action-grid">
          {actions.map((a) => (
            <button key={a.id} type="button" className={`btn btn-choice btn-tile${a.used ? ' is-done' : ''}`} disabled={!a.enabled} onClick={() => game.quickAction(a.id)}>
              <span className="tile-emoji" aria-hidden="true">{a.used ? '✅' : QUICK_ACTION_EMOJI[a.id] ?? '⭐'}</span>
              {a.label}
              <span className="btn-hint">{a.used ? tr`Erledigt` : a.hint}</span>
            </button>
          ))}
        </div>
        <p className="muted small">{t('label.quickActionsHint')}</p>
      </section>

      {(state.character.age >= 14 || showLicense) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎟️ Erlebnisse`}</h3>
          <div className="chip-row">
            {state.character.age >= 14 && (
              <button type="button" className="btn btn-secondary btn-small" disabled={!party.eligible} onClick={() => game.run((s) => startParty(s, content))}>
                {tr`🎉 Auf eine Party`}{party.eligible ? '' : ` · ${party.reason}`}
              </button>
            )}
            {showLicense && (
              <button type="button" className="btn btn-secondary btn-small" disabled={!license.eligible} onClick={() => game.run((s) => startLicense(s, content))}>
                {tr`🚗 Führerscheinprüfung ·`} {license.eligible ? formatMoney(license.cost, state) : license.reason}
              </button>
            )}
          </div>
        </section>
      )}

      {(mine.length > 0 || available.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎨 Hobbys`}</h3>
          <ul className="job-list">
            {mine.map(({ hobby, own }) => (
              <li key={hobby.id} className="job">
                <span className="job-emoji" aria-hidden="true">{hobby.emoji}</span>
                <div className="job-info">
                  <span className="job-title">{hobby.name}</span>
                  <span className="muted small">{tr`Können`} {own!.skill}{own!.skill >= 70 ? tr` · Talent` : ''}</span>
                </div>
                <button type="button" className="btn btn-primary btn-small" disabled={own!.practiced} onClick={() => game.run((s) => practiceHobby(s, content, hobby.id))}>{own!.practiced ? '✅' : tr`Üben`}</button>
                <button type="button" className="btn btn-ghost btn-danger" onClick={() => game.apply((s) => stopHobby(s, content, hobby.id))} aria-label={`${hobby.name} aufhören`}>✕</button>
              </li>
            ))}
          </ul>
          {available.length > 0 && (
            <div className="chip-row">
              {available.map(({ hobby, cost }) => (
                <button key={hobby.id} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startHobby(s, content, hobby.id))}>
                  {hobby.emoji} {hobby.name}{cost > 0 && state.character.age >= 18 ? ` · ${formatMoney(cost, state)}/J.` : ''}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {(ills.length > 0 || health.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`❤️‍🩹 Gesundheit`}</h3>
          {ills.length > 0 && (
            <ul className="job-list">
              {ills.map((i) => (
                <li key={i.id} className="job">
                  <span className="job-emoji" aria-hidden="true">{i.def.emoji}</span>
                  <div className="job-info">
                    <span className="job-title">{i.def.name}</span>
                    <span className="muted small">{i.treated ? tr`In Behandlung` : i.def.treat ? `${i.def.treat.label} · ${formatMoney(treatmentCost(state, i.def.treat.cost), state)}` : tr`Keine Behandlung bekannt`}</span>
                  </div>
                  {i.def.treat && !i.treated && (
                    <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => treat(s, content, i.id))}>{tr`Behandeln`}</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="chip-row">
            {health.map((a) => (
              <button key={a.id} type="button" className="btn btn-secondary btn-small" disabled={a.used} onClick={() => game.run((s) => doHealthAction(s, content, a.id))}>
                {a.emoji} {a.label}{a.cost ? ` · ${formatMoney(a.cost, state)}` : ''}
              </button>
            ))}
          </div>
        </section>
      )}

      {(stage || state.character.age >= 15) && (
        <section className="activity-section">
          <h3 className="section-title">🎓 {t('label.education')}</h3>
          {stage && (
            <div className="row">
              <span>{stage.emoji} {stage.title}{stage.sub ? ` · ${stage.sub}` : ''}</span>
              {canDropOut(state, content) && (
                <button type="button" className="btn btn-ghost btn-danger" onClick={game.dropOut}>{t('action.dropOut')}</button>
              )}
            </div>
          )}
          {!stage && (showEducation ? (
            <EducationPicker state={state} onStart={game.startEducation} onApply={game.applyToUniversity} />
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setShowEducation(true)}>{tr`Bildungsweg wählen`}</button>
          ))}
        </section>
      )}
    </>
  );
}
