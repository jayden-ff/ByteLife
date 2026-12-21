import { useEffect, useRef, type MouseEvent } from 'react';
import type { Game } from '../../app/useGame';
import { hasFlag } from '../../life';
import { tr } from '../../i18n';
import { area, openTopics, type AreaId, type TopicId } from '../areas';
import { Sym } from '../symbols/Sym';
import { AdvisorsTab } from './tabs/AdvisorsTab';
import { AssetsTab } from './tabs/AssetsTab';
import { BusinessTab } from './tabs/BusinessTab';
import { CareerTab } from './tabs/CareerTab';
import { FameTab } from './tabs/FameTab';
import { HousingTab } from './tabs/HousingTab';
import { InvestTab } from './tabs/InvestTab';
import { MilitaryTab } from './tabs/MilitaryTab';
import { PeopleTab } from './tabs/PeopleTab';
import { PetSection } from './tabs/PetSection';
import { PoliticsTab } from './tabs/PoliticsTab';
import { ProjectsTab } from './tabs/ProjectsTab';
import { RiskTab } from './tabs/RiskTab';
import { SelfTab } from './tabs/SelfTab';
import { SportTab } from './tabs/SportTab';

interface Props {
  game: Game;
  areaId: AreaId;
  topic: TopicId;
  onTopic: (topic: TopicId) => void;
  /** Fehlt auf breiten Bildschirmen, dort bleibt der Bereich immer offen. */
  onClose?: () => void;
}

/** Ein Lebensbereich mit seinen Themen. */
export function AreaPage({ game, areaId, topic, onTopic, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
  const a = area(areaId);
  const topics = openTopics(a, game.state.character.age);
  const inPrison = hasFlag(game.state, 'inHaft');

  useEffect(() => { ref.current?.scrollTo({ top: 0 }); }, [topic]);

  // Klappt eine Zeile auf, rutscht ihr Inhalt über die Steuerung, damit nichts verdeckt bleibt.
  const reveal = (e: MouseEvent<HTMLElement>) => {
    const button = (e.target as HTMLElement).closest('[aria-expanded]');
    if (!button) return;
    window.requestAnimationFrame(() => {
      const box = ref.current;
      const row = button.closest('li, section');
      if (!box || !row || button.getAttribute('aria-expanded') !== 'true') return;
      const view = box.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const hidden = r.bottom - (view.bottom - parseFloat(getComputedStyle(box).paddingBottom));
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (hidden > 0) box.scrollBy({ top: Math.min(hidden, button.getBoundingClientRect().top - view.top - 64), behavior: smooth ? 'smooth' : 'auto' });
    });
  };

  return (
    <section ref={ref} className="area" aria-labelledby="area-title" onClick={reveal}>
      <div className="area-head">
        <h2 id="area-title" className="area-title">{a.label}{inPrison && <span className="area-note">{tr`Du sitzt in Haft`}</span>}</h2>
        {onClose && <button type="button" className="btn-round" onClick={onClose} aria-label={tr`Zurück zum Leben`}><Sym id="close" /></button>}
      </div>
      {topics.length > 1 && (
        <div className="topics" role="tablist">
          {topics.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={topic === x.id} className={topic === x.id ? 'is-active' : ''} onClick={() => onTopic(x.id)}>{x.label}</button>
          ))}
        </div>
      )}
      <div key={topic} className="area-body">
        {topic === 'du' && <SelfTab game={game} />}
        {topic === 'menschen' && <PeopleTab game={game} />}
        {topic === 'karriere' && <CareerTab game={game} />}
        {topic === 'sport' && <SportTab game={game} />}
        {topic === 'militaer' && <MilitaryTab game={game} />}
        {topic === 'besitz' && <AssetsTab game={game} />}
        {topic === 'wohnen' && <><HousingTab game={game} /><PetSection game={game} /></>}
        {topic === 'anlegen' && <InvestTab game={game} />}
        {topic === 'firma' && <BusinessTab game={game} />}
        {topic === 'projekte' && <ProjectsTab game={game} onJump={(id) => onTopic(id as TopicId)} />}
        {topic === 'politik' && <PoliticsTab game={game} />}
        {topic === 'risiko' && <RiskTab game={game} />}
        {topic === 'berater' && <AdvisorsTab game={game} />}
        {topic === 'ruhm' && <FameTab game={game} />}
      </div>
    </section>
  );
}
