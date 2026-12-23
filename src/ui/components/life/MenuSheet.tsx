import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { tr } from '../../../i18n';
import { dailyNr } from '../../../meta';
import { useT } from '../../../i18n/useT';
import { Sym } from '../../symbols/Sym';
import type { ShapeId } from '../../symbols/shapes';
import { DynastyCard } from '../DynastyCard';
import { LifeInfo } from '../LifeInfo';
import { Sheet } from '../Sheet';

/** Steckbrief und alles, was man selten braucht: Erfolge, Einstellungen, neues Leben. */
export function MenuSheet({ game, onClose, onTrophies, onSettings, onRestart }: { game: Game; onClose: () => void; onTrophies: () => void; onSettings: () => void; onRestart: () => void }) {
  const t = useT();
  const [sure, setSure] = useState(false);
  const { character } = game.state;
  const entry = (shape: ShapeId, label: string, onClick: () => void, extra?: string) => (
    <li>
      <button type="button" className="menu-item" onClick={onClick}>
        <Sym id={shape} />
        <span>{label}</span>
        {extra && <span className="menu-extra">{extra}</span>}
      </button>
    </li>
  );
  return (
    <Sheet title={`${character.firstName} ${character.lastName}`} onClose={onClose}>
      <LifeInfo state={game.state} content={game.content} />
      <DynastyCard state={game.state} />
      <ul className="menu">
        {entry('trophy', tr`Erfolge und Sammlung`, onTrophies, game.unseen > 0 ? tr`${game.unseen} neu` : undefined)}
        {entry('rings', tr`Leben des Tages`, () => { onClose(); game.openDaily(dailyNr()); })}
        {entry('gear', tr`Einstellungen und Spielstand`, onSettings)}
        {sure || !character.alive
          ? entry('sprout', character.alive ? tr`Ja, dieses Leben beenden` : t('action.newLife'), onRestart)
          : entry('sprout', t('action.newLife'), () => setSure(true))}
      </ul>
      {sure && character.alive && <p className="muted small">{game.waiting ? tr`Danach geht es mit ${game.waiting} weiter.` : t('action.confirmNewLife')}</p>}
    </Sheet>
  );
}
