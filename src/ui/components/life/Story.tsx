/* Lebenslauf auf der Hauptansicht, darunter die Hinweise aus agenda.ts. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameState, LogEntry } from '../../../core';
import { useT } from '../../../i18n/useT';
import { tr } from '../../../i18n';
import type { AgendaItem } from '../../agenda';
import { logEmoji } from '../../emoji';
import { genannt } from '../../buehne/AntwortBild';
import { MENSCH } from '../../buehne/Buehne';
import { erinnerungen } from '../../panorama/erinnerung';
import { Erinnerung } from '../../panorama/Panorama';
import type { Szene } from '../../panorama/szenen';
import { Sym, shapeFor } from '../../symbols/Sym';
import { PersonFace } from '../PersonFace';
import { onRing, phaseOf } from '../../theme';
import type { TopicId } from '../../areas';
import type { Ring } from './Disc';

interface Props {
  entries: LogEntry[];
  rings: Ring[];
  agenda: AgendaItem[];
  /** Alter, zu dem gerade gesprungen wird (Finger auf der Scheibe). */
  focus: number | null;
  onOpen: (topic: TopicId) => void;
  /** Geburtsjahr, für das Kalenderjahr unter dem Alter. */
  born: number;
  /** Spielstand für die Gesichter. Wechselt nur, wenn sich Menschen oder Alter ändern (gesichterStand), sonst zeichnet der Lebenslauf zu oft neu. */
  stand: GameState;
}

/** Vorn am Eintrag: das Gesicht, wenn jemand beim Namen genannt wird (so alt wie damals), sonst Symbol oder Punkt. */
function EntrySym({ stand, symbol, text, age }: { stand: GameState; symbol: string; text: string; age: number }) {
  const p = useMemo(() => {
    if (symbol && !MENSCH.test(shapeFor(symbol) ?? '')) return undefined;
    const da = genannt(stand, text);
    if (!da) return undefined;
    const damals = da.ageOffset - (stand.character.age - age);
    return { ...da, ageOffset: Math.max(-stand.character.age, damals) };
  }, [stand, symbol, text, age]);
  return <span className="entry-sym" aria-hidden="true">{p ? <PersonFace p={p} state={stand} mood={70} /> : symbol || <i className="entry-dot" />}</span>;
}

const LEADING_EMOJI = /^((?:\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D(?=\S))?)+)\s+/u;

const parts = new Map<string, [string, string]>();

/** Symbol und Text eines Eintrags. Steht vorn im Text schon ein Emoji, wird es zum Symbol der Zeile. */
export function entryParts(entry: LogEntry): [string, string] {
  const key = `${entry.eventId ?? ''}|${entry.text}`;
  let p = parts.get(key);
  if (!p) {
    const lead = LEADING_EMOJI.exec(entry.text);
    const emoji = lead ? '' : logEmoji(entry);
    p = lead ? [lead[1], entry.text.slice(lead[0].length)] : [emoji === '•' ? '' : emoji, entry.text];
    if (parts.size > 4000) parts.clear();
    parts.set(key, p);
  }
  return p;
}

/** So viele Jahre stehen sofort da. Die älteren kommen gleich danach, sonst hakt der Rückweg in langen Leben. */
const FIRST_YEARS = 10;

/**
 * Lebenslauf als abgerollte Scheibe: links läuft das Farbband der Jahresringe durch, daneben steht, was war.
 * Das aktuelle Jahr ist groß gesetzt, darunter bis zu drei Hinweise auf das, was ansteht.
 */
export const Story = memo(function Story({ entries, rings, agenda, focus, onOpen, born, stand }: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const age = rings.length ? rings[rings.length - 1].age : 0;
  const years = useMemo(() => {
    const m = new Map<number, LogEntry[]>();
    for (const e of entries) (m.get(e.age) ?? m.set(e.age, []).get(e.age)!).push(e);
    if (!m.has(age)) m.set(age, []);
    return [...m.entries()];
  }, [entries, age]);

  // Bilder vergangener Jahre bleiben dieselben, damit beim Altern nichts neu gezeichnet wird.
  const alt = useRef({ wer: '', bilder: new Map<number, () => Szene>() });
  const bilder = useMemo(() => {
    const wer = `${stand.seed}${stand.character.firstName}`;
    if (alt.current.wer !== wer) alt.current = { wer, bilder: new Map() };
    const neu = erinnerungen(stand);
    for (const [a, bau] of neu) {
      const da = a < stand.character.age ? alt.current.bilder.get(a) : undefined;
      if (da) neu.set(a, da); else alt.current.bilder.set(a, bau);
    }
    return neu;
  }, [stand]);

  const [all, setAll] = useState(years.length <= FIRST_YEARS);
  const below = useRef<number | null>(null);
  useEffect(() => {
    if (all) return;
    const id = window.setTimeout(() => {
      const el = box.current;
      if (el) below.current = el.scrollHeight - el.scrollTop;
      setAll(true);
    }, 80);
    return () => window.clearTimeout(id);
  }, [all]);
  // Die älteren Jahre kommen oben dazu, das Sichtbare bleibt stehen.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && below.current !== null) el.scrollTop = el.scrollHeight - below.current;
    below.current = null;
  }, [all]);
  const from = all ? 0 : years.length - FIRST_YEARS;

  const count = entries.length;
  const [away, setAway] = useState(false);

  const settled = useRef(false);
  const toNow = useCallback(() => {
    const el = box.current;
    if (!el) return;
    // Anfang des aktuellen Jahres zeigen, damit bei viel Text nichts nach oben wegläuft.
    const now = el.querySelector<HTMLElement>('.year.is-now');
    // Beim Öffnen gleich dort stehen, danach weich rollen.
    const smooth = settled.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    settled.current = true;
    const room = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom || '0');
    const top = now && now.offsetHeight > room ? now.offsetTop - 8 : el.scrollHeight - el.clientHeight;
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => { toNow(); }, [count, age, toNow]);
  // Kommt die Schrift später an, verschieben sich die Zeilen: dann noch einmal ans aktuelle Jahr, außer man hat schon selbst gescrollt.
  const beruehrt = useRef(false);
  useEffect(() => { void document.fonts?.ready.then(() => window.setTimeout(() => { if (beruehrt.current) return; settled.current = false; toNow(); }, 160)); }, [toNow]);

  useEffect(() => {
    if (focus === null) return;
    const el = box.current;
    const year = [...(el?.querySelectorAll<HTMLElement>('[data-age]') ?? [])].filter((n) => Number(n.dataset.age) <= focus).pop();
    if (el && year) el.scrollTo({ top: year.offsetTop - 12 });
  }, [focus]);

  const onScroll = () => {
    const el = box.current;
    // Gemessen am Anfang des aktuellen Jahres, sonst erscheint der Knopf bei einem langen Jahr schon ohne Scrollen.
    const now = el?.querySelector<HTMLElement>('.year.is-now');
    if (el && now) setAway(Math.min(now.offsetTop, el.scrollHeight - el.clientHeight) - el.scrollTop > el.clientHeight * 0.9);
  };

  return (
    <>
    <div className="story" ref={box} tabIndex={0} role="region" aria-label={t('label.lifeLog')} onScroll={onScroll} onPointerDown={() => { beruehrt.current = true; }} onWheel={() => { beruehrt.current = true; }}>
      <ol className="years">
        {years.map(([a, list], i) => {
          if (i < from) return null;
          const color = rings[a]?.color ?? rings[rings.length - 1]?.color;
          const now = a === age;
          const phase = phaseOf(a);
          const opens = i === 0 || phaseOf(years[i - 1][0]) !== phase;
          return (
            <li key={a} data-age={a} className={`year${now ? ' is-now' : ''}`}>
              <div className="year-ring" style={{ background: color, color: onRing(color, a) }} aria-label={t('label.ageShort', { age: a })}>
                <span>{a}<small>{born + a}</small></span>
              </div>
              <div className="year-text">
                {opens && a > 0 && <p className="year-phase">{phase.name}</p>}
                {bilder.has(a) && <Erinnerung bau={bilder.get(a)!} farbe={color} />}
                {list.map((entry, j) => {
                  const [symbol, text] = entryParts(entry);
                  return (
                    <p key={j} className="entry">
                      <EntrySym stand={stand} symbol={symbol} text={text} age={a} />
                      <span>{text}</span>
                    </p>
                  );
                })}
                {now && list.length === 0 && <p className="entry is-quiet"><span className="entry-sym" /><span>{tr`Ein ruhiges Jahr.`}</span></p>}
                {now && agenda.length > 0 && (
                  <ul className="agenda" aria-label={tr`Was ansteht`}>
                    {agenda.map((item) => (
                      <li key={item.id}>
                        <button type="button" className={item.weight >= 50 ? 'is-urgent' : undefined} onClick={() => onOpen(item.topic)}>
                          <Sym id={item.shape} />
                          <span>{item.text}</span>
                          <Sym id="next" className="agenda-go" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
    {away && focus === null && <button type="button" className="to-now" onClick={toNow}>{tr`Zurück zu heute`}</button>}
    </>
  );
});
