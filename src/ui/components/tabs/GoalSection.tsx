import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { fliegPropeller, formatMoney, GOAL_AGE, goalViews, MAX_GOALS, PROPELLER_RISIKO, propellerFlug, takeTrip, toggleGoal, tripBlocker, tripOptions, TRAVEL_AGE, type GoalView } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Sheet } from '../Sheet';

/** Lebensziele: eins bis drei auswählen, Fortschritt und nächster Schritt. Ab 18. */
export function GoalSection({ game }: { game: Game }) {
  const { state, content } = game;
  const [choosing, setChoosing] = useState(false);
  if (state.character.age < GOAL_AGE) return null;
  const goals = goalViews(state, content);
  const active = goals.filter((g) => g.active);
  const mine = [...active, ...goals.filter((g) => g.doneAge !== undefined)];
  const full = active.length >= MAX_GOALS;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🎯 Lebensziele`}</h3>
      {mine.length > 0 && <List className="job-list">{mine.map((g) => <li key={g.id} className="crime"><GoalRow goal={g} /></li>)}</List>}
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" onClick={() => setChoosing(true)}>{active.length ? tr`Ziele ändern` : tr`Ziele wählen`}</button>
      </div>
      {choosing && (
        <Sheet title={tr`🎯 Was willst du erreichen?`} onClose={() => setChoosing(false)}>
          <p className="muted small">{tr`Such dir bis zu ${MAX_GOALS} Ziele aus. Du kannst sie jederzeit ändern.`}</p>
          <List className="job-list">
            {goals.filter((g) => g.doneAge === undefined).map((g) => (
              <li key={g.id}>
                <button type="button" aria-pressed={g.active} className={`job job-button heir${g.active ? ' is-selected' : ''}`} disabled={!g.active && full} onClick={() => game.apply((s) => toggleGoal(s, g.id))}>
                  <GoalRow goal={g} />
                </button>
              </li>
            ))}
          </List>
          <button type="button" className="btn btn-primary" onClick={() => setChoosing(false)}>{tr`Fertig`}</button>
        </Sheet>
      )}
    </section>
  );
}

function GoalRow({ goal: g }: { goal: GoalView }) {
  const done = g.doneAge !== undefined;
  return (
    <span className="crime-head case-head goal-row">
      <span className="bond" aria-hidden="true"><span style={{ transform: `scaleX(${done ? 1 : g.progress})` }} /></span>
      <span className="job-emoji" aria-hidden="true">{g.emoji}</span>
      <span className="job-info">
        <span className="job-title">{g.title}</span>
        <span className="muted small">{done ? tr`Erreicht mit ${g.doneAge ?? 0}` : g.progress > 0 ? `${Math.round(g.progress * 100)} %` : tr`Noch ganz am Anfang`}</span>
      </span>
    </span>
  );
}

/** Verreisen: Knopf mit Auswahl des Landes. Dort passiert ein Erlebnis des Landes. */
export function TripButton({ game }: { game: Game }) {
  const { state } = game;
  const [open, setOpen] = useState(false);
  if (state.character.age < TRAVEL_AGE) return null;
  const blocker = tripBlocker(state);
  const rundflug = propellerFlug(state);
  return (
    <>
      <button type="button" className="btn btn-secondary btn-small" disabled={!!blocker} onClick={() => setOpen(true)}>{tr`✈️ Verreisen`}{blocker ? ` · ${blocker}` : ''}</button>
      {open && (
        <Sheet title={tr`✈️ Wohin geht es?`} onClose={() => setOpen(false)}>
          <ul className="job-list">
            <li>
              <button type="button" className="job job-button" disabled={!!rundflug.reason} onClick={() => { setOpen(false); game.run((s) => fliegPropeller(s, game.catalog)); }}>
                <span className="job-emoji" aria-hidden="true">🏝️</span>
                <span className="job-info">
                  <span className="job-title">{tr`Rundflug mit der Propellermaschine`}</span>
                  <span className="muted small">{rundflug.reason ? `${rundflug.reason} · ` : ''}{tr`${formatMoney(rundflug.cost, state)} · ${Math.round(PROPELLER_RISIKO * 100)} % Absturz, dann beginnt das Leben auf der Insel`}</span>
                </span>
              </button>
            </li>
          </ul>
          <List className="job-list">
            {tripOptions(state).map((t) => (
              <li key={t.countryId}>
                <button type="button" className="job job-button" disabled={!t.affordable} onClick={() => { setOpen(false); game.apply((s) => takeTrip(s, game.catalog, t.countryId)); }}>
                  <span className="job-emoji" aria-hidden="true">{t.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{t.name}</span>
                    <span className="muted small">{formatMoney(t.cost, state)}{t.visited ? tr` · schon besucht` : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </List>
        </Sheet>
      )}
    </>
  );
}
