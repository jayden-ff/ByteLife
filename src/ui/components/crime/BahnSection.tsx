/* Kriminelle Laufbahn: einsteigen, Aufträge annehmen, Geschäft ausbauen, den Ermittler im Blick behalten. */
import type { Game } from '../../../app/useGame';
import {
  activeBahn, ausbauOptions, BAHN_XP, bahnIncome, bahnOffers, bahnOptions, bahnXp, buyAusbau, copName, doSpur, finaleOpen, formatMoney, offerRisk, peekBahn, quitBahn, quitCost, rivalName, runOffer, spurActions, startBahn,
  type BahnData, type BahnDef, type BahnOfferView,
} from '../../../life';
import { tr } from '../../../i18n';
import { useKept } from '../../kept';
import { Sym } from '../../symbols/Sym';
import { List } from '../List';
import { NameFace } from '../PersonFace';
import { Kpis, Meter, Row } from '../projects/common';

const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Roter Faden: Jeder Rang ist eine Nadel an der Pinnwand des Ermittlers. Die Lupe wandert am Faden entlang auf dich zu. */
const PINS = [[14, 66], [72, 30], [132, 70], [196, 34], [258, 72], [322, 30]] as const;
function RedThread({ b, def }: { b: BahnData; def: BahnDef }) {
  const path = [[-10, 40] as const, ...PINS.slice(0, b.stufe + 1)];
  const len = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let left = (len.reduce((s, v) => s + v, 0)) * Math.min(1, b.spur / 100);
  let at: readonly [number, number] = path[0];
  for (let i = 0; i < len.length; i++) {
    const t = Math.min(1, left / len[i]);
    at = [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t];
    if (left <= len[i]) break;
    left -= len[i];
  }
  const points = (list: readonly (readonly [number, number])[]) => list.map((p) => p.join(',')).join(' ');
  return (
    <svg className="thread" viewBox="-14 6 352 88" role="img" aria-label={tr`Rang ${b.stufe + 1} von ${PINS.length}, Fährte ${Math.round(b.spur)} von 100`}>
      <polyline className="thread-rest" points={points(PINS.slice(b.stufe))} />
      <polyline className="thread-line" points={points(path)} />
      {PINS.map((p, i) => (
        <g key={i} className={i < b.stufe ? 'is-done' : i === b.stufe ? 'is-now' : 'is-open'}>
          <circle cx={p[0]} cy={p[1]} r={i === b.stufe ? 11 : 6.5} />
          {i === b.stufe && <circle className="thread-dot" cx={p[0]} cy={p[1]} r={4} />}
        </g>
      ))}
      <g className="thread-lens" style={{ transform: `translate(${at[0]}px, ${at[1]}px)` }}>
        <path d="M8 8l9 10" />
        <circle r="10.5" />
      </g>
      <title>{def.stufen[b.stufe]}</title>
    </svg>
  );
}

const DREH = { heiss: tr`Heiße Sache: mehr Beute, mehr Spuren`, leise: tr`Leiser Auftrag: weniger Beute, kaum Spuren` };

function Offer({ game, v }: { game: Game; v: BahnOfferView }) {
  const { state, content } = game;
  const risk = offerRisk(v);
  const tag = v.finale ? tr`Das letzte Ding` : v.tooBig ? tr`Eine Nummer zu groß für dich` : v.offer.dreh ? DREH[v.offer.dreh] : '';
  return (
    <li className="job">
      <span className="job-emoji" aria-hidden="true">{v.job.emoji}</span>
      <div className="job-info">
        <span className="job-title">{v.job.name}</span>
        <span className="muted small">{v.job.desc}</span>
        {tag && <span className="small"><strong>{tag}</strong></span>}
        <span className="small">{formatMoney(v.loot[0], state)} – {formatMoney(v.loot[1], state)}</span>
        <span className="muted small">{tr`Klappt ${pct(v.chance)} · Spuren ${pct(risk)}`}</span>
      </div>
      <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => runOffer(s, content, v.job.id))}>{tr`Annehmen`}</button>
    </li>
  );
}

function Jobs({ game, b }: { game: Game; b: BahnData }) {
  const { state, content } = game;
  const offers = bahnOffers(state, content);
  return (
    <section className="activity-section">
      <p className="muted small">
        {b.ruhe ? tr`Du hältst dieses Jahr die Füße still. Nächstes Jahr gibt es neue Aufträge.`
          : !offers.length ? tr`Alle Aufträge sind erledigt. Nächstes Jahr gibt es neue.`
          : b.done === 0 ? tr`Du kannst alle annehmen. Aber jeder weitere im selben Jahr ist riskanter.`
          : tr`${b.done} dieses Jahr erledigt. Langsam werden alle unvorsichtig.`}
      </p>
      <List className="job-list">{offers.map((v) => <Offer key={v.job.id} game={game} v={v} />)}</List>
    </section>
  );
}

function Shop({ game }: { game: Game }) {
  const { state } = game;
  const { gross, upkeep } = bahnIncome(state);
  return (
    <section className="activity-section">
      <Kpis items={[
        { label: tr`Nebenbei im Jahr`, value: formatMoney(gross, state), tone: gross > 0 ? 'up' : undefined },
        { label: tr`Unterhalt`, value: formatMoney(upkeep, state), tone: upkeep > 0 ? 'down' : undefined },
      ]} />
      <List className="job-list">
        {ausbauOptions(state).map((o) => (
          <Row
            key={o.def.id} emoji={o.def.emoji} title={o.def.name}
            sub={o.owned ? tr`Gehört dir · ${formatMoney(o.upkeep, state)} im Jahr` : o.reason ?? o.def.desc}
            action={o.owned ? undefined : <button type="button" className="btn btn-ghost btn-small" disabled={!!o.reason} onClick={() => game.run((s) => buyAusbau(s, o.def.id))}>{formatMoney(o.cost, state)}</button>}
          >
            {!o.owned && !o.reason && <span className="muted small">{tr`Danach ${formatMoney(o.upkeep, state)} im Jahr`}</span>}
          </Row>
        ))}
      </List>
    </section>
  );
}

function Around({ game, b, def }: { game: Game; b: BahnData; def: BahnDef }) {
  const { state, content } = game;
  const cost = quitCost(state);
  const legend = b.finale?.includes(def.id);
  return (
    <section className="activity-section">
      <Meter gesicht={<NameFace name={b.cop.name} gender={b.cop.f ? 'f' : 'm'} outfit="blazer" mood={100 - b.spur} />} emoji="🔍" label={copName(b)} value={b.spur} hint={b.cop.freund ? tr`schaut manchmal weg` : b.spur >= 75 ? tr`steht fast vor der Tür` : b.spur >= 40 ? tr`kennt deinen Namen` : tr`tappt im Dunkeln`} />
      <Meter gesicht={<NameFace name={rivalName(b)} outfit="leder" mood={60 - b.streit * 0.6} />} emoji="🐍" label={rivalName(b)} value={b.streit} hint={b.streit >= 50 ? tr`nimmt dir Kundschaft weg` : tr`beobachtet dich`} />
      <List className="job-list">
        {spurActions(state).map((o) => (
          <Row key={o.id} emoji={o.emoji} title={o.label} sub={o.reason ?? o.hint}
            action={<button type="button" className="btn btn-ghost btn-small" disabled={!!o.reason} onClick={() => game.run((s) => doSpur(s, content, o.id))}>{o.cost && !o.reason ? formatMoney(o.cost, state) : tr`Los`}{o.chance !== undefined && !o.reason ? ` · ${pct(o.chance)}` : ''}</button>} />
        ))}
      </List>
      <p className="muted small">{legend ? tr`Dein letztes Ding ist gedreht. Jetzt kannst du als Legende gehen.` : cost > 0 ? tr`So weit oben kostet ein Ausstieg ${formatMoney(cost, state)}.` : tr`Noch lässt man dich einfach gehen.`}</p>
      <div className="chip-row">
        <button type="button" className="btn btn-ghost btn-small btn-danger" onClick={() => game.run((s) => quitBahn(s))}>{legend ? tr`🌅 Als Legende aufhören` : tr`🚪 Aussteigen`}</button>
      </div>
    </section>
  );
}

function Start({ game }: { game: Game }) {
  const { state, content } = game;
  const options = bahnOptions(state).filter((o) => state.character.age >= o.def.minAge);
  if (!options.length) return null;
  const ex = !!peekBahn(state)?.past.length;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🧵 Kriminelle Laufbahn`}</h3>
      <p className="muted small">{ex ? tr`Es juckt wieder in den Fingern. Dein Können von früher bleibt dir.` : tr`Wähle einen Weg, von ganz unten bis zur Legende. Mit Aufträgen, Rivalen und jemandem, der dich jagt.`}</p>
      <List className="job-list">
        {options.map(({ def, reason, eligible, xp }) => (
          <Row key={def.id} emoji={def.emoji} title={def.name} sub={reason ?? def.desc}
            action={<button type="button" className="btn btn-ghost btn-small" disabled={!eligible} onClick={() => game.run((s) => startBahn(s, content, def.id))}>{tr`Einsteigen`}</button>}>
            {xp >= BAHN_XP[1] && <span className="small">{tr`Du bringst schon Können mit.`}</span>}
          </Row>
        ))}
      </List>
    </section>
  );
}

export function BahnSection({ game }: { game: Game }) {
  const { state, content } = game;
  const [tab, setTab] = useKept<'jobs' | 'shop' | 'around'>('bahn.tab', 'jobs');
  const a = activeBahn(state);
  if (!a) return <Start game={game} />;
  const { b, def } = a;
  const next = BAHN_XP[b.stufe + 1];
  const open = bahnOffers(state, content).length;
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{def.emoji} {def.name}</h3>
        <RedThread b={b} def={def} />
        <p className="thread-rank">{def.stufen[b.stufe]}</p>
        <Meter emoji="🎓" label={tr`Können`} value={bahnXp(b)} hint={finaleOpen(b) ? tr`bereit für das letzte Ding` : next ? tr`ab ${next}: ${def.stufen[b.stufe + 1]}` : undefined} />
      </section>
      <div className="segmented" role="tablist">
        {([['jobs', tr`Angebote`], ['shop', tr`Aufrüsten`], ['around', tr`Umfeld`]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}{id === 'jobs' && open && !b.done ? ' •' : ''}{id === 'around' && b.spur >= 75 ? <> <Sym id="warn" /></> : null}
          </button>
        ))}
      </div>
      {tab === 'jobs' && <Jobs game={game} b={b} />}
      {tab === 'shop' && <Shop game={game} />}
      {tab === 'around' && <Around game={game} b={b} def={def} />}
    </>
  );
}
