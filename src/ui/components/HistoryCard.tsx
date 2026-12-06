import { useState } from 'react';
import { STAT_KEYS, type GameState } from '../../core';
import { formatMoney, statSeries, trend, worthSeries } from '../../life';
import { useT } from '../../i18n/useT';
import { statEmoji } from '../emoji';
import { LineChart } from './charts/LineChart';
import { tr } from '../../i18n';

/**
 * Verlauf auf der Hauptansicht: eine Zeile mit Vermögen, Trend und Mini-Graph.
 * Antippen öffnet ein Sheet mit dem Vermögensgraphen und den fünf Werten als kleine Linien,
 * damit die Hauptansicht auf dem Handy nicht wächst.
 */
export function HistoryCard({ state }: { state: GameState }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'geld' | 'werte'>('geld');
  const worth = worthSeries(state);
  if (worth.values.length < 2) return null;
  const now = worth.values[worth.values.length - 1];
  const change = trend(worth, 1);
  const money = (v: number) => formatMoney(v, state);

  return (
    <section className="history">
      <button type="button" className="history-head" aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
        <span className="info-emoji" aria-hidden="true">📈</span>
        <span className="history-title">
          <span className="history-label">{tr`Vermögen`}</span>
          <strong>{money(now)}</strong>
          {change !== 0 && <span className={`history-change ${change > 0 ? 'up' : 'down'}`}>{change > 0 ? '▲' : '▼'} {money(Math.abs(change))}</span>}
        </span>
        <span className="history-spark">
          <LineChart ages={worth.ages} values={worth.values} format={money} height={30} compact area={false} label={tr`Vermögen im Verlauf`} />
        </span>
        <span className="history-chevron" aria-hidden="true">›</span>
      </button>
      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
        <div className="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-head">
            <h2 id="history-title" className="sheet-title">{tr`📈 Dein Verlauf`}</h2>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{t('action.close')}</button>
          </div>
          <div className="segmented" role="tablist">
            <button type="button" role="tab" aria-selected={view === 'geld'} className={view === 'geld' ? 'is-active' : ''} onClick={() => setView('geld')}>{tr`💰 Vermögen`}</button>
            <button type="button" role="tab" aria-selected={view === 'werte'} className={view === 'werte' ? 'is-active' : ''} onClick={() => setView('werte')}>{tr`📊 Werte`}</button>
          </div>
          {view === 'geld' ? (
            <LineChart ages={worth.ages} values={worth.values} format={money} height={180} label={tr`Vermögen im Verlauf`} />
          ) : (
            <ul className="stat-lines">
              {STAT_KEYS.map((k) => {
                const s = statSeries(state, k);
                const v = state.character.stats[k];
                const d = trend(s, 5);
                return (
                  <li key={k}>
                    <span className="stat-line-name"><span aria-hidden="true">{statEmoji(k, v)}</span> {t(`stat.${k}`)}</span>
                    <span className="stat-line-chart">
                      <LineChart ages={s.ages} values={s.values} format={(x) => String(x)} height={30} domain={[0, 100]} compact area={false} tone={v >= 70 ? 'good' : v >= 35 ? 'mid' : 'low'} label={t(`stat.${k}`)} />
                    </span>
                    <span className="stat-line-value">{v}</span>
                    <span className={`stat-line-trend ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`} title={tr`Veränderung in 5 Jahren`}>{d > 0 ? `+${d}` : d === 0 ? '±0' : d}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="muted small">{tr`Antippen oder darüberfahren zeigt den Wert in jedem Jahr. Die Zahl rechts ist die Veränderung der letzten fünf Jahre.`}</p>
        </div>
        </div>
      )}
    </section>
  );
}
