import { useState } from 'react';
import { useKept } from '../../kept';
import type { Game } from '../../../app/useGame';
import { buyLuxury, formatMoney, foundationMin, foundFoundation, LUXURY_DATA, luxuryItem, luxurySaleQuote, luxuryShop, netWorth, peekLuxury, richRank, sellLuxury } from '../../../life';
import { tr } from '../../../i18n';
import { Choice, Kpis, ProjectHero, Row } from './common';
import { List } from '../List';

/** Luxus, Stiftung, Reichenliste. */
export function LuxurySection({ game }: { game: Game }) {
  const { state } = game;
  const d = peekLuxury(state);
  const [view, setView] = useKept<'luxus' | 'stiftung' | 'liste'>('luxus.ansicht', 'luxus');
  const [cause, setCause] = useState(LUXURY_DATA.causes[0].id);
  const min = foundationMin(state);
  const rank = view === 'liste' ? richRank(state) : null;

  return (
    <>
      <section className="activity-section">
        <Choice value={view} options={[{ id: 'luxus', label: tr`Luxus`, emoji: '🛥️' }, { id: 'stiftung', label: tr`Stiftung`, emoji: '🎗️' }, { id: 'liste', label: tr`Reichenliste`, emoji: '📜' }]} onPick={setView} />
      </section>

      {view === 'luxus' && (
        <>
          {d && d.items.length > 0 && (
            <section className="activity-section">
              <h3 className="section-title">{tr`💎 Dein Besitz`}</h3>
              <List className="job-list">
                {d.items.map((o) => {
                  const item = luxuryItem(o.id);
                  return (
                    <Row
                      key={o.uid}
                      emoji={item?.emoji ?? '💎'}
                      title={item?.name ?? o.id}
                      sub={tr`Wert ${formatMoney(o.value, state)} · Unterhalt ${formatMoney(Math.round(o.value * (item?.upkeep ?? 0)), state)} im Jahr`}
                      action={<button type="button" className="btn btn-small btn-ghost" onClick={() => game.run((s) => sellLuxury(s, o.uid))}>{tr`Verkaufen (${formatMoney(luxurySaleQuote(o), state)})`}</button>}
                    />
                  );
                })}
              </List>
            </section>
          )}
          <section className="activity-section">
            <h3 className="section-title">{tr`🛍️ Kaufen`}</h3>
            <List className="job-list">
              {luxuryShop(state).map((o) => (
                <Row
                  key={o.item.id}
                  emoji={o.item.emoji}
                  title={o.item.name}
                  sub={tr`${o.item.desc} Unterhalt etwa ${formatMoney(o.upkeep, state)} im Jahr.`}
                  action={<button type="button" className="btn btn-small btn-primary" disabled={!o.eligible} onClick={() => game.run((s) => buyLuxury(s, o.item.id))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>}
                />
              ))}
            </List>
          </section>
        </>
      )}

      {view === 'stiftung' && (
        <section className="activity-section">
          {d?.foundation ? (
            <ProjectHero emoji="🎗️" title={d.foundation.name} sub={tr`${LUXURY_DATA.causes.find((c) => c.id === d.foundation!.cause)?.emoji ?? ''} ${LUXURY_DATA.causes.find((c) => c.id === d.foundation!.cause)?.name ?? ''} · seit ${d.foundation.since}`}>
              <Kpis items={[{ label: tr`🏦 Kapital`, value: formatMoney(d.foundation.capital, state) }, { label: tr`🤲 Ausgeschüttet`, value: formatMoney(d.foundation.given, state), tone: 'up' }]} />
            </ProjectHero>
          ) : (
            <>
              <h3 className="section-title">{tr`🎗️ Eigene Stiftung`}</h3>
              <p className="muted small">{tr`Eine Stiftung trägt deinen Namen weit über dein Leben hinaus. Das Kapital gehört dann nicht mehr dir: Es wächst und schüttet jedes Jahr 4 % für deinen Zweck aus.`}</p>
              <div className="chip-row">
                {LUXURY_DATA.causes.map((c) => (
                  <button key={c.id} type="button" className="chip" role="radio" aria-checked={cause === c.id} onClick={() => setCause(c.id)}>{c.emoji} {c.name}</button>
                ))}
              </div>
            </>
          )}
          <div className="chip-row">
            {[1, 5, 25].map((k) => min * k).map((v) => (
              <button key={v} type="button" className="btn btn-small btn-primary" disabled={state.character.money < v || state.character.age < 18} onClick={() => game.run((s) => foundFoundation(s, d?.foundation?.cause ?? cause, v))}>
                {d?.foundation ? tr`+ ${formatMoney(v, state)}` : tr`Mit ${formatMoney(v, state)} gründen`}
              </button>
            ))}
          </div>
        </section>
      )}

      {view === 'liste' && rank && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📜 Die 100 Reichsten im Land`}</h3>
          <p className="small">{rank.rank !== null ? tr`🏅 Du stehst auf Platz ${rank.rank}.` : tr`Dein Vermögen: ${formatMoney(netWorth(state), state)}. Bis Platz 100 fehlen ${formatMoney(rank.gap, state)}.`}</p>
          <List className="job-list">
            {rank.list.slice(0, 20).map((e, i) => (
              <Row key={`${e.name}-${i}`} emoji={e.you ? '⭐' : i < 3 ? ['🥇', '🥈', '🥉'][i] : '👤'} title={`${i + 1}. ${e.name}`} sub={`${e.source} · ${formatMoney(e.wealth, state)}`} />
            ))}
          </List>
        </section>
      )}
    </>
  );
}
