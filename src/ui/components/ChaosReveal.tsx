/* Vorstellung der Sonderregel eines Chaos-Lebens, einmal am Anfang (auch bei Erben). */
import { useEffect, useMemo, useState } from 'react';
import type { GameState } from '../../core';
import { CHAOS_RULES, chaosIntro, chaosOf, chaosRule } from '../../life';
import { tr } from '../../i18n';
import { Hills } from './Hills';

/** Pausen zwischen den Bildern der Walze, sie wird langsamer. */
const TICKS = [110, 110, 110, 110, 110, 120, 130, 150, 180, 220, 280, 360, 460];

/** Bei einer Überraschung läuft erst eine Walze durch, sonst steht die Regel gleich da. */
export function ChaosReveal({ state, onDone }: { state: GameState; onDone: () => void }) {
  const rule = chaosRule(state)!;
  const spin = chaosOf(state)?.neu === 'zufall' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [tick, setTick] = useState(spin ? 0 : TICKS.length);
  const done = tick >= TICKS.length;
  useEffect(() => {
    if (done) return;
    const id = window.setTimeout(() => setTick((n) => n + 1), TICKS[tick]);
    return () => window.clearTimeout(id);
  }, [tick, done]);
  const reel = useMemo(() => {
    const others = CHAOS_RULES.filter((r) => r.id !== rule.id);
    return TICKS.map((_, i) => others[(state.seed + i * 5) % others.length]);
  }, [rule, state.seed]);
  const shown = done ? rule : reel[tick];

  return (
    <div className="decide" role="dialog" aria-modal="true" aria-labelledby="chaos-title">
      <div className="decide-main">
        <div className={`reveal-sym${done ? ' is-done' : ''}`} aria-hidden="true"><span key={tick}>{shown.emoji}</span></div>
        <p className="decide-title">{done ? tr`Deine Sonderregel` : tr`Welche Regel wird es?`}</p>
        <h2 id="chaos-title" className="reveal-title" aria-hidden={!done}>{shown.title}</h2>
        {done && <p className="reveal-text">{chaosIntro(state)}</p>}
      </div>
      <Hills
        step={done ? 'fertig' : 'walze'}
        choices={[done
          ? { key: 'los', label: tr`Na gut, los`, onChoose: onDone }
          : { key: 'halt', label: tr`Anhalten`, onChoose: () => setTick(TICKS.length) }]}
      />
    </div>
  );
}
