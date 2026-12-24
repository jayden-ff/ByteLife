import { useMemo, useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  buyCarModel,
  carRunning,
  carSaleQuote,
  carShop,
  carSummary,
  className,
  classEmoji,
  CLASSIC_AGE,
  formatMoney,
  hasFlag,
  life,
  sellCar,
  setCarInsurance,
  type CarFinancing,
  type CarInsurance,
  type CarOffer,
  type OwnedCar,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Bildchen } from '../../panorama/Bildchen';

const CLASS_ORDER = ['klein', 'kompakt', 'mittel', 'suv', 'van', 'pickup', 'ober', 'sport', 'luxus'];
const FUEL: Record<string, string> = { elektro: '🔋', hybrid: '🌿', diesel: '⛽', benzin: '⛽' };

/** Autos: eigene Autos, Autohaus mit erfundenen Modellen, neu/gebraucht, Kredit, Leasing, Vollkasko. */
export function CarSection({ game }: { game: Game }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const cars = life(state).assets?.cars ?? [];
  const sum = carSummary(state);
  const [shop, setShop] = useState(false);
  const license = hasFlag(state, 'fuehrerschein');

  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🚗 Autos`}</h3>
      <p className="muted small">📍 {sum.hint}</p>
      {cars.length > 0 && (
        <>
          <List className="job-list">
            {cars.map((c) => <OwnedCarCard key={c.uid} game={game} car={c} />)}
          </List>
          <div className="row small">
            <span className="muted">{tr`Autokosten im Jahr`}{sum.saving > 0 ? tr` (abzüglich gespartem Ticket ${fmt(sum.saving)})` : ''}</span>
            <span>{fmt(Math.max(0, sum.running - sum.saving) + sum.payments)}</span>
          </div>
        </>
      )}
      {!license ? (
        <p className="muted small">{tr`Für ein Auto brauchst du erst den Führerschein (🙋 Ich).`}</p>
      ) : (
        <button type="button" className="btn btn-secondary btn-small" aria-expanded={shop} onClick={() => setShop(!shop)}>
          {shop ? tr`Autohaus schließen` : tr`🏪 Zum Autohaus`}
        </button>
      )}
      {shop && license && <CarShop game={game} />}
    </section>
  );
}

function OwnedCarCard({ game, car: c }: { game: Game; car: OwnedCar }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [open, setOpen] = useState(false);
  const q = carSaleQuote(state, c);
  const classic = (c.cls === 'sport' || c.cls === 'luxus') && (c.carAge ?? 0) >= CLASSIC_AGE;
  const sub = c.lease
    ? tr`Geleast · noch ${c.lease.yearsLeft} J. · ${fmt(c.lease.payment)}/J.`
    : `${tr`Wert`} ${fmt(c.value)}${c.loan > 0 ? tr` · Kredit ${fmt(c.loan)}` : ''}`;
  return (
    <li className={`person invest${open ? ' is-open' : ''}`}>
      <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bildchen art="auto" id={c.cls ?? c.id} name={c.name} />
        <span className="job-info">
          <span className="job-title">{c.name}</span>
          <span className="muted small">{sub}</span>
          <span className="muted small">{c.carAge ?? 0} {tr`Jahre alt`} · {c.insurance === 'voll' ? tr`🛡️ Vollkasko` : tr`Haftpflicht`}{classic ? tr` · Liebhaberstück` : ''}</span>
        </span>
      </button>
      {open && (
        <div className="invest-body">
          <div className="row"><span className="muted">{tr`Unterhalt (Versicherung, Steuer, Sprit, Wartung)`}</span><span>{fmt(carRunning(state, c))}{tr`/J.`}</span></div>
          {c.loan > 0 && <div className="row"><span className="muted">{tr`Kreditrate`}</span><span>{fmt(c.loanPayment ?? 0)}{tr`/J.`}</span></div>}
          {c.paid !== undefined && !c.lease && <div className="row"><span className="muted">{tr`Gekauft für`}</span><span>{fmt(c.paid)}</span></div>}
          <div className="chip-row">
            <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => setCarInsurance(s, c.uid, c.insurance === 'voll' ? 'haft' : 'voll'))}>
              {c.insurance === 'voll' ? tr`🛡️ Vollkasko kündigen` : tr`🛡️ Vollkasko abschließen`}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => sellCar(s, c.uid))}>
              {c.lease ? tr`Leasing beenden` : tr`Verkaufen`}
            </button>
          </div>
          <p className="muted small">{q.text}</p>
        </div>
      )}
    </li>
  );
}

function CarShop({ game }: { game: Game }) {
  const { state } = game;
  const all = useMemo(() => carShop(state), [state]);
  const classes = CLASS_ORDER.filter((c) => all.some((o) => o.model.class === c));
  const [cls, setCls] = useState(classes[1] ?? classes[0]);
  const [used, setUsed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = all.filter((o) => o.model.class === cls && o.used === used);
  return (
    <div className="car-shop">
      <div className="segmented" role="tablist">
        <button type="button" className={!used ? 'is-active' : ''} onClick={() => setUsed(false)}>{tr`✨ Neu`}</button>
        <button type="button" className={used ? 'is-active' : ''} onClick={() => setUsed(true)}>{tr`🔧 Gebraucht (4 J.)`}</button>
      </div>
      <div className="chip-row">
        {classes.map((c) => (
          <button key={c} type="button" className={`btn btn-small ${c === cls ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setCls(c)}>
            {classEmoji(c)} {className(c)}
          </button>
        ))}
      </div>
      <List className="job-list">
        {list.map((o) => {
          const id = `${o.model.id}-${o.used}`;
          return <CarOfferCard key={id} game={game} offer={o} open={openId === id} onToggle={() => setOpenId(openId === id ? null : id)} />;
        })}
      </List>
    </div>
  );
}

function CarOfferCard({ game, offer: o, open, onToggle }: { game: Game; offer: CarOffer; open: boolean; onToggle: () => void }) {
  const { state } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const [insurance, setInsurance] = useState<CarInsurance>(o.used ? 'haft' : 'voll');
  const finLabel: Record<CarFinancing, string> = { bar: tr`💶 Bar`, kredit: tr`🏦 Kredit`, leasing: tr`🔑 Leasing` };
  const any = o.financing.some((f) => f.eligible);
  return (
    <li className={`person invest${open ? ' is-open' : ''}${any ? '' : ' is-locked'}`}>
      <button type="button" className="person-head" aria-expanded={open} onClick={onToggle}>
        <Bildchen art="auto" id={o.model.class} name={`${o.brand} ${o.model.name}`} />
        <span className="job-info">
          <span className="job-title">{o.brand} {o.model.name}</span>
          <span className="muted small">{FUEL[o.model.fuel] ?? ''} {fmt(o.price)} · {tr`Unterhalt`} {fmt(o.running)}{tr`/J.`}</span>
        </span>
      </button>
      {open && (
        <div className="invest-body">
          <div className="row"><span className="muted">{tr`Wertverlust im ersten Jahr`}</span><span className="down">−{fmt(o.depreciation)}</span></div>
          <div className="row"><span className="muted">{tr`Unterhalt mit Haftpflicht`}</span><span>{fmt(o.running)}{tr`/J.`}</span></div>
          <div className="segmented" role="tablist">
            <button type="button" className={insurance === 'haft' ? 'is-active' : ''} onClick={() => setInsurance('haft')}>{tr`Haftpflicht`}</button>
            <button type="button" className={insurance === 'voll' ? 'is-active' : ''} onClick={() => setInsurance('voll')}>{tr`🛡️ Vollkasko +${fmt(o.fullCover)}/J.`}</button>
          </div>
          <p className="muted small">{insurance === 'voll' ? tr`Bei Unfall oder Diebstahl zahlst du nur ${fmt(500)} selbst.` : tr`Bei Unfall oder Diebstahl zahlst du alles selbst.`}</p>
          {o.financing.map((f) => (
            <div key={f.id} className="row">
              <span className="muted small">
                {f.id === 'bar' && tr`Einmal ${fmt(f.down)}`}
                {f.id === 'kredit' && tr`Anzahlung ${fmt(f.down)}, dann ${fmt(f.payment)}/J. für ${f.years} J.`}
                {f.id === 'leasing' && tr`${fmt(f.payment)}/J. für ${f.years} J., dann zurückgeben`}
                {!f.eligible && f.reason ? ` · ${f.reason}` : ''}
              </span>
              <button type="button" className="btn btn-secondary btn-small" disabled={!f.eligible} onClick={() => game.run((s) => buyCarModel(s, o.model.id, { used: o.used, financing: f.id, insurance }))}>
                {finLabel[f.id]}
              </button>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}
