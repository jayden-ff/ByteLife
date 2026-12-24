import { useMemo, useState, type CSSProperties } from 'react';
import type { Game } from '../../../app/useGame';
import {
  acceptPlan,
  companyMove,
  dirtyMoves,
  forecast,
  formatMoney,
  goalOptions,
  goalText,
  incidentRisk,
  jahre,
  moveInfo,
  moveText,
  MOODS,
  newOffers,
  nextOfferAt,
  offerDef,
  ownPower,
  planView,
  PRICE_MAX,
  PRICE_MIN,
  rivalMoves,
  setGoal,
  setPlan,
  STYLES,
  trendMood,
  world,
  type Business,
  type BusinessDef,
  type CompanyMoveInfo,
  type PlanLine,
  type Trend,
} from '../../../life';
import { numberLocale, tr } from '../../../i18n';
import { ChanceBar } from '../charts/LineChart';
import { List } from '../List';
import { CompanyLine } from './BusinessTab';

const num = (v: number) => (v >= 1_000_000 ? tr`${(v / 1_000_000).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} Mio.` : Math.round(v).toLocaleString(numberLocale()));

/** Was ein Zug mit dem Trubel macht. Farbe = Risiko, dass danach sofort etwas schiefgeht. */
export function Stir({ b, n }: { b: Business; n: number }) {
  if (!n) return null;
  const risk = n > 0 ? incidentRisk(b, n) : 0;
  return <span className={`stir${n < 0 ? ' is-calm' : risk >= 0.3 ? ' is-hot' : risk > 0 ? ' is-warm' : ''}`} aria-label={n > 0 ? tr`${n} Trubel, ${Math.round(risk * 100)} % Zwischenfall` : tr`${-n} weniger Trubel`}>🌪️ {n > 0 ? '+' : '−'}{Math.abs(n)}</span>;
}

function Mood({ t }: { t: Trend }) {
  const m = MOODS[trendMood(t)];
  return <span className={`scene-badge is-${m.tone}`}>{m.emoji} {m.label}</span>;
}

/** Trend der letzten Jahre als Linie, die Schätzung fürs nächste Jahr als Kegel. */
function TrendLine({ t }: { t: Trend }) {
  const W = 92;
  const H = 34;
  const h = t.hist.slice(-7);
  const y = (v: number) => H - 3 - ((Math.min(1.75, Math.max(0.45, v)) - 0.45) / 1.3) * (H - 6);
  const step = (W - 26) / Math.max(1, h.length - 1);
  const x0 = (h.length - 1) * step;
  const lo = t.est * Math.exp(-1.3 * t.err);
  const hi = t.est * Math.exp(1.3 * t.err);
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <path className="trend-cone" d={`M${x0},${y(h[h.length - 1])}L${W - 2},${y(hi)}L${W - 2},${y(lo)}Z`} />
      <path className="trend-line" d={`M${h.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join('L')}`} />
      <circle className="trend-dot" cx={x0} cy={y(h[h.length - 1])} r="3.5" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Plan

export function PlanPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const [draft, setDraft] = useState<{ id: string; price?: number; units?: number } | undefined>();
  const [line, setLine] = useState(false);
  const plan = planView(state, content, draft);
  const fc = useMemo(() => forecast(state, content, b), [state, content, b]);
  const fmt = (v: number) => formatMoney(v, state);
  const commit = (id: string, patch: { price?: number; units?: number }) => {
    setDraft(undefined);
    game.apply((s) => setPlan(s, content, id, patch));
  };
  const diff = plan.staffNext - b.staff;

  return (
    <>
      {b.report && <LastYear b={b} game={game} />}
      <Goal game={game} b={b} />

      <h4 className="section-title small">{tr`Was wollen die Leute nächstes Jahr?`}</h4>
      <p className="muted small">{tr`Der Hügel zeigt, wie viel gefragt sein könnte. Schieb den Punkt: Links bleiben Leute hungrig, rechts bleibst du auf Resten sitzen.`}</p>
      {plan.lines.map((l) => (
        <DemandHill
          key={l.product.id}
          line={l}
          game={game}
          disabled={!!b.ousted}
          onDraft={(patch) => setDraft({ id: l.product.id, price: l.product.price, units: l.units, ...patch })}
          onCommit={(patch) => commit(l.product.id, patch)}
        />
      ))}
      <p className="small">
        {plan.staffNeeded === 1 ? tr`Dafür braucht ihr eine Person, ihr seid ${b.staff}.` : tr`Dafür braucht ihr ${plan.staffNeeded} Leute, ihr seid ${b.staff}.`}{' '}
        <span className="muted">{b.plan.autoStaff ? (diff === 1 ? tr`Zu Jahresbeginn kommt eine Person dazu.` : diff > 0 ? tr`${diff} kommen zu Jahresbeginn dazu.` : diff === -1 ? tr`Eine Person muss gehen.` : diff < 0 ? tr`${-diff} müssen gehen.` : '') : tr`Einstellen musst du selbst (Team).`}{plan.staffNeeded > plan.staffNext ? tr` Das reicht nicht ganz, ein Teil bleibt liegen.` : ''}</span>
      </p>
      {!b.ousted && (
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => game.apply((s) => acceptPlan(s, content))}>{b.planned ? tr`Auf Schätzung zurücksetzen` : tr`Schätzung übernehmen`}</button>
          <span className="muted small">{b.planned ? tr`✅ Plan steht` : tr`Ohne Plan schätzt dein Team grob selbst.`}</span>
        </div>
      )}

      <h4 className="section-title small">{tr`So könnte es laufen`}</h4>
      <ChanceBar percent={fc.profitChance} label={tr`Gewinn`} />
      <ChanceBar percent={fc.survive3} label={tr`Übersteht 3 Jahre`} />
      <p className="muted small">
        {tr`Umsatz wahrscheinlich`} {fmt(fc.revenue[0])} {tr`bis`} {fmt(fc.revenue[2])}{tr`. Ergebnis im Mittel`} {fc.profit[1] >= 0 ? tr`${fmt(fc.profit[1])} Gewinn` : tr`${fmt(-fc.profit[1])} Verlust`}.
        {Number.isFinite(fc.runway) && tr` Kasse und Kreditrahmen reichen dann noch etwa ${fc.runway.toLocaleString(numberLocale())} Jahre.`}
      </p>

      <button type="button" className="btn btn-ghost btn-small" aria-expanded={line} onClick={() => setLine(!line)}>{tr`⚙️ Fokus, Gehälter, Ausschüttung`}</button>
      {line && <CompanyLine game={game} b={b} />}
    </>
  );
}

function DemandHill({ line: l, game, disabled, onDraft, onCommit }: { line: PlanLine; game: Game; disabled: boolean; onDraft: (p: { price?: number; units?: number }) => void; onCommit: (p: { price?: number; units?: number }) => void }) {
  const { state } = game;
  const o = l.offer;
  // Die Skala bleibt beim Preisschieben stehen, damit man sieht, wie der Hügel wandert.
  const [scale, setScale] = useState<number | null>(null);
  const max = scale ?? Math.max(4, l.demand * Math.exp(l.sigma * 2.3), l.units * 1.08);
  const hold = () => { if (scale === null) setScale(max); };
  const release = (patch: { price?: number; units?: number }) => { setScale(null); onCommit(patch); };

  const W = 340;
  const H = 96;
  const N = 48;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const v = (i / N) * max;
    const z = v > 0 ? Math.log(v / Math.max(1e-9, l.demand)) / l.sigma : -9;
    return [(i / N) * W, H - Math.exp((-z * z) / 2) * (H - 10)] as const;
  });
  const path = `M0,${H}L${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}L${W},${H}Z`;
  const cut = Math.min(1, l.units / max);
  const price = world.localPrice(state, Math.round(o.price * l.product.price * 100)) / 100;
  const money = price >= 100 ? formatMoney(price, state) : formatMoney(1, state).replace('1', price.toLocaleString(numberLocale(), { minimumFractionDigits: price < 20 ? 2 : 0, maximumFractionDigits: price < 20 ? 2 : 0 }));
  const step = max > 2000 ? 10 ** (Math.floor(Math.log10(max)) - 2) : 1;
  const last = l.product.last;
  const lastX = last && last.demand <= max ? last.demand / max : null;

  return (
    <div className="demand">
      <div className="demand-head">
        <strong>{o.emoji} {o.name}</strong>
        <Mood t={l.trend} />
      </div>
      <div className="demand-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="demand-hill" d={path} />
          <path className="demand-fill" d={path} style={{ clipPath: `inset(0 ${(1 - cut) * 100}% 0 0)` } as CSSProperties} />
        </svg>
        {lastX !== null && <span className={`demand-last${lastX < cut || lastX > 0.72 ? ' is-left' : ''}`} style={{ left: `${lastX * 100}%` }}><i>{tr`letztes Jahr`}</i></span>}
        <span className={`demand-flag${cut > 0.62 ? ' is-left' : ''}`} style={{ left: `${cut * 100}%` }}>{num(l.units)} {o.per}</span>
      </div>
      <input
        type="range" className="demand-range" min={0} max={max} step={step} value={Math.min(max, l.units)} disabled={disabled}
        aria-label={tr`Menge ${o.name}`} aria-valuetext={`${num(l.units)} ${o.per}`}
        onChange={(e) => { hold(); onDraft({ units: Number(e.target.value) }); }}
        onPointerUp={(e) => release({ units: Number(e.currentTarget.value) })}
        onKeyUp={(e) => release({ units: Number(e.currentTarget.value) })}
      />
      <label className="demand-price">
        <span>{tr`Preis`} <strong>{money}</strong></span>
        <input
          type="range" min={PRICE_MIN} max={PRICE_MAX} step={0.05} value={l.product.price} disabled={disabled}
          aria-label={tr`Preis ${o.name}`} aria-valuetext={money}
          onChange={(e) => { hold(); onDraft({ price: Number(e.target.value) }); }}
          onPointerUp={(e) => release({ price: Number(e.currentTarget.value) })}
          onKeyUp={(e) => release({ price: Number(e.currentTarget.value) })}
        />
      </label>
      <p className="muted small">{tr`Etwa ${formatMoney(l.revenue, state)} Umsatz, davon bleiben ${formatMoney(l.gross, state)} nach Ware und Löhnen. Ausverkauft mit ${l.soldOut} %.`}</p>
    </div>
  );
}

function LastYear({ game, b }: { game: Game; b: Business }) {
  const { content, state } = game;
  const def = content.business!.types.find((t) => t.id === b.id)!;
  const r = b.report!;
  const max = Math.max(1, ...r.products.map((p) => Math.max(p.demand, p.made) * offerDef(def, p.id).price));
  return (
    <>
      <h4 className="section-title small">{tr`Letztes Geschäftsjahr`}</h4>
      {r.products.map((p) => {
        const o = offerDef(def, p.id);
        const w = (v: number) => `${((v * o.price) / max) * 100}%`;
        const rest = p.made - p.sold;
        const miss = p.demand - p.sold;
        return (
          <div key={p.id} className="sold">
            <span className="sold-bar" aria-hidden="true">
              <span className="is-sold" style={{ width: w(p.sold) }} />
              {rest > 0 && <span className="is-rest" style={{ width: w(rest) }} />}
              {miss > 0 && <span className="is-miss" style={{ width: w(miss) }} />}
            </span>
            <span className="small">
              {o.emoji} {num(p.sold)} {o.per}{' '}
              {miss > p.demand * 0.03 ? <span className="down">{tr`· ausverkauft, ${num(miss)} gingen leer aus`}</span> : rest > p.made * 0.03 ? <span className="muted">{tr`· ${num(rest)} übrig`}</span> : <span className="up">{tr`· Punktlandung!`}</span>}
            </span>
          </div>
        );
      })}
      {r.goal && <p className="small">{r.goal.ok ? tr`🎯 Ziel geschafft: ${r.goal.text}. Dafür ist weniger Trubel.` : tr`Ziel verfehlt: ${r.goal.text}`}</p>}
      {r.moves.length > 0 && <News def={def} b={b} fmt={(v) => formatMoney(v, state)} />}
    </>
  );
}

function News({ def, b, fmt }: { def: BusinessDef; b: Business; fmt: (v: number) => string }) {
  return (
    <ul className="firm-news">
      {(b.report?.moves ?? []).map((m, i) => {
        const t = moveText(def, m, fmt);
        return <li key={i} className={`small${t.good ? '' : ' is-warn'}`}>{t.emoji} {t.text}</li>;
      })}
    </ul>
  );
}

function Goal({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const options = useMemo(() => goalOptions(state, content), [state, content]);
  if (b.ousted) return null;
  const cur = b.goal && goalText(b.goal, state);
  return (
    <>
      <h4 className="section-title small">{tr`Dein Ziel fürs nächste Jahr`}</h4>
      <div className="year-goals">
        {options.map((g) => {
          const on = b.goal?.id === g.id;
          return <button key={g.id} type="button" className={on ? 'is-active' : ''} aria-pressed={on} onClick={() => game.apply((s) => setGoal(s, content, g))}><span className="tab-sym" aria-hidden="true">{g.emoji}</span><span>{g.text}</span></button>;
        })}
      </div>
      <p className="muted small">{cur ? tr`Klappt es, feiert das Team und der Trubel legt sich.` : tr`Such dir eins aus. Wer es schafft, startet ruhiger ins nächste Jahr.`}</p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Angebot

/** Knopf für einen Zug, mit Kosten, Chance und Trubel. */
function MoveButton({ game, b, i, target, primary }: { game: Game; b: Business; i: CompanyMoveInfo; target?: string; primary?: boolean }) {
  const { state, content } = game;
  return (
    <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-small`} disabled={!i.enabled} title={i.reason} onClick={() => game.run((s) => companyMove(s, content, i.id, target))}>
      {i.id === 'entwickeln' ? tr`Entwickeln` : `${i.emoji} ${i.label}`}{i.cost ? ` · ${formatMoney(i.cost, state)}` : ''}{i.chance !== undefined ? ` · ${i.chance} %` : ''} <Stir b={b} n={i.load} />
    </button>
  );
}

export function OfferPane({ game, b, def }: { game: Game; b: Business; def: BusinessDef }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const research = moveInfo(state, content, 'forschung');
  const more = newOffers(state, content);
  const plan = planView(state, content);
  const at = nextOfferAt(b);
  return (
    <>
      <h4 className="section-title small">{tr`Dein Angebot`} <span className="muted">{b.lineup!.length}/{plan.maxOffers}</span></h4>
      <List className="job-list">
        {plan.lines.map(({ product: p, offer: o, trend }) => {
          const isOpen = open === p.id;
          return (
            <li key={p.id} className={`person${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : p.id)}>
                <span className="job-emoji" aria-hidden="true">{o.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{o.name}</span>
                  <span className="muted small">{p.fresh >= 75 ? tr`Ganz neu` : p.fresh >= 45 ? tr`Eingespielt` : tr`Wirkt altbacken`}{(p.hit ?? 1) > 1 ? tr` · Volltreffer` : (p.hit ?? 1) < 0.95 ? tr` · Ladenhüter` : ''}{p.last ? ` · ${formatMoney(p.last.revenue, state)}` : ''}</span>
                  <Mood t={trend} />
                  <span className="bond" aria-label={tr`Frische ${Math.round(p.fresh)} von 100`}><span style={{ transform: `scaleX(${p.fresh / 100})` }} /></span>
                </span>
                <TrendLine t={trend} />
              </button>
              {isOpen && (
                <>
                  <p className="small">{o.desc}</p>
                  <div className="chip-row">
                    <MoveButton game={game} b={b} i={moveInfo(state, content, 'auffrischen', p.id)} target={p.id} />
                    <MoveButton game={game} b={b} i={moveInfo(state, content, 'streichen', p.id)} target={p.id} />
                  </div>
                </>
              )}
            </li>
          );
        })}
      </List>
      <p className="muted small">{tr`Die Füllung zeigt, wie frisch ein Angebot wirkt. Sie sinkt jedes Jahr.`}{at ? tr` Mehr Platz im Sortiment gibt es ab ${at} Leuten.` : ''}</p>

      <h4 className="section-title small">{tr`Marktbericht`}</h4>
      <div className="chip-row"><MoveButton game={game} b={b} i={research} /></div>
      <p className="muted small">{research.reason ?? research.hint}</p>

      {more.length > 0 && (
        <>
          <h4 className="section-title small">{tr`Neue Ideen`}</h4>
          <List className="job-list">
            {more.map(({ offer: o, trend, info }) => {
              const isOpen = open === o.id;
              return (
                <li key={o.id} className={`person${isOpen ? ' is-open' : ''}`}>
                  <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : o.id)}>
                    <span className="job-emoji" aria-hidden="true">{o.emoji}</span>
                    <span className="job-info">
                      <span className="job-title">{o.name}</span>
                      <Mood t={trend} />
                    </span>
                    <TrendLine t={trend} />
                  </button>
                  {isOpen && (
                    <>
                      <p className="small">{o.desc}</p>
                      <p className="muted small">{info.hint}{o.minQuality && b.quality < o.minQuality ? tr` · braucht Qualität ab ${o.minQuality}` : ''}</p>
                      <div className="chip-row"><MoveButton game={game} b={b} i={info} target={o.id} primary /></div>
                      {info.reason && <p className="muted small">🔒 {info.reason}</p>}
                    </>
                  )}
                </li>
              );
            })}
          </List>
        </>
      )}
      <p className="muted small">{tr`Linie: Nachfrage der letzten Jahre bei ${def.name}. Kegel: Schätzung fürs nächste Jahr.`}</p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Rivalen

export function RivalPane({ game, b, def }: { game: Game; b: Business; def: BusinessDef }) {
  const { state, content } = game;
  const [open, setOpen] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const m = b.market!;
  const own = ownPower(b);
  const w = (p: number) => Math.exp(p / 22);
  const sum = w(own) + m.rivals.reduce((s, r) => s + w(r.power), 0) + w(12);
  const rivals = [...m.rivals].sort((x, y) => y.power - x.power);
  return (
    <>
      <div className="captable" aria-label={tr`Marktanteile`}>
        <span className="cap-you" style={{ flexGrow: m.share }}>{tr`Du`} {Math.round(m.share * 100)} %</span>
        {rivals.map((r, i) => <span key={r.id} className={i % 2 ? 'cap-team' : 'cap-inv'} style={{ flexGrow: w(r.power) / sum }}>{r.name}</span>)}
      </div>
      {b.report && b.report.moves.length > 0 && <News def={def} b={b} fmt={(v) => formatMoney(v, state)} />}
      {m.pact && <p className="small">{tr`🤫 Eure Preisabsprache läuft noch ${jahre(m.pact)}. Hoffentlich plaudert niemand.`}</p>}
      <List className="job-list">
        {rivals.map((r) => {
          const style = STYLES[r.style];
          const isOpen = open === r.id;
          const gap = r.power - own;
          return (
            <li key={r.id} className={`person${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                <span className="job-emoji" aria-hidden="true">{style.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{r.name}</span>
                  <span className="muted small">{style.label} · {gap > 12 ? tr`deutlich stärker als du` : gap > 3 ? tr`etwas stärker als du` : gap > -3 ? tr`auf Augenhöhe` : gap > -14 ? tr`schwächer als du` : tr`leichte Beute`}</span>
                  {r.war && <span className="scene-badge is-bad">{tr`🏷️ Preiskampf nächstes Jahr`}</span>}
                  <span className="bond" aria-label={tr`Stärke ${Math.round(r.power)} von 100`}><span style={{ transform: `scaleX(${r.power / 100})` }} /></span>
                </span>
              </button>
              {isOpen && (
                <ul className="move-list">
                  {rivalMoves(state, content, r).map((i) => (
                    <li key={i.id}>
                      <MoveButton game={game} b={b} i={i} target={String(r.id)} />
                      <span className="muted small">{i.reason ?? i.hint}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </List>
      {!rivals.length && <p className="small">{tr`👑 Niemand mehr da. Der Markt gehört dir. Vorerst.`}</p>}
      <p className="muted small">{tr`Deine Stärke kommt aus Qualität, Bekanntheit und Größe (gerade ${Math.round(own)}). Starke Rivalen ziehen dir Kundschaft ab.`}</p>
      <button type="button" className="btn btn-ghost btn-small" aria-expanded={dirty} onClick={() => setDirty(!dirty)}>{tr`😈 Schmutzige Tricks`}</button>
      {dirty && (
        <ul className="move-list">
          {dirtyMoves(state, content).map((i) => (
            <li key={i.id}>
              <MoveButton game={game} b={b} i={i} />
              <span className="muted small">{i.reason ?? i.hint}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
