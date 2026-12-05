import { useState } from 'react';
import type { Game } from '../../app/useGame';
import { hasFlag } from '../../life';
import { useT } from '../../i18n/useT';
import { AssetsTab } from './tabs/AssetsTab';
import { BusinessTab } from './tabs/BusinessTab';
import { CareerTab } from './tabs/CareerTab';
import { InvestTab } from './tabs/InvestTab';
import { HousingTab } from './tabs/HousingTab';
import { PeopleTab } from './tabs/PeopleTab';
import { PoliticsTab } from './tabs/PoliticsTab';
import { RiskTab } from './tabs/RiskTab';
import { SelfTab } from './tabs/SelfTab';

type TabId = 'du' | 'menschen' | 'karriere' | 'besitz' | 'wohnen' | 'anlegen' | 'firma' | 'politik' | 'risiko';

const TABS: { id: TabId; label: string; emoji: string; minAge: number }[] = [
  { id: 'du', label: 'Du', emoji: '🌟', minAge: 0 },
  { id: 'menschen', label: 'Menschen', emoji: '👥', minAge: 0 },
  { id: 'karriere', label: 'Karriere', emoji: '💼', minAge: 13 },
  { id: 'besitz', label: 'Geld', emoji: '💶', minAge: 16 },
  { id: 'wohnen', label: 'Wohnen', emoji: '🏡', minAge: 0 },
  { id: 'anlegen', label: 'Anlegen', emoji: '📈', minAge: 18 },
  { id: 'firma', label: 'Firma', emoji: '🏢', minAge: 18 },
  { id: 'politik', label: 'Politik', emoji: '🏛️', minAge: 16 },
  { id: 'risiko', label: 'Risiko', emoji: '🎲', minAge: 10 },
];

/** Alles, was man außer Altern tun kann, auf Reiter verteilt. */
export function ActivitiesSheet({ game, onClose }: { game: Game; onClose: () => void }) {
  const t = useT();
  const [tab, setTab] = useState<TabId>('du');
  const age = game.state.character.age;
  const tabs = TABS.filter((x) => age >= x.minAge);
  const inPrison = hasFlag(game.state, 'inHaft');

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="activities-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="activities-title" className="sheet-title">{inPrison ? '🔒 In Haft' : t('action.activities')}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('action.close')}</button>
        </div>
        <div className="tabs" role="tablist">
          {tabs.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={`btn tab${tab === x.id ? ' is-active' : ''}`} onClick={() => { setTab(x.id); game.clearNotice(); }}>
              <span aria-hidden="true">{x.emoji}</span> {x.label}
            </button>
          ))}
        </div>

        {game.notice && <p className="notice" role="status">{game.notice}</p>}

        {tab === 'du' && <SelfTab game={game} />}
        {tab === 'menschen' && <PeopleTab game={game} />}
        {tab === 'karriere' && <CareerTab game={game} />}
        {tab === 'besitz' && <AssetsTab game={game} />}
        {tab === 'wohnen' && <HousingTab game={game} />}
        {tab === 'anlegen' && <InvestTab game={game} />}
        {tab === 'firma' && <BusinessTab game={game} />}
        {tab === 'politik' && <PoliticsTab game={game} />}
        {tab === 'risiko' && <RiskTab game={game} />}
      </div>
    </div>
  );
}
