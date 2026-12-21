import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { checkPitch, formatMoney, holdingValue, investInPitch, peekStartups, pitchCheckCost, pitchQualityHint, STARTUP_DATA, startupPitches, startupSector } from '../../../life';
import { tr } from '../../../i18n';
import { Kpis, ProjectHero, Row } from './common';
import { List } from '../List';

/** Beteiligungen an Startups: Pitches des Jahres, Teamprüfung, Ticket wählen, Portfolio. */
export function StartupSection({ game }: { game: Game }) {
  const { state } = game;
  const d = peekStartups(state);
  const pitches = startupPitches(state);
  const [ticket, setTicket] = useState<Record<string, number>>({});
  const active = d?.holdings.filter((h) => h.status === 'aktiv') ?? [];
  const done = d?.holdings.filter((h) => h.status !== 'aktiv').slice(-6).reverse() ?? [];
  const portfolio = active.reduce((s, h) => s + holdingValue(h), 0);

  return (
    <>
      <section className="activity-section">
        {d && d.holdings.length ? (
          <ProjectHero emoji="🦄" title={tr`Dein Portfolio`} sub={active.length === 1 ? tr`1 aktive Beteiligung` : tr`${active.length} aktive Beteiligungen`}>
            <Kpis
              items={[
                { label: tr`💶 Eingesetzt`, value: formatMoney(d.invested, state) },
                { label: tr`📊 Buchwert`, value: formatMoney(portfolio, state) },
                { label: tr`💰 Zurück`, value: formatMoney(d.returned, state), tone: d.returned > 0 ? 'up' : undefined },
                { label: tr`🎉 Verkäufe`, value: d.exits },
                { label: tr`💀 Pleiten`, value: d.fails, tone: d.fails ? 'down' : undefined },
                { label: tr`🚀 Bester`, value: d.best ? tr`${d.best}-fach` : '–' },
              ]}
            />
          </ProjectHero>
        ) : (
          <>
            <h3 className="section-title">{tr`🦄 Beteiligungen`}</h3>
            <p className="muted small">{tr`Gründer suchen Geld. Die meisten Firmen scheitern, ein paar werden groß. Wer früh dabei ist, kann viel gewinnen, aber auch alles verlieren.`}</p>
          </>
        )}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🎤 Pitches dieses Jahr`}</h3>
        {!pitches.length ? (
          <p className="muted small">{state.character.age < STARTUP_DATA.minAge ? tr`Ab ${STARTUP_DATA.minAge} darfst du investieren.` : tr`Für dieses Jahr hast du alle Pitches gesehen.`}</p>
        ) : (
          <List className="job-list">
            {pitches.map((p) => {
              const sec = startupSector(p.sector);
              const checked = d?.checked.includes(p.uid);
              const steps = [p.ticketMin, Math.round((p.ticketMin + p.ticketMax) / 2 / 1000) * 1000, p.ticketMax];
              const pick = ticket[p.uid] ?? steps[0];
              const stake = Math.round((pick / (p.value + pick)) * 1000) / 10;
              return (
                <Row key={p.uid} emoji={sec.emoji} title={`${p.name} · ${STARTUP_DATA.stages[p.stage].name}`} sub={`${sec.pitch} ${tr`Bewertung ${formatMoney(p.value, state)}.`}`}>
                  {checked ? <span className="small">{tr`🔍 ${pitchQualityHint(p.quality)}`}</span> : null}
                  <span className="chip-row">
                    {steps.map((v) => (
                      <button key={v} type="button" className="chip" role="radio" aria-checked={pick === v} onClick={() => setTicket({ ...ticket, [p.uid]: v })}>{formatMoney(v, state)}</button>
                    ))}
                  </span>
                  <span className="chip-row">
                    <button type="button" className="btn btn-small btn-primary" disabled={state.character.money < pick} onClick={() => game.run((s) => investInPitch(s, p.uid, pick))}>{tr`Einsteigen (${stake} %)`}</button>
                    {!checked && <button type="button" className="btn btn-small btn-secondary" disabled={state.character.money < pitchCheckCost(state, p)} onClick={() => game.run((s) => checkPitch(s, p.uid))}>{tr`🔍 Team prüfen (${formatMoney(pitchCheckCost(state, p), state)})`}</button>}
                  </span>
                </Row>
              );
            })}
          </List>
        )}
      </section>

      {(active.length > 0 || done.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📁 Beteiligungen`}</h3>
          <List className="job-list">
            {active.map((h) => (
              <Row key={h.uid} emoji={startupSector(h.sector).emoji} title={h.name} sub={tr`${STARTUP_DATA.stages[h.stage].name} · ${Math.round(h.stake * 1000) / 10} % · Wert ${formatMoney(holdingValue(h), state)} · Einsatz ${formatMoney(h.cost, state)}`} />
            ))}
            {done.map((h) => (
              <Row key={h.uid} emoji={h.status === 'exit' ? '🎉' : '💀'} title={h.name} sub={h.status === 'exit' ? tr`Verkauft: ${formatMoney(h.payout ?? 0, state)} für ${formatMoney(h.cost, state)}` : tr`Pleite, ${formatMoney(h.cost, state)} verloren`} />
            ))}
          </List>
        </section>
      )}
    </>
  );
}
