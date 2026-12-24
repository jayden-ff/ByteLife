/* Thema Ich: Schnellaktionen, Ziele, Akte, Gesundheit, Hobbys, Bildung. */
import type { Game } from '../../../app/useGame';
import { useState } from 'react';
import { licenseOption, partyOption, startLicense, startParty, activeIllnesses, canDropOut, doHealthAction, enrollmentLabel, formatMoney, healthActions, hobbyOptions, practiceHobby, competeOption, competeHobby, hobbyLevel, hobbyLevelName, hobbyProgress, HOBBY_LEVELS, quickActions, startHobby, stopHobby, treat, treatmentCost, ideaBlocker, ideasLeft, startIdea, traitsOf } from '../../../life';
import { useT } from '../../../i18n/useT';
import { QUICK_ACTION_EMOJI } from '../../emoji';
import { EducationPicker } from '../EducationPicker';
import { tr } from '../../../i18n';
import { List } from '../List';
import { BeautySection } from './BeautySection';
import { SpiegelSection } from './SpiegelSection';
import { CaseSection } from './CaseSection';
import { GoalSection, TripButton } from './GoalSection';

export function SelfTab({ game }: { game: Game }) {
  const t = useT();
  const { state, content } = game;
  const [showEducation, setShowEducation] = useState(false);
  const [showHobbies, setShowHobbies] = useState(false);
  const actions = quickActions(state);
  const stage = enrollmentLabel(state);
  const ills = activeIllnesses(state, content);
  const health = healthActions(state);
  const hobbies = hobbyOptions(state, content);
  const mine = hobbies.filter((h) => h.own);
  const available = hobbies.filter((h) => !h.own && h.eligible);
  const party = partyOption(state);
  const license = licenseOption(state);
  const idea = ideaBlocker(state);
  const showLicense = state.character.age >= 17 && !state.character.flags.includes('fuehrerschein');

  return (
    <>
      <CaseSection game={game} />
      <GoalSection game={game} />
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
          {state.character.age >= 8 && (
            <button type="button" className={`btn btn-choice btn-tile${ideasLeft(state) ? '' : ' is-done'}`} disabled={!!idea} onClick={() => game.run((s) => startIdea(s, game.catalog))}>
              <span className="tile-emoji" aria-hidden="true">{ideasLeft(state) ? '🎲' : '✅'}</span>
              {state.character.age < 16 ? tr`Blöde Idee` : tr`Schnapsidee`}
              <span className="btn-hint">{idea ?? tr`Zufall, noch ${ideasLeft(state)}×`}</span>
            </button>
          )}
        </div>
        <p className="muted small">{t('label.quickActionsHint')}</p>
        <p className="muted small">
          {traitsOf(state).map((x) => <span key={x.id} style={{ display: 'block' }}>{x.emoji} <b>{x.name}.</b> {x.desc}</span>)}
        </p>
      </section>

      {(state.character.age >= 14 || showLicense) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎟️ Erlebnisse`}</h3>
          <div className="chip-row">
            <TripButton game={game} />
            {state.character.age >= 14 && (
              <button type="button" className="btn btn-secondary btn-small" disabled={!party.eligible} onClick={() => game.run((s) => startParty(s, content))}>
                {tr`🎉 Auf eine Party`}{party.eligible ? '' : ` · ${party.reason}`}
              </button>
            )}
            {showLicense && (
              <button type="button" className="btn btn-secondary btn-small" disabled={!license.eligible} onClick={() => game.run((s) => startLicense(s, content))}>
                {tr`🚗 Führerscheinprüfung ·`} {!license.eligible ? license.reason : license.cost > 0 ? formatMoney(license.cost, state) : tr`zahlen deine Eltern`}
              </button>
            )}
          </div>
        </section>
      )}

      {(mine.length > 0 || available.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎨 Hobbys`}</h3>
          {mine.length > 0 && (
            <List className="job-list">
              {mine.map(({ hobby, own, perks }) => {
                const h = own!;
                const comp = competeOption(state, content, hobby.id);
                const next = HOBBY_LEVELS[hobbyLevel(h.skill) + 1];
                return (
                  <li key={hobby.id} className="job hobby">
                    <span className="job-emoji" aria-hidden="true">{hobby.emoji}</span>
                    <div className="job-info">
                      <span className="job-title">{hobby.name} · {hobbyLevelName(h.skill)}</span>
                      <span className="muted small">
                        {tr`Können`} {h.skill}{next ? tr` · nächste Stufe „${next.name}“ ab ${next.min}` : ''}
                        {h.lastIncome ? tr` · zuletzt ${formatMoney(h.lastIncome, state)} verdient` : ''}
                        {h.wins ? tr` · ${h.wins}× gewonnen` : ''}
                      </span>
                      <div className="bond" aria-hidden="true"><span style={{ transform: `scaleX(${hobbyProgress(h.skill)})` }} /></div>
                      <span className="muted small hobby-perks">{perks.join(' · ')}</span>
                      <div className="chip-row">
                        <button type="button" className="btn btn-primary btn-small" disabled={h.practiced} onClick={() => game.run((s) => practiceHobby(s, content, hobby.id))}>{h.practiced ? tr`✅ Geübt` : tr`Üben`}</button>
                        {comp && (
                          <button type="button" className="btn btn-secondary btn-small" disabled={!comp.eligible} title={comp.reason} onClick={() => game.run((s) => competeHobby(s, content, hobby.id))}>
                            {comp.def.compete!.emoji} {comp.def.compete!.label}{comp.eligible ? ` · ${Math.round(comp.chance * 100)} %` : ` · ${comp.reason}`}
                          </button>
                        )}
                        <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.apply((s) => stopHobby(s, content, hobby.id))} aria-label={tr`${hobby.name} aufhören`}>✕</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </List>
          )}
          {available.length > 0 && (
            showHobbies ? (
              <List className="job-list">
                {available.map(({ hobby, cost, perks }) => (
                  <li key={hobby.id} className="job">
                    <span className="job-emoji" aria-hidden="true">{hobby.emoji}</span>
                    <div className="job-info">
                      <span className="job-title">{hobby.name}{cost > 0 && state.character.age >= 18 ? ` · ${formatMoney(cost, state)}${tr`/J.`}` : ''}</span>
                      <span className="muted small">{perks.join(' · ')}</span>
                    </div>
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => { setShowHobbies(false); game.run((s) => startHobby(s, content, hobby.id)); }}>{tr`Anfangen`}</button>
                  </li>
                ))}
              </List>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={() => setShowHobbies(true)}>{tr`➕ Neues Hobby (${available.length} zur Auswahl)`}</button>
            )
          )}
          <p className="muted small">{tr`Wer übt, steigt auf: Ab „Fortgeschritten“ gibt es Wettbewerbe und Kontakte, ab „Könner“ Nebeneinkommen. Ungeübt verlernt man.`}</p>
        </section>
      )}

      {(ills.length > 0 || health.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`❤️‍🩹 Gesundheit`}</h3>
          {ills.length > 0 && (
            <List className="job-list">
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
            </List>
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

      <SpiegelSection game={game} />
      <BeautySection game={game} />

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
