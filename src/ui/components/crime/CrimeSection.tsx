import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  APPROACHES,
  canUseCrew,
  caseActions,
  commitCrime,
  coupOptions,
  crimeOdds,
  crimeOptions,
  crimeStatus,
  doCaseAction,
  flightOption,
  formatMoney,
  hasFlag,
  hireLawyer,
  joinOrg,
  lawyerOptions,
  hiredAdvisor,
  leaveOrg,
  life,
  orgOptions,
  orgStatus,
  startCoup,
  visibleRecord,
  WANTED_STARS,
  wipeChance,
  type Approach,
  type CrimeDef,
  type CrimePlan,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { BahnSection } from './BahnSection';

const pct = (v: number) => `${Math.round(v * 100)} %`;
const tone = (good: number) => (good >= 0.66 ? 'is-good' : good >= 0.4 ? 'is-mid' : 'is-bad');

/** Kriminalität: Fahndung, offene Akten, Unterwelt, Straftaten mit Planung und Führungszeugnis. */
export function CrimeSection({ game }: { game: Game }) {
  const { state, content } = game;
  const age = state.character.age;
  const status = crimeStatus(state);
  const options = crimeOptions(state, content).filter((o) => age >= o.crime.minAge);
  const cats = content.crimeData?.categories ?? [];
  const [open, setOpen] = useState<string | null>(null);
  if (age < 10) return null;

  const grouped = cats
    .map((cat) => ({ cat, items: options.filter((o) => (o.crime.category ?? 'klein') === cat.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      <WantedCard game={game} />
      {status.cases.length > 0 && <CasesCard game={game} />}
      <BahnSection game={game} />
      {age >= 16 && <UnderworldCard game={game} />}
      {age >= 18 && status.rep >= 5 && <CoupCard game={game} />}

      <section className="activity-section">
        <h3 className="section-title">{tr`🕶️ Straftaten`}</h3>
        <p className="muted small">{tr`Eine Tat pro Jahr. Tippe auf eine Tat, um sie zu planen. Alle Chancen siehst du vorher.`}</p>
        {grouped.map(({ cat, items }) => (
          <div key={cat.id} className="crime-cat">
            <p className="crime-cat-title">
              <span aria-hidden="true">{cat.emoji}</span> {cat.name}
            </p>
            <List className="job-list">
              {items.map(({ crime, eligible, reason }) => (
                <li key={crime.id} className={`crime${open === crime.id ? ' is-open' : ''}${eligible ? '' : ' is-locked'}`}>
                  <button type="button" className="crime-head" aria-expanded={open === crime.id} onClick={() => setOpen(open === crime.id ? null : crime.id)}>
                    <span className="job-emoji" aria-hidden="true">{crime.emoji}</span>
                    <span className="job-info">
                      <span className="job-title">{crime.name}</span>
                      <span className="muted small">{eligible ? crime.desc ?? '' : reason}</span>
                    </span>
                    <span className="crime-sev" aria-label={tr`Schwere ${crime.severity} von 5`}>{'●'.repeat(crime.severity)}<span className="crime-sev-off">{'●'.repeat(5 - crime.severity)}</span></span>
                  </button>
                  {open === crime.id && <PlanPanel game={game} crime={crime} eligible={eligible} onDone={() => setOpen(null)} />}
                </li>
              ))}
            </List>
          </div>
        ))}
      </section>

      <RecordCard game={game} />
    </>
  );
}

function PlanPanel({ game, crime, eligible, onDone }: { game: Game; crime: CrimeDef; eligible: boolean; onDone: () => void }) {
  const { state, content } = game;
  const [plan, setPlan] = useState<CrimePlan>({ approach: 'normal' });
  const odds = crimeOdds(state, content, crime.id, plan);
  const crewOk = canUseCrew(state);
  const toggle = (k: 'scout' | 'gear' | 'crew') => setPlan((p) => ({ ...p, [k]: !p[k] }));
  const loot = odds.loot[1] > 0 ? (odds.loot[0] === odds.loot[1] ? formatMoney(odds.loot[0], state) : tr`${formatMoney(odds.loot[0], state)} bis ${formatMoney(odds.loot[1], state)}`) : tr`keine`;

  return (
    <div className="crime-plan">
      <div className="segmented" role="radiogroup" aria-label={tr`Vorgehen`}>
        {APPROACHES.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={plan.approach === a.id} className={plan.approach === a.id ? 'is-active' : ''} onClick={() => setPlan((p) => ({ ...p, approach: a.id as Approach }))}>
            {a.emoji} {a.label}
          </button>
        ))}
      </div>
      {(crime.plan || crime.crew) && (
        <div className="chip-row">
          {crime.plan && (
            <button type="button" role="checkbox" aria-checked={!!plan.scout} className="chip" onClick={() => toggle('scout')}>{tr`🔭 Auskundschaften`}</button>
          )}
          {crime.plan && (
            <button type="button" role="checkbox" aria-checked={!!plan.gear} className="chip" onClick={() => toggle('gear')}>{tr`🧰 Ausrüstung`}</button>
          )}
          {crime.crew && (
            <button type="button" role="checkbox" aria-checked={!!plan.crew} className="chip" disabled={!crewOk} title={crewOk ? undefined : tr`Braucht Ruf 10 in der Unterwelt`} onClick={() => toggle('crew')}>{tr`👥 Komplizen`}</button>
          )}
        </div>
      )}
      <dl className="crime-odds">
        <div><dt>{tr`✅ Gelingt`}</dt><dd className={`scene-badge ${tone(odds.success)}`}>{pct(odds.success)}</dd></div>
        <div><dt>{tr`👀 Wird entdeckt`}</dt><dd className={`scene-badge ${tone(1 - odds.detection * 1.6)}`}>{pct(odds.detection)}</dd></div>
        <div><dt>{tr`🚨 Auf frischer Tat`}</dt><dd className={`scene-badge ${tone(1 - odds.flagrant * 3)}`}>{pct(odds.flagrant)}</dd></div>
        <div><dt>{tr`💰 Beute`}</dt><dd>{loot}{odds.share < 1 ? tr` (dein Anteil)` : ''}</dd></div>
        <div><dt>{tr`⚖️ Strafrahmen`}</dt><dd>{odds.hint}</dd></div>
        {odds.cost > 0 && <div><dt>{tr`🧾 Vorbereitung`}</dt><dd>{formatMoney(odds.cost, state)}</dd></div>}
      </dl>
      <button
        type="button"
        className="btn btn-primary btn-small crime-go"
        disabled={!eligible || odds.cost > state.character.money}
        onClick={() => {
          game.run((s) => commitCrime(s, content, crime.id, { trial: true, plan }));
          onDone();
        }}
      >
        {crime.emoji} {tr`Durchziehen`}
      </button>
    </div>
  );
}

/** Der große Coup: ein Einbruch als Gespräch. Gesperrte Ziele stehen als eine Zeile darunter, damit die Liste ruhig bleibt. */
function CoupCard({ game }: { game: Game }) {
  const { state, content } = game;
  const options = coupOptions(state);
  const open = options.filter((o) => o.eligible);
  const next = options.find((o) => !o.eligible);
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🎩 Der große Coup`}</h3>
      <p className="muted small">{tr`Schritt für Schritt geplant. Jede Antwort zählt.`}</p>
      <List className="job-list">
        {open.map(({ target, loot }) => (
          <li key={target.id} className="job">
            <span className="job-emoji" aria-hidden="true">{target.emoji}</span>
            <div className="job-info">
              <span className="job-title">{target.name}</span>
              <span className="muted small">{target.desc}</span>
              <span className="muted small">{formatMoney(loot[0], state)} – {formatMoney(loot[1], state)}</span>
            </div>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startCoup(s, content, target.id))}>{tr`Planen`}</button>
          </li>
        ))}
      </List>
      {next && <p className="muted small">{next.target.emoji} {next.target.name}: {next.reason}</p>}
    </section>
  );
}

function WantedCard({ game }: { game: Game }) {
  const { state } = game;
  const s = crimeStatus(state);
  const gesucht = hasFlag(state, 'gesucht');
  const exile = life(state).justice?.exile;
  if (s.stars === 0 && s.rep === 0 && !gesucht && !exile) return null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🚨 Fahndung`}</h3>
      <div className="row">
        <span>{gesucht ? tr`Du wirst gesucht` : tr`Fahndungsstufe`}</span>
        <strong className="wanted" aria-label={tr`${s.stars} von ${WANTED_STARS}`}>
          {Array.from({ length: WANTED_STARS }, (_, i) => (
            <span key={i} className={i < s.stars ? 'is-on' : ''}>🚨</span>
          ))}
        </strong>
      </div>
      <div className="row">
        <span>{tr`Ruf in der Unterwelt`}</span>
        <strong>{s.rep} / 100</strong>
      </div>
      <div className="bond" aria-hidden="true"><span style={{ transform: `scaleX(${s.rep / 100})` }} /></div>
      <p className="muted small">{tr`Der Fahndungsdruck sinkt jedes Jahr. Wer untertaucht, wird schneller vergessen.`}</p>
      {exile && <p className="muted small">{tr`🛫 Im Exil: Kehrst du vor`} {exile.until} {tr`Jahren in dein altes Land zurück, laufen die alten Ermittlungen wieder.`}</p>}
    </section>
  );
}

function CasesCard({ game }: { game: Game }) {
  const { state, content } = game;
  const s = crimeStatus(state);
  const actions = caseActions(state);
  const lawyers = lawyerOptions(state);
  const lawyer = hiredAdvisor(state, 'anwalt');
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`📁 Ermittlungen gegen dich`}</h3>
      <List className="job-list">
        {s.cases.map((c) => (
          <li key={c.id} className="job">
            <span className="job-emoji" aria-hidden="true">{c.emoji}</span>
            <div className="job-info">
              <span className="job-title">{c.title}</span>
              <span className="muted small">{tr`Beweislage`} {c.evidence} {tr`% · seit`} {c.years} {tr`Jahr`}{c.years === 1 ? '' : 'en'} {tr`· Verjährung nach`} {c.statute}</span>
              <div className="bond evidence" aria-hidden="true"><span style={{ transform: `scaleX(${c.evidence / 100})` }} /></div>
            </div>
          </li>
        ))}
      </List>
      <p className="muted small">{tr`Ab etwa 60 % Beweislage droht die Festnahme.`}</p>
      <div className="chip-row">
        {actions.map((a) => (
          <button key={a.id} type="button" className="btn btn-secondary btn-small" disabled={!a.eligible} title={a.hint} onClick={() => game.run((st) => doCaseAction(st, content, a.id))}>
            {a.emoji} {a.label}{a.id === 'vernichten' && a.eligible ? ` (${pct(wipeChance(state))})` : ''}{a.id === 'absetzen' && a.eligible ? ` (${pct(flightOption(state).chance)})` : ''}
          </button>
        ))}
      </div>
      <p className="muted small">{actions.find((a) => a.id === 'untertauchen')?.hint}</p>
      <div className="row">
        <span>{tr`⚖️ Anwalt`}</span>
        <strong>{lawyer ? `${lawyer.person} · ${lawyers.find((o) => o.tier === lawyer.tier)?.label ?? ''}` : tr`keiner`}</strong>
      </div>
      <div className="chip-row">
        {lawyers.filter((o) => o.tier > (lawyer?.tier ?? 0)).map((o) => (
          <button key={o.tier} type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((st) => hireLawyer(st, o.tier, content))}>
            {o.label} · {formatMoney(o.fee, state)}{tr`/Jahr`}
          </button>
        ))}
      </div>
    </section>
  );
}

function UnderworldCard({ game }: { game: Game }) {
  const { state, content } = game;
  const status = orgStatus(state, content);
  const opts = orgOptions(state, content);
  const rep = life(state).justice?.rep ?? 0;
  if (!status && rep < 5) return null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🕴️ Unterwelt`}</h3>
      {status ? (
        <>
          <div className="row">
            <span>{status.def?.emoji} {status.def?.name}</span>
            <strong>{status.rank?.title}</strong>
          </div>
          <p className="muted small">
            {tr`Jährlich`} {formatMoney(status.rank?.income ?? 0, state)} {tr`grob gerechnet, dafür steigt der Fahndungsdruck.`}
            {status.next ? tr` Nächster Rang „${status.next.title}“ ab Ruf ${status.next.minRep}.` : tr` Höher geht es nicht.`}
          </p>
          <div className="chip-row">
            <button type="button" className="btn btn-ghost btn-small btn-danger" onClick={() => game.run((s) => leaveOrg(s, content))}>{tr`🚪 Aussteigen`}</button>
          </div>
        </>
      ) : (
        <List className="job-list">
          {opts.map(({ org, eligible, reason }) => (
            <li key={org.id} className={`job${eligible ? '' : ' is-locked'}`}>
              <span className="job-emoji" aria-hidden="true">{org.emoji}</span>
              <div className="job-info">
                <span className="job-title">{org.name}</span>
                <span className="muted small">{eligible ? org.desc : reason}</span>
              </div>
              <button type="button" className="btn btn-ghost btn-small" disabled={!eligible} onClick={() => game.run((s) => joinOrg(s, content, org.id))}>{tr`Beitreten`}</button>
            </li>
          ))}
        </List>
      )}
    </section>
  );
}

const OUTCOME_LABEL: Record<string, string> = {
  verwarnung: tr`Verwarnung`,
  sozialstunden: tr`Sozialstunden`,
  geldstrafe: tr`Geldstrafe`,
  bewaehrung: tr`Bewährung`,
  haft: tr`Haft`,
  jugendstrafe: tr`Jugendstrafe`,
};

function RecordCard({ game }: { game: Game }) {
  const { state } = game;
  const rec = visibleRecord(state);
  const prob = life(state).justice?.probation;
  if (!rec.length && !prob) return null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`📄 Führungszeugnis`}</h3>
      <List className="job-list">
        {rec.map((r, i) => (
          <li key={i} className="job">
            <span className="job-emoji" aria-hidden="true">{r.outcome === 'haft' || r.outcome === 'jugendstrafe' ? '🔒' : '⚖️'}</span>
            <div className="job-info">
              <span className="job-title">{r.title}</span>
              <span className="muted small">
                {OUTCOME_LABEL[r.outcome]}{r.years ? ` (${r.years} J.)` : ''} {tr`mit`} {r.age} · {r.clearAge === null ? tr`wird nie getilgt` : tr`getilgt mit ${r.clearAge}`}
              </span>
            </div>
          </li>
        ))}
      </List>
      {prob && <p className="muted small">{tr`⚖️ Bewährung bis`} {prob.until}{tr`. Eine neue Verurteilung bringt`} {prob.suspended} {tr`Jahr`}{prob.suspended === 1 ? '' : 'e'} {tr`Haft dazu.`}</p>}
      {rec.length > 0 && <p className="muted small">{tr`Einträge senken Bewerbungschancen. Manche Berufe verlangen ein sauberes Führungszeugnis.`}</p>}
    </section>
  );
}
