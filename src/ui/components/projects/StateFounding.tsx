import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { Rng } from '../../../core';
import { formatMoney } from '../../../life';
import { EMBLEME, FARBEN, FLAGGEN, STAAT, STAAT_MIN_AGE, staatAlt, staatChronik, staatNamen, staatsAmt, zahl, zufallsFlagge, type Flagge as FlaggeData } from '../../../life/staat';
import { gebietOptionen, gruendeStaat } from '../../../life/staat-aktionen';
import { seededRng } from '../../../life/tenants';
import { tr } from '../../../i18n';
import { Flagge } from '../Flagge';
import { List } from '../List';
import { Sym } from '../../symbols/Sym';
import type { ShapeId } from '../../symbols/shapes';
import { Row } from './common';

const EMBLEM_NAME: Record<string, string> = {
  '': tr`nichts`, star: tr`Stern`, crown: tr`Krone`, anchor: tr`Anker`, sun: tr`Sonne`, moon: tr`Mond`, fish: tr`Fisch`, bird: tr`Vogel`, tree: tr`Baum`, heart: tr`Herz`, mountain: tr`Berg`, skull: tr`Totenkopf`, gem: tr`Edelstein`, cat: tr`Katze`, snail: tr`Schnecke`,
};

/** Flaggenbau: Muster, drei Farben, Wappen. Jede Vorschau zeigt gleich die echte Flagge. */
export function FlaggenBau({ f, onChange }: { f: FlaggeData; onChange: (f: FlaggeData) => void }) {
  const [slot, setSlot] = useState(0);
  return (
    <div className="flaggenbau">
      <div className="flaggen-reihe" role="radiogroup" aria-label={tr`Muster`}>
        {FLAGGEN.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={f.m === m} aria-label={tr`Muster ${FLAGGEN.indexOf(m) + 1}`} onClick={() => onChange({ ...f, m })}><Flagge f={{ ...f, m }} /></button>
        ))}
      </div>
      <div className="farb-wahl">
        <div className="farb-plaetze" role="radiogroup" aria-label={tr`Welche Farbe`}>
          {f.c.map((c, i) => <button key={i} type="button" role="radio" aria-checked={slot === i} aria-label={tr`Farbe ${i + 1}`} style={{ background: `#${c}` }} onClick={() => setSlot(i)} />)}
        </div>
        <div className="farben">
          {FARBEN.map((c, i) => (
            <button key={c} type="button" aria-label={tr`Farbton ${i + 1}`} aria-pressed={f.c[slot] === c} style={{ background: `#${c}` }} onClick={() => { onChange({ ...f, c: f.c.map((x, j) => (j === slot ? c : x)) }); setSlot((slot + 1) % 3); }} />
          ))}
        </div>
      </div>
      <div className="flaggen-reihe wappen-reihe" role="radiogroup" aria-label={tr`Wappen`}>
        {EMBLEME.map((e) => <button key={e} type="button" role="radio" aria-checked={f.e === e} aria-label={EMBLEM_NAME[e]} onClick={() => onChange({ ...f, e })}>{e ? <Sym id={e as ShapeId} /> : <Sym id="close" />}</button>)}
      </div>
    </div>
  );
}

const ENDE = { gestuerzt: tr`gestürzt`, abgedankt: tr`zurückgetreten`, abgewaehlt: tr`abgewählt`, aufgeloest: tr`aufgelöst`, verwaist: tr`verwaist` };

/** Einen Staat gründen: Alles ist schon vorgeschlagen, wer mag, ändert es. */
export function StateFounding({ game }: { game: Game }) {
  const { state } = game;
  const alte = staatChronik(state);
  const [flag, setFlag] = useState<FlaggeData>(() => zufallsFlagge(seededRng(`flagge:${state.seed}:${state.character.firstName}:${alte.length}`)));
  const namen = staatNamen(state);
  const [name, setName] = useState(namen[0]);
  const [form, setForm] = useState('republik');
  const [motto, setMotto] = useState(() => seededRng(`motto:${state.seed}:${alte.length}`).pick(STAAT.sprueche).id);
  const orte = gebietOptionen(state);
  const [land, setLand] = useState(() => [...orte].reverse().find((o) => !o.reason && o.gebiet.id === 'insel')?.gebiet.id ?? 'garten');
  const ort = orte.find((o) => o.gebiet.id === land)!;
  const f = STAAT.formen.find((x) => x.id === form)!;
  const zuJung = state.character.age < STAAT_MIN_AGE;
  const grund = zuJung ? tr`ab ${STAAT_MIN_AGE}` : ort.reason;
  const alt = staatAlt(state);

  return (
    <>
      <section className="activity-section staat-gruendung">
        <Flagge f={flag} className="flagge-gross" label={tr`Deine Flagge`} />
        <h3 className="staat-name">{name.trim() || '…'}</h3>
        <p className="staat-spruch">„{STAAT.sprueche.find((s) => s.id === motto)?.text}“</p>
        <div className="chip-row">
          <button type="button" className="chip is-soft" onClick={() => setFlag(zufallsFlagge(new Rng(Math.floor(Math.random() * 1e9))))}><Sym id="die" /> {tr`Flagge`}</button>
          <button type="button" className="chip is-soft" onClick={() => setMotto(STAAT.sprueche[(STAAT.sprueche.findIndex((s) => s.id === motto) + 1 + Math.floor(Math.random() * (STAAT.sprueche.length - 1))) % STAAT.sprueche.length].id)}><Sym id="die" /> {tr`Wahlspruch`}</button>
        </div>
        <FlaggenBau f={flag} onChange={setFlag} />
      </section>

      <section className="activity-section">
        <label className="field-label" htmlFor="staat-name">{tr`Name`}</label>
        <input id="staat-name" className="input" value={name} maxLength={28} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <div className="chip-row staat-namen">
          {namen.map((n) => <button key={n} type="button" className="chip" role="radio" aria-checked={name === n} onClick={() => setName(n)}>{n}</button>)}
        </div>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`Wo?`}</h3>
        <List className="job-list">
          {orte.map((o) => (
            <Row
              key={o.gebiet.id}
              emoji={o.gebiet.emoji}
              title={o.gebiet.name}
              sub={<>{o.gebiet.desc}<br />{tr`Platz für ${zahl(o.gebiet.platz)}`} · {o.preis ? formatMoney(o.preis, state) : tr`kostet nur die Insel`}{o.reason && <><br /><strong>{o.reason}</strong></>}</>}
              action={<button type="button" className={`btn btn-small ${land === o.gebiet.id ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={land === o.gebiet.id} disabled={!!o.reason} onClick={() => setLand(o.gebiet.id)}>{land === o.gebiet.id ? tr`Gewählt` : tr`Wählen`}</button>}
            />
          ))}
        </List>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`Wer hat das Sagen?`}</h3>
        <div className="chip-row">
          {STAAT.formen.map((x) => <button key={x.id} type="button" className="chip" role="radio" aria-checked={form === x.id} onClick={() => setForm(x.id)}>{x.emoji} {x.name}</button>)}
        </div>
        <p className="muted small staat-satz">{f.desc} {tr`Dein Titel: ${staatsAmt(state, { form })}.`}</p>
        <button type="button" className="btn btn-primary btn-block" disabled={!!grund || !name.trim()} onClick={() => game.run((s) => gruendeStaat(s, { name, land, form, flag, motto }))}>
          {grund ?? (ort.preis ? tr`Unabhängigkeit ausrufen (${formatMoney(ort.preis, state)})` : tr`Unabhängigkeit ausrufen`)}
        </button>
      </section>

      {alte.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`Frühere Länder`}</h3>
          <List className="job-list">
            {[...alte].reverse().map((a, i) => (
              <li className="job" key={i}>
                <Flagge f={a.flag} className="flagge-klein" />
                <span className="job-info">
                  <span className="job-title">{a.name}</span>
                  <span className="muted small">{tr`Mit ${a.from} bis ${a.to}, ${zahl(a.pop)} Leute, ${ENDE[a.ende]}.`}{alt?.name === a.name && i === 0 ? ` ${tr`Läuft ohne dich weiter.`}` : ''}</span>
                </span>
              </li>
            ))}
          </List>
        </section>
      )}
    </>
  );
}
