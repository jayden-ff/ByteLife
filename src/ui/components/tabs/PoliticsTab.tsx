import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  campaignAction,
  campaignActions,
  canDoPolitics,
  declareCandidacy,
  electionOdds,
  formatMoney,
  joinParty,
  leaveParty,
  nationalPolls,
  officeDef,
  officeIndicators,
  officeOptions,
  officeSalary,
  partyDef,
  partyOptions,
  politics,
  politicsAction,
  politicsActions,
  resignOffice,
  withdrawCandidacy,
  yearsToElection,
  type OfficeOption,
} from '../../../life';
import { ChanceBar } from '../charts/LineChart';

const pct = (x: number) => `${Math.round(x * 100)} %`;
const LEVEL: Record<string, string> = { kommunal: '🏘️ Kommune', land: '🗺️ Land', bund: '🏛️ Staat', staat: '🎖️ Staatsspitze' };

function Meter({ label, value, emoji }: { label: string; value: number; emoji: string }) {
  return (
    <span className="job-info">
      <span className="muted small">{emoji} {label} · {Math.round(value)}</span>
      <span className="bond" aria-label={`${label} ${Math.round(value)} von 100`}><span style={{ transform: `scaleX(${value / 100})` }} /></span>
    </span>
  );
}

/** Politik: Partei, Ämter, Wahlkampf, Bilanz. */
export function PoliticsTab({ game }: { game: Game }) {
  const { state, content } = game;
  const p = politics(state);
  const block = canDoPolitics(state, content);
  const [showAll, setShowAll] = useState(false);
  if (block && !p?.office) return <p className="muted small">{block}</p>;
  if (!p?.party && !p?.office) return <JoinParty game={game} />;

  const party = partyDef(content, p.party);
  const office = p.office;
  const def = office ? officeDef(state, content, office.id) : null;
  const toElection = yearsToElection(state);
  const offices = officeOptions(state, content);
  const shownOffices = showAll ? offices : offices.filter((o) => o.status !== 'locked' || o === offices.find((x) => x.status === 'locked'));
  const actions = politicsActions(state, content);
  const ind = officeIndicators(state, content);
  const polls = Object.entries(nationalPolls(state, content)).sort((a, b) => b[1] - a[1]);
  const gov = p.gov?.parties ?? [];

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">🏛️ Deine Politik</h3>
        <div className="person">
          <div className="person-head">
            <span className="job-emoji" aria-hidden="true">{party?.emoji ?? '🧍'}</span>
            <span className="job-info">
              <span className="job-title">{party ? party.name : 'Parteilos'}{p.leader ? ' · 👑 Vorsitz' : ''}</span>
              <span className="muted small">Wahlkampfkasse {formatMoney(p.funds, state)}</span>
            </span>
          </div>
          {party && <Meter emoji="🤝" label="Rückhalt in der Partei" value={p.partyRank} />}
          <Meter emoji="👍" label="Beliebtheit" value={p.approval} />
          <Meter emoji="📣" label="Bekanntheit" value={p.fame} />
        </div>
      </section>

      {office && (
        <section className="activity-section">
          <h3 className="section-title">{def?.emoji ?? '🏛️'} Dein Amt</h3>
          <div className="person">
            <div className="person-head">
              <span className="job-emoji" aria-hidden="true">{def?.emoji ?? '🏛️'}</span>
              <span className="job-info">
                <span className="job-title">{office.title}</span>
                <span className="muted small">
                  {office.placeName} · seit {state.character.age - office.sinceAge} J.{office.terms > 1 ? ` · ${office.terms}. Amtszeit` : ''}
                  {def ? ` · ${formatMoney(officeSalary(state, def), state)} im Jahr` : ''}
                </span>
                <span className="muted small">
                  {toElection !== null ? (toElection <= 1 ? '🗳️ Wahl im nächsten Jahr' : `🗳️ Nächste Wahl in ${toElection} Jahren`) : 'Ernannt, bleibt bis zum Regierungswechsel'}
                  {office.minority ? ' · ⚖️ Minderheitsregierung' : ''}
                </span>
              </span>
            </div>
            {ind && (
              <div className="job-perks">
                {ind.values.map((v) => (
                  <span key={v.id} className="muted small" title={v.name}>{v.emoji} {v.value}</span>
                ))}
              </div>
            )}
            <div className="chip-row">
              <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => window.confirm(`Wirklich als ${office.title} zurücktreten?`) && game.run((s) => resignOffice(s, content))}>🚪 Zurücktreten</button>
            </div>
          </div>
        </section>
      )}

      {p.campaign && <CampaignSection game={game} />}

      <section className="activity-section">
        <h3 className="section-title">🗳️ Ämter und Wahlen</h3>
        <ul className="job-list">
          {shownOffices.map((o) => (
            <OfficeRow key={o.def.id} o={o} game={game} />
          ))}
        </ul>
        {offices.length > shownOffices.length && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowAll(true)}>Alle Ämter zeigen</button>
        )}
      </section>

      {actions.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">⚡ Aktionen</h3>
          <ul className="job-list">
            {actions.map((a) => (
              <li key={a.id} className="job">
                <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{a.label}</span>
                  <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
                  {a.chance !== undefined && a.enabled && <ChanceBar percent={Math.round(a.chance * 100)} label="Chance" />}
                </span>
                <button type="button" className="btn btn-secondary btn-small" disabled={!a.enabled} onClick={() => game.run((s) => politicsAction(s, content, a.id))}>Los</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">📊 Umfragen</h3>
        <ul className="job-list">
          {polls.map(([id, v]) => {
            const pd = partyDef(content, id);
            return (
              <li key={id} className="job">
                <span className="job-emoji" aria-hidden="true">{pd?.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{pd?.name}{id === p.party ? ' · deine Partei' : ''}{gov.includes(id) ? ' · 🏛️ regiert' : ''}</span>
                  <span className="bond" aria-label={`${pd?.name} ${pct(v)}`}><span style={{ transform: `scaleX(${Math.min(1, v * 2)})` }} /></span>
                </span>
                <span className="invest-chance">{pct(v)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {(p.laws.length > 0 || p.history.length > 0) && (
        <section className="activity-section">
          <h3 className="section-title">📜 Deine Bilanz</h3>
          {p.laws.length > 0 && (
            <ul className="job-list">
              {[...p.laws].reverse().slice(0, 8).map((l, i) => (
                <li key={`${l.title}-${l.age}-${i}`} className="job">
                  <span className="job-emoji" aria-hidden="true">{l.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{l.title}</span>
                    <span className="muted small">{l.placeName} · mit {l.age}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {p.history.length > 0 && (
            <p className="muted small">
              {p.history.slice(-6).map((h) => `${h.title} (${h.fromAge}–${h.toAge})`).join(' · ')}
            </p>
          )}
        </section>
      )}

      {party && (
        <div className="chip-row">
          <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => window.confirm(`Wirklich aus dem ${party.name} austreten?`) && game.run((s) => leaveParty(s, content))}>Aus der Partei austreten</button>
        </div>
      )}
    </>
  );
}

function OfficeRow({ o, game }: { o: OfficeOption; game: Game }) {
  const { state, content } = game;
  const chance = o.odds ? Math.round(o.odds.chance * (o.primary ?? 1) * 100) : null;
  const sub =
    o.status === 'held' ? '✅ Dein Amt'
      : o.status === 'campaign' ? '📣 Im Wahlkampf'
        : o.status === 'open' ? `Wahl nächstes Jahr${o.primary !== undefined && o.primary < 1 ? ` · Vorwahl ${Math.round(o.primary * 100)} %` : ''}`
          : o.status === 'later' ? (o.reason ?? `Wahl in ${o.inYears} Jahren`)
            : `🔒 ${o.reason ?? ''}`;
  return (
    <li className="job">
      <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
      <span className="job-info">
        <span className="job-title">{o.title}</span>
        <span className="muted small">{LEVEL[o.def.level]} · {sub}</span>
        {(o.status === 'open' || o.status === 'later') && chance !== null && <ChanceBar percent={Math.max(1, Math.min(99, chance))} label={o.status === 'open' ? 'Chance' : 'Chance heute'} />}
      </span>
      {o.status === 'open' && (
        <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => declareCandidacy(s, content, o.def.id))}>Kandidieren</button>
      )}
      {o.status === 'held' && <span className="invest-chance">{formatMoney(officeSalary(state, o.def), state)}</span>}
    </li>
  );
}

function CampaignSection({ game }: { game: Game }) {
  const { state, content } = game;
  const p = politics(state)!;
  const camp = p.campaign!;
  const def = officeDef(state, content, camp.officeId);
  if (!def) return null;
  const odds = electionOdds(state, content, def);
  const actions = campaignActions(state, content);
  const title = officeOptions(state, content).find((o) => o.def.id === def.id)?.title ?? def.id;
  return (
    <section className="activity-section">
      <h3 className="section-title">📣 Wahlkampf</h3>
      <div className="person">
        <div className="person-head">
          <span className="job-emoji" aria-hidden="true">{def.emoji}</span>
          <span className="job-info">
            <span className="job-title">{camp.reelection ? 'Wiederwahl' : 'Kandidatur'}: {title}</span>
            <span className="muted small">Gewählt wird beim nächsten Geburtstag · {odds.note}</span>
          </span>
        </div>
        <ChanceBar percent={Math.max(1, Math.min(99, Math.round(odds.chance * 100)))} label="Wahlchance" />
        {def.kind === 'direct' && <span className="muted small">Erwartet: {pct(odds.share)} der Stimmen</span>}
        {def.kind !== 'direct' && odds.partyShare > 0 && <span className="muted small">Deine Partei hier: {pct(odds.partyShare)}</span>}
      </div>
      <ul className="job-list">
        {actions.map((a) => (
          <li key={a.id} className="job">
            <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
            <span className="job-info">
              <span className="job-title">{a.label}{a.cost ? ` · ${formatMoney(a.cost, state)}` : ''}{a.illegal ? ' · ⚠️ illegal' : ''}</span>
              <span className="muted small">{a.enabled ? a.hint : a.reason ?? 'Schon gemacht.'}</span>
              {a.chance !== undefined && a.enabled && <ChanceBar percent={Math.round(a.chance * 100)} label="Klappt" />}
            </span>
            <button type="button" className={`btn btn-small ${a.illegal ? 'btn-secondary btn-danger' : 'btn-secondary'}`} disabled={!a.enabled} onClick={() => game.run((s) => campaignAction(s, content, a.id))}>Los</button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run(withdrawCandidacy)}>{camp.reelection ? 'Nicht mehr antreten' : 'Kandidatur zurückziehen'}</button>
    </section>
  );
}

function JoinParty({ game }: { game: Game }) {
  const { state, content } = game;
  const options = partyOptions(state, content);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="activity-section">
      <h3 className="section-title">🏛️ In die Politik</h3>
      <p className="muted small">Tritt einer Partei bei und arbeite dich hoch: vom Stadtrat übers Rathaus und das Parlament bis an die Spitze des Staates. Alle Parteien sind erfunden.</p>
      <ul className="job-list">
        {options.map((o) => {
          const isOpen = open === o.party.id;
          return (
            <li key={o.party.id} className={`person invest${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : o.party.id)}>
                <span className="job-emoji" aria-hidden="true">{o.party.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{o.party.name}</span>
                  <span className="muted small">{o.party.desc}</span>
                </span>
                <span className="invest-chance">{pct(o.poll)}</span>
              </button>
              {isOpen && (
                <div className="invest-body">
                  <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => joinParty(s, content, o.party.id))}>Beitreten</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
