/* Lebenslauf auf der Hauptansicht, darunter die Hinweise aus agenda.ts. */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LogEntry } from '../../../core';
import { useT } from '../../../i18n/useT';
import { tr } from '../../../i18n';
import type { AgendaItem } from '../../agenda';
import { logEmoji } from '../../emoji';
import { Sym } from '../../symbols/Sym';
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
}

const LEADING_EMOJI = /^((?:\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D(?=\S))?)+)\s+/u;

/** Symbol und Text eines Eintrags. Steht vorn im Text schon ein Emoji, wird es zum Symbol der Zeile. */
export function entryParts(entry: LogEntry): [string, string] {
  const lead = LEADING_EMOJI.exec(entry.text);
  if (lead) return [lead[1], entry.text.slice(lead[0].length)];
  const emoji = logEmoji(entry);
  return [emoji === '•' ? '' : emoji, entry.text];
}

/**
 * Lebenslauf als abgerollte Scheibe: links läuft das Farbband der Jahresringe durch, daneben steht, was war.
 * Das aktuelle Jahr ist groß gesetzt, darunter bis zu drei Hinweise auf das, was ansteht.
 */
export const Story = memo(function Story({ entries, rings, agenda, focus, onOpen }: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const age = rings.length ? rings[rings.length - 1].age : 0;
  const years = useMemo(() => {
    const m = new Map<number, LogEntry[]>();
    for (const e of entries) (m.get(e.age) ?? m.set(e.age, []).get(e.age)!).push(e);
    if (!m.has(age)) m.set(age, []);
    return [...m.entries()];
  }, [entries, age]);

  const count = entries.length;
  const [away, setAway] = useState(false);

  const toNow = useCallback(() => {
    const el = box.current;
    if (!el) return;
    // Anfang des aktuellen Jahres zeigen, damit bei viel Text nichts nach oben wegläuft.
    const now = el.querySelector<HTMLElement>('.year.is-now');
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const room = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom || '0');
    const top = now && now.offsetHeight > room ? now.offsetTop - 8 : el.scrollHeight - el.clientHeight;
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => { toNow(); }, [count, age, toNow]);

  useEffect(() => {
    if (focus === null) return;
    const el = box.current;
    const year = [...(el?.querySelectorAll<HTMLElement>('[data-age]') ?? [])].filter((n) => Number(n.dataset.age) <= focus).pop();
    if (el && year) el.scrollTo({ top: year.offsetTop - 12 });
  }, [focus]);

  const onScroll = () => {
    const el = box.current;
    if (el) setAway(el.scrollHeight - el.clientHeight - el.scrollTop > el.clientHeight * 1.2);
  };

  return (
    <>
    <div className="story" ref={box} tabIndex={0} role="region" aria-label={t('label.lifeLog')} onScroll={onScroll}>
      <ol className="years">
        {years.map(([a, list], i) => {
          const color = rings[a]?.color ?? rings[rings.length - 1]?.color;
          const now = a === age;
          const phase = phaseOf(a);
          const opens = i === 0 || phaseOf(years[i - 1][0]) !== phase;
          return (
            <li key={a} data-age={a} className={`year${now ? ' is-now' : ''}`}>
              <div className="year-ring" style={{ background: color, color: onRing(color, a) }} aria-label={t('label.ageShort', { age: a })}>
                <span>{a}</span>
              </div>
              <div className="year-text">
                {opens && a > 0 && <p className="year-phase">{phase.name}</p>}
                {list.map((entry, j) => {
                  const [symbol, text] = entryParts(entry);
                  return (
                    <p key={j} className="entry">
                      <span className="entry-sym" aria-hidden="true">{symbol || <i className="entry-dot" />}</span>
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
