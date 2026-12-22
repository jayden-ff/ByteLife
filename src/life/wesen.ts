/*
 * Wesenszüge: Jedes Leben hat zwei angeborene Züge, fest aus Seed und Vorname, damit auch alte Spielstände welche haben.
 * Dazu prägen Antworten das Wesen (vars wild, fies, herz über den Effekt vars). Ab einer Schwelle zählt das als dritter Zug.
 * Bedingung "wesen" schaltet eigene Antworten frei. Die meisten stehen in content/de/antworten.json.
 */
import type { GameState } from '../core';
import raw from '../content/de/wesen.json';
import { localize } from '../i18n';
import { registerMetric } from '../meta/registry';
import { registerLifeCondition } from './rules';
import { registerSceneWhen } from './scenes';
import type { LifeData } from './types';

export interface Trait { id: string; emoji: string; name: string; desc: string; /** Wird durch Antworten erworben, nicht angeboren. */ learned?: boolean }
export const TRAITS = (localize(raw) as unknown as { traits: Trait[] }).traits;
const INNATE = TRAITS.filter((t) => !t.learned);
/** Ab so vielen passenden Antworten gehört der Zug zur Figur. */
const LEARN_AT = 5;

const varsOf = (state: GameState) => (state.extra.life as LifeData | undefined)?.vars ?? {};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Zwei angeborene Züge, dazu der stärkste erworbene. */
export function traitsOf(state: GameState): Trait[] {
  const h = hash(`${state.seed}:${state.character.firstName}`);
  const a = h % INNATE.length;
  const b = (a + 1 + (Math.floor(h / INNATE.length) % (INNATE.length - 1))) % INNATE.length;
  const v = varsOf(state);
  const learned = TRAITS.filter((t) => t.learned && (v[t.id] ?? 0) >= LEARN_AT).sort((x, y) => (v[y.id] ?? 0) - (v[x.id] ?? 0));
  return [INNATE[a], INNATE[b], ...learned.slice(0, 1)];
}

/** Der Zug, der eine Antwort freischaltet, für den Hinweis unter der Antwort. */
export function traitForChoice(state: GameState, conditions: unknown): Trait | undefined {
  const w = (conditions as { wesen?: string | string[] } | undefined)?.wesen;
  if (!w) return undefined;
  const ids = Array.isArray(w) ? w : [w];
  return traitsOf(state).find((t) => ids.includes(t.id));
}

const hasTrait = (s: GameState, v: unknown) => traitsOf(s).some((t) => (Array.isArray(v) ? v : [v]).includes(t.id));
registerLifeCondition('wesen', hasTrait);
registerSceneWhen('wesen', hasTrait);
for (const id of ['wild', 'fies', 'herz']) registerMetric(id, (c) => varsOf(c.state)[id] ?? 0);
