import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  boardMeeting, formatMoney, holdingOdds, holdingValue, investInPitch, meetFounders, peekStartups, pitchQualityHint, sellStake, stakeOffer, STARTUP_DATA, startupPitches, startupSector, topUp, topUpSteps,
  type StartupHolding,
} from '../../../life';
import { ChanceBar } from '../charts/LineChart';
import { tr } from '../../../i18n';
import { Kpis, ProjectHero, Row } from './common';
import { List } from '../List';

/** Beteiligungen an Startups: Gründer treffen und einsteigen, danach mitreden, nachlegen, verkaufen. */
export function StartupSection({ game }: { game: Game }) {
  const { state } = game;
  const d = peekStartups(state);
  const pitches = startupPitches(state);
  const [ticket, setTicket] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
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

      {(active.length > 0 || done.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📁 Beteiligungen`}</h3>
          <List className="job-list">
            {active.map((h) => <Holding key={h.uid} game={game} h={h} open={open === h.uid} onToggle={() => setOpen(open === h.uid ? null : h.uid)} />)}
            {done.map((h) => (
              <Row key={h.uid} emoji={h.status === 'exit' ? '🎉' : '💀'} title={h.name} sub={h.status === 'exit' ? tr`Verkauft: ${formatMoney(h.payout ?? 0, state)} für ${formatMoney(h.cost, state)}` : tr`Pleite, ${formatMoney(h.cost, state)} verloren`} />
            ))}
          </List>
        </section>
      )}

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
                  {!p.met && <span className="chip-row"><button type="button" className="btn btn-small btn-primary" onClick={() => game.run((s) => meetFounders(s, game.content, p.uid))}>{tr`🤝 Gründer treffen`}</button></span>}
                  <span className="chip-row">
                    {steps.map((v) => (
                      <button key={v} type="button" className="chip" role="radio" aria-checked={pick === v} onClick={() => setTicket({ ...ticket, [p.uid]: v })}>{formatMoney(v, state)}</button>
                    ))}
                  </span>
                  <span className="chip-row">
                    <button type="button" className={`btn btn-small ${p.met ? 'btn-primary' : 'btn-secondary'}`} disabled={state.character.money < pick} onClick={() => game.run((s) => investInPitch(s, p.uid, pick))}>{p.met ? tr`Einsteigen (${stake} %)` : tr`Blind einsteigen (${stake} %)`}</button>
                  </span>
                </Row>
              );
            })}
          </List>
        )}
      </section>
    </>
  );
}

/** Eine laufende Beteiligung: zugeklappt der Stand, aufgeklappt die Chancen fürs nächste Jahr und was du tun kannst. */
function Holding({ game, h, open, onToggle }: { game: Game; h: StartupHolding; open: boolean; onToggle: () => void }) {
  const { state, content } = game;
  const waiting = h.board !== state.character.age;
  const odds = holdingOdds(h);
  const pct = (x: number) => Math.round(x * 100);
  const value = holdingValue(h);
  const offer = stakeOffer(state, h);
  const more = topUpSteps(state, h);
  return (
    <li className={`person${open ? ' is-open' : ''}`}>
      <button type="button" className="person-head" aria-expanded={open} onClick={onToggle}>
        <span className="job-emoji" aria-hidden="true">{startupSector(h.sector).emoji}</span>
        <span className="job-info">
          <span className="job-title">{h.name}</span>
          <span className="muted small">{STARTUP_DATA.stages[h.stage].name} · {Math.round(h.stake * 1000) / 10} % · <span className={value >= h.cost ? 'up' : 'down'}>{formatMoney(value, state)}</span></span>
          {waiting && <span className="scene-badge is-mid">{tr`🪑 Beirat wartet auf dich`}</span>}
        </span>
      </button>
      {open && (
        <>
          <ChanceBar percent={100 - pct(odds.fail)} label={tr`Übersteht das Jahr`} />
          {odds.round > 0 && <ChanceBar percent={pct(odds.round)} label={tr`Neue Runde, höherer Wert`} />}
          <ChanceBar percent={pct(odds.exit)} label={tr`Wird verkauft`} />
          <div className="chip-row">
            <button type="button" className="btn btn-small btn-primary" disabled={!waiting} onClick={() => game.run((s) => boardMeeting(s, content, h.uid))}>{waiting ? tr`🪑 In den Beirat` : tr`🪑 Beirat erst nächstes Jahr`}</button>
            {offer > 0 && <button type="button" className="btn btn-small btn-secondary" onClick={() => game.run((s) => sellStake(s, h.uid))}>{tr`🤝 Anteil verkaufen · ${formatMoney(offer, state)}`}</button>}
          </div>
          {more.length > 0 && (
            <div className="chip-row">
              <span className="muted small">{tr`Nachlegen:`}</span>
              {more.map((v) => <button key={v} type="button" className="chip" disabled={state.character.money < v} onClick={() => game.run((s) => topUp(s, h.uid, v))}>{formatMoney(v, state)}</button>)}
            </div>
          )}
          <p className="muted small">{tr`Im Beirat änderst du mit deinen Antworten Risiko, Wert und Anteil. Frisches Geld macht die Firma sicherer. Bisher eingesetzt: ${formatMoney(h.cost, state)}.`}</p>
        </>
      )}
    </li>
  );
}
