import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  animalCount,
  attractionOptions,
  avgWelfare,
  buildAttraction,
  buyAnimals,
  capacity,
  cityFactor,
  formatMoney,
  giveAwayAnimals,
  openZoo,
  peekZoo,
  sellZoo,
  setZooCare,
  setZooPrice,
  speciesDef,
  speciesOptions,
  upgradeZoo,
  usedSpace,
  zooCampaign,
  zooForecast,
  zooNameOptions,
  zooSizeOptions,
  zooValue,
  ZOO_DATA,
  ZOO_MIN_AGE,
} from '../../../life';
import { tr } from '../../../i18n';
import { Choice, fmtInt, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

function welfareLabel(w: number): string {
  if (w >= 75) return tr`🥰 bestens`;
  if (w >= 60) return tr`🙂 gut`;
  if (w >= 45) return tr`😐 geht so`;
  return tr`😟 schlecht`;
}

/** Eigener Tierpark: eröffnen, Tiere kaufen, Gehege, Attraktionen, Pflege und Eintritt. */
export function ZooSection({ game }: { game: Game }) {
  const { state } = game;
  const z = peekZoo(state);
  const [name, setName] = useState<string>('');
  const [shop, setShop] = useState<string | null>(null);
  const names = zooNameOptions(state);

  if (!z) {
    const sizes = zooSizeOptions(state);
    const picked = name || names[0];
    return (
      <>
        <section className="activity-section">
          <h3 className="section-title">{tr`🦁 Eigener Zoo`}</h3>
          <p className="muted small">{tr`Vom Streichelzoo bis zum Safaripark: Du kaufst das Gelände, wählst die Tiere, baust Attraktionen und entscheidest, wie viel Pflege du dir leistest. Glückliche Tiere locken Besucher, vernachlässigte rufen das Veterinäramt.`}</p>
          {state.character.age < ZOO_MIN_AGE && <p className="muted small">{tr`Einen Zoo kannst du ab ${ZOO_MIN_AGE} eröffnen.`}</p>}
          <span className="muted small">{tr`Name`}</span>
          <div className="chip-row">
            {names.map((n) => (
              <button key={n} type="button" className="chip" role="radio" aria-checked={picked === n} onClick={() => setName(n)}>{n}</button>
            ))}
          </div>
        </section>
        <section className="activity-section">
          <List className="job-list">
            {sizes.map((o) => (
              <Row
                key={o.size.id}
                emoji={o.size.emoji}
                title={o.size.name}
                sub={o.size.desc}
                action={<button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => openZoo(s, o.index, picked))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>}
              />
            ))}
          </List>
          <p className="muted small">{tr`Der Kaufpreis deckt Gelände und Gebäude. Laufende Kosten (Personal, Futter, Tierarzt) zahlen die Besucher, wenn genug kommen. Gewinne gehen nach 25 % Steuer aufs Konto.`}</p>
        </section>
      </>
    );
  }

  const size = ZOO_DATA.sizes[z.size];
  const f = zooForecast(state, z);
  const last = z.years[z.years.length - 1];
  const welfare = avgWelfare(z);
  const options = speciesOptions(state);
  const groups = Object.entries(ZOO_DATA.groups) as [string, { name: string; emoji: string }][];
  const attractions = attractionOptions(state);
  const upgrades = zooSizeOptions(state).filter((o) => o.index > z.size);

  return (
    <>
      <section className="activity-section">
        <ProjectHero emoji={size.emoji} title={z.name} sub={tr`${size.name} seit ${z.since} · Wert ${formatMoney(zooValue(state, z), state)}`}>
          <Meter emoji="⭐" label={tr`Ruf`} value={z.rep} />
          <Meter emoji="💚" label={tr`Wohl der Tiere`} value={welfare} hint={animalCount(z) ? welfareLabel(welfare) : tr`noch keine Tiere`} />
          <Kpis
            items={[
              { label: tr`🐾 Tiere`, value: `${animalCount(z)} · ${z.animals.length} ${tr`Arten`}` },
              { label: tr`📐 Platz`, value: `${Math.round(usedSpace(z))}/${capacity(z)}` },
              { label: tr`👨‍👩‍👧 Besucher`, value: fmtInt(last?.[1] ?? f.visitors) },
              { label: tr`📈 Erwartet`, value: formatMoney(f.profit, state), tone: f.profit >= 0 ? 'up' : 'down' },
              { label: tr`💶 Letztes Jahr`, value: last ? formatMoney(last[3], state) : '–', tone: last ? (last[3] >= 0 ? 'up' : 'down') : undefined },
              { label: tr`🍼 Geboren`, value: z.births },
            ]}
          />
          {cityFactor(state) < 0.95 && <span className="muted small">{tr`📍 Kleinere Stadt: etwa ${Math.round((1 - cityFactor(state)) * 100)} % weniger Besucher als in einer Großstadt.`}</span>}
          <span className="muted small">{tr`Erwartet: ${fmtInt(f.visitors)} Besucher × ${formatMoney(f.ticket, state)} Eintritt plus Café und Shop, Kosten ${formatMoney(f.costs, state)}.`}</span>
          {z.strikes > 0 && <span className="muted small">{tr`⚠️ Verwarnungen vom Veterinäramt: ${z.strikes} von 3.`}</span>}
        </ProjectHero>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`⚙️ Betrieb`}</h3>
        <Choice label={tr`Tierpflege`} value={z.care} options={ZOO_DATA.care.map((c) => ({ id: c.id, label: c.name, emoji: c.emoji }))} onPick={(id) => game.run((s) => setZooCare(s, id))} />
        <p className="muted small">{ZOO_DATA.care.find((c) => c.id === z.care)?.desc}</p>
        <Choice label={tr`Eintritt`} value={z.price} options={ZOO_DATA.prices.map((c) => ({ id: c.id, label: c.name, emoji: c.emoji }))} onPick={(id) => game.run((s) => setZooPrice(s, id))} />
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small" disabled={z.campaign} onClick={() => game.run(zooCampaign)}>{z.campaign ? tr`📣 Kampagne läuft` : tr`📣 Werbekampagne`}</button>
        </div>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🐾 Deine Tiere`}</h3>
        {!z.animals.length && <p className="muted small">{tr`Noch leer. Unten kaufst du die ersten Tiere. Tipp: Viele verschiedene Arten ziehen mehr Besucher als viele Tiere einer Art, und Herdentiere wollen Gesellschaft.`}</p>}
        <List className="job-list">
          {z.animals.map((a) => {
            const d = speciesDef(a.id);
            if (!d) return null;
            const lonely = a.count < d.social;
            return (
              <Row
                key={a.id}
                emoji={d.emoji}
                title={`${d.name} × ${a.count}`}
                sub={`${welfareLabel(a.welfare)}${lonely ? tr` · fühlt sich allein (Gruppe ab ${d.social})` : ''}${d.threatened ? tr` · 🧬 gefährdet` : ''}`}
              >
                <span className="chip-row">
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => buyAnimals(s, a.id, 1))}>{tr`+1 dazu`}</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => giveAwayAnimals(s, a.id, 1))}>{tr`1 abgeben`}</button>
                </span>
              </Row>
            );
          })}
        </List>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🛒 Tiere kaufen`}</h3>
        <div className="chip-row">
          {groups.map(([id, g]) => (
            <button key={id} type="button" className="chip" role="radio" aria-checked={shop === id} onClick={() => setShop(shop === id ? null : id)}>{g.emoji} {g.name}</button>
          ))}
        </div>
        {shop && (
          <List className="job-list">
            {options.filter((o) => o.def.group === shop).map((o) => (
              <Row
                key={o.def.id}
                emoji={o.def.emoji}
                title={o.def.name}
                sub={tr`${formatMoney(o.price, state)} je Tier · Platz ${o.def.space} · Gruppe ab ${o.def.social}${o.def.threatened ? tr` · 🧬 gefährdet` : ''}${o.def.danger >= 2 ? tr` · ⚠️ gefährlich` : ''}`}
                action={
                  <button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => buyAnimals(s, o.def.id, o.group))}>
                    {o.eligible ? (o.group > 1 ? tr`${o.group} kaufen` : tr`Kaufen`) : o.reason}
                  </button>
                }
              />
            ))}
          </List>
        )}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🎡 Attraktionen`}</h3>
        <List className="job-list">
          {attractions.map((o) => (
            <Row
              key={o.def.id}
              emoji={o.def.emoji}
              title={o.def.name}
              sub={o.built ? tr`gebaut · Unterhalt ${formatMoney(o.def.upkeep, state)} im Jahr` : tr`${formatMoney(o.price, state)} · Unterhalt ${formatMoney(o.def.upkeep, state)} im Jahr`}
              action={o.built ? <span aria-hidden="true">✅</span> : <button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => buildAttraction(s, o.def.id))}>{o.eligible ? tr`Bauen` : o.reason}</button>}
            />
          ))}
        </List>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🏗️ Ausbauen oder verkaufen`}</h3>
        <List className="job-list">
          {upgrades.map((o) => (
            <Row
              key={o.size.id}
              emoji={o.size.emoji}
              title={o.size.name}
              sub={tr`${o.size.space} Platz · ${o.size.desc}`}
              action={<button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => upgradeZoo(s, o.index))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>}
            />
          ))}
        </List>
        <div className="chip-row">
          <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => { if (window.confirm(tr`${z.name} wirklich verkaufen?`)) game.run(sellZoo); }}>
            {tr`Zoo verkaufen (${formatMoney(zooValue(state, z), state)})`}
          </button>
        </div>
      </section>
    </>
  );
}
