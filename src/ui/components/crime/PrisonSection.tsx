import type { Game } from '../../../app/useGame';
import {
  chooseFaction,
  doPrisonAction,
  factionOptions,
  justiceRule,
  life,
  paroleOption,
  prisonActions,
  prisonRemaining,
  startEscape,
  startParole,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';

const PREP_LABEL = [tr`Noch kein Plan`, tr`Wachwechsel notiert`, tr`Werkzeug besorgt`, tr`Fluchtweg steht`];

/** Haftalltag: Aktionen, Fraktionen, Anhörung und Ausbruch. */
export function PrisonSection({ game }: { game: Game }) {
  const { state, content } = game;
  const l = life(state);
  const rest = prisonRemaining(state);
  const rule = justiceRule(state);
  const conduct = l.vars?.fuehrung ?? 0;
  const prison = l.justice?.prison;
  const parole = paroleOption(state);
  const actions = prisonActions(state);
  const factions = factionOptions(state, content);
  const factionUsed = l.actionsThisYear.includes('haft:fraktion');
  const prep = prison?.prep ?? 0;

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">🔒 {rule.prison}</h3>
        <div className="row"><span>{tr`Bis zur Entlassung`}</span><strong>{rest} {tr`Jahr`}{rest === 1 ? '' : 'e'}</strong></div>
        <div className="row"><span>{tr`Führung`}</span><strong>{conduct > 0 ? tr`👍 gut (+${conduct})` : conduct < 0 ? tr`👎 schlecht (${conduct})` : tr`😐 unauffällig`}</strong></div>
        <p className="muted small">{tr`Vorzeitige Entlassung ist hier ab`} {Math.round(rule.release * 100)} {tr`% der Strafe möglich.`}</p>
        <div className="chip-row">
          <button type="button" className="btn btn-primary btn-small" disabled={!parole.eligible} onClick={() => game.run((s) => startParole(s, content))}>
            {tr`📋 Anhörung beantragen`}
          </button>
        </div>
        {!parole.eligible && parole.reason && <p className="muted small">{parole.reason}</p>}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🗓️ Dein Jahr hinter Gittern`}</h3>
        <List className="job-list">
          {actions.filter((a) => a.action.id !== 'vorbereiten').map(({ action, eligible, reason }) => (
            <li key={action.id} className={`job${eligible ? '' : ' is-locked'}`}>
              <span className="job-emoji" aria-hidden="true">{action.emoji}</span>
              <div className="job-info">
                <span className="job-title">{action.label}</span>
                <span className="muted small">{eligible ? action.hint : reason}</span>
              </div>
              <button type="button" className="btn btn-ghost btn-small" disabled={!eligible} onClick={() => game.run((s) => doPrisonAction(s, action.id))}>{tr`Los`}</button>
            </li>
          ))}
        </List>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🤝 Gruppen im Haus`}</h3>
        <List className="job-list">
          {factions.map(({ faction, joined }) => (
            <li key={faction.id} className="job">
              <span className="job-emoji" aria-hidden="true">{faction.emoji}</span>
              <div className="job-info">
                <span className="job-title">{faction.name}{joined ? tr` · dabei` : ''}</span>
                <span className="muted small">{faction.desc}</span>
              </div>
              <button type="button" className="btn btn-ghost btn-small" disabled={factionUsed} onClick={() => game.run((s) => chooseFaction(s, content, joined ? null : faction.id))}>
                {joined ? tr`Verlassen` : tr`Anschließen`}
              </button>
            </li>
          ))}
        </List>
        <p className="muted small">{tr`Ohne Gruppe bist du allein, wenn es im Hof Ärger gibt. Mit Gruppe leidet oft die Führungsakte.`}</p>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🪢 Ausbruch`}</h3>
        <div className="row"><span>{tr`Vorbereitung`}</span><strong>{PREP_LABEL[prep]}</strong></div>
        <div className="bond" aria-hidden="true"><span style={{ transform: `scaleX(${prep / 3})` }} /></div>
        <div className="chip-row">
          {actions.filter((a) => a.action.id === 'vorbereiten').map(({ action, eligible }) => (
            <button key={action.id} type="button" className="btn btn-secondary btn-small" disabled={!eligible} onClick={() => game.run((s) => doPrisonAction(s, action.id))}>
              {tr`🗺️ Vorbereiten`}
            </button>
          ))}
          <button type="button" className="btn btn-secondary btn-small btn-danger" disabled={l.actionsThisYear.includes('ausbruch')} onClick={() => game.run((s) => startEscape(s, content))}>
            {tr`🏃 Ausbruch wagen`}
          </button>
        </div>
        <p className="muted small">{tr`Jede Stufe Vorbereitung erhöht die Fluchtchance. Ein gescheiterter Ausbruch bringt zwei Jahre mehr. Wer flieht, wird gesucht.`}</p>
      </section>
    </>
  );
}
