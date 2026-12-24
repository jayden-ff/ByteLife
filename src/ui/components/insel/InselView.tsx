/* Gestrandet (life/insel.ts): Die Karte ist das Menü. Ort antippen, Tat wählen, Tage vergehen, ums Eiland wächst ein Ring. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameState } from '../../../core';
import type { Game } from '../../../app/useGame';
import { amFeuer, drueben, finishYear, inselDing, inselEnde, inselHandeln, inselHeim, inselName, inselOrte, inselSicht, inselSichtAntwort, inselTaten, inselTipp, inselTyp, inselWeiter, kannBleiben, roleLabel, type InselData, type InselOrt, type InselTat, type Person } from '../../../life';
import { tr } from '../../../i18n';
import { DecisionSheet } from '../DecisionSheet';
import { Hills, type HillChoice } from '../Hills';
import { PersonFace } from '../PersonFace';
import { Sheet } from '../Sheet';
import { PlayerFace } from '../life/Header';

/** Karte in Einheiten von 390 × 300, Knöpfe sitzen in Prozent darauf. */
const W = 390;
const H = 300;
const MITTE = [196, 152] as const;
const ORTE: Record<InselOrt, readonly [number, number]> = {
  feuer: [180, 172], wrack: [48, 232], strand: [176, 248], wald: [288, 92], quelle: [306, 170], gipfel: [196, 48], bucht: [336, 246], geheim: [70, 98], nebel: [70, 98],
};
const ZWEITES_FEUER = [97, 154] as const;

/** Umriss der Insel, je Aufenthalt etwas anders. grow: Abstand der Welle vom Ufer. */
function ufer(seed: number, grow: number): string {
  const a = (seed % 17) / 3;
  const points = Array.from({ length: 120 }, (_, i) => {
    const t = (i / 120) * Math.PI * 2;
    const r = 1 + 0.075 * Math.sin(2 * t + a) + 0.055 * Math.sin(3 * t + a * 2) + 0.025 * Math.sin(7 * t);
    return `${(MITTE[0] + Math.cos(t) * (136 * r + grow)).toFixed(1)} ${(MITTE[1] + Math.sin(t) * (104 * r + grow)).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}

const PEGEL = [
  { id: 'wasser', emoji: '💧', label: () => tr`Wasser` },
  { id: 'essen', emoji: '🐟', label: () => tr`Essen` },
  { id: 'frieden', emoji: '🕊️', label: () => tr`Frieden` },
] as const;

/** Wasser, Essen und Frieden der Gruppe, auch über den Fragen während des Aufenthalts. */
export function InselPegel({ d }: { d: InselData }) {
  const vorher = useRef({ wasser: d.wasser, essen: d.essen, frieden: d.frieden });
  const [diff, setDiff] = useState<Record<string, number>>({});
  useEffect(() => {
    const v = vorher.current;
    setDiff({ wasser: d.wasser - v.wasser, essen: d.essen - v.essen, frieden: d.frieden - v.frieden });
    vorher.current = { wasser: d.wasser, essen: d.essen, frieden: d.frieden };
  }, [d.wasser, d.essen, d.frieden]);
  return (
    <div className="insel-pegel">
      {PEGEL.map((p) => (
        <div key={p.id} className={`insel-tank${d[p.id] < 20 ? ' is-low' : ''}`} style={{ '--v': d[p.id] / 100 } as CSSProperties} role="img" aria-label={`${p.label()} ${d[p.id]}`}>
          <span className="insel-stand" />
          <span className="insel-tank-text"><span aria-hidden="true">{p.emoji}</span> {p.label()} <strong>{d[p.id]}</strong></span>
          {!!diff[p.id] && <span key={`${d.zug}-${d[p.id]}`} className={`gauge-delta${diff[p.id] < 0 ? ' is-down' : ''}`}>{diff[p.id] > 0 ? `+${diff[p.id]}` : `−${-diff[p.id]}`}</span>}
        </div>
      ))}
    </div>
  );
}

const kopf = (d: InselData) => (d.name !== undefined ? tr`Tag ${d.tag} auf ${inselName(d)}` : tr`Tag ${d.tag}`);
const pos = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

function Karte({ state, d, ort, onOrt }: { state: GameState; d: InselData; ort: InselOrt; onOrt: (o: InselOrt) => void }) {
  const crew = amFeuer(state, d);
  const andere = drueben(state, d);
  const seed = d.leute.reduce((n, m) => n + Number(m.id.replace(/\D/g, '')), 7);
  // Wer dir traut, sitzt nah am Feuer. Die eigene Figur sitzt unten.
  const sitz = (p: Person, i: number) => {
    const t = Math.PI * (crew.length === 1 ? 1.5 : 1 + (0.9 * i) / (crew.length - 1));
    const r = 42 + (100 - p.bond) * 0.2;
    return pos(ORTE.feuer[0] + Math.cos(t) * r * 1.25, ORTE.feuer[1] + Math.sin(t) * r * 0.86);
  };
  return (
    <div className="insel-karte">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {d.ringe.map((v, i) => [v, i] as const).reverse().map(([v, i]) => <path key={i} className={i === d.ringe.length - 1 ? 'insel-ring is-new' : 'insel-ring'} d={ufer(seed, 11 + i * 6.5)} style={{ '--v': v / 100 } as CSSProperties} />)}
        <path className="insel-sand" d={ufer(seed, 5)} />
        <path className="insel-land" d={ufer(seed, -13)} />
        <path className="insel-berg" d="M136 100C160 92 170 44 190 26c4-4 10-4 14 0 18 20 28 62 58 74-36 14-92 14-126 0z" />
        {andere.length > 0 && <path className="insel-strich" d="M122 128C112 160 120 196 108 226" />}
      </svg>
      {inselOrte(state).map((o) => (
        <button key={o.id} type="button" className={`insel-ort is-${o.id}${o.id === ort ? ' is-on' : ''}`} style={pos(...ORTE[o.id])} aria-pressed={o.id === ort} onClick={() => onOrt(o.id)}>
          <span className="insel-punkt" aria-hidden="true">{o.emoji}</span>
          <span className="insel-wort">{o.label}</span>
        </button>
      ))}
      {crew.map((p, i) => <span key={p.id} className="insel-kopf" style={sitz(p, i)}><PersonFace p={p} state={state} /></span>)}
      <span className="insel-kopf is-ich" style={pos(ORTE.feuer[0] + 50, ORTE.feuer[1] + 27)}><PlayerFace state={state} /></span>
      {andere.length > 0 && <span className="insel-glut" style={pos(...ZWEITES_FEUER)} aria-hidden="true">🔥</span>}
      {andere.map((p, i) => <span key={p.id} className="insel-kopf is-drueben" style={pos(ZWEITES_FEUER[0] + [-29, 1, 29][i % 3], ZWEITES_FEUER[1] + [11, 31, 13][i % 3])}><PersonFace p={p} state={state} /></span>)}
    </div>
  );
}

/** Letztes Ergebnis. Nach einem Ereignis steht es im Lebenslauf, nach einer Tat in d.letzt. */
function Bericht({ state, d }: { state: GameState; d: InselData }) {
  const last = state.character.log[state.character.log.length - 1];
  const ereignis = last?.eventId?.startsWith('insel_') && (!d.letzt || !d.zug) ? last.text.slice(last.text.indexOf(': ') + 2) : '';
  const text = d.letzt?.text ?? '';
  return (
    <p key={`${d.zug}-${text}${ereignis}`} className="insel-text">
      {d.letzt?.gut !== undefined && <strong className={d.letzt.gut ? 'up' : 'down'}>{d.letzt.gut ? tr`Geklappt.` : tr`Danebengegangen.`} </strong>}
      {[ereignis, text].filter(Boolean).join(' ')}
    </p>
  );
}

export function InselView({ game, d }: { game: Game; d: InselData }) {
  const { state, catalog } = game;
  const [wahl, setWahl] = useState<{ zug: number; ort: InselOrt } | null>(null);
  const [reden, setReden] = useState(false);
  const step = (fn: (s: GameState) => GameState) => game.apply((s) => {
    const next = fn(s);
    if (next !== s && !next.character.alive) finishYear(next);
    return next;
  });

  if (d.heim) {
    return (
      <div className="decide insel-heim" role="dialog" aria-modal="true" aria-labelledby="insel-titel">
        <div className="insel-heim-kopf">
          <h2 id="insel-titel" className="decide-text">{d.ende === 'geblieben' ? tr`Nach einem Jahr zurück` : tr`Nach ${d.tag} Tagen zurück`}</h2>
          <p className="decide-title">{tr`Das hast du verpasst:`}</p>
        </div>
        <ul className="job-list insel-post">
          {d.heim.map((h) => (
            <li key={h.text} className="job"><span className="job-emoji" aria-hidden="true">{h.emoji}</span><span className="job-info"><span>{h.text}</span></span></li>
          ))}
        </ul>
        <Hills step="heim" choices={[{ key: 'weiter', label: tr`Raus zum Ausgang`, onChoose: () => step((s) => inselWeiter(s, catalog)) }]} />
      </div>
    );
  }

  if (d.ende) {
    const e = inselEnde(d);
    const choices: HillChoice[] = [{ key: 'heim', label: d.ende === 'floss' || d.ende === 'allein' ? tr`An Land gehen` : tr`Einsteigen, nach Hause`, onChoose: () => step((s) => inselHeim(s)) }];
    if (kannBleiben(d)) choices.unshift({ key: 'bleiben', label: tr`Ohne mich. Ich bleibe hier`, meta: tr`ein ganzes Jahr`, onChoose: () => step((s) => inselHeim(s, true)) });
    return (
      <div className="decide" role="dialog" aria-modal="true" aria-labelledby="insel-titel">
        <div className="decide-main">
          <div className="decide-sym" aria-hidden="true">{e.emoji}</div>
          <p className="decide-title">{kopf(d)}: {e.title}</p>
          <h2 id="insel-titel" className={`decide-text${e.text.length > 150 ? ' is-long' : ''}`}>{e.text}</h2>
        </div>
        <Hills step="ende" choices={choices} />
      </div>
    );
  }

  const sicht = inselSicht(state);
  if (sicht) {
    return <DecisionSheet state={state} id="insel_sicht" top={<InselPegel d={d} />} title={sicht.title} text={sicht.text} emoji={sicht.emoji} chanceLabel={tr`Chance`} choices={sicht.options.map((o, index) => ({ index, label: o.label, hint: o.hint, ...(o.chance < 1 ? { chance: Math.round(o.chance * 100) } : {}) }))} onChoose={(i) => step((s) => inselSichtAntwort(s, i))} />;
  }

  const taten = inselTaten(state);
  // Nach jedem Zug zeigt die Karte wieder auf den Ort, der gerade am meisten hilft.
  const tipp = inselTipp(state);
  const ort = wahl?.zug === d.zug && taten.some((t) => t.ort === wahl.ort) ? wahl.ort : tipp;
  const handeln = (t: InselTat) => { setReden(false); step((s) => inselHandeln(s, catalog, t.id)); };
  const hier = taten.filter((t) => t.ort === ort && !t.id.startsWith('reden:'));
  const gespraeche = taten.filter((t) => t.id.startsWith('reden:'));
  const choices: HillChoice[] = hier.map((t) => ({
    key: t.id,
    label: t.label,
    fill: t.grund || t.chance === undefined ? undefined : Math.round(t.chance * 100),
    meta: <>{!t.grund && t.chance !== undefined && <span className="hill-chance">{Math.round(t.chance * 100)} %</span>}<span>{t.grund ?? t.hint}</span></>,
    onChoose: () => { if (!t.grund) handeln(t); },
  }));
  if (ort === 'feuer' && gespraeche.length) choices.splice(1, 0, { key: 'reden', label: tr`Mit jemandem reden`, meta: tr`Vertrauen, einer nach dem anderen`, onChoose: () => setReden(true) });

  return (
    <div className="decide insel" role="dialog" aria-modal="true" aria-labelledby="insel-titel">
      <InselPegel d={d} />
      <div className="insel-zeile">
        <h2 id="insel-titel" className="insel-titel">{kopf(d)}</h2>
        {d.dinge.length > 0 && <span className="insel-dinge" role="img" aria-label={tr`Dabei: ${d.dinge.map((x) => inselDing(x)?.name).join(', ')}`}>{d.dinge.map((x) => <span key={x}>{inselDing(x)?.emoji}</span>)}</span>}
      </div>
      <Karte state={state} d={d} ort={ort} onOrt={(o) => setWahl({ zug: d.zug, ort: o })} />
      <Bericht state={state} d={d} />
      <Hills step={`${d.zug}-${ort}`} choices={choices} />
      {reden && (
        <Sheet title={tr`Wer sitzt neben dir?`} onClose={() => setReden(false)}>
          <ul className="job-list">
            {amFeuer(state, d).map((p) => {
              const typ = inselTyp(d, p.id);
              const t = gespraeche.find((x) => x.id === `reden:${p.id}`);
              return (
                <li key={p.id}>
                  <button type="button" className="job job-button" disabled={!t} onClick={() => t && handeln(t)}>
                    <PersonFace p={p} state={state} />
                    <span className="job-info">
                      <span className="job-title">{p.firstName}{d.chef === p.id ? tr`, führt die Gruppe` : ''}</span>
                      <span className="muted small">{typ ? `${typ.beruf}, ${typ.gut}` : tr`aus deinem Leben: ${roleLabel(p)}`}</span>
                      <span className="bond" aria-label={tr`Vertrauen ${Math.round(p.bond)} von 100`}><span style={{ transform: `scaleX(${p.bond / 100})` }} /></span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
