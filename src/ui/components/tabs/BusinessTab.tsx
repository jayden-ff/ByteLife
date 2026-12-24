import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  businessActions,
  businessAction,
  businessDef,
  businessHistory,
  businessOffers,
  candidates,
  CALM,
  companyMove,
  incidentRisk,
  moveInfo,
  offersOf,
  newBusiness,
  trendMood,
  MOODS,
  withMarket,
  changeStaff,
  closeBusiness,
  closeQuote,
  currentBusiness,
  findBuyer,
  fireKeyPerson,
  fitLabel,
  FOCUS,
  formatMoney,
  foundBusiness,
  giveEquity,
  hireKeyPerson,
  injectCash,
  life,
  loanInfo,
  MARKETING_STEPS,
  OWNER_PAY,
  PAYOUT_STEPS,
  pctText,
  crossroads,
  fitKnown,
  siteView,
  world,
  repayLoan,
  retakeLead,
  roles,
  setBusinessPlan,
  staffQuote,
  stepDown,
  suggestName,
  takeLoan,
  WAGE_STEPS,
  withdrawCash,
  type Business,
  type BusinessDef,
  type BusinessOffer,
  type BusinessPlan,
  type RoleId,
} from '../../../life';
import { BarChart, ChanceBar, LineChart } from '../charts/LineChart';
import { tr, numberLocale } from '../../../i18n';
import { useKept } from '../../kept';
import { List } from '../List';
import { NameFace } from '../PersonFace';
import { Abroad, BuildPane, Grind, GrowPane, HoldingBar, InvestorPane, RepCard, SisterCash, WeekCard } from './BusinessGrow';
import { OfferPane, PlanPane, RivalPane, Stir } from './BusinessPlan';

type Pane = 'plan' | 'angebot' | 'rivalen' | 'chef' | 'team' | 'geld' | 'investoren' | 'ausbau';
type Chart = 'umsatz' | 'wert' | 'team';

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Eigene Firma: gründen, führen, finanzieren, verkaufen. */
export function BusinessTab({ game }: { game: Game }) {
  const b = currentBusiness(game.state);
  if (game.state.character.age < 18) return <p className="muted small">{tr`Eine Firma gründen geht ab 18.`}</p>;
  return b ? <RunningBusiness game={game} b={b} /> : <Founding game={game} />;
}

type Kind = 'klein' | 'solide' | 'startup' | 'gross';
const kindOf = (d: BusinessDef): Kind => (d.heavy ? 'gross' : d.vc ? 'startup' : d.startCost <= 40_000 ? 'klein' : 'solide');
const KINDS: [Kind, string, string, string][] = [
  ['klein', '🌱', tr`Kleines Geld`, tr`Wenig Geld, schnell am Start. Gut für den Anfang.`],
  ['solide', '🏪', tr`Solide`, tr`Ein richtiger Laden mit Miete, Leuten und Stammkundschaft.`],
  ['startup', '🚀', tr`Startup`, tr`Mit fremdem Geld ganz groß. Die Teuren forschen und bauen jahrelang, bevor der erste Euro kommt.`],
  ['gross', '🏗️', tr`Großes Geld`, tr`Hotels, Airlines, Fabriken. Erst bauen, dann verdienen. Allein kann das kaum jemand bezahlen.`],
];

/** Zu den Millionen: kleinstes eigenes Geld, das reichen könnte. */
const minOwn = (o: BusinessOffer) => Math.min(...o.options.map((x) => x.own));

function capitalLine(o: BusinessOffer['options'][number], cost: number, fmt: (v: number) => string, build: boolean): string {
  const parts = [
    o.partner ? tr`Partner ${fmt(o.partner)}` : '',
    o.loan ? (o.partner || o.rep ? tr`Bank ${fmt(o.loan)}` : tr`Gründerkredit ${fmt(o.loan)}`) : '',
    o.grant ? tr`Förderung ${fmt(o.grant)}` : '',
    o.share || build ? tr`dir gehören ${pctText(o.share ?? 1)}` : '',
  ].filter(Boolean);
  if (!build) parts.push(tr`Polster ${fmt(Math.max(0, o.own + o.loan - cost))}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Gründung

function Founding({ game, onBack }: { game: Game; onBack?: () => void }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [salt, setSalt] = useState(0);
  const [starter, setStarter] = useState<string | null>(null);
  const offers = useMemo(() => businessOffers(state, content), [state, content]);
  const fmt = (v: number) => formatMoney(v, state);
  const history = businessHistory(state);
  const [kind, setKind] = useKept<Kind>('firma.art', 'klein');
  const sorted = offers.filter((o) => kindOf(o.def) === kind).sort((a, b) => Number(b.eligible) - Number(a.eligible) || a.def.startCost - b.def.startCost);
  const big = kind === 'gross' || kind === 'startup';

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🏢 Firma gründen`}</h3>
        {onBack && <button type="button" className="link-btn" onClick={onBack}>{tr`Zurück zu deiner Firma`}</button>}
        <div className="found-kinds" role="tablist">
          {KINDS.map(([id, emoji, label]) => (
            <button key={id} type="button" role="tab" aria-selected={kind === id} className={kind === id ? 'is-active' : ''} onClick={() => { setKind(id); setOpen(null); }}><span className="tab-sym" aria-hidden="true">{emoji}</span><span>{label}</span></button>
          ))}
        </div>
        <p className="muted small">{KINDS.find((x) => x[0] === kind)![3]}</p>
        {big && <RepCard game={game} />}
        <List className="job-list">
          {sorted.map((o) => {
            const isOpen = open === o.def.id;
            const shownName = name ?? suggestName(state, content, o.def.id, salt);
            return (
              <li key={o.def.id} className={`person invest${isOpen ? ' is-open' : ''}`}>
                <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : o.def.id); setName(null); setStarter(null); }}>
                  <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{o.def.name}</span>
                    <span className="muted small">{o.eligible ? o.def.heavy || o.def.build ? tr`ab ${fmt(minOwn(o))} eigenem Geld · ${o.def.build!.length}\u00a0Bauetappen` : tr`ab ${fmt(o.cost)} · ${o.def.scalable ? tr`kann stark wachsen` : tr`lokal`}${o.def.vc ? tr` · Risikokapital möglich` : ''}` : `🔒 ${o.reason}`}</span>
                  </span>
                  {o.eligible && <LateChance offer={o} />}
                </button>
                {isOpen && (
                  <div className="invest-body">
                    {o.def.desc && <p className="small">{o.def.desc}</p>}
                    {o.def.build && (
                      <ol className="site-tower is-preview" reversed>
                        {[...o.def.build].reverse().map((x) => <li key={x.name}><span>{x.emoji} {x.name}</span><span className="small">{pct(x.chance)} · {fmt(world.localPrice(state, x.cost))}</span></li>)}
                      </ol>
                    )}
                    <ChanceBar percent={o.survival} label={o.def.build ? tr`Schafft es bis zur Eröffnung` : tr`Nach 5 Jahren noch da`} />
                    {!o.eligible && o.def.build && <ul className="cap-list">{o.options.map((opt, i) => <li key={i} className="small"><strong>{opt.label}: {fmt(opt.own)}</strong> <span className="muted">{capitalLine(opt, o.cost, fmt, !!o.def.build)}{opt.rep ? tr` · Gründerruf ab ${opt.rep}` : ''}</span></li>)}</ul>}
                    {o.eligible && (
                      <>
                        <label className="small muted" htmlFor={`name-${o.def.id}`}>{tr`Name der Firma`}</label>
                        <div className="name-row">
                          <input id={`name-${o.def.id}`} className="input" value={shownName} maxLength={32} onChange={(e) => setName(e.target.value)} />
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => { setName(null); setSalt(salt + 1); }} aria-label={tr`Anderer Name`}>🎲</button>
                        </div>
                        <Starter game={game} def={o.def} value={starter} onPick={setStarter} />
                        <p className="muted small">{tr`Wie viel Kapital?`}</p>
                        <ul className="job-list">
                          {o.options.map((opt, i) => (
                            <li key={`${opt.id}-${i}`} className="job">
                              <div className="job-info">
                                <span className="job-title">{opt.label} · {fmt(opt.own)}</span>
                                <span className="muted small">{capitalLine(opt, o.cost, fmt, !!o.def.build)}</span>
                                {opt.affordable ? <ChanceBar percent={opt.survival} label={o.def.build ? tr`Eröffnung` : tr`5 Jahre`} /> : <span className="muted small">{state.character.money < opt.own ? tr`🔒 Zu wenig Geld` : tr`🔒 Gründerruf ab ${opt.rep ?? 0}`}</span>}
                              </div>
                              <button type="button" className="btn btn-primary btn-small" disabled={!opt.affordable} onClick={() => { game.run((s) => foundBusiness(s, content, o.def.id, i, shownName, starter ?? undefined)); onBack?.(); }}>{tr`Gründen`}</button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </List>
      </section>
      {history.length > 0 && !onBack && <History game={game} />}
    </>
  );
}

/** Die Chance spielt fünf Jahre oft durch. Sie kommt Zeile für Zeile nach, damit die Seite sofort da ist. */
function LateChance({ offer }: { offer: BusinessOffer }) {
  const [chance, setChance] = useState<number>();
  useEffect(() => {
    const id = window.setTimeout(() => setChance(offer.survival));
    return () => window.clearTimeout(id);
  }, [offer]);
  return <span className="invest-chance" title={offer.def.build ? tr`Chance, dass es zur Eröffnung kommt` : tr`Chance, nach 5 Jahren noch da zu sein`}>{chance === undefined ? '…' : `${chance} %`}</span>;
}

/** Womit es losgeht: fünf mögliche Angebote mit der Marktlage fürs erste Jahr. */
function Starter({ game, def, value, onPick }: { game: Game; def: BusinessDef; value: string | null; onPick: (id: string) => void }) {
  const { state, content } = game;
  const first = useMemo(() => newBusiness(state, def, 0, 0, undefined, content), [state, def, content]);
  const picked = value ?? first.lineup![0].id;
  const all = [...offersOf(def)].sort((x, y) => first.market!.trends[y.id].est - first.market!.trends[x.id].est);
  const cur = all.find((o) => o.id === picked) ?? all[0];
  return (
    <>
      <p className="muted small">{tr`Womit startest du?`}</p>
      <div className="chip-row">
        {all.map((o) => {
          const mood = MOODS[trendMood(first.market!.trends[o.id])];
          return <button key={o.id} type="button" className={`chip${o.id === picked ? ' is-active' : ''}`} aria-pressed={o.id === picked} onClick={() => onPick(o.id)}>{o.emoji} {o.name} {mood.emoji}</button>;
        })}
      </div>
      <p className="small">{cur.desc} <span className="muted">{tr`Markt:`} {MOODS[trendMood(first.market!.trends[cur.id])].label}{cur.minQuality ? tr`, braucht Qualität ab ${cur.minQuality}` : ''}</span></p>
    </>
  );
}

function History({ game }: { game: Game }) {
  const { state } = game;
  const OUT: Record<string, string> = { verkauft: tr`🤝 verkauft`, pleite: tr`💸 pleite`, geschlossen: tr`🚪 geschlossen`, vererbt: tr`🧬 vererbt`, uebergeben: tr`🎁 übergeben` };
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`📜 Deine Firmen bisher`}</h3>
      <List className="job-list">
        {businessHistory(state).map((r, i) => (
          <li key={i} className="job">
            <span className="job-emoji" aria-hidden="true">{r.emoji}</span>
            <span className="job-info">
              <span className="job-title">{r.name}</span>
              <span className="muted small">{r.fromAge}–{r.toAge} · {OUT[r.outcome] ?? r.outcome}{r.payout ? ` · ${formatMoney(r.payout, state)}` : ''} {tr`· bis`} {r.peakStaff} {tr`Leute`}</span>
            </span>
          </li>
        ))}
      </List>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Laufende Firma

export function Meter({ label, emoji, value }: { label: string; emoji: string; value: number }) {
  const tone = value >= 65 ? 'good' : value >= 40 ? 'mid' : 'low';
  return (
    <span className={`chance chance-${tone}`}>
      <span className="chance-label">{emoji} {label}</span>
      <span className="chance-track" aria-hidden="true"><span style={{ transform: `scaleX(${value / 100})` }} /></span>
      <strong className="chance-value">{Math.round(value)}</strong>
    </span>
  );
}

/** Trubel als Pegel mit Marke: Bis zur Marke ist alles ruhig, danach steigt das Risiko mit jedem Zug. */
function Bustle({ b }: { b: Business }) {
  const v = Math.round(b.strain ?? 0);
  const risk = Math.round(incidentRisk(b, 10) * 100);
  const mood = v <= CALM ? tr`ruhig` : v < 60 ? tr`viel los` : tr`Chaos`;
  return (
    <div className={`bustle${v < 60 && v > CALM ? ' is-warm' : v >= 60 ? ' is-hot' : ''}`} role="img" aria-label={tr`Trubel ${v} von 100, ${mood}`}>
      <span className="bustle-fill" style={{ transform: `scaleX(${v / 100})` }} />
      <span className="bustle-mark" style={{ left: `${CALM}%` }} />
      <span className="bustle-text"><strong>🌪️ {tr`Trubel`}</strong> {mood}</span>
      <span className="bustle-risk">{risk ? tr`nächster Zug: ${risk} % Zwischenfall` : tr`alles im Griff`}</span>
    </div>
  );
}

function RunningBusiness({ game, b: raw }: { game: Game; b: Business }) {
  const { state, content } = game;
  const def = businessDef(content, raw.id)!;
  const b = useMemo(() => withMarket(state, def, raw), [state, def, raw]);
  const [kept, setPane] = useKept<Pane>('firma.pane', 'plan');
  const [founding, setFounding] = useState(false);
  const building = !!b.build;
  const pane: Pane = building && kept === 'angebot' ? 'plan' : kept;
  const fmt = (v: number) => formatMoney(v, state);
  const years = state.character.age - b.foundedAge;
  const team = b.staff + b.team.length + (b.ousted ? 0 : 1);
  const sideline = !!life(state).job && !b.ousted && !b.team.some((p) => p.role === 'ceo');
  const m = b.market!;
  // Punkt am Reiter: hier wartet etwas.
  const dots: Partial<Record<Pane, boolean>> = {
    plan: building ? !!siteView(state, content)?.short : !b.planned && !b.ousted,
    investoren: !!b.talks || (b.board?.trust ?? 100) < 35,
    ausbau: crossroads(state).some((r) => r.open),
    angebot: b.lineup!.some((p) => p.fresh < 45),
    rivalen: m.rivals.some((r) => r.war),
    chef: (b.strain ?? 0) >= 45,
    geld: b.cash < 0,
  };
  const tabs: [Pane, string, string][] = [
    building ? ['plan', '🏗️', tr`Bauen`] : ['plan', '📋', tr`Plan`],
    ...(building ? [] : [['angebot', '🏷️', tr`Angebot`] as [Pane, string, string]]),
    ['rivalen', '🥊', tr`Markt`],
    ['chef', '⚡', tr`Chef`],
    ['team', '👥', tr`Team`],
    ['geld', '💰', tr`Geld`],
    ['investoren', '🤝', tr`Investoren`],
    ['ausbau', '🏙️', tr`Ausbau`],
  ];

  if (founding) return <Founding game={game} onBack={() => setFounding(false)} />;

  return (
    <>
      <HoldingBar game={game} b={b} onFound={() => setFounding(true)} />
      <section className="activity-section company">
        <h3 className="section-title">{b.emoji} {b.name}</h3>
        <p className="muted small">
          {def.name}{b.listed ? tr` · 🔔 an der Börse` : ''} · {years ? tr`${years} J.` : tr`neu`} · {team === 1 ? tr`1 Person` : tr`${team} Leute`}{def.scalable ? '' : ` · ${Math.round(b.reach)} ${def.unit ?? tr`Standort`}${b.reach >= 2 ? 'e' : ''}`}{b.ousted ? tr` · du führst nicht mehr` : sideline ? tr` · nebenher` : ''}
        </p>
        <dl className="kpi-grid firm-kpis">
          <div><dt>{tr`Kasse`}</dt><dd className={b.cash >= 0 ? '' : 'down'}>{fmt(b.cash)}</dd></div>
          {building ? <div><dt>{tr`Bewertung`}</dt><dd>{fmt(b.valuation)}</dd></div> : <div><dt>{b.lastProfit >= 0 ? tr`Gewinn` : tr`Verlust`}</dt><dd className={b.lastProfit >= 0 ? 'up' : 'down'}>{b.years.length ? fmt(Math.abs(b.lastProfit)) : '–'}</dd></div>}
          {building ? <div><dt>{tr`Bauetappen`}</dt><dd>{b.build!.step}/{def.build!.length}</dd></div> : <div><dt>{tr`Marktanteil`}</dt><dd>{pct(m.share)}</dd></div>}
        </dl>
        {!b.ousted && (
          <Bustle b={b} />
        )}
        <div className="firm-tabs" role="tablist">
          {tabs.map(([id, emoji, label]) => (
            <button key={id} type="button" role="tab" aria-selected={pane === id} className={`${pane === id ? 'is-active' : ''}${dots[id] ? ' has-dot' : ''}`} onClick={() => setPane(id)}>
              <span className="tab-sym" aria-hidden="true">{emoji}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div key={pane} className="firm-pane">
          {pane === 'plan' && (building ? <BuildPane game={game} b={b} /> : <PlanPane game={game} b={b} />)}
          {pane === 'angebot' && <OfferPane game={game} b={b} def={def} />}
          {pane === 'rivalen' && <><RivalPane game={game} b={b} def={def} /><Abroad game={game} b={b} /></>}
          {pane === 'chef' && <ChiefPane game={game} b={b} def={def} />}
          {pane === 'team' && <TeamPane game={game} b={b} />}
          {pane === 'geld' && <MoneyPane game={game} b={b} />}
          {pane === 'investoren' && <InvestorPane game={game} b={b} />}
          {pane === 'ausbau' && <GrowPane game={game} b={b} />}
        </div>
      </section>
    </>
  );
}

function Choice<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="plan-row">
      <span className="small muted">{label}</span>
      <div className="segmented">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" className={v === value ? 'is-active' : ''} aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

/** Dauerhafte Linie der Firma: gilt, bis du sie änderst. */
export function CompanyLine({ game, b }: { game: Game; b: Business }) {
  const set = (patch: Partial<BusinessPlan>) => game.apply((s) => setBusinessPlan(s, patch));
  const p = b.plan;
  return (
    <div className="plan">
      <Choice label={tr`Fokus`} value={p.focus} options={Object.entries(FOCUS).map(([k, v]) => [k as BusinessPlan['focus'], `${v.emoji} ${v.label}`])} onPick={(v) => set({ focus: v })} />
      <p className="muted small">{FOCUS[p.focus].hint}</p>
      <Choice label={tr`Marketing (vom Umsatz)`} value={p.marketing} options={MARKETING_STEPS.map((v) => [v, v === 0 ? tr`Keins` : pct(v)])} onPick={(v) => set({ marketing: v })} />
      <Choice label={tr`Gehälter`} value={p.wageLevel} options={WAGE_STEPS.map((v) => [v, pct(v)])} onPick={(v) => set({ wageLevel: v })} />
      <p className="muted small">{tr`Höhere Gehälter heben die Stimmung. Unter 100 % kündigen Leute schneller.`}</p>
      <Choice label={tr`Dein Gehalt`} value={p.ownerPay} options={Object.entries(OWNER_PAY).map(([k, v]) => [k as BusinessPlan['ownerPay'], v.label])} onPick={(v) => set({ ownerPay: v })} />
      <Choice label={tr`Gewinn ausschütten`} value={p.payout} options={PAYOUT_STEPS.map((v) => [v, v === 0 ? tr`Nichts` : pct(v)])} onPick={(v) => set({ payout: v })} />
      <div className="chip-row">
        <button type="button" className="chip" role="switch" aria-checked={p.autoStaff} onClick={() => set({ autoStaff: !p.autoStaff })}>
          <span className="chip-emoji" aria-hidden="true">{p.autoStaff ? '✅' : '⬜'}</span> {tr`Personal automatisch anpassen`}
        </button>
        <button type="button" className="chip" role="switch" aria-checked={p.backstop} onClick={() => set({ backstop: !p.backstop })}>
          <span className="chip-emoji" aria-hidden="true">{p.backstop ? '✅' : '⬜'}</span> {tr`Fehlt Geld, privat nachschießen`}
        </button>
      </div>
    </div>
  );
}

function TeamPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const [search, setSearch] = useState<RoleId | null>(null);
  const fmt = (v: number) => formatMoney(v, state);
  const steps = [-5, -1, 1, 5].filter((d) => d > 0 || b.staff + d >= 0);
  const wage = staffQuote(state, content, 1).wage;
  return (
    <>
      <div className="row">
        <span>🧑‍🤝‍🧑 {b.staff} {tr`Angestellte · je`} {fmt(wage)} {tr`im Jahr`}</span>
      </div>
      <div className="chip-row">
        {steps.map((d) => {
          const q = staffQuote(state, content, d);
          return (
            <button key={d} type="button" className="btn btn-secondary btn-small" disabled={!q.enabled} title={q.reason} onClick={() => game.run((s) => changeStaff(s, content, d))}>
              {d > 0 ? `+${d}` : d} · {fmt(q.cost)}
            </button>
          );
        })}
      </div>
      <p className="muted small">{b.plan.autoStaff ? tr`Personal passt sich gerade automatisch an. Wer selbst einstellt, schaltet das ab.` : tr`Du stellst selbst ein. Im Jahresplan kannst du wieder auf automatisch stellen.`} {tr`Einstellen kostet 15 % eines Jahresgehalts, Kündigen 30 % und Stimmung.`}</p>

      <h4 className="section-title small">{tr`⭐ Schlüsselpersonen`}</h4>
      <List className="job-list">
        {roles(content).map((r) => {
          const p = b.team.find((x) => x.role === r.id);
          if (p) {
            return (
              <li key={r.id} className="person">
                <div className="person-head">
                  <NameFace name={p.name} outfit={r.id === 'ceo' ? 'anzug' : undefined} mood={p.loyalty} />
                  <span className="job-info">
                    <span className="job-title">{p.name}</span>
                    <span className="muted small">{r.emoji} {r.name} {tr`· Können`} {p.skill} · {fmt(p.salary)}{p.equity ? tr` · hält ${pctText(p.equity)}` : ''}</span>
                    <span className="bond" aria-label={tr`Loyalität ${Math.round(p.loyalty)} von 100`}><span style={{ transform: `scaleX(${p.loyalty / 100})` }} /></span>
                  </span>
                </div>
                <div className="chip-row">
                  <button type="button" className="btn btn-secondary btn-small" disabled={b.ownership < 0.07} onClick={() => game.run((s) => giveEquity(s, content, p.id))}>{tr`📜 1 % Anteile geben`}</button>
                  <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.run((s) => fireKeyPerson(s, content, p.id))}>{tr`Trennen`}</button>
                </div>
              </li>
            );
          }
          const open = search === r.id;
          return (
            <li key={r.id} className="person">
              <button type="button" className="person-head" aria-expanded={open} onClick={() => setSearch(open ? null : r.id)}>
                <span className="job-emoji" aria-hidden="true">{r.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{r.name}</span>
                  <span className="muted small">{tr`Unbesetzt ·`} {r.effect}</span>
                </span>
              </button>
              {open && (
                <ul className="job-list">
                  {candidates(state, content, r.id).map((c, i) => (
                    <li key={i} className="job">
                      <NameFace name={c.name} outfit={r.id === 'ceo' ? 'anzug' : undefined} />
                      <div className="job-info">
                        <span className="job-title">{c.name} {tr`· Können`} {c.skill}</span>
                        <span className="muted small">{c.note} · {fmt(c.salary)} {tr`im Jahr`}</span>
                      </div>
                      <button type="button" className="btn btn-primary btn-small" disabled={life(state).actionsThisYear.includes(`team:${r.id}`)} onClick={() => { setSearch(null); game.run((s) => hireKeyPerson(s, content, r.id, i)); }}>{tr`Einstellen`}</button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </List>
      <p className="muted small">{tr`Die Suche kostet 20 % des ersten Jahresgehalts. Loyalität sinkt bei schlechter Stimmung; unter 35 kann die Person gehen. Anteile binden stark.`}</p>
    </>
  );
}

function MoneyCharts({ game, b }: { game: Game; b: Business }) {
  const [chart, setChart] = useKept<Chart>('firma.chart', 'umsatz');
  const fmt = (v: number) => formatMoney(v, game.state);
  return (
    <>
      <p className="small">{tr`Dein Anteil`} {pctText(b.ownership)} {tr`· wert etwa`} <strong>{fmt(b.valuation * b.ownership)}</strong></p>
      <dl className="kpi-grid">
        <div><dt>{tr`Umsatz`}</dt><dd>{fmt(b.lastRevenue)}</dd></div>
        <div><dt>{tr`Firmenwert`}</dt><dd>{fmt(b.valuation)}</dd></div>
        <div><dt>{tr`Wachstum`}</dt><dd className={b.growth >= 0 ? 'up' : 'down'}>{b.years.length > 1 ? `${b.growth >= 0 ? '+' : ''}${pct(b.growth)}` : '–'}</dd></div>
      </dl>
      {b.years.length > 1 && (
        <>
          <div className="segmented compact" role="tablist">
            {([['umsatz', tr`📊 Gewinn`], ['wert', tr`📈 Firmenwert`], ['team', tr`👥 Team`]] as [Chart, string][]).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={chart === id} className={chart === id ? 'is-active' : ''} onClick={() => setChart(id)}>{label}</button>
            ))}
          </div>
          {chart === 'umsatz' && <BarChart labels={b.years.map((y) => y[0])} values={b.years.map((y) => y[2])} format={(v) => (v >= 0 ? tr`Gewinn ${fmt(v)}` : tr`Verlust ${fmt(-v)}`)} label={tr`Gewinn je Jahr`} />}
          {chart === 'wert' && <LineChart ages={b.years.map((y) => y[0])} values={b.years.map((y) => y[3])} format={fmt} height={110} tone="good" label={tr`Firmenwert`} />}
          {chart === 'team' && <LineChart ages={b.years.map((y) => y[0])} values={b.years.map((y) => y[4])} format={(v) => (Math.round(v) === 1 ? tr`1 Person` : tr`${Math.round(v)} Leute`)} height={110} tone="accent" label={tr`Personal`} />}
        </>
      )}
    </>
  );
}

function MoneyPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const loan = loanInfo(state, content);
  const close = closeQuote(state, content);
  const money = state.character.money;
  const steps = (max: number) => [0.1, 0.25, 0.5, 1].map((f) => Math.round((max * f) / 100) * 100).filter((v, i, a) => v >= 100 && a.indexOf(v) === i);
  return (
    <>
      <MoneyCharts game={game} b={b} />
      <h4 className="section-title small">{tr`🏦 Kredit`}</h4>
      <p className="small">{tr`Rahmen`} {fmt(loan.limit)} {tr`· offen`} {fmt(b.debt)} {tr`· Zins`} {(loan.rate * 100).toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} %</p>
      <div className="chip-row">
        {steps(loan.room).map((v) => <button key={v} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => takeLoan(s, content, v))}>+ {fmt(v)}</button>)}
        {b.debt > 0 && b.cash > 0 && <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => repayLoan(s, content, Math.min(b.debt, b.cash)))}>{tr`Tilgen`} {fmt(Math.min(b.debt, b.cash))}</button>}
        {loan.room < 100 && b.debt <= 0 && <span className="muted small">{tr`Gerade gibt die Bank nichts.`}</span>}
      </div>

      <h4 className="section-title small">{tr`💶 Eigenes Geld`}</h4>
      <div className="chip-row">
        {steps(money).map((v) => <button key={v} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => injectCash(s, content, v))}>{tr`Einlegen`} {fmt(v)}</button>)}
      </div>
      <div className="chip-row">
        {steps(b.cash).map((v) => <button key={v} type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => withdrawCash(s, content, v))}>{tr`Entnehmen`} {fmt(v)}</button>)}
      </div>
      <p className="muted small">{tr`Entnahmen gehen an alle Eigentümer nach Anteil, deiner wird mit 25 % versteuert.`}</p>

      <SisterCash game={game} b={b} />

      <h4 className="section-title small">{tr`🚪 Ausstieg`}</h4>
      <div className="chip-row">
        {!b.listed && <button type="button" className="btn btn-secondary btn-small" disabled={life(state).actionsThisYear.includes('firma:kaeufer')} onClick={() => game.run((s) => findBuyer(s, content))}>{tr`🔍 Käufer suchen`}</button>}
        {b.ousted ? (
          <button type="button" className="btn btn-ghost btn-small" disabled={b.ownership < 0.5} onClick={() => game.run(retakeLead)}>{tr`🧭 Wieder selbst führen`}</button>
        ) : (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run(stepDown)}>{tr`🪑 Führung abgeben`}</button>
        )}
        <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.run((s) => closeBusiness(s, content))}>
          {tr`Schließen ·`} {close.personalDebt > 0 ? tr`du zahlst ${fmt(close.personalDebt)}` : `+${fmt(close.payout)}`}
        </button>
      </div>
      <p className="muted small">{tr`Käufer bieten meist 80 % bis 130 % des Firmenwerts. Ohne Führung leidet die Qualität, außer du hast eine Geschäftsführung eingestellt.`}</p>
    </>
  );
}

function ChiefPane({ game, b, def }: { game: Game; b: Business; def: BusinessDef }) {
  const { state, content } = game;
  const tidy = moveInfo(state, content, 'aufraeumen');
  const util = Math.round(b.utilization * 100);
  const known = fitKnown(b);
  const fit = b.years.length || known === 'genau' ? fitLabel(b.fit ?? 1, def.scalable) : null;
  return (
    <>
      <Meter label={tr`Qualität`} emoji="💎" value={b.quality} />
      <Meter label={tr`Bekanntheit`} emoji="📣" value={b.brand} />
      <Meter label={tr`Stimmung im Team`} emoji="😊" value={b.morale} />
      {!fit && known === 'grob' && <p className="small">{(b.fit ?? 1) >= 0.9 ? tr`💬 Erste Zeichen: Die Idee kommt gut an.` : tr`💬 Erste Zeichen: Die Leute zucken eher mit den Schultern.`}</p>}
      {b.years.length > 0 && !b.build && (
        <p className="muted small">
          {tr`Auslastung`} {util} %{util > 115 ? tr` · zu viel Arbeit, Kundschaft wartet` : util < 70 ? tr` · zu viele Leute für die Nachfrage` : ''}
          {fit && <> {tr`· Marktresonanz`} {fit.emoji} {fit.label}</>}
        </p>
      )}
      {!b.ousted && <WeekCard game={game} b={b} />}
      <Grind game={game} b={b} />
      <h4 className="section-title small">{tr`Für die ganze Firma`}</h4>
      <div className="action-grid">
        {businessActions(state, content).filter((a) => !b.build || a.id !== 'expandieren').map((a) => (
          <button key={a.id} type="button" className="btn btn-tile" disabled={!a.enabled} title={a.reason} onClick={() => game.run((s) => businessAction(s, content, a.id))}>
            <span className="tile-emoji" aria-hidden="true">{a.label.split(' ')[0]}</span>
            <span>{a.label.split(' ').slice(1).join(' ')}{a.chance !== undefined ? ` · ${a.chance} %` : ''} <Stir b={b} n={a.load} /></span>
            <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
          </button>
        ))}
        {(b.strain ?? 0) >= 10 && (
          <button type="button" className="btn btn-tile" disabled={!tidy.enabled} onClick={() => game.run((s) => companyMove(s, content, 'aufraeumen'))}>
            <span className="tile-emoji" aria-hidden="true">{tidy.emoji}</span>
            <span>{tidy.label} <Stir b={b} n={tidy.load} /></span>
            <span className="muted small">{tidy.reason ?? `${tidy.hint} · ${formatMoney(tidy.cost, state)}`}</span>
          </button>
        )}
      </div>
      <p className="muted small">{tr`Du darfst alles, so oft du willst. Jeder Zug bringt aber Trubel, und bei viel Trubel geht sofort etwas schief. Er legt sich zum Jahreswechsel. Mit Geschäftsführung oder Betriebsleitung entsteht weniger, mit einem Job nebenher mehr.`}</p>
    </>
  );
}
