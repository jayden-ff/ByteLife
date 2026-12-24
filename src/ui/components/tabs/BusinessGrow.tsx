import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '../../../app/useGame';
import {
  allFirms,
  bigProjects,
  boardMove,
  boardMoves,
  BUILD_MODES,
  choosePath,
  clause,
  crossroads,
  enterMarket,
  foreignMarkets,
  formatMoney,
  foundBlock,
  founderRep,
  fundOf,
  grindMove,
  grindMoves,
  growthGoal,
  life,
  localFactors,
  moveCash,
  negotiate,
  pctText,
  repParts,
  roundOffers,
  sellShares,
  setBuildMode,
  setWeek,
  sheetMoves,
  sheetShare,
  signSheet,
  siteView,
  sourceMove,
  sourceMoves,
  STAGES,
  stageOf,
  startPitch,
  startProject,
  stopProject,
  switchFirm,
  weekHours,
  weekLimit,
  weekOf,
  weekToll,
  WEEK_AREAS,
  type Business,
  type BuildMode,
  type FirmMove,
  type TermSheet,
} from '../../../life';
import type { GameState } from '../../../core';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Stir } from './BusinessPlan';
import { Meter } from './BusinessTab';

type Act = (s: GameState, id: string) => { state: GameState; success: boolean; text: string };

/** Züge als Kacheln: Name, Chance, Trubel, darunter Wirkung und Preis. */
export function MoveTiles({ game, b, moves, act }: { game: Game; b: Business; moves: FirmMove[]; act: Act }) {
  if (!moves.length) return null;
  return (
    <div className="action-grid">
      {moves.map((m) => (
        <button key={m.id} type="button" className="btn btn-tile" disabled={!m.enabled} onClick={() => game.run((s) => act(s, m.id))}>
          <span className="tile-emoji" aria-hidden="true">{m.emoji}</span>
          <span>{m.label}{m.chance !== undefined ? ` · ${m.chance}\u00a0%` : ''} <Stir b={b} n={m.load} /></span>
          <span className="muted small">{m.reason ?? m.hint}{!m.reason && m.cost ? ` · ${formatMoney(m.cost, game.state)}` : ''}</span>
        </button>
      ))}
    </div>
  );
}

function Tags({ tags }: { tags: { text: string; good: boolean }[] }) {
  return <span className="fx-tags">{tags.map((t) => <span key={t.text} className={t.good ? 'up' : 'down'}>{t.text}</span>)}</span>;
}

// ---------------------------------------------------------------------------
// Holding

/** Mehrere Firmen: oben wechseln, darunter Geld verschieben. */
export function HoldingBar({ game, b, onFound }: { game: Game; b: Business; onFound: () => void }) {
  const { state } = game;
  const others = life(state).firms ?? [];
  const block = foundBlock(state);
  if (!others.length && block) return null;
  return (
    <div className="holding">
      {allFirms(state).map((f, i) => (
        <button key={`${f.id}${f.foundedAge}${i}`} type="button" className={i ? '' : 'is-active'} aria-pressed={!i} onClick={() => i && game.run((s) => switchFirm(s, i - 1))}>
          <span className="tab-sym" aria-hidden="true">{f.emoji}</span>
          <span className="holding-name">{f.name}</span>
          <span className="small">{f.build ? tr`im Bau` : f.lastProfit >= 0 ? `+${formatMoney(f.lastProfit, state)}` : `−${formatMoney(-f.lastProfit, state)}`}</span>
        </button>
      ))}
      {!block && (
        <button type="button" onClick={onFound}>
          <span className="tab-sym" aria-hidden="true">➕</span>
          <span className="holding-name">{tr`Neue Firma`}</span>
          <span className="small">{b.ousted ? tr`läuft ohne dich` : tr`die Leitung passt auf`}</span>
        </button>
      )}
    </div>
  );
}

/** Geld aus der Kasse an eine Schwesterfirma. */
export function SisterCash({ game, b }: { game: Game; b: Business }) {
  const { state } = game;
  const others = life(state).firms ?? [];
  if (!others.length || b.cash <= 0) return null;
  return (
    <>
      <h4 className="section-title small">{tr`🔁 An deine anderen Firmen`}</h4>
      {others.map((f, i) => (
        <div key={i} className="chip-row">
          <span className="small">{f.emoji} {f.name}</span>
          {[0.1, 0.5].map((x) => <button key={x} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => moveCash(s, i, b.cash * x))}>{formatMoney(Math.round(b.cash * x), state)}</button>)}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Baustelle

/** Der Bau als Turm: unten die geschafften Etappen, oben, was noch fehlt. */
export function Site({ game }: { game: Game }) {
  const { state, content } = game;
  const v = siteView(state, content);
  if (!v) return null;
  const now = siteView(state, content, v.mode)!;
  return (
    <div className="site">
      <ol className="site-tower" reversed>
        {v.steps.map((name, i) => ({ name, i })).reverse().map(({ name, i }) => (
          <li key={i} className={i < v.step ? 'is-done' : i === v.step ? 'is-now' : ''} style={{ '--n': i } as CSSProperties}>
            <span>{name}</span>
            <span className="small">{i < v.step ? tr`steht` : i === v.step ? tr`${now.chance} % · ${formatMoney(now.cost, state)}` : ''}</span>
          </li>
        ))}
      </ol>
      <div className="site-modes">
        {(Object.keys(BUILD_MODES) as BuildMode[]).map((m) => {
          const x = siteView(state, content, m)!;
          return <button key={m} type="button" className={m === v.mode ? 'is-active' : ''} aria-pressed={m === v.mode} onClick={() => game.apply((s) => setBuildMode(s, m))}><span>{BUILD_MODES[m].emoji} {BUILD_MODES[m].label}</span><strong>{x.chance} %</strong><span className="small">{formatMoney(x.cost, state)}</span></button>;
        })}
      </div>
      <p className="muted small">{BUILD_MODES[v.mode].hint}. {v.slips ? tr`Jeder Rückschlag macht den nächsten Versuch leichter.` : tr`Geht es schief, ist ein Drittel des Geldes weg.`}</p>
      {v.short && <p className="small down">{tr`🚧 In der Kasse fehlen ${formatMoney(v.cost - currentCash(state), state)}. Ohne das Geld steht der Bau still.`}</p>}
    </div>
  );
}
const currentCash = (s: GameState) => Math.max(0, life(s).business?.cash ?? 0);

/** Statt des Jahresplans, solange gebaut wird. */
export function BuildPane({ game, b }: { game: Game; b: Business }) {
  const { state } = game;
  const works = b.report?.works ?? [];
  return (
    <>
      <h4 className="section-title small">{tr`Bis zur Eröffnung`}</h4>
      <p className="muted small">{tr`Verkauft wird erst, wenn alles steht. Bis dahin zählt nur: genug Geld in der Kasse und eine kluge Bauweise.`}</p>
      <Site game={game} />
      {works.length > 0 && <p className="small">{tr`Letztes Jahr:`} {works.map((w) => `${w.emoji} ${w.name} ${w.result === 'ok' ? '✅' : w.result === 'stopp' ? '🚧' : '🧱'}`).join(' · ')}</p>}
      <p className="muted small">{tr`Laufende Kosten letztes Jahr: ${formatMoney(Math.max(0, -b.lastProfit), state)}. Mehr Geld gibt es unter Geld und Investoren.`}</p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Gründerwoche

/** Die Woche in Zehn-Stunden-Blöcken. Was über 60 Stunden liegt, zahlst du mit Kraft. */
export function WeekCard({ game, b }: { game: Game; b: Business }) {
  const { state } = game;
  const w = weekOf(state, b);
  const hours = weekHours(w);
  const max = weekLimit(state);
  const toll = weekToll(state, b);
  const job = !!life(state).job;
  return (
    <>
      <h4 className="section-title small">{tr`Deine Woche`} <span className="muted">{job ? tr`${hours} von ${max * 10} Stunden neben dem Job` : tr`${hours} Stunden`}</span></h4>
      <div className="week-bar" aria-hidden="true">
        {WEEK_AREAS.flatMap((a) => Array.from({ length: w[a.id] }, (_, i) => <span key={a.id + i} className={`is-${a.id}`}>{a.emoji}</span>))}
        {Array.from({ length: Math.max(0, max - hours / 10) }, (_, i) => <span key={i} />)}
      </div>
      <ul className="week-rows">
        {WEEK_AREAS.map((a) => (
          <li key={a.id}>
            <span><strong>{a.emoji} {a.label}</strong><span className="muted small">{a.hint}</span></span>
            <span className="stepper">
              <button type="button" disabled={!w[a.id]} aria-label={tr`Weniger ${a.label}`} onClick={() => game.apply((s) => setWeek(s, a.id, w[a.id] - 1))}>−</button>
              <strong>{w[a.id] * 10}</strong>
              <button type="button" disabled={hours >= max * 10 || w[a.id] >= 6} aria-label={tr`Mehr ${a.label}`} onClick={() => game.apply((s) => setWeek(s, a.id, w[a.id] + 1))}>+</button>
            </span>
          </li>
        ))}
      </ul>
      <p className={`small${toll.burnout ? ' down' : ' muted'}`}>
        {!hours ? tr`Neben dem Job hast du bis zu ${max * 10} Stunden für die Firma. Ohne dich läuft sie auf Sparflamme.` : toll.burnout ? tr`🔥 So hältst du nicht lange durch: jedes Jahr ${toll.burnout} % Burnout, Gesundheit ${toll.health}, Glück ${toll.happiness}, und zu Hause wird es kühl.`
          : toll.health < 0 ? tr`Kostet im Jahr Gesundheit ${toll.health}, Glück ${toll.happiness} und Nähe zu Hause.`
            : toll.happiness > 0 ? tr`Entspannt. Das tut dir und allen zu Hause gut.` : tr`Viel, aber machbar. Ab 70 Stunden zahlst du mit Kraft.`}
      </p>
    </>
  );
}

export function Grind({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  return (
    <>
      <h4 className="section-title small">{tr`Selbst anpacken`}</h4>
      {(b.insight ?? 0) > 0 && <Meter label={tr`Kundenwissen`} emoji="💬" value={b.insight!} />}
      <MoveTiles game={game} b={b} moves={grindMoves(state, content)} act={(s, id) => grindMove(s, content, id)} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Investoren

function Sheet({ game, b, s, best }: { game: Game; b: Business; s: TermSheet; best: boolean }) {
  const { state, content } = game;
  const [open, setOpen] = useState(best);
  const f = fundOf(s.fund);
  const share = sheetShare(s);
  const moves = sheetMoves(state, content, s);
  const strike = (id: string) => moves.find((m) => m.id === `streich_${id}`);
  return (
    <li className={`person sheet${open ? ' is-open' : ''}`}>
      <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="job-emoji" aria-hidden="true">{f.emoji}</span>
        <span className="job-info">
          <span className="job-title">{f.name}</span>
          <span className="small"><strong>{formatMoney(s.amount, state)}</strong> {tr`für ${pctText(share)}`}</span>
          <span className="muted small">{s.clauses.length ? s.clauses.map((c) => `${clause(c).emoji} ${clause(c).name}`).join(' · ') : tr`Keine Haken`}</span>
        </span>
        <span className="patience" aria-label={tr`Geduld ${s.patience}`}>{Array.from({ length: Math.max(s.patience, f.geduld) }, (_, i) => <i key={i} className={i < s.patience ? 'is-on' : ''} />)}</span>
      </button>
      {open && (
        <>
          <p className="small">{f.text} <strong>{f.hilfe}.</strong></p>
          <p className="muted small">{tr`Bewertung ${formatMoney(s.pre, state)}. Dir bleiben ${pctText(b.ownership * (1 - share))}.`}</p>
          {s.clauses.length > 0 && (
            <ul className="move-list">
              {s.clauses.map((c) => {
                const m = strike(c);
                return (
                  <li key={c}>
                    <span className="small"><strong>{clause(c).emoji} {clause(c).name}:</strong> {clause(c).text}</span>
                    {m && <button type="button" className="btn btn-secondary btn-small" disabled={!m.enabled} onClick={() => game.run((x) => negotiate(x, content, s.id, m.id))}>{tr`✂️ Streichen lassen`} · {m.chance}{'\u00a0%'}</button>}
                  </li>
                );
              })}
            </ul>
          )}
          <ul className="move-list">
            {moves.filter((m) => !m.id.startsWith('streich_')).map((m) => (
              <li key={m.id}>
                <button type="button" className="btn btn-secondary btn-small" disabled={!m.enabled} onClick={() => game.run((x) => negotiate(x, content, s.id, m.id))}>{m.emoji} {m.label}{m.chance !== undefined ? ` · ${m.chance}\u00a0%` : ''}</button>
                <span className="muted small">{m.hint}</span>
              </li>
            ))}
          </ul>
          <div className="chip-row"><button type="button" className="btn btn-primary btn-small" onClick={() => game.run((x) => signSheet(x, content, s.id))}>{tr`✍️ Unterschreiben`}</button></div>
        </>
      )}
    </li>
  );
}

export function InvestorPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const rounds = roundOffers(state, content);
  const others = b.investors.reduce((s, i) => s + i.share, 0);
  const teamEq = b.team.reduce((s, p) => s + (p.equity ?? 0), 0);
  const sources = sourceMoves(state, content);
  const goal = b.board ? growthGoal(state, b) : 0;
  return (
    <>
      {b.talks && (
        <>
          <h4 className="section-title small">{tr`Auf dem Tisch`}</h4>
          <List className="job-list">{b.talks.sheets.map((s, i) => <Sheet key={s.id} game={game} b={b} s={s} best={!i} />)}</List>
          <p className="muted small">{tr`Unterschreibe eines, bevor das Jahr um ist. Jedes Nein kostet Geduld. Ist sie leer, steht der Fonds auf.`}</p>
        </>
      )}

      <h4 className="section-title small">{tr`🥧 Wem gehört die Firma?`}</h4>
      <div className="captable" aria-label={tr`Anteile`}>
        <span className="cap-you" style={{ flexGrow: b.ownership }}>{tr`Du`} {pctText(b.ownership)}</span>
        {others > 0.001 && <span className="cap-inv" style={{ flexGrow: others }}>{tr`Investoren`} {pctText(others)}</span>}
        {teamEq > 0.001 && <span className="cap-team" style={{ flexGrow: Math.max(teamEq, 0.06) }}>{tr`Team`} {pctText(teamEq)}</span>}
      </div>
      {b.investors.length > 0 && (
        <ul className="cap-list">
          {b.investors.filter((i) => i.share > 0.0005).map((i, n) => (
            <li key={n} className="small"><strong>{i.fund ? `${fundOf(i.fund).emoji} ` : ''}{i.name}</strong> {pctText(i.share)}{i.clauses?.length ? <span className="muted"> · {i.clauses.map((c) => clause(c).name).join(', ')}</span> : null}</li>
          ))}
        </ul>
      )}
      {(b.notes?.length || b.friends) ? <p className="muted small">{b.notes?.length ? tr`📜 Wandeldarlehen offen: ${fmt(b.notes.reduce((s, n) => s + n.amount, 0))}. ` : ''}{b.friends ? tr`👪 Freunde und Familie: ${fmt(b.friends)} geliehen.` : ''}</p> : null}

      {b.board && (
        <>
          <h4 className="section-title small">{tr`Beirat`}</h4>
          <Meter label={tr`Vertrauen`} emoji="🤝" value={b.board.trust} />
          <p className="muted small">
            {b.build ? tr`Sie wollen jedes Jahr eine geschaffte Bauetappe sehen.` : tr`Sie erwarten nächstes Jahr ${Math.round(goal * 100)} % Wachstum.`}{' '}
            {b.board.trust < 25 && b.ownership < 0.5 ? tr`⚠️ So stimmen sie bald über dich ab.` : b.ownership < 0.5 ? tr`Unter 25 stimmen sie über dich ab.` : tr`Rauswerfen können sie dich nicht, dir gehört die Mehrheit.`}
          </p>
        </>
      )}
      <MoveTiles game={game} b={b} moves={boardMoves(state, content)} act={(s, id) => boardMove(s, content, id)} />

      {rounds.length > 0 && !b.talks && (
        <>
          <h4 className="section-title small">{tr`🎤 Investoren`}</h4>
          <List className="job-list">
            {rounds.map((o) => (
              <li key={o.round.id} className={`job${o.eligible ? '' : ' is-locked'}`}>
                <span className="job-emoji" aria-hidden="true">{o.round.emoji}</span>
                <div className="job-info">
                  <span className="job-title">{o.round.name}</span>
                  {o.eligible ? (
                    <>
                      <span className="muted small">{tr`etwa`} {fmt(o.amount)} {tr`für`} {pctText(o.round.share)} {tr`· dein Anteil danach`} {pctText(o.ownershipAfter)}</span>
                      <span className="muted small"><span className={`scene-badge ${o.chance >= 60 ? 'is-good' : o.chance >= 30 ? 'is-mid' : 'is-bad'}`}>🎲 {o.chance} %</span> {tr`Chance bei durchschnittlichem Pitch`}</span>
                    </>
                  ) : (
                    <span className="muted small">🔒 {o.reason}</span>
                  )}
                </div>
                <button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => startPitch(s, content, o.round.id))}>{o.round.id === 'ipo' ? tr`Roadshow` : tr`Pitchen`}</button>
              </li>
            ))}
          </List>
          <p className="muted small">{tr`Ein guter Pitch bringt mehrere Angebote auf den Tisch. Danach wird verhandelt: Preis, Klauseln und wer mit am Tisch sitzt.`}</p>
        </>
      )}

      {sources.length > 0 && (
        <>
          <h4 className="section-title small">{tr`Andere Wege an Geld`}</h4>
          <MoveTiles game={game} b={b} moves={sources} act={(s, id) => sourceMove(s, content, id)} />
        </>
      )}

      {b.listed && (
        <>
          <h4 className="section-title small">{tr`🔔 Deine Aktien`}</h4>
          <p className="small">{tr`Börsenwert`} {fmt(b.valuation)} {tr`· Stimmung an der Börse`} {b.listed.sentiment >= 1 ? '📈' : '📉'} {Math.round(b.listed.sentiment * 100)} %</p>
          <div className="chip-row">
            {[0.02, 0.05, 0.1].filter((f) => f <= b.ownership).map((f) => (
              <button key={f} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => sellShares(s, content, f))}>{pctText(f)} {tr`verkaufen ·`} {fmt(f * b.valuation * 0.97)}</button>
            ))}
          </div>
          <p className="muted small">{tr`Große Verkäufe drücken den Kurs. Gewinne werden mit 25 % versteuert.`}</p>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Ausbau

/** Größe als Häuserzeile: Jede Stufe ist ein höheres Haus. */
function Skyline({ game, b }: { game: Game; b: Business }) {
  const now = stageOf(b, localFactors(game.state).k);
  const next = STAGES[now + 1];
  return (
    <>
      <ol className="skyline" aria-label={tr`Größe der Firma`}>
        {STAGES.map((s, i) => (
          <li key={s.id} className={i < now ? 'is-done' : i === now ? 'is-now' : ''} style={{ '--h': i } as CSSProperties}><span aria-hidden="true">{s.emoji}</span></li>
        ))}
      </ol>
      <p><strong>{STAGES[now].name}</strong> <span className="muted small">{STAGES[now].text}</span></p>
      {next && <p className="muted small">{tr`Nächste Größe: ${next.name}, ab ${next.staff.toLocaleString()} Leuten oder ${formatMoney(next.value * localFactors(game.state).k, game.state)} Firmenwert.`}</p>}
    </>
  );
}

export function GrowPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const roads = crossroads(state);
  const projects = bigProjects(state, content);
  const toggle = (id: string) => setOpen(open === id ? null : id);
  const row = (id: string, emoji: string, title: string, sub: ReactNode, body: ReactNode, extra?: ReactNode) => (
    <li key={id} className={`person${open === id ? ' is-open' : ''}`}>
      <button type="button" className="person-head" aria-expanded={open === id} onClick={() => toggle(id)}>
        <span className="job-emoji" aria-hidden="true">{emoji}</span>
        <span className="job-info"><span className="job-title">{title}</span>{sub}</span>
        {extra}
      </button>
      {open === id && body}
    </li>
  );
  return (
    <>
      <Skyline game={game} b={b} />

      {b.project && (
        <>
          <h4 className="section-title small">{siteView(state, content)!.emoji} {siteView(state, content)!.name}</h4>
          <Site game={game} />
          <div className="chip-row"><button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.run(stopProject)}>{tr`Projekt abblasen`}</button></div>
        </>
      )}

      <h4 className="section-title small">{tr`Weichen`}</h4>
      <List className="job-list">
        {roads.map((r) => {
          const c = r.paths.find((p) => p.chosen);
          return row(r.road.id, c?.emoji ?? r.road.emoji, r.road.name,
            c ? <span className="small">{c.name}</span> : r.locked ? <span className="muted small">🔒 {r.locked}</span> : <span className="scene-badge is-mid">{tr`Entscheidung offen`}</span>,
            <>
              <p className="small">{r.road.frage}</p>
              <ul className="move-list">
                {r.paths.map((p) => (
                  <li key={p.id}>
                    <button type="button" className={`btn ${p.chosen ? 'btn-primary' : 'btn-secondary'} btn-small`} aria-pressed={p.chosen} disabled={!p.move.enabled} onClick={() => game.run((s) => choosePath(s, content, r.road.id, p.id))}>{p.emoji} {p.name}{p.chosen ? ' ✅' : ''}{p.move.cost ? ` · ${formatMoney(p.move.cost, state)}` : ''}{c && !p.chosen ? <> <Stir b={b} n={p.move.load} /></> : null}</button>
                    <span className="muted small">{p.text}</span>
                    <Tags tags={p.tags} />
                  </li>
                ))}
              </ul>
            </>);
        })}
      </List>

      <h4 className="section-title small">{tr`Großprojekte`}{b.done?.length ? <span className="muted"> {tr`${b.done.length} geschafft`}</span> : null}</h4>
      {(b.build || !b.years.length) && <p className="muted small">{b.build ? tr`🔒 Kommen nach der Eröffnung dran.` : tr`🔒 Kommen nach dem ersten vollen Geschäftsjahr dran.`}</p>}
      {!b.build && b.years.length > 0 && <List className="job-list">
        {projects.map((p) => row(p.project.id, p.project.emoji, p.project.name,
          <span className="muted small">{p.project.stufe > stageOf(b, localFactors(state).k) ? `🔒 ${p.move.reason ?? ''}` : tr`${p.project.etappen.length} Etappen je ${formatMoney(p.cost, state)}`}</span>,
          <>
            <p className="small">{p.project.text}</p>
            <Tags tags={p.tags} />
            <p className="muted small">{p.project.etappen.join(', ')}. {tr`Jede Etappe klappt mit etwa ${p.chance} %.`}</p>
            <div className="chip-row"><button type="button" className="btn btn-primary btn-small" disabled={!p.move.enabled} onClick={() => { setOpen(null); game.run((s) => startProject(s, content, p.project.id)); }}>{tr`Loslegen`} <Stir b={b} n={p.move.load} /></button></div>
            {p.move.reason && <p className="muted small">🔒 {p.move.reason}</p>}
          </>))}
      </List>}
    </>
  );
}

/** Ausland, Teil des Markt-Reiters. */
export function Abroad({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const list = foreignMarkets(state, content);
  const small = stageOf(b, localFactors(state).k) < 2;
  return (
    <>
      <h4 className="section-title small">{tr`Ausland`}{b.regions?.length ? <span className="muted"> {b.regions.length}/{list.length}</span> : null}</h4>
      {small ? <p className="muted small">{tr`🔒 Ab der Größe „${STAGES[2].name}“ kannst du andere Länder erobern.`}</p> : (
        <List className="job-list">
          {list.map((v) => (
            <li key={v.market.id} className={`person${open === v.market.id ? ' is-open' : ''}`}>
              <button type="button" className="person-head" aria-expanded={open === v.market.id} onClick={() => setOpen(open === v.market.id ? null : v.market.id)}>
                <span className="job-emoji" aria-hidden="true">{v.market.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{v.market.name}</span>
                  <span className="muted small">{v.done ? tr`✅ vor Ort` : `${formatMoney(v.move.cost, state)} · ${v.move.chance} %`}</span>
                </span>
              </button>
              {open === v.market.id && (
                <>
                  <p className="small">{v.market.text}</p>
                  <Tags tags={v.tags} />
                  {!v.done && <div className="chip-row"><button type="button" className="btn btn-primary btn-small" disabled={!v.move.enabled} onClick={() => game.run((s) => enterMarket(s, content, v.market.id))}>{tr`Markt erobern`} · {v.move.chance} % <Stir b={b} n={v.move.load} /></button></div>}
                  {!v.done && v.move.reason && <p className="muted small">🔒 {v.move.reason}</p>}
                </>
              )}
            </li>
          ))}
        </List>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Gründerruf

export function RepCard({ game }: { game: Game }) {
  const { state } = game;
  const [open, setOpen] = useState(false);
  return (
    <>
      <Meter label={tr`Gründerruf`} emoji="🏅" value={founderRep(state)} />
      <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{tr`Woraus er besteht`}</button>
      {open && <p className="small">{repParts(state).map((p) => `${p.text} ${p.value > 0 ? '+' : '−'}${Math.abs(p.value)}`).join(' · ')}</p>}
      <p className="muted small">{tr`Mit gutem Ruf geben Partner, Banken und Staat mehr, und du brauchst weniger eigenes Geld.`}</p>
    </>
  );
}
