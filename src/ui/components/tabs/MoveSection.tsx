import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { formatMoney, moveDestinations, movePreview, relocate, type Compare } from '../../../life';
import { ChanceBar } from '../charts/LineChart';
import { tr } from '../../../i18n';

const change = (c: Compare, invert = false) => {
  if (c.change === 0) return <span className="muted">{tr`gleich`}</span>;
  const good = invert ? c.change > 0 : c.change < 0;
  return <span className={good ? 'up' : 'down'}>{c.change > 0 ? '+' : ''}{c.change} %</span>;
};

/** Umziehen in eine andere Stadt oder ins Ausland, mit Vorschau der Folgen. */
export function MoveSection({ game }: { game: Game }) {
  const { state, content } = game;
  const fmt = (v: number) => formatMoney(v, state);
  const w = state.extra.world as { countryId: string; cityId: string } | undefined;
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState(w?.countryId ?? 'DE');
  const [cityId, setCityId] = useState<string | null>(null);
  if (!w) return null;
  const dest = moveDestinations();
  const cities = (dest.find((d) => d.country.id === country)?.cities ?? []).filter((c) => c.id !== w.cityId).slice(0, 24);
  const p = cityId ? movePreview(state, content, cityId) : null;

  return (
    <section className="activity-section">
      <button type="button" className="person-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <h3 className="section-title">{tr`✈️ Umziehen`} {open ? '▴' : '▾'}</h3>
      </button>
      {open && (
        <>
          <div className="chip-row">
            {dest.map((d) => (
              <button key={d.country.id} type="button" className="chip chip-emoji" aria-checked={country === d.country.id} role="radio" title={d.country.name} onClick={() => { setCountry(d.country.id); setCityId(null); }}>
                {d.country.emoji}
              </button>
            ))}
          </div>
          <div className="chip-row">
            {cities.map((c) => (
              <button key={c.id} type="button" className="chip" role="radio" aria-checked={cityId === c.id} onClick={() => setCityId(c.id)}>{c.name}</button>
            ))}
          </div>
          {p && (
            <div className="person invest-body">
              <span className="job-title">{p.country.emoji} {p.city.name}, {p.country.name}</span>
              <div className="row"><span className="muted">{tr`Lebenshaltung`}</span><span>{fmt(p.living.then)}{tr`/J.`} {change(p.living)}</span></div>
              <div className="row"><span className="muted">{tr`Mieten`}</span>{change(p.rent)}</div>
              <div className="row"><span className="muted">{tr`Hauspreise`}</span>{change(p.homePrice)}</div>
              <div className="row"><span className="muted">{tr`Gehälter`}</span>{change(p.wage, true)}</div>
              {p.tax && <div className="row"><span className="muted">{tr`Abgaben auf dein Gehalt`}</span><span>{Math.round(p.tax.now)} % → {Math.round(p.tax.then)} %</span></div>}
              {p.currency && <p className="muted small">{tr`💱 Dein Geld wird in`} {p.currency.to} {tr`umgetauscht. Beträge hier in deiner jetzigen Währung.`}</p>}
              {p.job.has && (p.job.transfer > 0 ? <ChanceBar percent={Math.round(p.job.transfer * 100)} label={tr`Job mitnehmen${p.salary ? tr` (Gehalt ${fmt(p.salary.then)})` : ''}`} /> : <p className="muted small">{tr`💼 Deinen Job kannst du nicht mitnehmen. Du kündigst.`}</p>)}
              {p.visa.needed && <ChanceBar percent={Math.round(p.visa.chance * 100)} label={tr`Visum (${fmt(p.visa.fee)} Gebühr)`} />}
              {p.visa.needed && <p className="muted small">🛂 {p.visa.hint}</p>}
              {p.abroad && <ChanceBar percent={p.language.level} label={tr`${p.language.name}: ${p.language.level} von 100`} />}
              {p.partner && <ChanceBar percent={Math.round(p.partner.chance * 100)} label={tr`${p.partner.name} kommt mit`} />}
              <p className="muted small">
                {[
                  p.kids ? tr`🎒 ${p.kids === 1 ? tr`Dein Kind zieht` : tr`${p.kids} Kinder ziehen`} mit${p.abroad ? tr` und wechselt ins dortige Schulsystem` : ''}.` : '',
                  p.friends ? tr`🫂 Freundschaften leiden (${p.abroad ? 'stark' : 'etwas'}).` : '',
                  p.homesLeft ? tr`🔑 Deine Immobilien bleiben und werden vermietet.` : '',
                  p.abroad ? tr`🥲 Am Anfang kommt Heimweh.` : '',
                ].filter(Boolean).join(' ')}
              </p>
              <button type="button" className="btn btn-primary" disabled={!!p.blocked} onClick={() => game.run((s) => relocate(s, content, p.city.id))}>
                {p.blocked ?? tr`Umziehen für ${fmt(p.cost)}`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
