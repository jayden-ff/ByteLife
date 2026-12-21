import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  addCasinoGame,
  buildCasinoExtra,
  casinoExtraOptions,
  casinoForecast,
  casinoGameOptions,
  casinoLaw,
  casinoNameOptions,
  casinoSizeOptions,
  casinoValue,
  CASINO_DATA,
  CASINO_MIN_AGE,
  floorSize,
  floorUsed,
  formatMoney,
  openCasino,
  peekCasino,
  removeCasinoGame,
  sellCasino,
  setCasinoSetting,
  tableCount,
  upgradeCasino,
} from '../../../life';
import { tr } from '../../../i18n';
import { Choice, fmtInt, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

/** Eigenes Casino: Konzession, Spiele, Hausvorteil, Sicherheit, Spielerschutz, Extras. */
export function CasinoSection({ game }: { game: Game }) {
  const { state } = game;
  const c = peekCasino(state);
  const [name, setName] = useState('');
  const law = casinoLaw(state);
  const names = casinoNameOptions(state);

  if (!c) {
    const picked = name || names[0];
    return (
      <>
        <section className="activity-section">
          <h3 className="section-title">{tr`🎰 Eigenes Casino`}</h3>
          <p className="muted small">{tr`Die Bank gewinnt immer, auf Dauer. Du stellst Tische und Automaten auf, legst den Hausvorteil fest und entscheidest, wie streng du Falschspieler und Geldwäscher fernhältst.`}</p>
          <p className="small">{law.mode === 'verboten' ? '⛔ ' : law.mode === 'monopol' ? '🏛️ ' : '📜 '}{law.info}{law.mode !== 'verboten' ? tr` Abgabe: ${Math.round(law.tax * 100)} % vom Spielertrag.` : ''}</p>
          {state.character.age < CASINO_MIN_AGE && <p className="muted small">{tr`Ein Casino kannst du ab ${CASINO_MIN_AGE} eröffnen.`}</p>}
          <span className="muted small">{tr`Name`}</span>
          <div className="chip-row">
            {names.map((n) => (
              <button key={n} type="button" className="chip" role="radio" aria-checked={picked === n} onClick={() => setName(n)}>{n}</button>
            ))}
          </div>
        </section>
        <section className="activity-section">
          <List className="job-list">
            {casinoSizeOptions(state).map((o) => (
              <Row
                key={o.size.id}
                emoji={o.size.emoji}
                title={o.size.name}
                sub={`${o.size.desc}${o.license ? tr` Konzession ${formatMoney(o.license, state)}.` : ''}`}
                action={<button type="button" className={`btn btn-small ${o.size.illegal ? 'btn-secondary' : 'btn-primary'}`} disabled={!o.eligible} onClick={() => game.run((s) => openCasino(s, o.index, picked))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>}
              />
            ))}
          </List>
          <p className="muted small">{tr`⚠️ Das Hinterzimmer ist illegal: Der Ertrag ist Schwarzgeld, und jedes Jahr kann die Polizei kommen.`}</p>
        </section>
      </>
    );
  }

  const size = CASINO_DATA.sizes[c.size] as (typeof CASINO_DATA.sizes)[number] & { illegal?: boolean };
  const f = casinoForecast(state, c);
  const last = c.years[c.years.length - 1];
  const games = casinoGameOptions(state);
  const extras = casinoExtraOptions(state);
  const upgrades = casinoSizeOptions(state).filter((o) => o.index > c.size && !o.size.illegal);

  return (
    <>
      <section className="activity-section">
        <ProjectHero emoji={size.emoji} title={c.name} sub={tr`${size.name} seit ${c.since} · Wert ${formatMoney(casinoValue(state, c), state)}${size.illegal ? tr` · ohne Konzession` : ''}`}>
          <Meter emoji="⭐" label={tr`Ruf`} value={c.rep} />
          <Kpis
            items={[
              { label: tr`🎲 Tische`, value: tableCount(c) },
              { label: tr`📐 Fläche`, value: `${floorUsed(c)}/${floorSize(c)}` },
              { label: tr`👥 Gäste`, value: fmtInt(last?.[1] ?? f.guests) },
              { label: tr`🎰 Spielertrag`, value: formatMoney(f.ggr, state) },
              { label: tr`📈 Erwartet`, value: formatMoney(f.profit, state), tone: f.profit >= 0 ? 'up' : 'down' },
              { label: tr`💶 Letztes Jahr`, value: last ? formatMoney(last[3], state) : '–', tone: last ? (last[3] >= 0 ? 'up' : 'down') : undefined },
            ]}
          />
          <span className="muted small">{tr`Erwartet: Spielertrag ${formatMoney(f.ggr, state)}, Abgabe ${formatMoney(f.tax, state)}, Betrieb ${formatMoney(f.costs, state)}, Falschspieler etwa ${formatMoney(f.cheat, state)}.`}</span>
          {c.strikes > 0 && <span className="muted small">{tr`⚠️ Verwarnungen der Aufsicht: ${c.strikes} von 3.`}</span>}
        </ProjectHero>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`⚙️ Hausregeln`}</h3>
        <Choice label={tr`Hausvorteil`} value={c.edge} options={CASINO_DATA.edges.map((x) => ({ id: x.id, label: x.name, emoji: x.emoji }))} onPick={(id) => game.run((s) => setCasinoSetting(s, 'edge', id))} />
        <p className="muted small">{CASINO_DATA.edges.find((x) => x.id === c.edge)?.desc}</p>
        <Choice label={tr`Sicherheit`} value={c.security} options={CASINO_DATA.security.map((x) => ({ id: x.id, label: x.name, emoji: x.emoji }))} onPick={(id) => game.run((s) => setCasinoSetting(s, 'security', id))} />
        <p className="muted small">{CASINO_DATA.security.find((x) => x.id === c.security)?.desc}</p>
        {!size.illegal && <Choice label={tr`Spielerschutz`} value={c.protection} options={CASINO_DATA.protection.map((x) => ({ id: x.id, label: x.name, emoji: x.emoji }))} onPick={(id) => game.run((s) => setCasinoSetting(s, 'protection', id))} />}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🃏 Spiele`}</h3>
        <List className="job-list">
          {games.map((o) => (
            <Row
              key={o.def.id}
              emoji={o.def.emoji}
              title={o.count ? `${o.def.name} × ${o.count}` : o.def.name}
              sub={tr`Hausvorteil ${o.def.edge} · ${o.def.units} Fläche · ${formatMoney(o.price, state)}`}
            >
              <span className="chip-row">
                <button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => addCasinoGame(s, o.def.id, 1))}>{o.eligible ? tr`+1` : o.reason}</button>
                {o.def.id === 'automat' && o.eligible && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => addCasinoGame(s, o.def.id, 10))}>{tr`+10`}</button>}
                {o.count > 0 && <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => removeCasinoGame(s, o.def.id))}>{tr`−1`}</button>}
              </span>
            </Row>
          ))}
        </List>
      </section>

      {!size.illegal && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🥂 Extras`}</h3>
          <List className="job-list">
            {extras.map((o) => (
              <Row
                key={o.def.id}
                emoji={o.def.emoji}
                title={o.def.name}
                sub={o.built ? tr`gebaut · Unterhalt ${formatMoney(o.def.upkeep, state)} im Jahr` : tr`${formatMoney(o.price, state)} · Unterhalt ${formatMoney(o.def.upkeep, state)} im Jahr`}
                action={o.built ? <span aria-hidden="true">✅</span> : <button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => buildCasinoExtra(s, o.def.id))}>{o.eligible ? tr`Bauen` : o.reason}</button>}
              />
            ))}
          </List>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`🏗️ Ausbauen oder verkaufen`}</h3>
        {!size.illegal && (
          <List className="job-list">
            {upgrades.map((o) => (
              <Row
                key={o.size.id}
                emoji={o.size.emoji}
                title={o.size.name}
                sub={tr`${o.size.floor} Fläche · ${o.size.desc}`}
                action={<button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => upgradeCasino(s, o.index))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>}
              />
            ))}
          </List>
        )}
        <div className="chip-row">
          <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => { if (window.confirm(tr`${c.name} wirklich aufgeben?`)) game.run(sellCasino); }}>
            {size.illegal ? tr`Tische abbauen (${formatMoney(casinoValue(state, c), state)})` : tr`Casino verkaufen (${formatMoney(casinoValue(state, c), state)})`}
          </button>
        </div>
      </section>
    </>
  );
}
