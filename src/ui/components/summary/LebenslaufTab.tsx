/* Lebensende, Reiter Lebenslauf: Schule, Stellen, eigene Firmen, Ämter und Haft auf einer gemeinsamen Zeitachse, darunter jede Firma im Detail. */
import { useMemo } from 'react';
import type { GameState } from '../../../core';
import { compactNumber, cvEntries, firmOutcome, firmReviews, formatMoney, type CvEntry, type FirmReview, type LifeContent } from '../../../life';
import { tr } from '../../../i18n';
import { erinnerungen } from '../../panorama/erinnerung';
import { Erinnerung } from '../../panorama/Panorama';
import { phaseOf, PHASES } from '../../theme';
import { LineChart } from '../charts/LineChart';

export function LebenslaufTab({ state, content }: { state: GameState; content: LifeContent }) {
  const age = Math.max(1, state.character.age);
  const entries = useMemo(() => cvEntries(state), [state]);
  const firms = useMemo(() => firmReviews(state), [state]);
  const bilder = useMemo(() => [...erinnerungen(state)].sort((a, b) => a[0] - b[0]), [state]);
  return (
    <>
      {bilder.length > 1 && (
        <>
          <h3 className="summary-subtitle">{tr`Bilder deines Lebens`}</h3>
          <ul className="album" tabIndex={0}>
            {bilder.map(([a, bau]) => (
              <li key={a}>
                <Erinnerung bau={bau} farbe={phaseOf(a).light.ground} />
                <span>{a === 0 ? tr`Geburt` : tr`mit ${a}`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {entries.length === 0 ? (
        <p className="muted">{tr`Für einen Lebenslauf hat die Zeit nicht gereicht.`}</p>
      ) : (
        <>
          <div className="cv-axis" aria-hidden="true">
            <Track from={0} to={age} age={age} />
            <span className="muted small"><i>0</i><i>{Math.round(age / 2)}</i><i>{age}</i></span>
          </div>
          <ul className="cv">
            {entries.map((e, i) => <CvRow key={i} e={e} age={age} />)}
          </ul>
        </>
      )}
      {firms.length > 0 && (
        <>
          <h3 className="summary-subtitle">{firms.length === 1 ? tr`Dein Unternehmen` : tr`Deine Unternehmen`}</h3>
          {[...firms].sort((a, b) => b.peakValue - a.peakValue).map((f, i) => <Firm key={i} f={f} state={state} content={content} />)}
        </>
      )}
    </>
  );
}

function CvRow({ e, age }: { e: CvEntry; age: number }) {
  return (
    <li>
      <span className="job-emoji" aria-hidden="true">{e.emoji}</span>
      <div>
        <span className="job-title">{e.title}</span>
        {e.sub && <span className="muted small">{e.sub}</span>}
        {e.steps && (
          <ol className="career-steps">
            {e.steps.map((s, i) => <li key={i} className="small">{s.title} <span className="muted">{span(s.from, s.to)}</span></li>)}
          </ol>
        )}
      </div>
      <strong className="cv-years">{span(e.from, e.to)}</strong>
      <Track from={e.from} to={e.to} age={age} />
    </li>
  );
}

const span = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);

/** Zeitachse des ganzen Lebens, gefüllt ist die Spanne in den Farben der Lebensphasen. */
function Track({ from, to, age }: { from: number; to: number; age: number }) {
  const end = Math.max(to, from + age / 90);
  const parts = PHASES.map((p, i) => ({ p, a: Math.max(from, p.from), b: Math.min(end, PHASES[i + 1]?.from ?? Infinity) })).filter((x) => x.b > x.a);
  return (
    <span className="cv-track" aria-hidden="true">
      {parts.map(({ p, a, b }) => <i key={p.id} style={{ left: `${(Math.min(a, age) / age) * 100}%`, width: `${(Math.max(0, Math.min(b, age * 1.012) - a) / age) * 100}%`, background: phaseOf(p.from).light.ground }} />)}
    </span>
  );
}

function Firm({ f, state, content }: { f: FirmReview; state: GameState; content: LifeContent }) {
  const fmt = (v: number) => formatMoney(v, state);
  const years = f.years ?? [];
  const run = Math.max(1, f.toAge - f.fromAge);
  const roles = content.business?.roles ?? [];
  const rows: [string, string][] = [
    [tr`Zeitraum`, `${f.fromAge < 0 ? tr`vor deiner Zeit` : f.fromAge}–${f.toAge} (${run === 1 ? tr`1 Jahr` : tr`${run} Jahre`})`],
    [tr`Höchster Wert deines Anteils`, fmt(f.peakValue)],
    [tr`Größte Belegschaft`, f.peakStaff === 1 ? tr`1 Person` : tr`${compactNumber(f.peakStaff)} Leute`],
  ];
  if (f.invested) rows.push([tr`Eigenes Geld`, fmt(f.invested)]);
  if (f.raised) rows.push([tr`Von Investoren`, fmt(f.raised)]);
  if (f.revenueTotal) rows.push([tr`Umsatz insgesamt`, fmt(f.revenueTotal)]);
  if (f.profitTotal) rows.push([f.profitTotal > 0 ? tr`Gewinn insgesamt` : tr`Verlust insgesamt`, fmt(f.profitTotal)]);
  if (f.best) rows.push([tr`Bestes Jahr`, tr`${fmt(f.best[1])} mit ${f.best[0]}`]);
  if (f.ipoAge !== undefined) rows.push([tr`Börsengang`, tr`im Alter von ${f.ipoAge}`]);
  if (f.payout) rows.push([tr`Erlös am Ende`, fmt(f.payout)]);
  if (f.outcome === 'laufend' && f.ownership !== undefined && f.ownership < 0.995) rows.push([tr`Dein Anteil zuletzt`, `${Math.round(f.ownership * 100)} %`]);
  return (
    <section className="firm">
      <header>
        <span className="job-emoji" aria-hidden="true">{f.emoji}</span>
        <div>
          <h4>{f.name}</h4>
          <span className="muted small">{firmOutcome(f)}</span>
        </div>
      </header>
      <p>{verdict(f, state)}</p>
      {years.length > 2 && <LineChart ages={years.map((y) => y[0])} values={years.map((y) => y[1])} format={fmt} height={110} label={tr`Umsatz im Verlauf`} />}
      {years.length > 2 && <p className="muted small firm-chart">{tr`Umsatz je Jahr`}</p>}
      <dl className="summary-grid">
        {rows.map(([k, v]) => <div key={k} className="summary-pair"><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {f.highlights && f.highlights.length > 0 && <ul className="firm-notes">{f.highlights.slice(0, 8).map((h, i) => <li key={i}>{h}</li>)}</ul>}
      {f.team && f.team.length > 0 && (
        <p className="muted small">{tr`An deiner Seite:`} {f.team.map((m) => `${m.name} (${roles.find((r) => r.id === m.role)?.name ?? m.role})`).join(', ')}</p>
      )}
    </section>
  );
}

/** Ein Satz, der die Firma einordnet. */
function verdict(f: FirmReview, state: GameState): string {
  const run = f.toAge - f.fromAge;
  const factor = f.invested ? f.peakValue / f.invested : 0;
  if (f.outcome === 'pleite' && run <= 2) return tr`Kurz, laut und teuer. Das Schild war noch nicht trocken.`;
  if (f.outcome === 'pleite') return tr`${run} Jahre lang ging es irgendwie weiter, dann nicht mehr.`;
  if (factor >= 20) return tr`Aus ${formatMoney(f.invested!, state)} wurden ${formatMoney(f.peakValue, state)}. In der Bank wird das heute noch als Beispiel erzählt.`;
  if (f.peakStaff >= 200) return tr`Ein Laden, in dem sich nicht mehr alle beim Vornamen kannten. Dich kannten sie.`;
  if (run >= 25) return tr`${run} Jahre, mehrere Kaffeemaschinen und kein einziger ruhiger Dezember.`;
  if (f.profitTotal < 0) return tr`Verdient hast du daran wenig. Gelernt hast du, was Umsatzsteuer ist.`;
  if (f.outcome === 'verkauft') return tr`Im richtigen Moment losgelassen, oder jedenfalls in einem.`;
  return tr`Klein genug, um jede Rechnung zu kennen, groß genug, um nachts wach zu liegen.`;
}
