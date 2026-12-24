import type { Game } from '../../../app/useGame';
import { life, netWorth, formatMoney, worthSeries } from '../../../life';
import { LineChart } from '../charts/LineChart';
import { FinanceCard } from '../FinanceCard';
import { CarSection } from './CarSection';
import { tr } from '../../../i18n';

/** Geldübersicht mit Jahresbilanz und Lebensstil, Autos; Verweise auf Anlegen und Wohnen. */
export function AssetsTab({ game }: { game: Game }) {
  const { state } = game;
  const l = life(state);
  const money = state.character.money;
  const adult = state.character.age >= 18;
  const worth = worthSeries(state);
  const homes = l.assets?.homes ?? [];
  const cars = l.assets?.cars ?? [];
  const homeEquity = homes.reduce((s, h) => s + h.value - h.debt, 0);
  const carEquity = cars.reduce((s, c) => s + c.value - c.loan, 0);
  const depot = (l.assets?.investments ?? []).reduce((s, i) => s + i.value, 0);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`💶 Finanzen`}</h3>
        <div className="row"><span>{tr`Kontostand`}</span><strong>{formatMoney(money, state)}</strong></div>
        <div className="row"><span>{tr`Vermögen gesamt`}</span><strong>{formatMoney(netWorth(state), state)}</strong></div>
        {(homeEquity !== 0 || carEquity !== 0 || depot > 0) && (
          <div className="payoff">
            {depot > 0 && <span>📈 {tr`Depot`} {formatMoney(depot, state)}</span>}
            {homeEquity !== 0 && <span>🏠 {tr`Immobilien (abzüglich Kredit)`} {formatMoney(homeEquity, state)}</span>}
            {carEquity !== 0 && <span>🚗 {tr`Autos`} {formatMoney(carEquity, state)}</span>}
          </div>
        )}
        {money < 0 && <p className="muted small">{tr`Du hast Schulden. Darauf fallen jedes Jahr Zinsen an.`}</p>}
        {worth.values.length > 1 && <LineChart ages={worth.ages} values={worth.values} format={(v) => formatMoney(v, state)} height={120} label={tr`Vermögen im Verlauf`} />}
      </section>

      <FinanceCard game={game} />

      {adult && <CarSection game={game} />}

      {adult && <p className="muted small">{tr`Aktien, ETFs und Krypto findest du unter „Anlegen“, deine Firma unter „Arbeit“. Wohnungen, Häuser, Renovierungen und Umzüge liegen unter „Zuhause“.`}</p>}
      {!adult && <p className="muted small">{tr`Autos, Wohnungen und Geldanlagen gibt es ab 18.`}</p>}
    </>
  );
}
