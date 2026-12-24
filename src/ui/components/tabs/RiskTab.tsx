import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { gamble, GAMES, gamesLeft, hasFlag, formatMoney } from '../../../life';
import { CrimeSection } from '../crime/CrimeSection';
import { PrisonSection } from '../crime/PrisonSection';
import { tr } from '../../../i18n';

/** Casino, Wetten, Straftaten und Haft (Kriminalität in components/crime). */
export function RiskTab({ game }: { game: Game }) {
  const { state } = game;
  const age = state.character.age;
  const money = state.character.money;
  const inPrison = hasFlag(state, 'inHaft');
  const stakes = [50, 500, 5_000, 50_000].filter((v) => v <= money);
  const [stake, setStake] = useState<number>(stakes[0] ?? 50);
  const left = gamesLeft(state);

  if (inPrison) return <PrisonSection game={game} />;

  return (
    <>
      {age >= 18 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎰 Glücksspiel`}</h3>
          <p className="muted small">{tr`Noch`} {left} {tr`Spiel`}{left === 1 ? '' : 'e'} {tr`dieses Jahr. Auf Dauer gewinnt die Bank.`}</p>
          {stakes.length > 0 && (
            <div className="stake" role="radiogroup" aria-label={tr`Einsatz`}>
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
          {hasFlag(state, 'spielsucht') && <p className="muted small">{tr`⚠️ Du bist spielsüchtig. Eine Therapie im Bereich „Ich“ kann helfen.`}</p>}
        </section>
      )}

      <CrimeSection game={game} />

      {age < 10 && <p className="muted small">{tr`Hier gibt es noch nichts für dich.`}</p>}
    </>
  );
}
