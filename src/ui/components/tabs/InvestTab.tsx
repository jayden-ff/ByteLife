import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  assetOdds,
  depotSeries,
  formatMoney,
  invest,
  life,
  PHASES,
  peekMarket,
  phaseOutlook,
  saleQuote,
  setSavingsPlan,
  withdraw,
  type InvestmentKind,
} from '../../../life';
import { ChanceBar, LineChart, RiskDots } from '../charts/LineChart';
import { tr, decimalSep } from '../../../i18n';
import { useKept } from '../../kept';
import { List } from '../List';

const GROUPS: { id: string; label: string; kinds: InvestmentKind[] }[] = [
  { id: 'sicher', label: tr`🛡️ Sicher`, kinds: ['cash', 'bond', 'gold'] },
  { id: 'fonds', label: '🌍 ETFs', kinds: ['fund'] },
  { id: 'aktien', label: tr`📈 Aktien`, kinds: ['stock'] },
  { id: 'krypto', label: tr`🪙 Krypto`, kinds: ['crypto'] },
];

const pct = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x * 100)} %`;

/** Börse, Depot, Sparplan und eigene Firma. */
export function InvestTab({ game }: { game: Game }) {
  const { state, content } = game;
  const [group, setGroup] = useKept('anlegen.gruppe', 'fonds');
  const [openId, setOpenId] = useState<string | null>(null);
  const money = state.character.money;
  const m = peekMarket(state);
  const phase = m?.phase ?? 'normal';
  const p = PHASES[phase];
  const holdings = life(state).assets?.investments ?? [];
  const depot = holdings.reduce((s, h) => s + h.value, 0);
  const invested = holdings.reduce((s, h) => s + (h.invested ?? h.value), 0);
  const series = depotSeries(state);
  const steps = [500, 2_000, 10_000, 50_000, Math.floor(money / 2), money].filter((v, i, arr) => v >= 100 && v <= money && arr.indexOf(v) === i).sort((a, b) => a - b).slice(-4);
  const fmt = (v: number) => formatMoney(v, state);
  const def = (id: string) => content.assets.investments.find((i) => i.id === id);

  if (state.character.age < 18) return <p className="muted small">{tr`Anlegen und Firmen gründen geht ab 18.`}</p>;

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{p.emoji} {tr`Börse:`} {p.label}</h3>
        <div className="market-card">
          <p>{m?.headline ?? p.hint}</p>
          {m && m.indexHistory.length > 1 && (
            <LineChart ages={m.indexHistory.map((x) => x[0])} values={m.indexHistory.map((x) => x[1])} format={(v) => tr`Index ${Math.round(v)}`} height={90} tone="muted" label={tr`Börsenindex`} />
          )}
          <p className="muted small">{tr`Nächstes Jahr wahrscheinlich:`}</p>
          <div className="outlook">
            {phaseOutlook(phase).map((o) => (
              <span key={o.phase} className="outlook-item" style={{ flexGrow: o.percent }}>
                <span aria-hidden="true">{PHASES[o.phase].emoji}</span> {PHASES[o.phase].label} <strong>{o.percent} %</strong>
              </span>
            ))}
          </div>
        </div>
      </section>

      {holdings.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`💼 Dein Depot`}</h3>
          <div className="row"><span>{tr`Wert`}</span><strong>{fmt(depot)}</strong></div>
          <div className="row">
            <span className="muted">{tr`Eingezahlt`} {fmt(invested)}</span>
            <span className={depot >= invested ? 'up' : 'down'}>{depot >= invested ? tr`Plus` : tr`Minus`} {fmt(Math.abs(depot - invested))}</span>
          </div>
          {series.values.length > 1 && <LineChart ages={series.ages} values={series.values} format={fmt} height={110} tone={depot >= invested ? 'good' : 'low'} label={tr`Depotwert im Verlauf`} />}
          <List className="job-list">
            {holdings.map((h) => {
              const d = def(h.id);
              const gain = (h.invested ?? h.value) > 0 ? h.value / (h.invested ?? h.value) - 1 : 0;
              const last = m?.lastReturns[h.id];
              const q = saleQuote(state, h);
              return (
                <li key={h.id} className="person">
                  <div className="person-head">
                    <span className="job-emoji" aria-hidden="true">{d?.emoji ?? '📈'}</span>
                    <span className="job-info">
                      <span className="job-title">{d?.name ?? (h.id === 'aktien' ? tr`Einzelaktien` : h.id)}</span>
                      <span className="muted small">
                        {fmt(h.value)} · <span className={gain >= 0 ? 'up' : 'down'}>{pct(gain)} {tr`gesamt`}</span>
                        {last !== undefined && <> {tr`· letztes Jahr`} <span className={last >= 0 ? 'up' : 'down'}>{pct(last)}</span></>}
                      </span>
                    </span>
                  </div>
                  <div className="chip-row">
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => withdraw(s, content, h.id))}>{tr`Verkaufen`}</button>
                    {h.value > 200 && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => withdraw(s, content, h.id, h.value / 2))}>{tr`Hälfte`}</button>}
                    {q.tax > 0 && <span className="muted small sell-note">{tr`Nach Steuer`} {fmt(q.payout)}</span>}
                  </div>
                </li>
              );
            })}
          </List>
          <p className="muted small">{tr`Gewinne werden beim Verkauf mit 25 % versteuert, die ersten`} {fmt(1000)} {tr`im Jahr sind frei.`}</p>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`🛒 Anlegen`}</h3>
        <div className="segmented" role="tablist">
          {GROUPS.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={group === g.id} className={group === g.id ? 'is-active' : ''} onClick={() => setGroup(g.id)}>{g.label}</button>
          ))}
        </div>
        <List className="job-list">
          {content.assets.investments.filter((i) => GROUPS.find((g) => g.id === group)!.kinds.includes(i.kind)).map((inv) => {
            const odds = assetOdds(inv, phase);
            const open = openId === inv.id;
            const plan = m?.plan?.id === inv.id ? m.plan : null;
            return (
              <li key={inv.id} className={`person invest${open ? ' is-open' : ''}`}>
                <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpenId(open ? null : inv.id)}>
                  <span className="job-emoji" aria-hidden="true">{inv.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{inv.name}{plan ? ' 🔁' : ''}</span>
                    <span className="muted small">{inv.sector ? `${inv.sector} · ` : ''}{tr`Risiko`} <RiskDots risk={odds.risk} /></span>
                  </span>
                  <span className="invest-chance" title={tr`Chance, nach 10 Jahren im Plus zu sein`}>{odds.gain10} %</span>
                </button>
                {open && (
                  <div className="invest-body">
                    {inv.desc && <p className="small">{inv.desc}</p>}
                    <ChanceBar percent={odds.gain1} label={tr`Plus nach 1 Jahr`} />
                    <ChanceBar percent={odds.gain10} label={tr`Plus nach 10 Jahren`} />
                    <p className="muted small">{tr`Schlechtes Jahr (1 von 10):`} <span className="down">{odds.badYear} %</span> {tr`· Gutes Jahr:`} <span className="up">+{odds.goodYear} %</span>{inv.buyFee ? tr` · Gebühr ${String(Math.round(inv.buyFee * 1000) / 10).replace('.', decimalSep())} %` : ''}</p>
                    <div className="chip-row">
                      {steps.map((v) => (
                        <button key={v} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => invest(s, content, inv.id, v))}>+ {fmt(v)}</button>
                      ))}
                      {steps.length === 0 && <span className="muted small">{tr`Gerade kein Geld zum Anlegen.`}</span>}
                    </div>
                    {(inv.kind === 'fund' || inv.kind === 'bond' || inv.kind === 'gold' || inv.kind === 'cash') && (
                      <div className="chip-row">
                        {plan ? (
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => setSavingsPlan(s, content, inv.id, 0))}>{tr`🔁 Sparplan`} {fmt(plan.amount)}{tr`/J. beenden`}</button>
                        ) : (
                          [1_200, 3_000, 6_000].map((v) => (
                            <button key={v} type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => setSavingsPlan(s, content, inv.id, v))}>{tr`🔁 Sparplan`} {fmt(v)}{tr`/J.`}</button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </List>
        {m?.plan && <p className="muted small">{tr`🔁 Dein Sparplan legt jedes Jahr`} {fmt(m.plan.amount)} in {def(m.plan.id)?.name} {tr`an, wenn genug auf dem Konto ist.`}</p>}
      </section>

      <p className="muted small activity-section">{tr`🏢 Deine eigene Firma findest du im Reiter Firma.`}</p>
    </>
  );
}
