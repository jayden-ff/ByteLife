/* Lebensbilanz am Ende: fünf Reiter, damit nichts endlos gescrollt werden muss. Inhalte liegen in components/summary. */
import { useRef, useState } from 'react';
import type { GameState } from '../../core';
import type { LifeContent } from '../../life';
import { getLocale, tr } from '../../i18n';
import { Sym } from '../symbols/Sym';
import { ErfolgeTab } from './summary/ErfolgeTab';
import { GeldTab } from './summary/GeldTab';
import { LebenslaufTab } from './summary/LebenslaufTab';
import { MenschenTab } from './summary/MenschenTab';
import { Rueckblick } from './summary/Rueckblick';

const TABS = [
  { id: 'rueckblick', sym: 'rings', label: tr`Rückblick` },
  { id: 'lebenslauf', sym: 'briefcase', label: tr`Lebenslauf` },
  { id: 'menschen', sym: 'people', label: tr`Menschen` },
  { id: 'geld', sym: 'coins', label: tr`Geld` },
  { id: 'erfolge', sym: 'trophy', label: getLocale() === 'en' ? 'Awards' : tr`Erfolge` }, // „Achievements“ passt nicht in den Reiter
] as const;
type TabId = (typeof TABS)[number]['id'];

export function LifeSummaryView({ state, content }: { state: GameState; content: LifeContent }) {
  const [tab, setTab] = useState<TabId>('rueckblick');
  const top = useRef<HTMLElement>(null);
  const open = (id: TabId) => {
    setTab(id);
    // Wer weit unten umschaltet, landet am Anfang des neuen Reiters.
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: 'start' });
  };
  return (
    <section ref={top} className="summary" aria-label={tr`Lebensbilanz`}>
      <div className="summary-tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'is-active' : ''} onClick={() => open(x.id)}>
            <Sym id={x.sym} />
            {x.label}
          </button>
        ))}
      </div>
      <div key={tab} className="summary-pane" role="tabpanel">
        {tab === 'rueckblick' && <Rueckblick state={state} content={content} />}
        {tab === 'lebenslauf' && <LebenslaufTab state={state} content={content} />}
        {tab === 'menschen' && <MenschenTab state={state} />}
        {tab === 'geld' && <GeldTab state={state} />}
        {tab === 'erfolge' && <ErfolgeTab state={state} content={content} />}
      </div>
    </section>
  );
}
