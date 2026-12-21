import { useMemo, useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  businessActions,
  businessAction,
  businessDef,
  businessHistory,
  businessOffers,
  candidates,
  changeStaff,
  closeBusiness,
  closeQuote,
  currentBusiness,
  findBuyer,
  fireKeyPerson,
  fitLabel,
  FOCUS,
  forecast,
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
  PRICE,
  repayLoan,
  retakeLead,
  roles,
  roundOffers,
  sellShares,
  setBusinessPlan,
  startPitch,
  staffQuote,
  stepDown,
  suggestName,
  takeLoan,
  WAGE_STEPS,
  withdrawCash,
  type Business,
  type BusinessPlan,
  type RoleId,
} from '../../../life';
import { BarChart, ChanceBar, LineChart } from '../charts/LineChart';
import { tr, numberLocale } from '../../../i18n';
import { List } from '../List';

type Pane = 'plan' | 'team' | 'geld' | 'aktionen';
type Chart = 'umsatz' | 'wert' | 'team';

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Eigene Firma: gründen, führen, finanzieren, verkaufen. */
export function BusinessTab({ game }: { game: Game }) {
  const b = currentBusiness(game.state);
  if (game.state.character.age < 18) return <p className="muted small">{tr`Eine Firma gründen geht ab 18.`}</p>;
  return b ? <RunningBusiness game={game} b={b} /> : <Founding game={game} />;
}

// ---------------------------------------------------------------------------
// Gründung

function Founding({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [salt, setSalt] = useState(0);
  const offers = useMemo(() => businessOffers(state, content), [state, content]);
  const fmt = (v: number) => formatMoney(v, state);
  const history = businessHistory(state);
  const sorted = [...offers].sort((a, b) => Number(b.eligible) - Number(a.eligible));

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🏢 Firma gründen`}</h3>
        <p className="muted small">{tr`Startkosten gehen in Ausstattung und Einrichtung. Was du darüber hinaus einlegst, bleibt als Polster in der Firmenkasse.`}</p>
        <List className="job-list">
          {sorted.map((o) => {
            const isOpen = open === o.def.id;
            const shownName = name || suggestName(state, content, o.def.id, salt);
            return (
              <li key={o.def.id} className={`person invest${isOpen ? ' is-open' : ''}`}>
                <button type="button" className="person-head" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : o.def.id); setName(''); }}>
                  <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{o.def.name}</span>
                    <span className="muted small">{o.eligible ? tr`ab ${fmt(o.cost)} · ${o.def.scalable ? tr`kann stark wachsen` : 'lokal'}${o.def.vc ? tr` · Risikokapital möglich` : ''}` : `🔒 ${o.reason}`}</span>
                  </span>
                  {o.eligible && <span className="invest-chance" title={tr`Chance, nach 5 Jahren noch da zu sein`}>{o.survival} %</span>}
                </button>
                {isOpen && (
                  <div className="invest-body">
                    {o.def.desc && <p className="small">{o.def.desc}</p>}
                    <ChanceBar percent={o.survival} label={tr`Nach 5 Jahren noch da`} />
                    {o.eligible && (
                      <>
                        <label className="small muted" htmlFor={`name-${o.def.id}`}>{tr`Name der Firma`}</label>
                        <div className="chip-row">
                          <input id={`name-${o.def.id}`} className="input" value={shownName} maxLength={32} onChange={(e) => setName(e.target.value)} />
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => { setName(''); setSalt(salt + 1); }} aria-label={tr`Anderer Name`}>🎲</button>
                        </div>
                        <p className="muted small">{tr`Wie viel Kapital?`}</p>
                        <ul className="job-list">
                          {o.options.map((opt, i) => (
                            <li key={`${opt.id}-${i}`} className="job">
                              <div className="job-info">
                                <span className="job-title">{opt.label} · {fmt(opt.own)}</span>
                                <span className="muted small">{opt.loan ? tr`+ Gründerkredit ${fmt(opt.loan)} · ` : ''}{tr`Polster`} {fmt(Math.max(0, opt.own + opt.loan - o.cost))}</span>
                                {opt.affordable ? <ChanceBar percent={opt.survival} label={tr`5 Jahre`} /> : <span className="muted small">{tr`🔒 Zu wenig Geld`}</span>}
                              </div>
                              <button type="button" className="btn btn-primary btn-small" disabled={!opt.affordable} onClick={() => game.run((s) => foundBusiness(s, content, o.def.id, i, shownName))}>{tr`Gründen`}</button>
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
      {history.length > 0 && <History game={game} />}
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

function Meter({ label, emoji, value }: { label: string; emoji: string; value: number }) {
  const tone = value >= 65 ? 'good' : value >= 40 ? 'mid' : 'low';
  return (
    <span className={`chance chance-${tone}`}>
      <span className="chance-label">{emoji} {label}</span>
      <span className="chance-track" aria-hidden="true"><span style={{ transform: `scaleX(${value / 100})` }} /></span>
      <strong className="chance-value">{Math.round(value)}</strong>
    </span>
  );
}

function RunningBusiness({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const def = businessDef(content, b.id)!;
  const [pane, setPane] = useState<Pane>('plan');
  const [chart, setChart] = useState<Chart>('umsatz');
  const fc = useMemo(() => forecast(state, content, b), [state, content, b]);
  const fmt = (v: number) => formatMoney(v, state);
  const years = state.character.age - b.foundedAge;
  const team = b.staff + b.team.length + (b.ousted ? 0 : 1);
  const util = Math.round(b.utilization * 100);
  const fit = b.years.length ? fitLabel(b.fit ?? 1, def.scalable) : null;
  const sideline = !!life(state).job && !b.ousted && !b.team.some((p) => p.role === 'ceo');

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">🏢 {b.name}</h3>
        <div className="person">
          <div className="person-head">
            <span className="job-emoji" aria-hidden="true">{b.emoji}</span>
            <span className="job-info">
              <span className="job-title">{def.name}{b.listed ? tr` · 🔔 an der Börse` : ''}</span>
              <span className="muted small">{tr`Seit`} {years} {tr`J. ·`} {team} {tr`Leute`}{def.scalable ? '' : ` · ${Math.round(b.reach)} ${def.unit ?? tr`Standort`}${b.reach >= 2 ? 'e' : ''}`}{b.ousted ? tr` · du führst nicht mehr` : sideline ? tr` · nebenher` : ''}</span>
              <span className="muted small">{tr`Dein Anteil`} {pctText(b.ownership)} {tr`· wert etwa`} <strong>{fmt(b.valuation * b.ownership)}</strong></span>
            </span>
          </div>
          <dl className="kpi-grid">
            <div><dt>{tr`Umsatz`}</dt><dd>{fmt(b.lastRevenue)}</dd></div>
            <div><dt>{b.lastProfit >= 0 ? tr`Gewinn` : tr`Verlust`}</dt><dd className={b.lastProfit >= 0 ? 'up' : 'down'}>{fmt(Math.abs(b.lastProfit))}</dd></div>
            <div><dt>{tr`Kasse`}</dt><dd className={b.cash >= 0 ? '' : 'down'}>{fmt(b.cash)}</dd></div>
            <div><dt>{tr`Kredit`}</dt><dd>{b.debt > 0 ? fmt(b.debt) : '–'}</dd></div>
            <div><dt>{tr`Firmenwert`}</dt><dd>{fmt(b.valuation)}</dd></div>
            <div><dt>{tr`Wachstum`}</dt><dd className={b.growth >= 0 ? 'up' : 'down'}>{b.years.length > 1 ? `${b.growth >= 0 ? '+' : ''}${pct(b.growth)}` : '–'}</dd></div>
          </dl>
          <Meter label={tr`Qualität`} emoji="💎" value={b.quality} />
          <Meter label={tr`Bekanntheit`} emoji="📣" value={b.brand} />
          <Meter label={tr`Stimmung im Team`} emoji="😊" value={b.morale} />
          <p className="muted small">
            {b.years.length ? <>{tr`Auslastung`} {util} %{util > 115 ? tr` · zu viel Arbeit, Kundschaft wartet` : util < 70 ? tr` · zu viele Leute für die Nachfrage` : ''}</> : tr`Das erste Geschäftsjahr läuft.`}
            {fit && <> {tr`· Marktresonanz`} {fit.emoji} {fit.label}</>}
          </p>
        </div>
      </section>

      {b.years.length > 0 && (
        <section className="activity-section">
          <div className="segmented" role="tablist">
            {([['umsatz', tr`📊 Gewinn`], ['wert', tr`📈 Firmenwert`], ['team', tr`👥 Team`]] as [Chart, string][]).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={chart === id} className={chart === id ? 'is-active' : ''} onClick={() => setChart(id)}>{label}</button>
            ))}
          </div>
          {chart === 'umsatz' && <BarChart labels={b.years.map((y) => y[0])} values={b.years.map((y) => y[2])} format={(v) => (v >= 0 ? tr`Gewinn ${fmt(v)}` : tr`Verlust ${fmt(-v)}`)} label={tr`Gewinn je Jahr`} />}
          {chart === 'wert' && b.years.length > 1 && <LineChart ages={b.years.map((y) => y[0])} values={b.years.map((y) => y[3])} format={fmt} height={110} tone="good" label={tr`Firmenwert`} />}
          {chart === 'team' && b.years.length > 1 && <LineChart ages={b.years.map((y) => y[0])} values={b.years.map((y) => y[4])} format={(v) => tr`${Math.round(v)} Leute`} height={110} tone="accent" label={tr`Personal`} />}
          {chart !== 'umsatz' && b.years.length < 2 && <p className="muted small">{tr`Nach dem zweiten Jahr gibt es hier einen Verlauf.`}</p>}
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`🔮 Nächstes Jahr`}</h3>
        <ChanceBar percent={fc.profitChance} label={tr`Gewinn`} />
        <ChanceBar percent={fc.survive3} label={tr`Übersteht 3 Jahre`} />
        <p className="muted small">
          {tr`Umsatz wahrscheinlich`} {fmt(fc.revenue[0])} {tr`bis`} {fmt(fc.revenue[2])}{tr`. Ergebnis im Mittel`} {fc.profit[1] >= 0 ? tr`${fmt(fc.profit[1])} Gewinn` : tr`${fmt(-fc.profit[1])} Verlust`}.
          {Number.isFinite(fc.runway) && tr` Kasse und Kreditrahmen reichen dann noch etwa ${fc.runway.toLocaleString(numberLocale())} Jahre.`}
        </p>
      </section>

      <section className="activity-section">
        <div className="segmented" role="tablist">
          {([['plan', tr`📋 Jahresplan`], ['team', tr`👥 Team`], ['geld', tr`💰 Geld`], ['aktionen', tr`⚡ Aktionen`]] as [Pane, string][]).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={pane === id} className={pane === id ? 'is-active' : ''} onClick={() => setPane(id)}>{label}</button>
          ))}
        </div>
        {pane === 'plan' && <PlanPane game={game} b={b} />}
        {pane === 'team' && <TeamPane game={game} b={b} />}
        {pane === 'geld' && <MoneyPane game={game} b={b} />}
        {pane === 'aktionen' && <ActionsPane game={game} />}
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

function PlanPane({ game, b }: { game: Game; b: Business }) {
  const set = (patch: Partial<BusinessPlan>) => game.apply((s) => setBusinessPlan(s, patch));
  const p = b.plan;
  return (
    <div className="plan">
      <p className="muted small">{tr`Der Plan gilt ab dem nächsten Geschäftsjahr. Die Prognose oben rechnet ihn schon ein.`}</p>
      <Choice label={tr`Fokus`} value={p.focus} options={Object.entries(FOCUS).map(([k, v]) => [k as BusinessPlan['focus'], `${v.emoji} ${v.label}`])} onPick={(v) => set({ focus: v })} />
      <p className="muted small">{FOCUS[p.focus].hint}</p>
      <Choice label={tr`Preise`} value={p.price} options={Object.entries(PRICE).map(([k, v]) => [k as BusinessPlan['price'], `${v.emoji} ${v.label}`])} onPick={(v) => set({ price: v })} />
      <p className="muted small">{p.price === 'guenstig' ? tr`Mehr Kundschaft, 15 % weniger pro Verkauf.` : p.price === 'premium' ? tr`22 % mehr pro Verkauf, aber nur mit guter Qualität kommt genug Kundschaft.` : tr`Marktübliche Preise.`}</p>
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
                  <span className="job-emoji" aria-hidden="true">{r.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{p.name}</span>
                    <span className="muted small">{r.name} {tr`· Können`} {p.skill} · {fmt(p.salary)}{p.equity ? tr` · hält ${pctText(p.equity)}` : ''}</span>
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

function MoneyPane({ game, b }: { game: Game; b: Business }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const loan = loanInfo(state, content);
  const rounds = roundOffers(state, content);
  const close = closeQuote(state, content);
  const money = state.character.money;
  const steps = (max: number) => [0.1, 0.25, 0.5, 1].map((f) => Math.round((max * f) / 100) * 100).filter((v, i, a) => v >= 100 && a.indexOf(v) === i);
  const others = b.investors.reduce((s, i) => s + i.share, 0);
  const teamEq = b.team.reduce((s, p) => s + (p.equity ?? 0), 0);

  return (
    <>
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

      <h4 className="section-title small">{tr`🥧 Wem gehört die Firma?`}</h4>
      <div className="captable" aria-label={tr`Anteile`}>
        <span className="cap-you" style={{ flexGrow: b.ownership }}>{tr`Du`} {pctText(b.ownership)}</span>
        {others > 0.001 && <span className="cap-inv" style={{ flexGrow: others }}>{tr`Investoren`} {pctText(others)}</span>}
        {teamEq > 0.001 && <span className="cap-team" style={{ flexGrow: Math.max(teamEq, 0.06) }}>{tr`Team`} {pctText(teamEq)}</span>}
      </div>
      {b.investors.length > 0 && <p className="muted small">{b.investors.map((i) => `${i.name} (${pctText(i.share)})`).join(' · ')}</p>}

      {rounds.length > 0 && (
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
          <p className="muted small">{tr`Ein guter Pitch hebt die Chance und die Bewertung. Investoren verwässern deinen Anteil, bringen aber Geld für Wachstum.`}</p>
        </>
      )}

      {b.listed && (
        <>
          <h4 className="section-title small">{tr`🔔 Deine Aktien`}</h4>
          <p className="small">{tr`Börsenwert`} {fmt(b.valuation)} {tr`· Stimmung an der Börse`} {b.listed.sentiment >= 1 ? '📈' : '📉'} {pct(b.listed.sentiment)}</p>
          <div className="chip-row">
            {[0.02, 0.05, 0.1].filter((f) => f <= b.ownership).map((f) => (
              <button key={f} type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => sellShares(s, content, f))}>{pctText(f)} {tr`verkaufen ·`} {fmt(f * b.valuation * 0.97)}</button>
            ))}
          </div>
          <p className="muted small">{tr`Große Verkäufe drücken den Kurs. Gewinne werden mit 25 % versteuert.`}</p>
        </>
      )}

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

function ActionsPane({ game }: { game: Game }) {
  const { state, content } = game;
  return (
    <div className="action-grid">
      {businessActions(state, content).map((a) => (
        <button key={a.id} type="button" className={`btn btn-tile${life(state).actionsThisYear.includes(`firma:${a.id}`) ? ' is-done' : ''}`} disabled={!a.enabled} title={a.reason} onClick={() => game.run((s) => businessAction(s, content, a.id))}>
          <span className="tile-emoji" aria-hidden="true">{a.label.split(' ')[0]}</span>
          <span>{a.label.split(' ').slice(1).join(' ')}{a.chance !== undefined ? ` · ${a.chance} %` : ''}</span>
          <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
        </button>
      ))}
    </div>
  );
}
