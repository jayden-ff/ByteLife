import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  applyMilitary,
  formatMoney,
  MILITARY_BRANCHES,
  militaryAction,
  militaryActions,
  militaryEntries,
  militaryView,
  monate,
  shortService,
  startShortService,
  type MilitaryView,
} from '../../../life';
import { ChanceBar } from '../charts/LineChart';
import { tr } from '../../../i18n';
import { List } from '../List';

const pct = (x: number) => Math.round(x * 100);
const SERVICE: Record<string, string> = {
  wehrdienst: tr`Wehrdienst`,
  zeit: tr`Zeitsoldat/in`,
  beruf: tr`Berufssoldat/in`,
  zivildienst: tr`Zivildienst`,
};
const WEHRPFLICHT: Record<string, string> = {
  gedient: tr`✅ Gedient`,
  zivildienst: tr`🤝 Zivildienst geleistet`,
  zurueckgestellt: tr`⏳ Zurückgestellt`,
  befreit: tr`🥇 Befreit`,
  untauglich: tr`🩺 Untauglich`,
  freigekauft: tr`💰 Freigekauft`,
  nicht_gezogen: tr`⚫ Nicht gezogen`,
  kein_interesse: tr`🙅 Kein Interesse angegeben`,
  registriert: tr`📋 Registriert`,
  gezogen: tr`📨 Eingezogen`,
};

/** Militär: Wehrpflicht des Landes, Bewerbung, Ränge, Einsätze, Lehrgänge, Orden. */
export function MilitaryTab({ game }: { game: Game }) {
  const { state } = game;
  const view = militaryView(state);
  const c = view.country;
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">🎖️ {c.force}</h3>
        <p className="muted small">{c.info}</p>
        {view.wehrpflicht && WEHRPFLICHT[view.wehrpflicht.status] && (
          <div className="row"><span className="muted small">{tr`Wehrpflicht`}</span><span className="small">{WEHRPFLICHT[view.wehrpflicht.status]}</span></div>
        )}
      </section>
      {view.data && view.data.service !== 'zivildienst' && <ServiceCard game={game} view={view} />}
      {!view.active && <Join game={game} />}
    </>
  );
}

function ServiceCard({ game, view }: { game: Game; view: MilitaryView }) {
  const { state, content } = game;
  const ml = view.data!;
  const [showAll, setShowAll] = useState(false);
  const actions = militaryActions(state);
  const missions = [...view.missions].reverse();
  const shownMissions = showAll ? missions : missions.slice(0, 4);
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{view.active ? tr`🪖 Dein Dienst` : tr`🎖️ Deine Dienstzeit`}</h3>
        <div className="person">
          <div className="person-head">
            <span className="job-emoji" aria-hidden="true">{view.rankEmoji}</span>
            <span className="job-info">
              <span className="job-title">{view.rank}{view.branch ? ` · ${view.branch.emoji} ${view.branch.name}` : ''}</span>
              <span className="muted small">
                {ml.shortName ?? SERVICE[ml.service]}
                {view.active ? tr` · ${formatMoney(view.salary, state)} brutto` : ml.endAge ? tr` · bis ${ml.endAge}` : ''}
                {view.active && view.yearsLeft > 0 ? (ml.service === 'beruf' ? tr` · Pension in ${view.yearsLeft} J.` : tr` · noch ${view.yearsLeft} J.`) : ''}
              </span>
              {ml.study && <span className="muted small">{tr`🎓 Studium an der Universität der Streitkräfte bis ${ml.study.untilAge}`}</span>}
              {view.active && view.nextRank && (
                <span className="muted small">
                  {tr`Nächster Rang: ${view.nextRank.name}`}
                  {view.nextRank.yearsLeft > 0 ? tr` · frühestens in ${view.nextRank.yearsLeft} J.` : ''}
                  {ml.merit < view.nextRank.merit ? tr` · Beurteilung ab ${view.nextRank.merit}` : ''}
                  {view.nextRank.course && !view.nextRank.courseDone ? tr` · Lehrgang: ${view.nextRank.course}` : ''}
                </span>
              )}
            </span>
          </div>
          {view.active && (
            <span className="job-info">
              <span className="muted small">📋 {tr`Beurteilung`} · {ml.merit}</span>
              <span className="bond" aria-label={tr`Beurteilung ${ml.merit} von 100`}><span style={{ transform: `scaleX(${ml.merit / 100})` }} /></span>
            </span>
          )}
          {view.ladder.length > 1 && (
            <div className={`ladder${view.ladder.length > 7 ? ' is-dense' : ''}`} aria-label={tr`Ränge`}>
              {view.ladder.map((r, i) => (
                <span key={`${r.name}-${i}`} className={`ladder-step${r.reached ? ' is-reached' : ''}${r.current ? ' is-current' : ''}`} title={r.name} aria-label={r.name}>{r.emoji}</span>
              ))}
            </div>
          )}
        </div>
      </section>

      {actions.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`⚡ Einsätze und Lehrgänge`}</h3>
          <List className="job-list">
            {actions.map((a) => (
              <li key={a.id} className="job">
                <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{a.label}</span>
                  <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
                  {a.chance !== undefined && a.enabled && <ChanceBar percent={pct(a.chance)} label={tr`Chance`} />}
                </span>
                <button
                  type="button"
                  className={`btn btn-small ${a.id === 'entlassung' ? 'btn-ghost btn-danger' : 'btn-secondary'}`}
                  disabled={!a.enabled}
                  onClick={() => (a.id !== 'entlassung' || window.confirm(tr`Wirklich aus dem Dienst ausscheiden?`)) && game.run((s) => militaryAction(s, content, a.id))}
                >
                  {tr`Los`}
                </button>
              </li>
            ))}
          </List>
        </section>
      )}

      {view.medals.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎖️ Orden und Abzeichen`} · {view.medals.length}</h3>
          <div className="medal-grid">
            {view.medals.map((m, i) => (
              <span key={m.id} className={`medal${m.kind === 'abzeichen' ? ' is-badge' : ''}`} title={`${m.name}: ${m.desc}`} aria-label={m.name} style={{ animationDelay: `${i * 40}ms` }}>{m.emoji}</span>
            ))}
          </div>
          <ul className="perk-list">
            {view.medals.map((m) => <li key={m.id} className="muted small">{m.emoji} {m.name}</li>)}
          </ul>
        </section>
      )}

      {missions.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🌍 Einsätze`} · {missions.length}</h3>
          <ul className="perk-list">
            {shownMissions.map((m, i) => (
              <li key={`${m.id}-${m.age}-${i}`} className="small">
                {m.emoji} {m.name} <span className="muted">({m.age}){m.outcome === 'verwundet' ? tr` · verwundet` : m.outcome === 'held' ? tr` · ausgezeichnet` : m.outcome === 'gefecht' ? tr` · unter Beschuss` : ''}</span>
              </li>
            ))}
          </ul>
          {missions.length > shownMissions.length && <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowAll(true)}>{tr`Alle zeigen`}</button>}
        </section>
      )}
    </>
  );
}

function Join({ game }: { game: Game }) {
  const { state, content } = game;
  const entries = militaryEntries(state);
  const short = shortService(state);
  const branches = MILITARY_BRANCHES.filter((b) => !b.hidden);
  const [branch, setBranch] = useState(branches[0]?.id ?? 'heer');
  const chosen = branches.find((b) => b.id === branch);
  return (
    <>
      {short && (
        <section className="activity-section">
          <h3 className="section-title">🪖 {short.name}</h3>
          <div className="job">
            <span className="job-emoji" aria-hidden="true">🪖</span>
            <span className="job-info">
              <span className="job-title">{tr`${monate(short.months)} reinschnuppern`}</span>
              <span className="muted small">{short.reason ?? tr`Grundausbildung, Sold, Führerschein-Chance. Danach kannst du verlängern oder gehen.`}</span>
            </span>
            <button type="button" className="btn btn-secondary btn-small" disabled={!!short.reason} onClick={() => game.run(startShortService)}>{tr`Los`}</button>
          </div>
        </section>
      )}
      <section className="activity-section">
        <h3 className="section-title">{tr`📝 Bewerben`}</h3>
        <p className="muted small">{tr`Wähle Teilstreitkraft und Laufbahn. Danach folgt das Auswahlverfahren.`}</p>
        <div className="chip-row" role="radiogroup" aria-label={tr`Teilstreitkraft`}>
          {branches.map((b) => (
            <button key={b.id} type="button" role="radio" aria-checked={b.id === branch} className="chip" onClick={() => setBranch(b.id)}>{b.emoji} {b.name}</button>
          ))}
        </div>
        {chosen && <p className="muted small">{chosen.desc}</p>}
        <List className="job-list">
          {entries.map((e) => (
            <li key={e.track.id} className="job">
              <span className="job-emoji" aria-hidden="true">{e.track.emoji}</span>
              <span className="job-info">
                <span className="job-title">{e.track.name}</span>
                <span className="muted small">{e.eligible ? e.track.desc : e.reason}</span>
                {e.eligible && <ChanceBar percent={pct(e.chance)} label={tr`Grundchance`} />}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={!e.eligible}
                onClick={() => game.run((s) => applyMilitary(s, content, e.track.id, branch))}
              >
                {tr`Bewerben`}
              </button>
            </li>
          ))}
        </List>
      </section>
    </>
  );
}
