import type { Game } from '../../../app/useGame';
import { buyCar, carOffers, life, netWorth, sellCar, formatMoney, worthSeries } from '../../../life';
import { LineChart } from '../charts/LineChart';

/** Geldübersicht, Geldanlagen, Autos und Immobilien. */
export function AssetsTab({ game }: { game: Game }) {
  const { state, content } = game;
  const l = life(state);
  const money = state.character.money;
  const a = l.assets ?? { cars: [], homes: [], investments: [], nextId: 1 };
  const adult = state.character.age >= 18;
  const cars = adult ? carOffers(state, content) : [];
  const worth = worthSeries(state);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">💶 Finanzen</h3>
        <div className="row"><span>Kontostand</span><strong>{formatMoney(money, state)}</strong></div>
        <div className="row"><span>Vermögen gesamt (mit Depot, Firma, Besitz)</span><strong>{formatMoney(netWorth(state), state)}</strong></div>
        {l.lastYear && (
          <>
            <div className="row"><span className="muted">Einnahmen letztes Jahr (netto)</span><span>{formatMoney(l.lastYear.income, state)}</span></div>
            <div className="row"><span className="muted">Ausgaben letztes Jahr</span><span>{formatMoney(l.lastYear.expenses, state)}</span></div>
          </>
        )}
        {money < 0 && <p className="muted small">Du hast Schulden. Darauf fallen jedes Jahr Zinsen an.</p>}
        {worth.values.length > 1 && <LineChart ages={worth.ages} values={worth.values} format={(v) => formatMoney(v, state)} height={120} label="Vermögen im Verlauf" />}
        {adult && <p className="muted small">Aktien, ETFs, Krypto und eigene Firma findest du unter 📈 Anlegen.</p>}
      </section>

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

      {adult && <p className="muted small">Wohnungen, Häuser, Renovierungen und Umzüge findest du unter 🏡 Wohnen.</p>}

      {!adult && <p className="muted small">Autos, Wohnungen und Geldanlagen gibt es ab 18.</p>}
    </>
  );
}
