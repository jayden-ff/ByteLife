/* Kleine Zeichnungen für Listen: Häuser, Autos und Tiere sehen dort genauso aus wie in der Szene oben. */
import { memo, useMemo } from 'react';
import type { GameState } from '../../core';
import { Portrait } from '../symbols/Face';
import { berufsOutfit, variantOf } from '../symbols/look';
import { playerLook } from '../symbols/person';
import { auto, haus, tier } from './dinge';

const ZEICHNER = { haus, auto, tier };

/** `id` ist Wohnungs-, Fahrzeugklasse- oder Tierart-Id, `name` sorgt für immer dieselbe Farbe. */
export const Bildchen = memo(function Bildchen({ art, id, name = '', n }: { art: keyof typeof ZEICHNER; id: string; name?: string; n?: number }) {
  const d = useMemo(() => ZEICHNER[art](id, n ?? variantOf(name)), [art, id, name, n]);
  return <svg className={`bildchen bildchen-${art}`} viewBox={`0 0 ${d.w} ${d.h}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: d.svg }} />;
});

/** Du selbst in der Arbeitskleidung eines Berufs, sonst das Symbol des Berufs. */
export function IchAls({ state, beruf, sektor, emoji }: { state: GameState; beruf?: string; sektor?: string; emoji: string }) {
  const outfit = berufsOutfit(beruf, sektor);
  const look = useMemo(() => outfit && playerLook(state, { outfit, hut: '' }), [state, outfit]);
  return look ? <span className="ich-als" aria-hidden="true"><Portrait ganz look={look} mood={70} /></span> : <span className="job-emoji" aria-hidden="true">{emoji}</span>;
}
