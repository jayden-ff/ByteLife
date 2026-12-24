import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { tr } from '../../../i18n';
import { peekDuell } from '../../../life';
import { dailyNr, dailyOf } from '../../../meta';
import { useT } from '../../../i18n/useT';
import { Sym } from '../../symbols/Sym';
import type { ShapeId } from '../../symbols/shapes';
import { DynastyCard } from '../DynastyCard';
import { LifeInfo } from '../LifeInfo';
import { Sheet } from '../Sheet';

/** Steckbrief und alles, was man selten braucht: Erfolge, Einstellungen, neues Leben. */
export function MenuSheet({ game, onClose, onTrophies, onSettings, onRestart, onDuell }: { game: Game; onClose: () => void; onTrophies: () => void; onSettings: () => void; onRestart: () => void; onDuell: () => void }) {
  const t = useT();
  const [sure, setSure] = useState(false);
  const { character } = game.state;
  const zuZweit = !!peekDuell(game.state);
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
        {zuZweit
          ? entry('people', tr`Duell pausieren`, () => { onClose(); game.duellWeglegen(); }, game.solo ? tr`zurück zu ${game.solo}` : undefined)
          : dailyOf(game.state) === null && (game.duellPause
            ? entry('people', tr`Duell fortsetzen`, () => { onClose(); game.duellFortsetzen(); }, game.duellPause.join(' & '))
            : entry('people', tr`Duell zu zweit`, () => { onClose(); onDuell(); }))}
        {entry('gear', tr`Einstellungen und Spielstand`, onSettings)}
        {zuZweit
          ? entry('close', sure ? tr`Ja, das ganze Duell beenden` : tr`Duell beenden`, sure ? game.duellBeenden : () => setSure(true))
          : sure || !character.alive
          ? entry('sprout', character.alive ? tr`Ja, dieses Leben beenden` : t('action.newLife'), onRestart)
          : entry('sprout', t('action.newLife'), () => setSure(true))}
      </ul>
      {zuZweit && sure && <p className="muted small">{tr`Beide Leben sind dann weg, ohne Abrechnung.`}</p>}
      {!zuZweit && sure && character.alive && <p className="muted small">{game.waiting ? tr`Danach geht es mit ${game.waiting} weiter.` : t('action.confirmNewLife')}</p>}
    </Sheet>
  );
}
