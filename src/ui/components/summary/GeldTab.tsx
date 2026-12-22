/* Lebensende, Reiter Geld: Vermögen im Verlauf, was übrig bleibt, woher das Geld kam und wohin es ging. */
import { useMemo } from 'react';
import type { GameState } from '../../../core';
import { estateItems, formatMoney, life, lifeLedger, netWorth, worthSeries } from '../../../life';
import { tr } from '../../../i18n';
import { LineChart } from '../charts/LineChart';
import { lineInfo } from '../FinanceCard';
import { List } from '../List';

interface Flow { key: string; emoji: string; label: string; value: number }

export function GeldTab({ state }: { state: GameState }) {
  const fmt = (v: number) => formatMoney(v, state);
  const worth = worthSeries(state);
  const items = useMemo(() => estateItems(state), [state]);
  const { from, income, spent, tax } = useMemo(() => {
    const ledger = lifeLedger(state);
    const flows = Object.entries(ledger.lines).map(([key, value]) => ({ key, value, ...lineInfo(key) })).filter((f) => f.group !== 'umbuchung' && Math.abs(f.value) >= 1);
    return {
      from: ledger.from,
      income: flows.filter((f) => f.value > 0).sort((a, b) => b.value - a.value),
      spent: flows.filter((f) => f.value < 0).map((f) => ({ ...f, value: -f.value })).sort((a, b) => b.value - a.value),
      tax: -flows.filter((f) => f.group === 'abzug' && f.value < 0).reduce((s, f) => s + f.value, 0),
    };
  }, [state]);
  const total = netWorth(state);

  return (
    <>
      <div className="funeral">
        <strong>{fmt(total)}</strong>
        <p>{total >= 0 ? tr`bleiben übrig.` : tr`stehen noch offen. Die Bank wünscht herzliches Beileid.`}</p>
      </div>
      {worth.values.length > 1 && <LineChart {...worth} format={fmt} height={140} label={tr`Vermögen im Verlauf`} />}
      <dl className="summary-grid">
        <dt>{tr`Höchster Stand`}</dt><dd>{fmt(Math.max(life(state).peakMoney, total))}</dd>
        {!!life(state).lifetimeEarnings && <><dt>{tr`Im Job verdient (brutto)`}</dt><dd>{fmt(life(state).lifetimeEarnings!)}</dd></>}
        {tax > 0 && <><dt>{tr`Steuern und Abgaben`}</dt><dd>{fmt(tax)}</dd></>}
      </dl>
      <h3 className="summary-subtitle">{tr`Das bleibt zurück`}</h3>
      <FlowList list={items.filter((x) => x.value).map((x, i) => ({ key: String(i), ...x }))} fmt={fmt} />
      {income.length > 0 && (
        <>
          <h3 className="summary-subtitle">{tr`Woher das Geld kam`}</h3>
          <FlowList list={income} fmt={fmt} />
        </>
      )}
      {spent.length > 0 && (
        <>
          <h3 className="summary-subtitle">{tr`Wohin es ging`}</h3>
          <FlowList list={spent} fmt={fmt} />
        </>
      )}
      {from > 1 && from < state.character.age && (income.length > 0 || spent.length > 0) && <p className="muted small">{tr`Mitgezählt ab dem Alter von ${from}.`}</p>}
    </>
  );
}

/** Zeilen, deren Füllung den Anteil am größten Posten zeigt. */
function FlowList({ list, fmt }: { list: Flow[]; fmt: (v: number) => string }) {
  const max = Math.max(1, ...list.map((x) => Math.abs(x.value)));
  return (
    <List className="cash-list">
      {list.map((x) => (
        <li key={x.key} className={x.value < 0 ? 'is-minus' : ''}>
          <span className="flow-fill" style={{ transform: `scaleX(${Math.abs(x.value) / max})` }} aria-hidden="true" />
          <span className="flow-sym" aria-hidden="true">{x.emoji}</span>
          <span className="flow-label">{x.label}</span>
          <strong>{fmt(x.value)}</strong>
        </li>
      ))}
    </List>
  );
}
