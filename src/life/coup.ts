/*
 * Der große Coup: ein Einbruch als Gespräch in sieben Schritten (Szene "coup"). Ziele und Fragen in content/de/coup.json.
 * Zählt als Straftat des Jahres. Gute Antworten heben die Chance, Lärm (ctx laerm) bringt Ermittler auf die Spur,
 * Beute (ctx beute) füllt die Taschen. Geht es schief, folgt die Verhandlung.
 */
import type { GameState } from '../core';
import raw from '../content/de/coup.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { registerLifeCondition } from './rules';
import { addLoot, justice, openCase } from './justice';
import { openScene, registerSceneKind, type SceneStart, type SceneState } from './scenes';
import type { LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

export interface CoupTarget { id: string; emoji: string; name: string; desc: string; loot: [number, number]; base: number; minRep: number; severity: number; win: string }
const DATA = localize(raw) as unknown as { targets: CoupTarget[]; scenes: unknown[] };
export const COUP_SCENES = DATA.scenes;
const MIN_AGE = 18;

export interface CoupOption { target: CoupTarget; eligible: boolean; reason?: string; loot: [number, number] }
export function coupOptions(state: GameState): CoupOption[] {
  const rep = life(state).justice?.rep ?? 0;
  return DATA.targets.map((target) => {
    const reason = hasFlag(state, 'inHaft') ? tr`Nicht aus der Haft.`
      : state.character.age < MIN_AGE ? tr`Ab ${MIN_AGE}.`
      : rep < target.minRep ? tr`Braucht mehr Ruf in der Unterwelt (${target.minRep}).`
      : life(state).actionsThisYear.includes('tat') ? tr`Dieses Jahr schon.` : undefined;
    return { target, eligible: !reason, reason, loot: [world.localPrice(state, target.loot[0]), world.localPrice(state, target.loot[1])] };
  });
}

export function startCoup(state: GameState, content: Parameters<typeof openScene>[1], id: string): SceneStart {
  const o = coupOptions(state).find((x) => x.target.id === id);
  if (!o?.eligible) return { state, success: false, text: o?.reason ?? '' };
  const next = clone(state);
  life(next).actionsThisYear.push('tat');
  const j = justice(next);
  j.stats.committed += 1;
  (j.stats.kinds ??= {}).coup = (j.stats.kinds.coup ?? 0) + 1;
  withRng(next, (rng) => openScene(next, content, rng, 'coup', { ziel: id, firma: o.target.name, sceneTitle: tr`Der Coup: ${o.target.name}`, bonus: (j.rep - o.target.minRep) / 500 }));
  return { state: next, success: true, text: tr`Mitternacht, ein Lieferwagen, ein Plan auf einer Serviette. Es geht los.` };
}

const num = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);
const targetOf = (sc: SceneState) => DATA.targets.find((t) => t.id === sc.ctx.ziel) ?? DATA.targets[0];

registerSceneKind('coup', {
  label: tr`Chance auf die Beute`,
  chance: (_s, sc, perf) => clamp(targetOf(sc).base * (0.25 + 1.5 * perf) + num(sc, 'bonus'), 0.03, 0.9),
  finish: (state, content, sc, perf, rng) => {
    const t = targetOf(sc);
    const j = justice(state);
    const def = content.crimes.find((c) => c.id === 'coup');
    const title = def?.name ?? t.name;
    if (rng.chance(clamp(t.base * (0.25 + 1.5 * perf) + num(sc, 'bonus'), 0.03, 0.9))) {
      const loot = Math.round(world.localPrice(state, rng.int(t.loot[0], t.loot[1])) * clamp(1 + num(sc, 'beute') * 0.15, 0.4, 1.8));
      addLoot(state, loot);
      j.stats.success += 1;
      j.rep = clamp(j.rep + 14, 0, 100);
      j.heat = clamp(j.heat + 20, 0, 100);
      setFlag(state, 'coup_geschafft', true);
      addStat(state, 'happiness', 10);
      let text = `${t.win} ${tr`Dein Anteil: ${formatMoney(loot, state)}.`}`;
      if (rng.chance(clamp(0.3 + num(sc, 'laerm') * 0.12, 0.08, 0.9))) {
        openCase(state, content, rng, { crimeId: 'coup', title, emoji: t.emoji, severity: t.severity, evidence: rng.int(20, 40) + num(sc, 'laerm') * 5, accomplice: true, loot });
        text += ` ${tr`Eine Sonderkommission hat sich gegründet. Sie heißt wie du, nur noch ohne Vornamen.`}`;
      }
      log(state, `${t.emoji} ${text}`);
      return { text, emoji: '💰', good: true };
    }
    j.heat = clamp(j.heat + 30, 0, 100);
    if (rng.chance(clamp(0.45 + num(sc, 'laerm') * 0.1, 0.2, 0.9))) {
      j.stats.caught += 1;
      j.pending = { caseId: 0, crimeId: 'coup', title, severity: t.severity, evidence: rng.int(65, 90), mult: 1, confess: 0, loot: 0 };
      const text = tr`Blaulicht von beiden Seiten. Jemand ruft: „Das ist mein Yogakurs!“ Es hilft nicht. Festnahme.`;
      log(state, `${t.emoji} ${text}`);
      return { text, emoji: '🚨', good: false };
    }
    openCase(state, content, rng, { crimeId: 'coup', title, emoji: t.emoji, severity: t.severity, evidence: rng.int(30, 55), accomplice: true });
    addStat(state, 'happiness', -5);
    const text = tr`Ihr entkommt mit leeren Händen und einer Zimmerpflanze. Die Polizei findet genug Spuren für ein Puzzle.`;
    log(state, `${t.emoji} ${text}`);
    return { text, emoji: '🪴', good: false };
  },
});

const coups = (s: GameState) => (s.extra.life as LifeData | undefined)?.justice?.stats.kinds?.coup ?? 0;
/** Bedingung: schon einmal einen Coup versucht (true/false). */
registerLifeCondition('coup', (s, v) => coups(s) > 0 === Boolean(v));
registerMetric('coups', (c) => coups(c.state));
