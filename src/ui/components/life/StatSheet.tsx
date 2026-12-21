/* Details zu einem Wert mit Verlauf und passender Schnellaktion. */
import { STAT_KEYS, type StatKey } from '../../../core';
import type { Game } from '../../../app/useGame';
import { contentment, happinessFactors, quickActions, statSeries, trend } from '../../../life';
import { tr } from '../../../i18n';
import { useT } from '../../../i18n/useT';
import { Sym } from '../../symbols/Sym';
import { LineChart } from '../charts/LineChart';
import { Sheet } from '../Sheet';
import { statShape } from './Header';

/** Welche Schnellaktion dem Wert direkt hilft. */
const HELP: Record<StatKey, string> = { happiness: 'entspannen', smarts: 'lernen', looks: 'styling', health: 'arzt', fitness: 'sport' };

/** Ein Wert im Detail: Verlauf, Ursachen und die Aktion, die sofort hilft. */
export function StatSheet({ game, stat, onStat, onClose }: { game: Game; stat: StatKey; onStat: (key: StatKey) => void; onClose: () => void }) {
  const t = useT();
  const { state, content } = game;
  const value = state.character.stats[stat];
  const series = statSeries(state, stat);
  const change = trend(series, 5);
  const action = state.character.alive ? quickActions(state).find((a) => a.id === HELP[stat]) : undefined;
  const factors = stat === 'happiness' && state.character.alive ? happinessFactors(state, content) : [];
  return (
    <Sheet title={`${t(`stat.${stat}`)} ${value}`} onClose={onClose}>
      <div className="segmented" role="tablist">
        {STAT_KEYS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === stat} aria-label={t(`stat.${k}`)} className={k === stat ? 'is-active' : ''} onClick={() => onStat(k)}>
            <Sym id={statShape(k, state.character.stats[k])} className="big" />
          </button>
        ))}
      </div>
      {series.values.length > 1 && <LineChart ages={series.ages} values={series.values} domain={[0, 100]} height={130} format={(v) => String(Math.round(v))} label={t(`stat.${stat}`)} />}
      {series.values.length > 5 && (
        <p className="muted small">{change === 0 ? tr`In den letzten fünf Jahren unverändert.` : change > 0 ? tr`In den letzten fünf Jahren um ${change} gestiegen.` : tr`In den letzten fünf Jahren um ${-change} gefallen.`}</p>
      )}
      {action && (
        <button type="button" className="btn btn-primary btn-wide" disabled={!action.enabled} onClick={() => game.quickAction(action.id)}>
          {action.used ? tr`${action.label}: dieses Jahr erledigt` : action.label}
          {!action.used && <span className="btn-hint">{action.hint}</span>}
        </button>
      )}
      {stat === 'happiness' && state.character.alive && (
        <>
          <p className="muted small">{tr`Deine Grundzufriedenheit liegt bei ${contentment(state, content)}. Liegt dein Glück darunter, steigt es jedes Jahr ein Stück in diese Richtung. Darüber hinaus helfen Entspannen, Hobbys, Zeit mit Menschen und schöne Erlebnisse.`}</p>
          {factors.length === 0 ? (
            <p className="muted">{tr`Als Kind bist du einfach glücklich, wenn es dir gut geht.`}</p>
          ) : (
            <ul className="why-list">
              {factors.map((f) => (
                <li key={f.id} className="why-row">
                  <span className="why-emoji" aria-hidden="true">{f.emoji}</span>
                  <span className="why-label">{f.label}{f.tip && <span className="muted small">{f.tip}</span>}</span>
                  <strong className={f.value > 0 ? 'up' : f.value < 0 ? 'down' : 'muted'}>{f.value > 0 ? `+${f.value}` : f.value === 0 ? '±0' : `−${-f.value}`}</strong>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Sheet>
  );
}
