import { memo, useEffect, useRef } from 'react';
import type { LogEntry } from '../../core';
import { useT } from '../../i18n/useT';
import { logEmoji, phaseEmoji } from '../emoji';

/** Lebenslauf als Zeitleiste: pro Jahr ein Block, jeder Eintrag mit eigenem Emoji. */
export const LifeLog = memo(function LifeLog({ entries, count }: { entries: LogEntry[]; count: number }) {
  const t = useT();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [count]);

  // Einträge nach Alter gruppieren, damit jedes Jahr einen eigenen Block bekommt.
  const years = new Map<number, LogEntry[]>();
  for (const entry of entries) {
    const list = years.get(entry.age) ?? [];
    list.push(entry);
    years.set(entry.age, list);
  }
  const lastAge = entries.length ? entries[entries.length - 1].age : -1;

  return (
    <div className="log">
      <h2 className="section-title">{t('label.lifeLog')}</h2>
      <ol className="log-years">
        {[...years.entries()].map(([age, list]) => (
          <li key={age} className={`log-year${age === lastAge ? ' log-year-current' : ''}`}>
            <div className="log-age" aria-label={t('label.ageShort', { age })}>
              <span className="log-age-num">{age}</span>
              <span className="log-age-phase" aria-hidden="true">{phaseEmoji(age)}</span>
            </div>
            <ul className="log-entries">
              {list.map((entry, i) => (
                <li key={i} className="log-entry">
                  <span className="log-emoji" aria-hidden="true">{logEmoji(entry)}</span>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <div ref={endRef} />
    </div>
  );
});
