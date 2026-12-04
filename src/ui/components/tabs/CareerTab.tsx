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
  workHard, formatMoney, branchExperience } from '../../../life';
import { useT } from '../../../i18n/useT';

/** Job, Aufstieg, Nebenjob und Bewerbungen. */
export function CareerTab({ game }: { game: Game }) {
  const t = useT();
  const [cat, setCat] = useState<string>('passend');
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
      : [...eligible].sort((a, b) => b.salary - a.salary);
  const pending = l.offers ?? [];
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
                  {job.employer ?? def?.title ?? ''} · {formatMoney(job.salary, state)} brutto · seit {age - job.sinceAge} J.
                </span>
                {def && def.levels.length > 1 && (
                  <span className="muted small">Stufe {(job.level ?? 0) + 1} von {def.levels.length}{ready && !ready.ok ? ` · ${ready.reason}` : ready?.ok ? ' · bereit für mehr' : ''}</span>
                )}
                <span className="bond" aria-label={`Leistung ${job.performance} von 100`}><span style={{ transform: `scaleX(${job.performance / 100})` }} /></span>
              </span>
            </div>
            <div className="chip-row">
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:hart')} onClick={() => game.run(workHard)}>💪 Reinhängen</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={done('job:gehalt')} onClick={() => game.run((s) => openRaiseTalk(s, content))}>💶 Gehaltsgespräch</button>
              <button type="button" className="btn btn-secondary btn-small" disabled={atTop || done('job:befoerderung')} onClick={() => game.run((s) => askForPromotion(s, content))}>📈 Beförderung</button>
              <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={game.quitJob}>{t('action.quitJob')}</button>
            </div>
          </div>
        </section>
      )}

      {pending.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">📬 Jobangebote</h3>
          <ul className="job-list">
            {pending.map((o) => {
              const jd = jobDef(content, o.jobId);
              return (
                <li key={o.id} className="person">
                  <div className="person-head">
                    <span className="job-emoji" aria-hidden="true">{jd?.emoji ?? '💼'}</span>
                    <span className="job-info">
                      <span className="job-title">{o.title}</span>
                      <span className="muted small">{o.employer ?? jd?.title} · {formatMoney(o.salary, state)} brutto</span>
                      <span className="muted small">{o.from ? `Über ${o.from}` : 'Angebot'} · gilt bis {o.untilAge} · ohne Bewerbungsgespräch</span>
                    </span>
                  </div>
                  <div className="chip-row">
                    <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => acceptOffer(s, content, o.id))}>✅ Annehmen</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => game.apply((s) => declineOffer(s, o.id))}>Ablehnen</button>
                  </div>
                </li>
              );
            })}
          </ul>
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
              <span>{l.sideJob.title} · {formatMoney(l.sideJob.salary, state)} im Jahr</span>
              <button type="button" className="btn btn-ghost btn-danger" onClick={() => game.apply(quitSideJob)}>Aufhören</button>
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
        <h3 className="section-title">📨 Bewerben</h3>
        {age < WORK_MIN_AGE ? (
          <p className="muted small">{t('label.noJobsYet')}</p>
        ) : (
          <>
            <div className="tabs job-cats" role="tablist" aria-label="Berufsfelder">
              <button type="button" role="tab" aria-selected={cat === 'passend'} className={`btn tab${cat === 'passend' ? ' is-active' : ''}`} onClick={() => setCat('passend')}>
                ✅ Passt ({eligible.length})
              </button>
              {branchList.length > 0 && (
                <button type="button" role="tab" aria-selected={cat === 'branche'} className={`btn tab${cat === 'branche' ? ' is-active' : ''}`} onClick={() => setCat('branche')}>
                  ⭐ Deine Branche <span className="tab-count">{branchList.filter((o) => o.eligible).length}/{branchList.length}</span>
                </button>
              )}
              {categories.map((c) => (
                <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={`btn tab${cat === c.id ? ' is-active' : ''}`} onClick={() => setCat(c.id)}>
                  {c.emoji} {c.name} <span className="tab-count">{c.open}/{c.list.length}</span>
                </button>
              ))}
            </div>
            <ul className="job-list">
              {shown.map(({ job: j, eligible: ok, reason, title, salary, chance, eduBonus, switchBonus, fastTrack }) => (
                <li key={j.id} className={`job${ok ? '' : ' is-locked'}`}>
                  <span className="job-emoji" aria-hidden="true">{j.emoji ?? '💼'}</span>
                  <div className="job-info">
                    <span className="job-title">{title}</span>
                    <span className="muted small">
                      {j.title} · {formatMoney(salary, state)}
                      {j.levels.length > 1 ? ` · bis ${formatMoney(levelSalary(state, j, j.levels.length - 1), state)}` : ''}
                      {j.talent ? ' · Talent' : ''}
                    </span>
                    {ok && (Math.abs(eduBonus ?? 0) >= 0.02 || Math.abs(switchBonus ?? 0) >= 0.02 || fastTrack) && (
                      <span className="muted small job-perks">
                        {Math.abs(eduBonus ?? 0) >= 0.02 && <span className={`scene-badge ${eduBonus! > 0 ? 'is-good' : 'is-bad'}`} title="Bildungsbonus: Abschluss, Hochschule, Note">🎓 {eduBonus! > 0 ? '+' : ''}{Math.round(eduBonus! * 100)} %</span>}
                        {Math.abs(switchBonus ?? 0) >= 0.02 && <span className={`scene-badge ${switchBonus! > 0 ? 'is-good' : 'is-bad'}`}>🔁 {switchBonus! > 0 ? '+' : ''}{Math.round(switchBonus! * 100)} % zu jetzt</span>}
                        {fastTrack && <span className="scene-badge is-good">🚀 Fast Track</span>}
                      </span>
                    )}
                    {branchYears.has(j.sector) && <span className="muted small">⭐ {Math.round(branchYears.get(j.sector)!)} J. Erfahrung in der Branche{branches.find((b) => b.sector === j.sector)?.founder ? ' (auch als Chef)' : ''}</span>}
                    {ok ? (
                      <span className="muted small"><span className={`scene-badge ${chance >= 0.6 ? 'is-good' : chance >= 0.3 ? 'is-mid' : 'is-bad'}`}>🎲 {Math.round(chance * 100)} %</span> Chance, mit Gespräch</span>
                    ) : (
                      <span className="muted small">🔒 {reason}</span>
                    )}
                  </div>
                  <button type="button" className="btn btn-primary btn-small" disabled={!ok} onClick={() => game.applyForJob(j.id)}>
                    {t('action.apply')}
                  </button>
                </li>
              ))}
            </ul>
            {job && <p className="muted small">{job.performance >= 60 ? '🔁 Deine Leistung ist gut: Ein Wechsel bringt dir eine Prämie obendrauf, und Kontakte, Alumni und Headhunter wollen dich abwerben.' : '🔁 Mit Leistung ab 60 bringt ein Wechsel eine Prämie, und andere Firmen versuchen dich abzuwerben.'}</p>}
            {cat === 'branche' && <p className="muted small">Erfahrung aus Jobs und eigenen Firmen zählt bei der Bewerbung: bessere Chance und höhere Einstiegsstufe. Headhunter aus diesen Branchen melden sich ab und zu.</p>}
            {shown.length === 0 && <p className="muted small">{cat === 'passend' ? 'Gerade passt kein Job. Schau in die Berufsfelder: Dort steht, was dir noch fehlt.' : 'In diesem Feld gibt es nichts.'}</p>}
            <p className="muted small">Die Chance gilt bei einem durchschnittlichen Gespräch. Gute Antworten im Bewerbungsgespräch heben sie deutlich.</p>
          </>
        )}
      </section>
    </>
  );
}
