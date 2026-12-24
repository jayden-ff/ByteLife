import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  acceptOffer,
  declineOffer,
  levelSalary,
  openRaiseTalk,
  askForPromotion,
  canRetire,
  jobDef,
  jobOffers,
  life,
  promotionReady,
  quitSideJob,
  sideJobOffers,
  takeSideJob,
  WORK_MIN_AGE,
  workHard, formatMoney, branchExperience, ownCareer } from '../../../life';
import { useT } from '../../../i18n/useT';
import { tr } from '../../../i18n';
import { List } from '../List';
import { IchAls } from '../../panorama/Bildchen';

/** Job, Aufstieg, Nebenjob und Bewerbungen. */
export function CareerTab({ game }: { game: Game }) {
  const t = useT();
  const [cat, setCat] = useState<string>('passend');
  const [showBasic, setShowBasic] = useState(false);
  const { state, content } = game;
  const l = life(state);
  const age = state.character.age;
  const job = l.job;
  const def = job ? jobDef(content, job.id) : undefined;
  const employer = job?.employerId ? content.employers.find((e) => e.id === job.employerId) : undefined;
  const done = (id: string) => l.actionsThisYear.includes(id);
  const ready = job ? promotionReady(state, content) : null;
  const atTop = !def || (job?.level ?? 0) >= def.levels.length - 1;
  // Profisport, Militär und Zivildienst laufen über eigene Reiter.
  const managed = job ? ownCareer(job.id) : undefined;
  const offers = age >= WORK_MIN_AGE ? jobOffers(state, content) : [];
  const eligible = offers.filter((o) => o.eligible);
  const categories = (content.jobCategories ?? []).map((c) => {
    const list = offers.filter((o) => c.sectors.includes(o.job.sector));
    return { ...c, list, open: list.filter((o) => o.eligible).length };
  });
  // Branchen, in denen du gearbeitet oder eine Firma geführt hast.
  const branches = age >= WORK_MIN_AGE ? branchExperience(state, content) : [];
  const branchYears = new Map(branches.map((b) => [b.sector, b.years]));
  const branchList = offers.filter((o) => branchYears.has(o.job.sector));
  const current = categories.find((c) => c.id === cat);
  const shown = cat === 'branche'
    ? [...branchList].sort((a, b) => Number(b.eligible) - Number(a.eligible) || (branchYears.get(b.job.sector) ?? 0) - (branchYears.get(a.job.sector) ?? 0) || b.chance - a.chance)
    : current
      ? [...current.list].sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.chance - a.chance)
      : [...eligible].filter((o) => showBasic || !o.belowQualification).sort((a, b) => Number(!!a.belowQualification) - Number(!!b.belowQualification) || b.salary - a.salary);
  const hiddenBasic = cat === 'passend' && !showBasic ? eligible.filter((o) => o.belowQualification).length : 0;
  const pending = l.offers ?? [];
  const sideJobs = !job && age >= 13 ? sideJobOffers(state, content).filter((o) => o.eligible) : [];

  return (
    <>
      {job && (
        <section className="activity-section">
          <h3 className="section-title">{tr`💼 Dein Job`}</h3>
          <div className="person">
            <div className="person-head">
              <IchAls state={state} beruf={job.title} sektor={def?.sector} emoji={employer?.emoji ?? def?.emoji ?? '💼'} />
              <span className="job-info">
                <span className="job-title">{job.title}</span>
                <span className="muted small">
                  {job.employer ?? def?.title ?? ''} · {formatMoney(job.salary, state)} {tr`brutto · seit`} {age - job.sinceAge} {tr`J.`}
                </span>
                {!managed && def && def.levels.length > 1 && (
                  <span className="muted small">{tr`Stufe`} {(job.level ?? 0) + 1} {tr`von`} {def.levels.length}{ready && !ready.ok ? ` · ${ready.reason}` : ready?.ok ? tr` · bereit für mehr` : ''}</span>
                )}
                <span className="bond" aria-label={tr`Leistung ${job.performance} von 100`}><span style={{ transform: `scaleX(${job.performance / 100})` }} /></span>
              </span>
            </div>
            {managed ? (
              <p className="muted small">{managed.reason()}</p>
            ) : (
            <div className="chip-row">
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:hart')} onClick={() => game.run(workHard)}>{tr`💪 Reinhängen`}</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:gehalt')} onClick={() => game.run((s) => openRaiseTalk(s, content))}>{tr`💶 Gehaltsgespräch`}</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={atTop || done('job:befoerderung')} onClick={() => game.run((s) => askForPromotion(s, content))}>{tr`📈 Beförderung`}</button>
              <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={game.quitJob}>{t('action.quitJob')}</button>
            </div>
            )}
          </div>
        </section>
      )}

      {pending.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📬 Jobangebote`}</h3>
          <List className="job-list">
            {pending.map((o) => {
              const jd = jobDef(content, o.jobId);
              return (
                <li key={o.id} className="person">
                  <div className="person-head">
                    <IchAls state={state} beruf={o.title} sektor={jd?.sector} emoji={jd?.emoji ?? '💼'} />
                    <span className="job-info">
                      <span className="job-title">{o.title}</span>
                      <span className="muted small">{o.employer ?? jd?.title} · {formatMoney(o.salary, state)} {tr`brutto`}</span>
                      <span className="muted small">{o.from ? tr`Über ${o.from}` : tr`Angebot`} {tr`· gilt bis`} {o.untilAge} {tr`· ohne Bewerbungsgespräch`}</span>
                    </span>
                  </div>
                  <div className="chip-row">
                    <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => acceptOffer(s, content, o.id))}>{tr`✅ Annehmen`}</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => game.apply((s) => declineOffer(s, o.id))}>{tr`Ablehnen`}</button>
                  </div>
                </li>
              );
            })}
          </List>
        </section>
      )}

      {canRetire(state) && (
        <section className="activity-section">
          <div className="row">
            <span>{tr`🏖️ Du kannst in Rente gehen`}{age < 67 ? tr` (mit Abschlag)` : ''}.</span>
            <button type="button" className="btn btn-ghost" onClick={game.retire}>{t('action.retire')}</button>
          </div>
        </section>
      )}

      {(l.sideJob || sideJobs.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🧃 Nebenjob`}</h3>
          {l.sideJob && (
            <div className="row">
              <span>{l.sideJob.title} · {formatMoney(l.sideJob.salary, state)} {tr`im Jahr`}</span>
              <button type="button" className="btn btn-ghost btn-danger" onClick={() => game.apply(quitSideJob)}>{tr`Aufhören`}</button>
            </div>
          )}
          {!l.sideJob && (
            <div className="chip-row">
              {sideJobs.map(({ job: sj }) => (
                <button key={sj.id} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => takeSideJob(s, content, sj.id))}>
                  {sj.emoji ?? '🧃'} {sj.title} · {formatMoney(sj.salary, state)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`📨 Bewerben`}</h3>
        {age < WORK_MIN_AGE ? (
          <p className="muted small">{t('label.noJobsYet')}</p>
        ) : (
          <>
            <div className="tabs job-cats" role="tablist" aria-label={tr`Berufsfelder`}>
              <button type="button" role="tab" aria-selected={cat === 'passend'} className={`btn tab${cat === 'passend' ? ' is-active' : ''}`} onClick={() => setCat('passend')}>
                {tr`✅ Passt (`}{eligible.filter((o) => showBasic || !o.belowQualification).length})
              </button>
              {branchList.length > 0 && (
                <button type="button" role="tab" aria-selected={cat === 'branche'} className={`btn tab${cat === 'branche' ? ' is-active' : ''}`} onClick={() => setCat('branche')}>
                  {tr`⭐ Deine Branche`} <span className="tab-count">{branchList.filter((o) => o.eligible).length}/{branchList.length}</span>
                </button>
              )}
              {categories.map((c) => (
                <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={`btn tab${cat === c.id ? ' is-active' : ''}`} onClick={() => setCat(c.id)}>
                  {c.emoji} {c.name} <span className="tab-count">{c.open}/{c.list.length}</span>
                </button>
              ))}
            </div>
            <List className="job-list">
              {shown.map(({ job: j, eligible: ok, reason, title, salary, chance, eduBonus, switchBonus, fastTrack }) => (
                <li key={j.id} className={`job${ok ? '' : ' is-locked'}`}>
                  <IchAls state={state} beruf={title} sektor={j.sector} emoji={j.emoji ?? '💼'} />
                  <div className="job-info">
                    <span className="job-title">{title}</span>
                    <span className="muted small">
                      {j.title} · {formatMoney(salary, state)}
                      {j.levels.length > 1 ? tr` · bis ${formatMoney(levelSalary(state, j, j.levels.length - 1), state)}` : ''}
                      {j.talent ? tr` · Talent` : ''}
                    </span>
                    {ok && (Math.abs(eduBonus ?? 0) >= 0.02 || Math.abs(switchBonus ?? 0) >= 0.02 || fastTrack) && (
                      <span className="muted small job-perks">
                        {Math.abs(eduBonus ?? 0) >= 0.02 && <span className={`scene-badge ${eduBonus! > 0 ? 'is-good' : 'is-bad'}`} title={tr`Bildungsbonus: Abschluss, Hochschule, Note`}>🎓 {eduBonus! > 0 ? '+' : ''}{Math.round(eduBonus! * 100)} %</span>}
                        {Math.abs(switchBonus ?? 0) >= 0.02 && <span className={`scene-badge ${switchBonus! > 0 ? 'is-good' : 'is-bad'}`}>🔁 {switchBonus! > 0 ? '+' : ''}{Math.round(switchBonus! * 100)} {tr`% zu jetzt`}</span>}
                        {fastTrack && <span className="scene-badge is-good">{tr`🚀 Fast Track`}</span>}
                      </span>
                    )}
                    {branchYears.has(j.sector) && <span className="muted small">⭐ {Math.round(branchYears.get(j.sector)!)} {tr`J. Erfahrung in der Branche`}{branches.find((b) => b.sector === j.sector)?.founder ? tr` (auch als Chef)` : ''}</span>}
                    {ok ? (
                      <span className="muted small"><span className={`scene-badge ${chance >= 0.6 ? 'is-good' : chance >= 0.3 ? 'is-mid' : 'is-bad'}`}>🎲 {Math.round(chance * 100)} %</span> {tr`Chance, mit Gespräch`}</span>
                    ) : (
                      <span className="muted small">🔒 {reason}</span>
                    )}
                  </div>
                  <button type="button" className="btn btn-primary btn-small" disabled={!ok} onClick={() => game.applyForJob(j.id)}>
                    {t('action.apply')}
                  </button>
                </li>
              ))}
            </List>
            {hiddenBasic > 0 && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowBasic(true)}>
                {tr`🧹 Auch ${hiddenBasic} Aushilfsjobs ohne Abschluss zeigen`}
              </button>
            )}
            {job && <p className="muted small">{job.performance >= 60 ? tr`🔁 Deine Leistung ist gut: Ein Wechsel bringt dir eine Prämie obendrauf, und Kontakte, Alumni und Headhunter wollen dich abwerben.` : tr`🔁 Mit Leistung ab 60 bringt ein Wechsel eine Prämie, und andere Firmen versuchen dich abzuwerben.`}</p>}
            {cat === 'branche' && <p className="muted small">{tr`Erfahrung aus Jobs und eigenen Firmen zählt bei der Bewerbung: bessere Chance und höhere Einstiegsstufe. Headhunter aus diesen Branchen melden sich ab und zu.`}</p>}
            {shown.length === 0 && <p className="muted small">{cat === 'passend' ? tr`Gerade passt kein Job. Schau in die Berufsfelder: Dort steht, was dir noch fehlt.` : tr`In diesem Feld gibt es nichts.`}</p>}
            <p className="muted small">{tr`Die Chance gilt bei einem durchschnittlichen Gespräch. Gute Antworten im Bewerbungsgespräch heben sie deutlich.`}</p>
          </>
        )}
      </section>
    </>
  );
}
