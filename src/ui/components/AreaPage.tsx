import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import type { Game } from '../../app/useGame';
import { hasFlag } from '../../life';
import { tr } from '../../i18n';
import { areaOfTopic, openTopics } from '../areas';
import { keep, kept } from '../kept';
import { canPin, projectOf, topicOf, type PlaceId } from '../places';
import { Panorama } from '../panorama/Panorama';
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
  place: PlaceId;
  onPlace: (place: PlaceId) => void;
  /** Hängt dieser Ort als Knospe an der Scheibe? */
  pinned: boolean;
  onPin: () => void;
  /** Fehlt auf breiten Bildschirmen, dort bleibt der Bereich immer offen. */
  onClose?: () => void;
}

/** Ein Lebensbereich mit seinen Themen. */
export function AreaPage({ game, place, onPlace, pinned, onPin, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
  const topic = topicOf(place);
  const a = areaOfTopic(topic);
  const topics = openTopics(a, game.state.character.age);
  const inPrison = hasFlag(game.state, 'inHaft');

  // Jeder Ort öffnet sich dort, wo man ihn verlassen hat.
  useLayoutEffect(() => { ref.current?.scrollTo({ top: kept(`scroll.${place}`, 0) }); }, [place]);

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
    <section ref={ref} className="area" aria-labelledby="area-title" onClick={reveal} onScroll={(e) => e.target === ref.current && keep(`scroll.${place}`, ref.current.scrollTop)}>
      <div className="area-head">
        <h2 id="area-title" className="area-title">{a.label}{inPrison && <span className="area-note">{tr`Du sitzt in Haft`}</span>}</h2>
        {canPin(place) && (
          <button type="button" className="btn-round area-pin" aria-pressed={pinned} onClick={onPin} aria-label={tr`An die Lebensscheibe heften`}><Sym id="sprout" /></button>
        )}
        {onClose && <button type="button" className="btn-round" onClick={onClose} aria-label={tr`Zurück zum Leben`}><Sym id="close" /></button>}
      </div>
      {topics.length > 1 && (
        <div className="topics" role="tablist">
          {topics.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={topic === x.id} className={topic === x.id ? 'is-active' : ''} onClick={() => onPlace(x.id)}>{x.label}</button>
          ))}
        </div>
      )}
      <Panorama key={place} state={game.state} content={game.content} place={place} />
      <div key={`b${place}`} className="area-body">
        {topic === 'du' && <SelfTab game={game} />}
        {topic === 'menschen' && <PeopleTab game={game} />}
        {topic === 'karriere' && <CareerTab game={game} />}
        {topic === 'sport' && <SportTab game={game} />}
        {topic === 'militaer' && <MilitaryTab game={game} />}
        {topic === 'besitz' && <AssetsTab game={game} />}
        {topic === 'wohnen' && <><HousingTab game={game} /><PetSection game={game} /></>}
        {topic === 'anlegen' && <InvestTab game={game} />}
        {topic === 'firma' && <BusinessTab game={game} />}
        {topic === 'projekte' && <ProjectsTab game={game} open={projectOf(place)} onOpen={(id) => onPlace(id ? `projekte:${id}` : 'projekte')} onJump={(id) => onPlace(id as PlaceId)} />}
        {topic === 'politik' && <PoliticsTab game={game} />}
        {topic === 'risiko' && <RiskTab game={game} />}
        {topic === 'berater' && <AdvisorsTab game={game} />}
        {topic === 'ruhm' && <FameTab game={game} />}
      </div>
    </section>
  );
}
