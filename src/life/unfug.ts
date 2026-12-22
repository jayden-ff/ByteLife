/*
 * Völlig verrückte Gespräche (Szene "unfug"): sieben Geschichten mit je vier Fragen in content/de/unfug.json.
 * Ein Ereignis aus events-verrueckt.json startet sie: { "scene": { "kind": "unfug", "story": 3 } }.
 * Neue Geschichte: Eintrag in stories (n fortlaufend), vier Fragen mit when.ctx.story und den Gruppen a bis d.
 */
import type { StatKey } from '../core';
import raw from '../content/de/unfug.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { registerSceneKind, registerSceneOpen, type SceneState } from './scenes';
import type { LifeData } from './types';
import { addStat, clamp, formatMoney, life, log, setFlag } from './util';
import { world } from './world';

interface Ending { text: string; emoji: string; stats?: Partial<Record<StatKey, number>>; money?: number; flag?: string }
export interface UnfugStory { id: string; n: number; title: string; speaker: string; good: Ending; mid: Ending; bad: Ending }
const DATA = localize(raw) as unknown as { stories: UnfugStory[]; scenes: unknown[] };
export const UNFUG_SCENES = DATA.scenes;
export const UNFUG_STORIES = DATA.stories;
const storyOf = (sc: SceneState) => DATA.stories.find((x) => x.n === Number(sc.ctx.story)) ?? DATA.stories[0];

registerSceneOpen((_state, sc) => {
  if (sc.kind !== 'unfug') return;
  const s = storyOf(sc);
  sc.ctx.story = s.n;
  sc.ctx.sceneTitle = s.title;
  sc.ctx.speaker = s.speaker;
});

registerSceneKind('unfug', {
  label: tr`Wie gut das ausgeht`,
  chance: (_s, _sc, perf) => clamp(perf, 0.02, 0.98),
  finish: (state, _content, sc, perf) => {
    const s = storyOf(sc);
    const e = perf >= 0.64 ? s.good : perf >= 0.36 ? s.mid : s.bad;
    for (const [k, v] of Object.entries(e.stats ?? {}) as [StatKey, number][]) addStat(state, k, v);
    let text = e.text;
    if (e.money) {
      const amount = world.localPrice(state, e.money);
      state.character.money += amount;
      text += ` (${amount > 0 ? '+' : '−'}${formatMoney(Math.abs(amount), state)})`;
    }
    if (e.flag) setFlag(state, e.flag, true);
    const vars = (life(state).vars ??= {});
    vars.unfug = (vars.unfug ?? 0) + 1;
    log(state, `${e.emoji} ${text}`);
    return { text, emoji: e.emoji, good: perf >= 0.36 };
  },
});

registerMetric('unfug', (c) => (c.state.extra.life as LifeData | undefined)?.vars?.unfug ?? 0);
