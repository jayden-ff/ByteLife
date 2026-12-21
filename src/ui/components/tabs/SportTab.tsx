import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  acceptSportOffer,
  canStartSport,
  declineSportOffer,
  formatMoney,
  quitSport,
  sportAction,
  sportActions,
  sportOptions,
  sportTiers,
  sportView,
  startTryout,
  type SportView,
} from '../../../life';
import { ChanceBar, LineChart } from '../charts/LineChart';
import { tr } from '../../../i18n';
import { List } from '../List';

const pct = (x: number) => Math.round(x * 100);

function Meter({ label, value, emoji, max = 100 }: { label: string; value: number; emoji: string; max?: number }) {
  return (
    <span className="job-info">
      <span className="muted small">{emoji} {label} · {Math.round(value)}</span>
      <span className="bond" aria-label={tr`${label} ${Math.round(value)} von ${max}`}><span style={{ transform: `scaleX(${Math.max(0, Math.min(1, value / max))})` }} /></span>
    </span>
  );
}

/** Leistungssport: Probetraining, Jugend, Profiligen, Angebote, Verletzungen, Titel. */
export function SportTab({ game }: { game: Game }) {
  const { state } = game;
  const view = sportView(state);
  const startBlock = canStartSport(state);
  return (
    <>
      {view && <SportCard game={game} view={view} />}
      {!startBlock && <Tryouts game={game} hasSport={!!view} />}
      {!view && startBlock && <p className="muted small">{startBlock}</p>}
    </>
  );
}

function SportCard({ game, view }: { game: Game; view: SportView }) {
  const { state, content } = game;
  const { def, sp, tier } = view;
  const [showTitles, setShowTitles] = useState(false);
  const tiers = sportTiers(def);
  const actions = sportActions(state);
  const age = state.character.age;
  const titles = [...sp.titles].reverse();
  const shownTitles = showTitles ? titles : titles.slice(0, 4);
  const history = sp.history ?? [];
  const toNext = view.nextTier ? Math.max(0, view.nextTier.level - view.effective) : 0;
  const s = view.lastSeason;
  const active = sp.stage !== 'ende';

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{def.emoji} {def.name} · {view.stageLabel}</h3>
        <div className="person">
          <div className="person-head">
            <span className="job-emoji" aria-hidden="true">{tier?.emoji ?? def.emoji}</span>
            <span className="job-info">
              <span className="job-title">{sp.club ?? def.name}{tier ? ` · ${tier.name}` : ''}</span>
              <span className="muted small">
                {tr`Talent`} {'⭐'.repeat(view.stars)}{'☆'.repeat(Math.max(0, 5 - view.stars))}
                {view.pro ? tr` · ${formatMoney(view.salary, state)} brutto` : ''}
                {view.pro && sp.contractUntil ? tr` · Vertrag bis ${sp.contractUntil}` : ''}
              </span>
              {view.marketValue > 0 && view.pro && <span className="muted small">{tr`💎 Marktwert ${formatMoney(view.marketValue, state)}`}</span>}
              {view.rank !== undefined && <span className="muted small">{tr`🌍 Weltrangliste: Platz ${view.rank}`}</span>}
              {view.sponsor > 0 && <span className="muted small">{tr`🤝 Sponsoren zuletzt ${formatMoney(view.sponsor, state)}`}</span>}
            </span>
          </div>
          <Meter emoji="💪" label={tr`Stärke`} value={view.effective} max={99} />
          {active && view.nextTier && (
            <span className="muted small">{toNext > 0 ? tr`Noch ${toNext} Punkte bis ${view.nextTier.emoji} ${view.nextTier.name}` : tr`Stark genug für ${view.nextTier.emoji} ${view.nextTier.name}`}</span>
          )}
          {sp.injury && (
            <p className="small">{sp.injury.emoji} {sp.injury.pending ? tr`${sp.injury.name}: Behandlung steht an (Entscheidung oben).` : tr`${sp.injury.name}: fällt aus, Stärke leidet.`}</p>
          )}
          {sp.bannedUntil !== undefined && sp.bannedUntil > age && <p className="small">{tr`🚫 Gesperrt bis ${sp.bannedUntil}.`}</p>}
        </div>
        {s && (
          <div className="row">
            <span className="muted small">{tr`Letzte Saison`} ({s.age})</span>
            <span className="small">
              {s.role} · {s.games} {tr`Spiele`} · {s.stat} {def.stat.label} · {tr`Note`} {Math.round(s.rating)}{s.place ? ` · ${s.place}` : ''}
            </span>
          </div>
        )}
        {(sp.caps > 0 || sp.goals > 0) && (
          <div className="row">
            <span className="muted small">{tr`Karriere`}</span>
            <span className="small">{sp.games} {tr`Spiele`} · {sp.goals} {def.stat.label}{sp.caps > 0 ? tr` · ${sp.caps} Länderspiele` : ''}</span>
          </div>
        )}
        {history.length >= 3 && (
          <LineChart ages={history.map((h) => h[0])} values={history.map((h) => h[1])} format={(v) => String(Math.round(v))} domain={[0, 100]} height={110} label={tr`Stärke über die Jahre`} />
        )}
        <div className="ladder" aria-label={tr`Ligen`}>
          {tiers.map((t, i) => (
            <span key={t.name} className={`ladder-step${i <= sp.peakTier ? ' is-reached' : ''}${i === sp.tier && active ? ' is-current' : ''}`} title={t.name}>{t.emoji}</span>
          ))}
        </div>
      </section>

      {sp.offers.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`✍️ Angebote`}</h3>
          <List className="job-list">
            {sp.offers.map((o) => (
              <li key={o.id} className="person">
                <div className="person-head">
                  <span className="job-emoji" aria-hidden="true">{tiers[o.tier]?.emoji ?? def.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{o.club ?? tiers[o.tier]?.name}</span>
                    <span className="muted small">
                      {tiers[o.tier]?.name} · {formatMoney(o.salary, state)} {tr`im Jahr`} · {o.years} {o.years === 1 ? tr`Jahr` : tr`Jahre`}
                    </span>
                    <span className="muted small">{o.kind === 'verlaengerung' ? tr`Verlängerung` : o.kind === 'wechsel' ? tr`Wechsel` : tr`Profivertrag`} {tr`· gilt bis`} {o.untilAge}</span>
                  </span>
                </div>
                <div className="chip-row">
                  <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((st) => acceptSportOffer(st, content, o.id))}>{tr`✍️ Unterschreiben`}</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => game.apply((st) => declineSportOffer(st, o.id))}>{tr`Ablehnen`}</button>
                </div>
              </li>
            ))}
          </List>
        </section>
      )}

      {actions.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`⚡ Training und Mehr`}</h3>
          <List className="job-list">
            {actions.map((a) => (
              <li key={a.id} className="job">
                <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{a.label}</span>
                  <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
                  {a.chance !== undefined && a.enabled && <ChanceBar percent={pct(a.chance)} label={tr`Chance`} />}
                </span>
                <button type="button" className="btn btn-secondary btn-small" disabled={!a.enabled} onClick={() => game.run((st) => sportAction(st, content, a.id))}>{tr`Los`}</button>
              </li>
            ))}
          </List>
        </section>
      )}

      {titles.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🏆 Titel und Erfolge`} · {titles.length}</h3>
          <ul className="perk-list">
            {shownTitles.map((t, i) => (
              <li key={`${t.age}-${t.name}-${i}`} className="small">{t.emoji} {t.name} <span className="muted">({t.age})</span></li>
            ))}
          </ul>
          {titles.length > shownTitles.length && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowTitles(true)}>{tr`Alle zeigen`}</button>
          )}
        </section>
      )}

      {active && (
        <section className="activity-section">
          <button
            type="button"
            className="btn btn-ghost btn-danger btn-small"
            onClick={() => window.confirm(view.pro ? tr`Wirklich die Profikarriere beenden?` : tr`Wirklich mit dem Leistungssport aufhören?`) && game.run(quitSport)}
          >
            {view.pro ? tr`🏁 Karriere beenden` : tr`🏁 Mit dem Leistungssport aufhören`}
          </button>
        </section>
      )}
    </>
  );
}

function Tryouts({ game, hasSport }: { game: Game; hasSport: boolean }) {
  const { state, content } = game;
  const [showAll, setShowAll] = useState(false);
  const options = sportOptions(state);
  const sorted = [...options].sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.popularity - a.popularity);
  const shown = showAll ? sorted : sorted.slice(0, 5);
  return (
    <section className="activity-section">
      <h3 className="section-title">{hasSport ? tr`🏟️ Neues Probetraining` : tr`🏟️ Talent entdecken`}</h3>
      <p className="muted small">{tr`Beim Probetraining zeigen Trainer, ob du Talent hast. Fitness, Gesundheit und ein passendes Hobby helfen. Je beliebter der Sport im Land, desto mehr Geld steckt in den Ligen.`}</p>
      <List className="job-list">
        {shown.map((o) => (
          <li key={o.def.id} className="job">
            <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
            <span className="job-info">
              <span className="job-title">{o.def.name}</span>
              <span className="muted small">
                {o.path === 'jugend' ? tr`Jugendteam` : o.path === 'profi' ? tr`Probetraining bei den Profis` : tr`Amateurverein`} · {tr`Beliebtheit`} {'🔥'.repeat(Math.max(1, Math.round(o.popularity * 3)))}
              </span>
              {o.eligible ? <ChanceBar percent={pct(o.chance)} label={tr`Chance`} /> : <span className="muted small">{o.reason}</span>}
            </span>
            <button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((st) => startTryout(st, content, o.def.id))}>{tr`Hin`}</button>
          </li>
        ))}
      </List>
      {sorted.length > shown.length && (
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowAll(true)}>{tr`Alle Sportarten`}</button>
      )}
    </section>
  );
}
