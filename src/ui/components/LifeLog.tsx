import { useEffect, useRef } from 'react';
import type { LogEntry } from '../../core';
import { useT } from '../../i18n/useT';

export function LifeLog({ entries }: { entries: LogEntry[] }) {
  const t = useT();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [entries.length]);

  // Einträge nach Alter gruppieren, damit jedes Jahr einen eigenen Block bekommt.
  const years = new Map<number, LogEntry[]>();
  for (const entry of entries) {
    const list = years.get(entry.age) ?? [];
    list.push(entry);
    years.set(entry.age, list);
  }

  return (
    <div className="log">
      <h2 className="section-title">{t('label.lifeLog')}</h2>
      <ol className="log-years">
        {[...years.entries()].map(([age, list]) => (
          <li key={age} className="log-year">
            <span className="log-age">{t('label.ageShort', { age })}</span>
            <ul className="log-entries">
              {list.map((entry, i) => (
                <li key={i} className="log-entry">
                  {entry.text}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <div ref={endRef} />
    </div>
  );
}
