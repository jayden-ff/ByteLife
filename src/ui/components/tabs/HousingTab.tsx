import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  buyProperty,
  buyVsRent,
  chooseRental,
  currentHome,
  formatMoney,
  hasFlag,
  HOUSING,
  housingBreakdown,
  householdSize,
  languageCourseCost,
  languageLevel,
  languageName,
  languageOf,
  life,
  locationDef,
  marketRent,
  moveIntoHome,
  pct,
  peekHousing,
  placeLabel,
  propertyOffers,
  RENOVATIONS,
  renovate,
  renovationQuote,
  rentalDef,
  rentalOffers,
  repayMortgage,
  homeSaleQuote,
  runningCosts,
  sellProperty,
  setInsured,
  setLetting,
  takeLanguageCourse,
  tenantLevel,
  world,
  type OwnedHome,
  type TenantLevel,
  tenantApplicants,
  pickApplicant,
  canRaiseRent,
  raiseRent,
  evictTenant,
  evictionCost,
  tenantTrait,
} from '../../../life';
import { ChanceBar, LineChart } from '../charts/LineChart';
import { MoveSection } from './MoveSection';
import { tr, numberLocale } from '../../../i18n';
import { List } from '../List';

const signed = (v: number, fmt: (x: number) => string) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(-v)}` : '±0');

/** Wohnen: Mietwohnung, eigene Immobilien, Kaufen, Renovieren, Vermieten und Umziehen. */
export function HousingTab({ game }: { game: Game }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const age = state.character.age;
  const hd = peekHousing(state);
  const homes = life(state).assets?.homes ?? [];
  const own = currentHome(state);
  const city = placeLabel(state.extra.world ? (state.extra.world as { cityId: string }).cityId : undefined);

  if (age < 18) {
    return (
      <section className="activity-section">
        <h3 className="section-title">{tr`🏡 Zuhause`}</h3>
        <p>{tr`Du wohnst bei deinen Eltern in`} {city || tr`deiner Heimatstadt`}.</p>
        <p className="muted small">{tr`Ab 18 kannst du eine eigene Wohnung suchen, kaufen und umziehen.`}</p>
      </section>
    );
  }

  const b = housingBreakdown(state);
  const rental = rentalDef(hd?.rental ?? 'klein');
  const size = householdSize(state);
  const space = own?.space ?? rental.space;
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🏡 Du wohnst`}</h3>
        <div className="person">
          <div className="person-head">
            <span className="job-emoji" aria-hidden="true">{own ? (content.assets.homes.find((h) => h.id === own.id)?.emoji ?? '🏠') : rental.emoji}</span>
            <span className="job-info">
              <span className="job-title">{own ? tr`${own.name} (Eigentum)` : rental.name}</span>
              <span className="muted small">{city}{hd ? tr` · seit ${age - hd.sinceAge === 0 ? tr`diesem Jahr` : `${age - hd.sinceAge} J.`}` : ''} · {size} {size === 1 ? tr`Person` : tr`Personen`} {tr`auf`} {space} {space === 1 ? tr`Platz` : tr`Plätzen`}{size > space ? ' 😣' : ''}</span>
            </span>
          </div>
          {!own && <div className="row"><span className="muted">{tr`Miete`}{b.shared ? tr` (dein Anteil)` : ''}</span><span>{fmt(b.rent)}{tr`/J.`}</span></div>}
          <div className="row"><span className="muted">{tr`Im Grundbedarf enthalten`}</span><span>{fmt(b.baseline)}{tr`/J.`}</span></div>
          {b.running > 0 && <div className="row"><span className="muted">{tr`Unterhalt, Grundsteuer, Versicherung`}</span><span>{fmt(b.running)}{tr`/J.`}</span></div>}
          {b.payments > 0 && <div className="row"><span className="muted">{tr`Kreditraten`}</span><span>{fmt(b.payments)}{tr`/J.`}</span></div>}
          {b.income > 0 && <div className="row"><span className="muted">{tr`Mieteinnahmen`}</span><span className="up">{fmt(b.income)}{tr`/J.`}</span></div>}
          {hd && hd.homesick > 0 && <p className="muted small">{tr`🥲 Heimweh`} {hd.homesick} {tr`von 100. Es lässt mit Freunden und Sprache nach.`}</p>}
        </div>
      </section>

      <RentalSection game={game} />
      {homes.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🔑 Deine Immobilien`}</h3>
          <List className="job-list">
            {homes.map((h) => <OwnedHomeCard key={h.uid} game={game} home={h} />)}
          </List>
        </section>
      )}
      <MarketSection game={game} />
      <LanguageSection game={game} />
      <MoveSection game={game} />
    </>
  );
}

function RentalSection({ game }: { game: Game }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [open, setOpen] = useState(false);
  const offers = rentalOffers(state);
  const homesHere = (life(state).assets?.homes ?? []).filter((h) => h.cityId === (state.extra.world as { cityId?: string } | undefined)?.cityId && h.uid !== peekHousing(state)?.homeUid);
  return (
    <section className="activity-section">
      <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <h3 className="section-title">{tr`🚪 Andere Wohnung hier`} {open ? '▴' : '▾'}</h3>
      </button>
      {open && (
        <List className="job-list">
          {homesHere.map((h) => (
            <li key={h.uid} className="job">
              <span className="job-emoji" aria-hidden="true">🔑</span>
              <div className="job-info">
                <span className="job-title">{tr`In dein`} {h.name} {tr`ziehen`}</span>
                <span className="muted small">{tr`Keine Miete mehr`}{h.tenant ? tr`, die Mieter ziehen aus` : ''}</span>
              </div>
              <button type="button" className="btn btn-primary btn-small" onClick={() => game.run((s) => moveIntoHome(s, h.uid))}>{tr`Einziehen`}</button>
            </li>
          ))}
          {offers.map((o) => (
            <li key={o.def.id} className={`job${o.eligible || o.current ? '' : ' is-locked'}`}>
              <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
              <div className="job-info">
                <span className="job-title">{o.def.name} · {fmt(o.rent)}{tr`/J.`}</span>
                <span className="muted small">
                  {o.current ? tr`Hier wohnst du.` : o.reason ?? tr`${signed(o.delta, fmt)} im Jahr · Platz für ${o.def.space} · ${o.def.desc}`}
                </span>
              </div>
              {!o.current && <button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => chooseRental(s, o.def.id))}>{tr`Umziehen`}</button>}
            </li>
          ))}
        </List>
      )}
    </section>
  );
}

/** Was die Immobilie bisher gebracht hat: Wertzuwachs, gesparte Miete, Mieteinnahmen. */
function HomePayoff({ game, home: h }: { game: Game; home: OwnedHome }) {
  const fmt = (v: number) => formatMoney(v, game.state);
  const gain = h.value - (h.price ?? h.value);
  const saved = h.savedRent ?? 0;
  const earned = h.earnedRent ?? 0;
  if (!gain && !saved && !earned) return null;
  return (
    <div className="payoff">
      <span className={gain >= 0 ? 'up' : 'down'}>📈 {signed(gain, fmt)} {tr`Wert`}</span>
      {saved > 0 && <span className="up">🏠 {fmt(saved)} {tr`Miete gespart`}</span>}
      {earned > 0 && <span className="up">👥 {fmt(earned)} {tr`Mieteinnahmen`}</span>}
    </div>
  );
}

function OwnedHomeCard({ game, home: h }: { game: Game; home: OwnedHome }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'info' | 'reno'>('info');
  const hd = peekHousing(state);
  const self = hd?.homeUid === h.uid;
  const rc = runningCosts(state, h);
  const sale = homeSaleQuote(state, h);
  const cond = h.condition ?? 70;
  const lage = locationDef(h.lage);
  const status = self ? tr`🏡 Du wohnst hier` : h.tenant ? tr`👥 Vermietet für ${fmt(h.rentIncome)}/J.` : h.letting ? tr`🏚️ Leerstand, Mieter gesucht` : tr`💤 Steht leer`;
  return (
    <li className={`person invest${open ? ' is-open' : ''}`}>
      <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="job-emoji" aria-hidden="true">{game.content.assets.homes.find((d) => d.id === h.id)?.emoji ?? '🏠'}</span>
        <span className="job-info">
          <span className="job-title">{h.name}</span>
          <span className="muted small">{placeLabel(h.cityId)} · {lage.emoji} {lage.name} {tr`· Wert`} {fmt(h.value)}</span>
          <span className="muted small">{status}</span>
        </span>
      </button>
      {open && (
        <div className="invest-body">
          <ChanceBar percent={cond} label={tr`Zustand ${cond} von 100`} />
          <div className="segmented" role="tablist">
            <button type="button" className={view === 'info' ? 'is-active' : ''} onClick={() => setView('info')}>{tr`📋 Übersicht`}</button>
            <button type="button" className={view === 'reno' ? 'is-active' : ''} onClick={() => setView('reno')}>{tr`🛠️ Renovieren`}</button>
          </div>
          {view === 'info' ? (
            <>
              <div className="row"><span className="muted">{tr`Wert / Einstand`}</span><span>{fmt(h.value)} / {fmt(h.price ?? h.value)}</span></div>
              <HomePayoff game={game} home={h} />
              {h.debt > 0 ? (
                <div className="row"><span className="muted">{tr`Restschuld · Zins`} {pct(h.rate ?? 0.037)} {tr`fest bis`} {h.fixedUntil}</span><span>{fmt(h.debt)} · {fmt(h.payment)}{tr`/J.`}</span></div>
              ) : (
                <div className="row"><span className="muted">{tr`Kredit`}</span><span className="up">{tr`abbezahlt`}</span></div>
              )}
              <div className="row"><span className="muted">{tr`Unterhalt`} {fmt(rc.upkeep)} {tr`· Grundsteuer`} {fmt(rc.tax)} {tr`· Versicherung`} {fmt(rc.insurance)}</span><span>{fmt(rc.total)}{tr`/J.`}</span></div>
              {!self && <div className="row"><span className="muted">{tr`Marktmiete`}</span><span>{fmt(marketRent(state, h))}{tr`/J.`}</span></div>}
              {!self && (
                <div className="chip-row">
                  {HOUSING.tenantLevels.map((t) => (
                    <button key={t.id} type="button" className={`btn btn-small ${h.letting === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => game.run((s) => setLetting(s, h.uid, t.id as TenantLevel))}>
                      {t.emoji} {t.name}
                    </button>
                  ))}
                  {h.letting && <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => setLetting(s, h.uid, null))}>{tr`Nicht vermieten`}</button>}
                </div>
              )}
              {!self && h.letting && <p className="muted small">{tenantLevel(h.letting).desc} {tr`Mieterchance`} {Math.round(tenantLevel(h.letting).find * 100)} {tr`% im Jahr. Gewinn wird mit 30 % versteuert.`}</p>}
              {!self && <TenantBox game={game} home={h} />}
              <div className="chip-row">
                {h.debt > 0 && [10_000, 50_000].map((v) => world.localPrice(state, v)).filter((v) => v < h.debt).map((v) => (
                  <button key={v} type="button" className="btn btn-secondary btn-small" disabled={state.character.money < v} onClick={() => game.run((s) => repayMortgage(s, h.uid, v))}>{tr`Sondertilgung`} {fmt(v)}</button>
                ))}
                {h.debt > 0 && <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money < h.debt} onClick={() => game.run((s) => repayMortgage(s, h.uid, h.debt))}>{tr`Ganz ablösen`}</button>}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => setInsured(s, h.uid, h.insured === false))}>{h.insured === false ? tr`🛡️ Versichern` : tr`🛡️ Versichert, kündigen`}</button>
              </div>
              <div className="chip-row">
                <button type="button" className="btn btn-ghost btn-small" disabled={hasFlag(state, 'inHaft')} onClick={() => game.run((s) => sellProperty(s, h.uid))}>{tr`Verkaufen`}</button>
                <span className="muted small sell-note">{tr`Dir bleiben`} {fmt(sale.payout)} {tr`(Makler`} {fmt(sale.fees)}{sale.tax ? tr`, Steuer ${fmt(sale.tax)}` : ''})</span>
              </div>
            </>
          ) : (
            <RenovationList game={game} home={h} />
          )}
        </div>
      )}
    </li>
  );
}

function RenovationList({ game, home: h }: { game: Game; home: OwnedHome }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [pick, setPick] = useState<string | null>(null);
  const [who, setWho] = useState('normal');
  return (
    <List className="job-list">
      {RENOVATIONS.map((r) => {
        if (r.houseOnly && !HOUSING.houses.includes(h.id)) return null;
        const base = renovationQuote(state, h.uid, r.id, 'normal');
        const openR = pick === r.id;
        const q = openR ? renovationQuote(state, h.uid, r.id, who) : base;
        return (
          <li key={r.id} className="person">
            <button type="button" className="person-head" aria-expanded={openR} onClick={() => setPick(openR ? null : r.id)}>
              <span className="job-emoji" aria-hidden="true">{r.emoji}</span>
              <span className="job-info">
                <span className="job-title">{r.name}</span>
                <span className="muted small">ab {fmt(base.cost)} {tr`· Wert +`}{fmt(base.valueGain)}</span>
              </span>
            </button>
            {openR && (
              <div className="invest-body">
                <p className="small">{r.desc}</p>
                <div className="segmented" role="tablist">
                  {HOUSING.contractors.map((c) => (
                    <button key={c.id} type="button" className={who === c.id ? 'is-active' : ''} onClick={() => setWho(c.id)}>{c.emoji} {c.name}</button>
                  ))}
                </div>
                <p className="muted small">{q.contractor.desc}</p>
                <ChanceBar percent={q.success} label={tr`Saubere Arbeit`} />
                {q.permit !== undefined && <ChanceBar percent={q.permit} label={tr`Baugenehmigung`} />}
                <div className="row"><span className="muted">{tr`Kosten (mit Nachträgen bis)`}</span><span>{fmt(q.cost)} ({fmt(q.maxCost)})</span></div>
                <div className="row"><span className="muted">{tr`Wert bei Erfolg`}</span><span className="up">+{fmt(q.valueGain)}</span></div>
                {q.conditionGain > 0 && <div className="row"><span className="muted">{tr`Zustand`}</span><span>+{q.conditionGain}</span></div>}
                {q.upkeepSaving !== 0 && <div className="row"><span className="muted">{tr`Nebenkosten im Jahr`}</span><span className={q.upkeepSaving > 0 ? 'up' : 'down'}>{signed(-q.upkeepSaving, fmt)}</span></div>}
                {q.rentGain > 0 && <div className="row"><span className="muted">{tr`Mehr Miete im Jahr`}</span><span className="up">+{fmt(q.rentGain)}</span></div>}
                <p className="muted small">{tr`Bei Pfusch steigt der Wert nur um ein Drittel, und oft zeigt sich später ein Mangel.`}</p>
                <button type="button" className="btn btn-primary btn-small" disabled={!q.eligible} onClick={() => game.run((s) => renovate(s, h.uid, r.id, who))}>
                  {q.eligible ? tr`Beauftragen für ${fmt(q.cost)}` : q.reason}
                </button>
              </div>
            )}
          </li>
        );
      })}
    </List>
  );
}

function MarketSection({ game }: { game: Game }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [lage, setLage] = useState('normal');
  const [openId, setOpenId] = useState<string | null>(null);
  const [fin, setFin] = useState('f20');
  const hd = peekHousing(state);
  const offers = propertyOffers(state, content, lage);
  const country = world.countryId(state);
  const last = hd?.lastReturn[country];
  const hist = hd?.indexHistory ?? [];
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🏠 Immobilienmarkt`}</h3>
      <p className="muted small">
        {tr`Preisindex`} {Math.round(hd?.index[country] ?? 100)}{last !== undefined ? tr` · letztes Jahr ${last >= 0 ? '+' : ''}${(Math.round(last * 1000) / 10).toLocaleString(numberLocale())} %` : ''}{tr`. Häuser steigen im Schnitt real um knapp 1 % im Jahr, mit Rückschlägen.`}
      </p>
      {hist.length > 2 && <LineChart ages={hist.map((x) => x[0])} values={hist.map((x) => x[1])} format={(v) => tr`Index ${Math.round(v)}`} height={80} tone="muted" label={tr`Immobilienpreise`} />}
      <div className="segmented" role="tablist">
        {HOUSING.locations.map((l) => (
          <button key={l.id} type="button" className={lage === l.id ? 'is-active' : ''} onClick={() => setLage(l.id)}>{l.emoji} {l.name}</button>
        ))}
      </div>
      <p className="muted small">{locationDef(lage).desc}</p>
      <List className="job-list">
        {offers.map((o) => {
          const open = openId === o.id;
          const f = o.financing.find((x) => x.def.id === fin) ?? o.financing[1];
          const cmp = buyVsRent(o, f);
          return (
            <li key={o.id} className={`person invest${open ? ' is-open' : ''}`}>
              <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpenId(open ? null : o.id)}>
                <span className="job-emoji" aria-hidden="true">{o.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{o.name} · {fmt(o.price)}</span>
                  <span className="muted small">{o.sqm} {tr`m² · Platz für`} {o.space} {tr`· Miete dafür`} {fmt(o.rent)}{tr`/J. · Rendite`} {o.yieldPct.toLocaleString(numberLocale())} %</span>
                </span>
              </button>
              {open && (
                <div className="invest-body">
                  <div className="segmented" role="tablist">
                    {o.financing.map((x) => (
                      <button key={x.def.id} type="button" className={fin === x.def.id ? 'is-active' : ''} onClick={() => setFin(x.def.id)}>{x.def.label}</button>
                    ))}
                  </div>
                  <div className="row"><span className="muted">{tr`Bar nötig (mit`} {Math.round(HOUSING.purchaseCosts * 100)} {tr`% Kaufnebenkosten)`}</span><span>{fmt(f.cash)}</span></div>
                  {f.loan > 0 && (
                    <>
                      <div className="row"><span className="muted">{tr`Kredit`} {fmt(f.loan)} {tr`· Zins`} {pct(f.rate)} {tr`für`} {HOUSING.fixedYears} {tr`J. fest`}</span><span>{fmt(f.payment)}{tr`/J.`}</span></div>
                      <div className="row"><span className="muted">{tr`Zinsen über`} {f.years} {tr`Jahre`}</span><span>{fmt(f.totalInterest)}</span></div>
                    </>
                  )}
                  <div className="row"><span className="muted">{tr`Laufende Kosten`}</span><span>{fmt(o.running)}{tr`/J.`}</span></div>
                  <div className="row"><span className="muted">{tr`Kaufen kostet im 1. Jahr (Zinsen + Kosten)`}</span><span>{fmt(cmp.owning)}</span></div>
                  <div className="row"><span className="muted">{tr`Mieten würde kosten`}</span><span>{fmt(cmp.renting)}</span></div>
                  <p className="muted small">{cmp.owning <= cmp.renting ? tr`✅ Kaufen ist hier schon ab dem ersten Jahr günstiger als Mieten.` : tr`⚖️ Kaufen kostet anfangs mehr als Mieten. Dafür baust du Vermögen auf, und die Tilgung ist Sparen.`}</p>
                  <div className="chip-row">
                    <button type="button" className="btn btn-primary btn-small" disabled={!f.eligible} onClick={() => game.run((s) => buyProperty(s, content, o.id, { lage, financing: f.def.id, moveIn: true }))}>{tr`Kaufen und einziehen`}</button>
                    <button type="button" className="btn btn-secondary btn-small" disabled={!f.eligible} onClick={() => game.run((s) => buyProperty(s, content, o.id, { lage, financing: f.def.id, moveIn: false }))}>{tr`Kaufen und vermieten`}</button>
                  </div>
                  {!f.eligible && <p className="muted small">{f.reason}</p>}
                </div>
              )}
            </li>
          );
        })}
      </List>
    </section>
  );
}

function LanguageSection({ game }: { game: Game }) {
  const { state } = game;
  const lang = languageOf(world.countryId(state));
  const lvl = languageLevel(state, lang);
  const en = languageLevel(state, 'en');
  const cost = languageCourseCost(state);
  const target = lvl < 100 ? lang : en < 100 ? 'en' : null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🗣️ Sprachen`}</h3>
      <ChanceBar percent={lvl} label={tr`${languageName(lang)} ${lvl} von 100`} />
      {lang !== 'en' && <ChanceBar percent={en} label={tr`Englisch ${en} von 100`} />}
      {lvl < 80 && <p className="muted small">{tr`Unter 80 hast du es bei Bewerbungen hier schwerer.`}</p>}
      {target && (
        <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money < cost || life(state).actionsThisYear.includes('sprachkurs')} onClick={() => game.run((s) => takeLanguageCourse(s, target))}>
          {tr`Sprachkurs`} {languageName(target)} · {formatMoney(cost, state)}
        </button>
      )}
    </section>
  );
}

/** Mieter mit Namen: Bewerbungen auswählen, Miete erhöhen, kündigen. */
function TenantBox({ game, home: h }: { game: Game; home: OwnedHome }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const t = h.tenant;
  if (t?.name) {
    const trait = tenantTrait(t.trait);
    const cost = evictionCost(state, h);
    return (
      <div className="tenant-box">
        <div className="row"><span className="muted">{tr`Mieter`}</span><span>{trait?.emoji} {t.name}</span></div>
        <p className="muted small">{trait?.name}{tr` · seit ${t.sinceAge}`}{t.bump ? tr` · Miete +${Math.round(t.bump * 100)} %` : ''}</p>
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small" disabled={!canRaiseRent(state, h)} onClick={() => game.run((s) => raiseRent(s, h.uid))}>{tr`📈 Miete +5 %`}</button>
          <button type="button" className="btn btn-ghost btn-small" disabled={state.character.money < cost} onClick={() => game.run((s) => evictTenant(s, h.uid))}>{tr`📦 Kündigen (${fmt(cost)})`}</button>
        </div>
      </div>
    );
  }
  const applicants = tenantApplicants(state, h.uid);
  if (!applicants.length) return null;
  return (
    <div className="tenant-box">
      <p className="muted small">{tr`📬 Bewerbungen für die Wohnung. Wähle selbst, sonst nimmt die Hausverwaltung irgendwen.`}</p>
      <List className="job-list">
        {applicants.map((a) => (
          <li key={a.index} className="job">
            <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
            <span className="job-info">
              <span className="job-title">{a.name}</span>
              <span className="muted small">{a.traitName} · {a.hint}</span>
            </span>
            <button type="button" className="btn btn-small btn-primary" onClick={() => game.run((s) => pickApplicant(s, h.uid, a.index))}>{tr`Nehmen`}</button>
          </li>
        ))}
      </List>
    </div>
  );
}
