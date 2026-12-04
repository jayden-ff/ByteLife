import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { startEscape, commitCrime, crimeOptions, gamble, GAMES, gamesLeft, hasFlag, life, prisonRemaining, formatMoney } from '../../../life';

/** Casino, Wetten, Straftaten und Haft. */
export function RiskTab({ game }: { game: Game }) {
  const { state, content } = game;
  const l = life(state);
  const age = state.character.age;
  const money = state.character.money;
  const inPrison = hasFlag(state, 'inHaft');
  const stakes = [50, 500, 5_000, 50_000].filter((v) => v <= money);
  const [stake, setStake] = useState<number>(stakes[0] ?? 50);
  const left = gamesLeft(state);
  const crimes = crimeOptions(state, content).filter((o) => age >= o.crime.minAge && (!o.crime.needsJob || l.job));

  if (inPrison) {
    const rest = prisonRemaining(state);
    return (
      <section className="activity-section">
        <h3 className="section-title">🔒 Haft</h3>
        <p>Noch {rest} Jahr{rest === 1 ? '' : 'e'} bis zur Entlassung. Gute Führung kann die Zeit verkürzen.</p>
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small btn-danger" disabled={l.actionsThisYear.includes('ausbruch')} onClick={() => game.run((s) => startEscape(s, content))}>
            🪢 Ausbruch wagen
          </button>
        </div>
        <p className="muted small">Ein gescheiterter Ausbruch bringt zwei Jahre mehr.</p>
      </section>
    );
  }

  return (
    <>
      {age >= 18 && (
        <section className="activity-section">
          <h3 className="section-title">🎰 Glücksspiel</h3>
          <p className="muted small">Noch {left} Spiel{left === 1 ? '' : 'e'} dieses Jahr. Auf Dauer gewinnt die Bank.</p>
          {stakes.length > 0 && (
            <div className="stake" role="radiogroup" aria-label="Einsatz">
              {stakes.map((v) => (
                <button key={v} type="button" role="radio" aria-checked={stake === v} className={`btn tab${stake === v ? ' is-active' : ''}`} onClick={() => setStake(v)}>
                  {formatMoney(v, state)}
                </button>
              ))}
            </div>
          )}
          <div className="chip-row">
            {GAMES.map((g) => (
              <button key={g.id} type="button" className="btn btn-secondary btn-small" disabled={left <= 0 || (!g.fixedStake && stake > money)} onClick={() => game.run((s) => gamble(s, g.id, stake))}>
                {g.emoji} {g.label}
              </button>
            ))}
          </div>
          {hasFlag(state, 'spielsucht') && <p className="muted small">⚠️ Du bist spielsüchtig. Eine Therapie im Reiter „Du“ kann helfen.</p>}
        </section>
      )}

      {crimes.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">🕶️ Kriminalität</h3>
          <ul className="job-list">
            {crimes.map(({ crime, eligible, reason }) => (
              <li key={crime.id} className="job">
                <span className="job-emoji" aria-hidden="true">{crime.emoji}</span>
                <div className="job-info">
                  <span className="job-title">{crime.name}</span>
                  <span className="muted small">{eligible ? severityLabel(crime.severity) : reason}</span>
                </div>
                <button type="button" className="btn btn-ghost btn-danger btn-small" disabled={!eligible} onClick={() => game.run((s) => commitCrime(s, content, crime.id, { trial: true }))}>Tun</button>
              </li>
            ))}
          </ul>
          <p className="muted small">Wer erwischt wird, kommt vor Gericht. Dort zählen Anwalt, Aussage und Auftreten.</p>
          {(hasFlag(state, 'vorbestraft') || hasFlag(state, 'bewaehrung')) && (
            <p className="muted small">{hasFlag(state, 'bewaehrung') ? '⚖️ Du stehst unter Bewährung.' : '📁 Du bist vorbestraft. Das schreckt manche Arbeitgeber ab.'}</p>
          )}
        </section>
      )}

      {age < 10 && <p className="muted small">Hier gibt es noch nichts für dich.</p>}
    </>
  );
}

function severityLabel(s: number): string {
  if (s <= 1) return 'Kleines Risiko, kleine Strafe';
  if (s === 2) return 'Bei Erwischen droht eine Geldstrafe';
  if (s === 3) return 'Kann Haft bedeuten';
  return 'Lange Haft möglich';
}
