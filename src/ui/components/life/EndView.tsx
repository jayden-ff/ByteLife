import { useMemo, useState } from 'react';
import type { Game } from '../../../app/useGame';
import { gegner, heirOptions, peekDuell, summarizeLife, weitergeben } from '../../../life';
import { dailyOf, dailyResult, lifeWood } from '../../../meta';
import { tr } from '../../../i18n';
import { useT } from '../../../i18n/useT';
import { Sym } from '../../symbols/Sym';
import { HeirSheet } from '../HeirSheet';
import { Hills } from '../Hills';
import { LifeSummaryView } from '../LifeSummaryView';
import { DailyBoard } from '../daily/DailyBoard';
import { DynastyCard } from '../DynastyCard';
import { Disc, ringsOf } from './Disc';
import { PlayerFace } from './Header';
import { shareDisc } from './share-disc';

const SIZE = 330;

/** Lebensende: Es wird Nacht, die ganze Scheibe wächst noch einmal Ring für Ring, darunter die Bilanz. */
export function EndView({ game, line, onTrophies, onSettings }: { game: Game; line: string; onTrophies: () => void; onSettings: () => void }) {
  const t = useT();
  const { state } = game;
  const { character } = state;
  const rings = useMemo(() => ringsOf(state), [state]);
  const day = dailyOf(state);
  // Solange ein normales Leben wartet, endet das Leben des Tages hier.
  const d = peekDuell(state);
  const heirs = game.waiting || d ? [] : heirOptions(state);
  const [heirOpen, setHeirOpen] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const name = `${character.firstName} ${character.lastName}`;
  const entry = scrub === null ? null : character.log.find((e) => e.age === scrub);

  return (
    <div className="end">
      <div className="end-scroll">
        <div className="end-tools">
          <button type="button" className="btn-round" onClick={onTrophies} aria-label={tr`Erfolge und Sammlung`}><Sym id="trophy" /></button>
          <button type="button" className="btn-round" onClick={onSettings} aria-label={tr`Einstellungen und Spielstand`}><Sym id="gear" /></button>
        </div>
        <div className="end-disc">
          <Disc rings={rings} size={SIZE} inner={34} outer={SIZE / 2 - 2} line={line} highlight={scrub} onScrub={setScrub} replay label={tr`Deine Lebensscheibe mit ${character.age} Jahresringen`} />
          <PlayerFace state={state} className="end-face" />
        </div>
        <p className="end-year" role="status">{scrub !== null ? `${scrub}: ${entry?.text ?? tr`Ein ruhiges Jahr.`}` : tr`Fahr über die Ringe, um zurückzublicken.`}</p>
        <h1 className="end-name">{name}</h1>
        <p className="end-line">{tr`${character.age} Jahre, ${character.age + 1} Ringe.`} {summarizeLife(state).causeOfDeath}</p>
        {day === null ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={async () => setShared(await shareDisc(rings, name, `${tr`${character.age} Jahre, ${character.age + 1} Ringe.`} ${lifeWood(state, game.content).name}.`))}
          >
            {tr`Scheibe als Bild sichern`}
          </button>
        ) : (
          <DailyBoard game={game} nr={day} run={dailyResult(state, game.content, day)} />
        )}
        {shared && <p className="muted small" role="status">{shared}</p>}
        <DynastyCard state={state} />
        <LifeSummaryView state={state} content={game.content} />
      </div>
      <Hills
        step="ende"
        choices={d ? [
          { key: 'duell', label: gegner(d).alive ? tr`Weiter mit ${gegner(d).firstName}` : tr`Wer hat gewonnen?`, meta: gegner(d).alive ? tr`Als Geist darfst du ab und zu spuken` : undefined, onChoose: () => game.apply((s) => weitergeben(s, game.content)) },
        ] : [
          ...(heirs.length ? [{ key: 'kind', label: tr`Als Kind weiterspielen`, onChoose: () => setHeirOpen(true) }] : []),
          { key: 'neu', label: game.waiting ? tr`Zurück zu ${game.waiting}` : t('action.newLife'), onChoose: game.restart },
        ]}
      />
      {heirOpen && heirs.length > 0 && (
        <HeirSheet
          state={state}
          onClose={() => setHeirOpen(false)}
          onContinue={(id, will) => {
            setHeirOpen(false);
            game.continueAs(id, will);
          }}
        />
      )}
    </div>
  );
}
