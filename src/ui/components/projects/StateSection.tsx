import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { formatMoney } from '../../../life';
import {
  ALLE_STAATEN, bewerberDef, eigenesWirkung, formOf, gesetzName, gesetzText, heimatName, imAmt, LOEHNE, minister, ministerKandidaten, nachbarDef, peekStaat, spruch, STAAT, staatPlatz, staatsAmt, staatVorschau, STEUERN, sturzRisiko, talentWort,
  umfrage, wirkungText, zahl, zoffName, type StaatData,
} from '../../../life/staat';
import {
  bauOptionen, baue, berufe, gebietOptionen, geschenkPreis, gesetzOptionen, greifInDieKasse, heimatChance, heimatZug, loeseAuf, nachbarZuege, nachbarZug, nimmAuf, schalteGesetz, schreibeGesetz, setzeStaat, setzeWohnsitz, starteGipfel, streicheGesetz, trittZurueck,
  wechsleForm, zahleEin, zieheUm,
} from '../../../life/staat-aktionen';
import { niceAmount } from '../../../life/projects';
import { numberLocale, tr } from '../../../i18n';
import { useKept } from '../../kept';
import { Sym } from '../../symbols/Sym';
import { ChanceBar } from '../charts/LineChart';
import { Flagge } from '../Flagge';
import { List } from '../List';
import { PersonFace } from '../PersonFace';
import { Sheet } from '../Sheet';
import { Choice, Kpis, Meter, Row } from './common';
import { StateFounding } from './StateFounding';
import { StateMap } from './StateMap';

type Tab = 'volk' | 'gesetze' | 'nachbarn' | 'ausbau';
const TABS: { id: Tab; label: string }[] = [{ id: 'volk', label: tr`Leute` }, { id: 'gesetze', label: tr`Gesetze` }, { id: 'nachbarn', label: tr`Nachbarn` }, { id: 'ausbau', label: tr`Ausbau` }];
const STEUER_NAME: Record<string, string> = { nix: tr`Keine`, wenig: '10 %', normal: '25 %', viel: '45 %' };
const LOHN_NAME: Record<string, string> = { nix: tr`Nichts`, beamt: tr`Bescheiden`, fuerst: tr`Fürstlich`, alles: tr`Fast alles` };
const TEIL: Record<string, string> = { form: tr`Staatsform`, gesetze: tr`Gesetze`, bauten: tr`Bauten`, kultur: tr`Hymne und Feste`, steuern: tr`Steuern`, lohn: tr`dein Gehalt`, dschungel: tr`Paragrafendschungel`, eng: tr`zu eng`, streit: tr`Streit mit Nachbarn`, unruhe: tr`Unruhe` };
const POSTEN: Record<string, string> = { steuern: tr`Steuern`, gaeste: tr`Gäste und Eintritt`, gesetze: tr`Geschäfte per Gesetz`, handel: tr`Handel`, strom: tr`Strom`, beute: tr`Strandgut`, verwaltung: tr`Verwaltung`, bauten: tr`Bauten und Gebiet`, zusagen: tr`Versprochenes` };
const plusMinus = (v: number) => `${v < 0 ? '−' : '+'}${zahl(Math.abs(v))}`;

/** Eigener Staat: Karte mit Lage auf einen Blick, darunter vier Reiter. */
export function StateSection({ game }: { game: Game }) {
  const st = peekStaat(game.state);
  return st ? <Regieren game={game} st={st} /> : <StateFounding game={game} />;
}

function Regieren({ game, st }: { game: Game; st: StaatData }) {
  const { state } = game;
  const [tab, setTab] = useKept<Tab>('staat:reiter', 'volk');
  const v = staatVorschau(state, st);
  const sturz = Math.round(sturzRisiko(st) * 100);
  const diff = v.zuzug - v.wegzug;
  const alter = state.character.age - st.since;
  const lage =
    st.form === 'republik' ? tr`Wahl ${(st.nextWahl ?? 0) - state.character.age <= 1 ? tr`nächstes Jahr` : tr`in ${(st.nextWahl ?? 0) - state.character.age} Jahren`}, in Umfragen liegst du bei ${umfrage(st)} %.`
    : sturz >= 4 ? tr`Es wird getuschelt: ${sturz} % Gefahr, dass man dich dieses Jahr absetzt.`
    : st.form === 'rat' ? tr`Neue Gesetze gehen erst durch die Abstimmung.` : '';

  return (
    <>
      <section className="activity-section staat">
        <header className="staat-kopf">
          <Flagge f={st.flag} label={tr`Flagge von ${st.name}`} />
          <span>
            <h3 className="staat-name">{st.name}</h3>
            <span className="muted small">{formOf(st).name}, {staatsAmt(state, st)} · {alter === 0 ? tr`gerade gegründet` : alter === 1 ? tr`seit einem Jahr` : tr`seit ${alter} Jahren`}</span>
          </span>
        </header>
        <StateMap state={state} st={st} onPick={() => setTab('nachbarn')} />
        <p className="staat-spruch">{tr`„${spruch(st.motto)}“`}</p>
        <div className="person staat-werte">
          <Meter emoji="🙂" label={tr`Stimmung`} value={st.mood} hint={Math.abs(v.moodZiel - st.mood) < 3 ? undefined : v.moodZiel > st.mood ? tr`steigt Richtung ${v.moodZiel}` : tr`fällt Richtung ${v.moodZiel}`} />
          {st.unruhe > 0 && <Meter emoji="📢" label={tr`Unruhe`} value={st.unruhe} hint={st.unruhe >= 30 ? tr`Vor deiner Tür wird gemurmelt` : undefined} />}
          <Kpis
            items={[
              { label: tr`Leute`, value: <>{zahl(st.pop)}<small> / {zahl(v.platz)}</small></> },
              { label: tr`Anerkannt`, value: <>{Math.floor(st.recog)}<small> / {v.recogMax}</small></> },
              { label: tr`Staatskasse`, value: formatMoney(st.kasse, state) },
              { label: tr`Zuzug`, value: plusMinus(diff), tone: diff >= 0 ? 'up' : 'down' },
              { label: tr`Übrig im Jahr`, value: formatMoney(v.saldo, state), tone: v.saldo >= 0 ? 'up' : 'down' },
              { label: tr`Dein Gehalt`, value: formatMoney(v.lohn, state) },
            ]}
          />
          {lage && <p className="small">{lage}</p>}
          {st.recog >= v.recogMax - 0.01 && v.recogMax < ALLE_STAATEN && <p className="small">{tr`Mehr als ${v.recogMax} Staaten erkennen hier niemanden an. Dafür braucht ihr ein größeres Gebiet.`}</p>}
        </div>
        {st.news.length > 0 && <ul className="staat-news">{st.news.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      </section>

      <div className="segmented staat-reiter" role="tablist">
        {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-active' : ''} onClick={() => setTab(t.id)}>{t.label}{t.id === 'volk' && st.steg.length > 0 ? ` (${st.steg.length})` : ''}</button>)}
      </div>
      {tab === 'volk' && <Leute game={game} st={st} />}
      {tab === 'gesetze' && <Gesetze game={game} st={st} />}
      {tab === 'nachbarn' && <Nachbarn game={game} st={st} />}
      {tab === 'ausbau' && <Ausbau game={game} st={st} />}
    </>
  );
}

function Leute({ game, st }: { game: Game; st: StaatData }) {
  const { state } = game;
  const [amt, setAmt] = useState<string | null>(null);
  const v = staatVorschau(state, st);
  const voll = st.pop >= staatPlatz(st);
  const m = STAAT.ministerien.find((x) => x.id === amt);
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{st.land === 'garten' ? tr`Am Gartentor` : tr`Am Steg`}</h3>
        {st.steg.length ? (
          <ul className="job-list">
            {st.steg.map((g) => {
              const d = bewerberDef(g.id);
              return (
                <Row key={g.uid} emoji={d.emoji} title={g.name} sub={<>{d.beruf[g.g === 'f' ? 0 : 1]}. {d.text}</>}>
                  <span className="chip-row staat-ja">
                    <button type="button" className="btn btn-small btn-primary" disabled={voll} onClick={() => game.run((s) => nimmAuf(s, g.uid, true))}>{voll ? tr`Kein Bett frei` : tr`Willkommen`}</button>
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => game.run((s) => nimmAuf(s, g.uid, false))}>{tr`Weiterschicken`}</button>
                  </span>
                </Row>
              );
            })}
          </ul>
        ) : <p className="muted small">{voll ? tr`Ihr seid voll. Mehr Häuser oder ein größeres Gebiet schaffen Platz.` : tr`Gerade niemand da. Nächstes Jahr klopft wieder jemand.`}</p>}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`Kabinett`}</h3>
        <ul className="job-list">
          {STAAT.ministerien.map((x) => {
            const wer = minister(state, st, x.id);
            return (
              <li className="job" key={x.id}>
                {wer?.person ? <PersonFace p={wer.person} state={state} /> : <span className="job-emoji" aria-hidden="true">{wer?.emoji ?? x.emoji}</span>}
                <span className="job-info">
                  <span className="job-title">{x.name}</span>
                  <span className="muted small">{wer ? `${wer.name}, ${talentWort(wer.talent)}${wer.bond < 35 ? tr`, aber sauer auf dich` : ''}` : x.desc}</span>
                </span>
                <button type="button" className={`btn btn-small ${wer ? 'btn-ghost' : 'btn-secondary'}`} onClick={() => setAmt(x.id)}>{wer ? tr`Ändern` : tr`Besetzen`}</button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`Geld`}</h3>
        <Choice label={tr`Steuern`} value={st.tax} options={STEUERN.map((x) => ({ id: x.id as string, label: STEUER_NAME[x.id] }))} onPick={(id) => game.run((s) => setzeStaat(s, 'tax', id))} />
        <Choice label={tr`Dein Gehalt, vom Überschuss`} value={st.lohn} options={LOEHNE.map((x) => ({ id: x.id as string, label: LOHN_NAME[x.id] }))} onPick={(id) => game.run((s) => setzeStaat(s, 'lohn', id))} />
        <dl className="staat-posten">
          {v.posten.map((p) => <div key={p.id}><dt>{POSTEN[p.id]}</dt><dd className={p.v < 0 ? 'down' : ''}>{formatMoney(p.v, state)}</dd></div>)}
        </dl>
        <p className="muted small">{tr`So entsteht die Stimmung: ${v.moodTeile.map((t) => `${TEIL[t.id]} ${plusMinus(t.v)}`).join(', ') || tr`alles ruhig`}.`}</p>
      </section>

      {m && (
        <Sheet title={m.name} onClose={() => setAmt(null)}>
          <p className="muted small">{m.desc}</p>
          <List className="job-list">
            {ministerKandidaten(state, st, m.id).map((k) => {
              const dran = st.cabinet[m.id] === k.key;
              return (
                <li className="job" key={k.key}>
                  {k.person ? <PersonFace p={k.person} state={state} /> : <span className="job-emoji" aria-hidden="true">{k.emoji}</span>}
                  <span className="job-info">
                    <span className="job-title">{k.name}</span>
                    <span className="muted small">{k.rolle}, {talentWort(k.talent)}{k.amt && !dran ? tr`, macht schon ${STAAT.ministerien.find((x) => x.id === k.amt)!.name}` : ''}</span>
                  </span>
                  <button type="button" className={`btn btn-small ${dran ? 'btn-ghost' : 'btn-primary'}`} onClick={() => { setAmt(null); game.run((s) => berufe(s, m.id, dran ? null : k.key)); }}>{dran ? tr`Entlassen` : tr`Ernennen`}</button>
                </li>
              );
            })}
          </List>
        </Sheet>
      )}
    </>
  );
}

const GRUPPEN = [{ id: 'alltag', label: tr`Alltag` }, { id: 'geld', label: tr`Geld` }, { id: 'welt', label: tr`Welt` }, { id: 'quatsch', label: tr`Quatsch` }];

function Gesetze({ game, st }: { game: Game; st: StaatData }) {
  const { state } = game;
  const [satz, setSatz] = useKept('staat:satz', { w: 'touristen', t: 'rueckwaerts', f: 'orden' });
  const [teil, setTeil] = useState<'w' | 't' | 'f'>('w');
  const [gruppe, setGruppe] = useKept('staat:gruppe', 'alltag');
  const text = gesetzText(state, satz);
  const w = eigenesWirkung(st, satz);
  const listen = { w: STAAT.wer, t: STAAT.tat, f: STAAT.folge };
  const worte = { w: STAAT.wer.find((x) => x.id === satz.w)!.text, t: STAAT.tat.find((x) => x.id === satz.t)!.text, f: STAAT.folge.find((x) => x.id === satz.f)!.text };
  const klar = (s: string) => gesetzName(state, { name: s } as never);
  const zufall = <T extends { id: string }>(l: T[]) => l[Math.floor(Math.random() * l.length)].id;
  const wirkung = [
    w.mood ? tr`Stimmung ${w.mood > 0 ? '+' : '−'}${Math.abs(w.mood).toLocaleString(numberLocale())}` : '',
    w.tour >= 0.03 ? tr`Gäste ${plusMinus(Math.round(w.tour * 100))} %` : '',
    w.geld ? tr`Kasse ${w.geld > 0 ? tr`bekommt etwas` : tr`zahlt drauf`}` : '',
    w.recog < 0 ? tr`weniger Anerkennung` : '',
    w.rel < 0 ? tr`ärgert die Nachbarn` : '',
  ].filter(Boolean).join(', ');
  const gleich = st.own.some((g) => g.w === satz.w && g.t === satz.t && g.f === satz.f);
  const opts = gesetzOptionen(state).filter((o) => o.g.gruppe === gruppe);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`Paragraf ${st.nr}`}</h3>
        <p className="gesetz-satz" aria-label={text}>
          {(['w', 't', 'f'] as const).map((k) => <button key={k} type="button" aria-pressed={teil === k} onClick={() => setTeil(k)}>{k === 't' ? tr`die ${klar(worte[k])}` : klar(worte[k])}</button>)}
        </p>
        <div className="chip-row gesetz-teile">
          {listen[teil].map((x) => <button key={x.id} type="button" className="chip" role="radio" aria-checked={satz[teil] === x.id} onClick={() => { setSatz({ ...satz, [teil]: x.id }); }}>{klar(x.text)}</button>)}
        </div>
        <p className="muted small staat-satz">{wirkung || tr`Fällt kaum jemandem auf.`}</p>
        <div className="gesetz-knoepfe">
          <button type="button" className="btn btn-primary" disabled={gleich} onClick={() => game.run((s) => schreibeGesetz(s, satz.w, satz.t, satz.f))}>{gleich ? tr`Gilt schon` : st.form === 'rat' ? tr`Zur Abstimmung` : tr`Erlassen`}</button>
          <button type="button" className="btn-round" aria-label={tr`Würfeln`} onClick={() => setSatz({ w: zufall(STAAT.wer), t: zufall(STAAT.tat), f: zufall(STAAT.folge) })}><Sym id="die" /></button>
        </div>
      </section>

      {st.own.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`Dein Gesetzbuch`}</h3>
          <List className="job-list">
            {[...st.own].reverse().map((g) => (
              <li className="job" key={g.nr}>
                <span className="paragraf" aria-hidden="true">§{g.nr}</span>
                <span className="job-info"><span className="small">{gesetzText(state, g)}</span></span>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => game.run((s) => streicheGesetz(s, g.nr))}>{tr`Streichen`}</button>
              </li>
            ))}
          </List>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`Fertige Gesetze`}</h3>
        <div className="segmented" role="tablist">
          {GRUPPEN.map((g) => <button key={g.id} type="button" role="tab" aria-selected={gruppe === g.id} className={gruppe === g.id ? 'is-active' : ''} onClick={() => setGruppe(g.id)}>{g.label}</button>)}
        </div>
        <ul className="job-list">
          {opts.map((o) => (
            <Row
              key={o.g.id}
              emoji={o.g.emoji}
              title={gesetzName(state, o.g)}
              sub={<>{o.g.desc}<br /><span className="wirkung">{wirkungText(state, st, o.g)}</span>{o.reason && <><br /><strong>{o.reason}</strong></>}</>}
              action={<button type="button" className={`btn btn-small ${o.on ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={o.on} disabled={!!o.reason} onClick={() => game.run((s) => schalteGesetz(s, o.g.id))}>{o.on ? tr`Gilt` : o.chance !== undefined && !o.reason ? tr`Abstimmen, ${Math.round(o.chance * 100)} %` : tr`Einführen`}</button>}
            />
          ))}
        </ul>
        <p className="muted small">{tr`Jedes neue Gesetz macht Unruhe. Wer alles auf einmal ändert, hat bald Leute vor der Tür. Ab dem neunten Gesetz blickt niemand mehr durch.`}</p>
      </section>
    </>
  );
}

function Nachbarn({ game, st }: { game: Game; st: StaatData }) {
  const { state } = game;
  const [offen, setOffen] = useKept<string | null>('staat:nachbar', null);
  const preis = geschenkPreis(state, st, 'heimat');
  const chance = Math.round(heimatChance(state, st) * 100);
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`Nachbarn`}</h3>
      <ul className="job-list">
        {st.nb.map((n) => {
          const d = nachbarDef(n.id);
          const auf = offen === n.id;
          return (
            <li className={`person nachbar zoff-${n.zoff}`} key={n.id}>
              <button type="button" className="person-head" aria-expanded={auf} onClick={() => setOffen(auf ? null : n.id)}>
                <Flagge f={d.flagge} className="flagge-klein" />
                <span className="job-info">
                  <span className="job-title">{d.name} <em className="lage">{zoffName(n.zoff)}</em></span>
                  <span className="muted small">{n.rel >= 20 ? d.warm : n.rel < -10 ? d.kalt : d.desc}</span>
                  <span className="bond"><span style={{ transform: `scaleX(${(n.rel + 100) / 200})` }} /></span>
                </span>
                <Sym id={auf ? 'up' : 'down'} />
              </button>
              {auf && (
                <div className="nachbar-zuege">
                  <p className="muted small">{tr`${d.chef}. Mag: ${d.mag.map((g) => STAAT.gesetze.find((x) => x.id === g)!.name).join(', ')}. Hasst: ${d.hasst.map((g) => STAAT.gesetze.find((x) => x.id === g)!.name).join(', ')}.`}</p>
                  <button type="button" className="zug" disabled={!!st.heuer[`gipfel:${n.id}`]} onClick={() => game.run((s) => starteGipfel(s, game.content, n.id))}>
                    <Sym id="handshake" />
                    <span><strong>{tr`Zum Gipfel einladen`}</strong><span className="small">{st.heuer[`gipfel:${n.id}`] ? tr`Ihr habt euch dieses Jahr schon gesehen` : tr`Ein Gespräch, das Kriege beendet oder anfängt`}</span></span>
                  </button>
                  {nachbarZuege(state, n.id).map((z) => (
                    <button key={z.id} type="button" className="zug" disabled={!!z.reason} onClick={() => game.run((s) => nachbarZug(s, n.id, z.id))}>
                      <span className="zug-bild">{z.emoji}</span>
                      <span><strong>{z.label}</strong><span className="small">{z.reason ?? z.hint}</span>{z.chance !== undefined && !z.reason && <ChanceBar percent={Math.round(z.chance * 100)} label={tr`Chance`} />}</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <h3 className="section-title staat-heimat">{tr`Alte Heimat: ${heimatName(state)}`}</h3>
      <div className="job-list">
        <div className="person">
          <Meter emoji="🏛️" label={tr`Verhältnis`} value={(st.heimat + 100) / 2} hint={st.heimatAnerkannt ? tr`erkennt euch an` : undefined} />
          <p className="small">{imAmt(state) ? tr`Du regierst dort auch. Praktisch.` : st.heimatAnerkannt ? tr`Man grüßt sich und verwechselt manchmal die Post.` : tr`Dort hält man euch für ein Grundstück mit Flagge.`}</p>
          <div className="nachbar-zuege">
            {!st.heimatAnerkannt && (
              <button type="button" className="zug" onClick={() => game.run((s) => heimatZug(s, 'anerkennen'))}>
                <span className="zug-bild">🖋️</span>
                <span><strong>{tr`Anerkennung verlangen`}</strong><ChanceBar percent={chance} label={tr`Chance`} /></span>
              </button>
            )}
            <button type="button" className="zug" onClick={() => game.run((s) => heimatZug(s, 'geschenk'))}>
              <span className="zug-bild">🎁</span>
              <span><strong>{tr`Korb schicken`}</strong><span className="small">{tr`${formatMoney(preis, state)}, hebt die Laune`}</span></span>
            </button>
            <button type="button" className="zug" aria-pressed={!!st.wohnsitz} onClick={() => game.run(setzeWohnsitz)}>
              <span className="zug-bild">🏠</span>
              <span><strong>{st.wohnsitz ? tr`Wieder dort anmelden` : tr`Im eigenen Land anmelden`}</strong><span className="small">{tr`Ein Drittel weniger Einkommensteuer ab 5 Anerkennungen. Das Verhältnis leidet jedes Jahr.`}</span></span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function Ausbau({ game, st }: { game: Game; st: StaatData }) {
  const { state } = game;
  const [frage, setFrage] = useState<'' | 'weg' | 'aus'>('');
  const groesser = gebietOptionen(state).filter((o) => STAAT.gebiete.indexOf(o.gebiet) > STAAT.gebiete.findIndex((g) => g.id === st.land));
  const geld = state.character.money;
  const stufen = [...new Set([0.01, 0.05, 0.25].map((x) => niceAmount(geld * x)))].filter((x) => x >= 100 && x <= geld);
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`Bauen`}</h3>
        <p className="muted small">{tr`Bezahlt wird aus der Staatskasse. Reicht sie nicht, legst du den Rest drauf.`}</p>
        <List className="job-list">
          {bauOptionen(state).map((o) => (
            <Row
              key={o.b.id}
              emoji={o.b.emoji}
              title={<>{o.b.name}{o.n > 0 && o.b.max > 1 ? ` (${o.n})` : ''}</>}
              sub={<>{o.b.desc}<br /><span className="wirkung">{wirkungText(state, st, o.b)}</span>{!o.reason && o.selbst > 0 && <><br />{tr`Davon ${formatMoney(o.selbst, state)} von dir`}</>}</>}
              action={<button type="button" className="btn btn-small btn-primary" disabled={!!o.reason} onClick={() => game.run((s) => baue(s, o.b.id))}>{o.reason === tr`zu teuer` || !o.reason ? formatMoney(o.preis, state) : o.reason}</button>}
            />
          ))}
        </List>
      </section>

      {groesser.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`Größeres Gebiet`}</h3>
          <ul className="job-list">
            {groesser.map((o) => (
              <Row key={o.gebiet.id} emoji={o.gebiet.emoji} title={o.gebiet.name} sub={<>{o.gebiet.desc}<br />{tr`Platz für ${zahl(o.gebiet.platz)}, höchstens ${o.gebiet.max} Anerkennungen`}{o.reason && o.gebiet.id === 'insel' && <><br /><strong>{o.reason}</strong></>}</>} action={<button type="button" className="btn btn-small btn-primary" disabled={!!o.reason} onClick={() => game.run((s) => zieheUm(s, o.gebiet.id))}>{o.preis ? formatMoney(o.preis, state) : tr`Umziehen`}</button>} />
            ))}
          </ul>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`Staatskasse`}</h3>
        <p className="muted small">{tr`${formatMoney(st.kasse, state)} liegen drin. Das Geld gehört dem Land, nicht dir.`}</p>
        <div className="chip-row">
          {stufen.map((x) => <button key={x} type="button" className="btn btn-small btn-secondary" onClick={() => game.run((s) => zahleEin(s, x))}>🪙 {tr`${formatMoney(x, state)} hineinlegen`}</button>)}
          {st.kasse >= 2 && <button type="button" className="btn btn-small btn-secondary" onClick={() => game.run(greifInDieKasse)}>🧤 {tr`Nachts die Hälfte herausholen`}</button>}
        </div>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`Staatsform`}</h3>
        <ul className="job-list">
          {STAAT.formen.map((x) => (
            <Row key={x.id} emoji={x.emoji} title={x.name} sub={x.desc} action={<button type="button" className={`btn btn-small ${st.form === x.id ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={st.form === x.id} disabled={st.form === x.id} onClick={() => game.run((s) => wechsleForm(s, x.id))}>{st.form === x.id ? tr`Gilt` : tr`Ausrufen`}</button>} />
          ))}
        </ul>
      </section>

      <section className="activity-section">
        {frage ? (
          <div className="plan-row">
            <span className="small">{frage === 'weg' ? tr`Wirklich zurücktreten? ${st.name} macht ohne dich weiter${st.inselWert ? tr`, die Insel auch` : ''}.` : st.inselWert ? tr`${st.name} auflösen? Die Insel gehört dann wieder dir, das Land ist Geschichte.` : tr`${st.name} auflösen? Das Land ist dann Geschichte.`}</span>
            <span className="chip-row">
              <button type="button" className="btn btn-small btn-danger" onClick={() => game.run(frage === 'weg' ? trittZurueck : loeseAuf)}>{tr`Ja`}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setFrage('')}>{tr`Abbrechen`}</button>
            </span>
          </div>
        ) : (
          <div className="staat-ende">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setFrage('weg')}>{tr`Zurücktreten`}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setFrage('aus')}>{tr`Staat auflösen`}</button>
          </div>
        )}
      </section>
    </>
  );
}
