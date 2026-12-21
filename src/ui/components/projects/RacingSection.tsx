import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { acceptRaceOffer, formatMoney, peekRacing, raceSeries, raceTeam, RACING_MIN_AGE, retireRacing, startKarting } from '../../../life';
import { tr } from '../../../i18n';
import { Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

/** Motorsport: Kart, Nachwuchsserien, Profi-Cockpits, Angebote nach jeder Saison. */
export function RacingSection({ game }: { game: Game }) {
  const { state } = game;
  const r = peekRacing(state);
  const [confirm, setConfirm] = useState(false);
  const age = state.character.age;

  if (!r) {
    return (
      <section className="activity-section">
        <h3 className="section-title">{tr`🏎️ Motorsport`}</h3>
        <p className="muted small">{tr`Alle großen Fahrer haben im Kart angefangen, meist mit acht oder neun. Wer gewinnt, findet Sponsoren. Wer nicht gewinnt, braucht reiche Eltern oder viel eigenes Geld.`}</p>
        <button type="button" className="btn btn-primary" disabled={age < RACING_MIN_AGE || age > 25} onClick={() => game.run(startKarting)}>
          {age < RACING_MIN_AGE ? tr`Kartfahren ab ${RACING_MIN_AGE}` : age > 25 ? tr`Für den Einstieg zu spät` : tr`🛞 Mit dem Kartfahren anfangen`}
        </button>
      </section>
    );
  }

  const s = raceSeries(r.series);
  const t = raceTeam(r.team);
  const last = r.seasons[r.seasons.length - 1];

  return (
    <>
      <section className="activity-section">
        <ProjectHero
          emoji={s.emoji}
          title={r.stage === 'ende' ? tr`Karriere beendet` : r.stage === 'frei' ? tr`Ohne Cockpit` : s.name}
          sub={r.stage === 'aktiv' ? tr`${t.emoji} ${r.teamName} · ${t.name}${r.sponsorName ? tr` · Sponsor ${r.sponsorName}` : ''}` : tr`Zuletzt: ${s.name}`}
        >
          <Meter emoji="🎯" label={tr`Fahrkönnen`} value={r.skill} />
          <Meter emoji="🤝" label={tr`Ansehen im Team`} value={r.standing} />
          <Kpis
            items={[
              { label: tr`🗓️ Saisons`, value: r.seasons.length },
              { label: tr`🏆 Titel`, value: r.titles, tone: r.titles ? 'up' : undefined },
              { label: tr`🥉 Podien`, value: r.podiums },
              { label: tr`📍 Zuletzt`, value: last ? tr`Platz ${last.pos}` : '–' },
              { label: tr`⭐ Bester`, value: r.best < 99 ? tr`Platz ${r.best}` : '–' },
              { label: tr`💶 Gehalt`, value: r.salary ? formatMoney(r.salary, state) : '–' },
            ]}
          />
          {r.injured > 0 && <p className="small">{tr`🩼 Verletzt: Du setzt die nächste Saison aus.`}</p>}
        </ProjectHero>
      </section>

      {r.stage !== 'ende' && (
        <section className="activity-section">
          <h3 className="section-title">{r.stage === 'aktiv' ? tr`📝 Vertrag` : tr`📨 Angebote für die nächste Saison`}</h3>
          {r.stage === 'aktiv' ? (
            <p className="muted small">{tr`Vertrag bis ${r.contractUntil}. Danach kommen neue Angebote, je nach Ergebnis.`}</p>
          ) : r.offers.length ? (
            <List className="job-list">
              {r.offers.map((o) => {
                const os = raceSeries(o.series);
                const ot = raceTeam(o.team);
                const afford = o.cost <= state.character.money;
                return (
                  <Row
                    key={o.id}
                    emoji={os.emoji}
                    title={`${os.name} · ${o.teamName}`}
                    sub={o.salary ? tr`${ot.name}, ${o.years} Jahre, Gehalt ${formatMoney(o.salary, state)}` : o.cost ? tr`${ot.name}, Eigenanteil ${formatMoney(o.cost, state)}${o.sponsor ? tr` (Sponsoren zahlen ${formatMoney(o.sponsor, state)})` : ''}` : tr`${ot.name}, die Familie zahlt`}
                    action={<button type="button" className="btn btn-small btn-primary" disabled={!afford} onClick={() => game.run((st) => acceptRaceOffer(st, o.id))}>{afford ? tr`Annehmen` : tr`zu teuer`}</button>}
                  />
                );
              })}
            </List>
          ) : (
            <p className="muted small">{tr`Gerade will dich kein Team. Nach dem nächsten Jahr gibt es neue Chancen.`}</p>
          )}
        </section>
      )}

      {r.seasons.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📊 Letzte Saisons`}</h3>
          <List className="job-list">
            {[...r.seasons].reverse().slice(0, 8).map((x) => {
              const xs = raceSeries(x.series);
              return <Row key={`${x.age}-${x.series}`} emoji={x.pos === 1 ? '🏆' : x.pos <= 3 ? '🥉' : xs.emoji} title={tr`Platz ${x.pos} · ${xs.name}`} sub={tr`mit ${x.age} · ${raceTeam(x.team).name}`} />;
            })}
          </List>
        </section>
      )}

      {r.stage !== 'ende' && (
        <section className="activity-section">
          {confirm ? (
            <div className="chip-row">
              <button type="button" className="btn btn-small btn-danger" onClick={() => { setConfirm(false); game.run(retireRacing); }}>{tr`Ja, aufhören`}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(false)}>{tr`Abbrechen`}</button>
            </div>
          ) : (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(true)}>{tr`🏁 Karriere beenden`}</button>
          )}
        </section>
      )}
    </>
  );
}
