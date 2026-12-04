import type { Game } from '../../../app/useGame';
import { buyCar, buyHome, carOffers, homeOffers, invest, life, netWorth, sellCar, sellHome, withdraw, formatMoney } from '../../../life';

/** Geldübersicht, Geldanlagen, Autos und Immobilien. */
export function AssetsTab({ game }: { game: Game }) {
  const { state, content } = game;
  const l = life(state);
  const money = state.character.money;
  const a = l.assets ?? { cars: [], homes: [], investments: [], nextId: 1 };
  const adult = state.character.age >= 18;
  const cars = adult ? carOffers(state, content) : [];
  const homes = adult ? homeOffers(state, content) : [];
  const steps = [1_000, 10_000, Math.floor(money / 2)].filter((v, i, arr) => v >= 100 && v <= money && arr.indexOf(v) === i);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">💶 Finanzen</h3>
        <div className="row"><span>Kontostand</span><strong>{formatMoney(money, state)}</strong></div>
        <div className="row"><span>Vermögen gesamt</span><strong>{formatMoney(netWorth(state), state)}</strong></div>
        {l.lastYear && (
          <>
            <div className="row"><span className="muted">Einnahmen letztes Jahr (netto)</span><span>{formatMoney(l.lastYear.income, state)}</span></div>
            <div className="row"><span className="muted">Ausgaben letztes Jahr</span><span>{formatMoney(l.lastYear.expenses, state)}</span></div>
          </>
        )}
        {money < 0 && <p className="muted small">Du hast Schulden. Darauf fallen jedes Jahr Zinsen an.</p>}
      </section>

      {adult && (
        <section className="activity-section">
          <h3 className="section-title">📈 Geld anlegen</h3>
          <ul className="job-list">
            {content.assets.investments.map((inv) => {
              const held = a.investments.find((h) => h.id === inv.id)?.value ?? 0;
              return (
                <li key={inv.id} className="person">
                  <div className="person-head">
                    <span className="job-emoji" aria-hidden="true">{inv.emoji}</span>
                    <span className="job-info">
                      <span className="job-title">{inv.name}</span>
                      <span className="muted small">{held > 0 ? `Angelegt: ${formatMoney(held, state)}` : riskLabel(inv.sd)}</span>
                    </span>
                  </div>
                  <div className="chip-row">
                    {steps.map((v) => (
                      <button key={v} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => invest(s, content, inv.id, v))}>+ {formatMoney(v, state)}</button>
                    ))}
                    {held > 0 && (
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => withdraw(s, content, inv.id))}>Alles abziehen</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {adult && (
        <section className="activity-section">
          <h3 className="section-title">🚗 Autos</h3>
          {a.cars.length > 0 && (
            <ul className="job-list">
              {a.cars.map((c) => (
                <li key={c.uid} className="job">
                  <span className="job-emoji" aria-hidden="true">{content.assets.cars.find((d) => d.id === c.id)?.emoji ?? '🚗'}</span>
                  <div className="job-info">
                    <span className="job-title">{c.name}</span>
                    <span className="muted small">Wert {formatMoney(c.value, state)}{c.loan > 0 ? ` · Kredit ${formatMoney(c.loan, state)}` : ''}</span>
                  </div>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => sellCar(s, c.uid))}>Verkaufen</button>
                </li>
              ))}
            </ul>
          )}
          <div className="chip-row">
            {cars.map(({ car, price, eligible, cash }) => (
              <button key={car.id} type="button" className="btn btn-secondary btn-small" disabled={!eligible} onClick={() => game.run((s) => buyCar(s, content, car.id))}>
                {car.emoji} {car.name} · {formatMoney(price, state)}{eligible && !cash ? ' (Kredit)' : ''}
              </button>
            ))}
          </div>
        </section>
      )}

      {adult && (
        <section className="activity-section">
          <h3 className="section-title">🏠 Immobilien</h3>
          {a.homes.length > 0 && (
            <ul className="job-list">
              {a.homes.map((h) => (
                <li key={h.uid} className="job">
                  <span className="job-emoji" aria-hidden="true">{content.assets.homes.find((d) => d.id === h.id)?.emoji ?? '🏠'}</span>
                  <div className="job-info">
                    <span className="job-title">{h.name}</span>
                    <span className="muted small">
                      Wert {formatMoney(h.value, state)}{h.debt > 0 ? ` · Restschuld ${formatMoney(h.debt, state)}` : ' · abbezahlt'}{h.rentIncome > 0 ? ` · Miete ${formatMoney(h.rentIncome, state)}/J.` : ''}
                    </span>
                  </div>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => sellHome(s, h.uid))}>Verkaufen</button>
                </li>
              ))}
            </ul>
          )}
          <ul className="job-list">
            {homes.map(({ home, price, down, payment, cash, eligible, reason }) => (
              <li key={home.id} className="job">
                <span className="job-emoji" aria-hidden="true">{home.emoji}</span>
                <div className="job-info">
                  <span className="job-title">{home.name} · {formatMoney(price, state)}</span>
                  <span className="muted small">{eligible ? (cash ? 'Bar bezahlbar' : `Eigenkapital ${formatMoney(down, state)} · Rate ${formatMoney(payment, state)}/J.`) : reason}</span>
                </div>
                <button type="button" className="btn btn-primary btn-small" disabled={!eligible} onClick={() => game.run((s) => buyHome(s, content, home.id))}>Kaufen</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!adult && <p className="muted small">Autos, Wohnungen und Geldanlagen gibt es ab 18.</p>}
    </>
  );
}

function riskLabel(sd: number): string {
  if (sd < 0.02) return 'Sicher, kaum Rendite';
  if (sd < 0.1) return 'Wenig Schwankung';
  if (sd < 0.2) return 'Mittleres Risiko';
  return 'Hohes Risiko';
}
