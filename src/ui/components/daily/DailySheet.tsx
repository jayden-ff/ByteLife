/* Leben des Tages: wer heute gespielt wird, wer schon wie viel rausgeholt hat, und der Start. */
import type { Game } from '../../../app/useGame';
import { dailyNr, dailyOf } from '../../../meta';
import { tr } from '../../../i18n';
import { Face } from '../../symbols/Face';
import { Sheet } from '../Sheet';
import { DailyBoard } from './DailyBoard';
import { dailyFigure, dayLabel } from './teaser';

export function DailySheet({ game, nr, onClose }: { game: Game; nr: number; onClose: () => void }) {
  const f = dailyFigure(nr);
  const a = f.look;
  const alive = !game.creating && game.state.character.alive;
  const running = alive && dailyOf(game.state) === nr;
  const played = game.daily.own.some((r) => r.nr === nr);
  return (
    <Sheet title={nr === dailyNr() ? tr`Leben des Tages` : tr`Leben vom ${dayLabel(nr)}`} onClose={onClose}>
      <div className="day-figure">
        <Face age={9} gender={a.gender} skin={a.skinTone} hair={a.hair} eyes={a.eyes} mood={70} variant={f.seed} />
        <p>{tr`${f.name}, ${f.city}, ${f.country}. Familie: ${f.wealth}.`}</p>
      </div>
      <p className="muted">{tr`Alle starten mit genau dieser Figur, ab der Geburt. Wer holt mehr raus? Dein erster Durchgang zählt.`}</p>
      {running ? (
        <p>{tr`Läuft gerade. Am Ende gibt es Punkte für Alter, Geld, Glück, Menschen und Erfolge.`}</p>
      ) : (
        <>
          {alive && dailyOf(game.state) === null && <p className="muted small">{tr`${game.state.character.firstName} wartet so lange. Danach geht es genau dort weiter.`}</p>}
          <div className="sheet-actions">
            <button type="button" className={`btn ${played ? 'btn-secondary' : 'btn-primary'}`} onClick={() => game.startDaily(nr)}>{played ? tr`Noch einmal, ohne Wertung` : tr`Losleben`}</button>
          </div>
        </>
      )}
      <DailyBoard game={game} nr={nr} />
    </Sheet>
  );
}
