/* Gesicht des Gegenübers in einer Szene: die echte Person, sonst jemand in passender Kleidung mit festem Gesicht je Name. */
import { useMemo } from 'react';
import type { GameState } from '../../core';
import { partnerOf, personById, type SceneView } from '../../life';
import { genderOf } from '../components/PersonFace';
import { Portrait } from '../symbols/Face';
import { variantOf, type LookAngaben } from '../symbols/look';
import type { OutfitId } from '../symbols/outfits';
import { fremderLook, personLook } from '../symbols/person';

/** Kleidung und Alter des Gegenübers je Szenenart. Fehlt eine Art, bleibt es beim Symbol (z. B. verrückte Geschichten). */
const ARTEN: Record<string, { outfit?: OutfitId; hut?: LookAngaben['hut']; alter: [number, number] }> = {
  interview: { outfit: 'blazer', alter: [32, 60] }, raise: { outfit: 'anzug', alter: [40, 62] }, date: { alter: [20, 40] }, nacht: { alter: [22, 45] },
  court: { outfit: 'robe', alter: [46, 66] }, klage: { outfit: 'robe', alter: [46, 66] }, anhoerung: { outfit: 'robe', alter: [44, 64] },
  license: { outfit: 'polo', alter: [44, 62] }, party: { alter: [19, 34] }, escape: { outfit: 'polizei', alter: [30, 55] }, verhoer: { outfit: 'polizei', hut: '', alter: [34, 58] },
  pitch: { outfit: 'anzug', alter: [38, 62] }, debate: { outfit: 'anzug', alter: [40, 66] }, presse: { outfit: 'blazer', alter: [27, 50] }, coup: { outfit: 'leder', alter: [28, 52] }, auftrag: { outfit: 'leder', alter: [28, 55] },
  hochzeit: { outfit: 'anzug', alter: [30, 60] }, adoption: { outfit: 'cardigan', alter: [34, 60] }, gruender: { outfit: 'kapuze', alter: [22, 36] }, beirat: { outfit: 'blazer', alter: [28, 48] },
  klinik: { outfit: 'kittel', alter: [38, 62] }, tour: { outfit: 'leder', alter: [30, 55] }, auswahl: { outfit: 'uniform', alter: [34, 56] }, einsatz: { outfit: 'tarn', alter: [30, 52] },
  probetraining: { outfit: 'trainer', alter: [38, 62] }, finale: { outfit: 'trainer', alter: [38, 62] },
};

export const hatGesicht = (view: SceneView): boolean => !!ARTEN[view.kind];

export function Gegenueber({ view, state }: { view: SceneView; state: GameState }) {
  const { kind, personId, speaker, title } = view;
  const look = useMemo(() => {
    const art = ARTEN[kind] ?? { alter: [30, 55] as [number, number] };
    const p = personById(state, personId) ?? (kind === 'hochzeit' ? partnerOf(state) : undefined);
    if (p) return personLook(state, p, kind === 'hochzeit' ? (p.gender === 'f' ? { outfit: 'braut', hut: 'schleier' } : { outfit: 'frack' }) : kind === 'raise' ? { outfit: 'anzug', hut: '' } : { hut: '' });
    const n = variantOf(`${speaker}|${title}|${state.seed}`);
    const alter = art.alter[0] + (n % (art.alter[1] - art.alter[0] + 1));
    return fremderLook(`${speaker}|${title}|${state.seed}`, speaker ? genderOf(speaker) : n % 2 ? 'f' : 'm', state.character.age < 18 && (kind === 'date' || kind === 'party') ? state.character.age : alter, art.outfit, art.hut, kind !== 'nacht' && kind !== 'date');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, personId, speaker, title, state.seed]);
  return <Portrait look={look} mood={8 + view.perf * 84} />;
}
