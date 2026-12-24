import { useMemo } from 'react';
import type { GameState } from '../../core';
import type { Person } from '../../life';
import { Portrait } from '../symbols/Face';
import { fremderLook, personLook } from '../symbols/person';
import type { OutfitId } from '../symbols/outfits';

/** Gesicht einer Person: Familie ähnelt der Figur, alle anderen bekommen ein festes eigenes Aussehen. */
export function PersonFace({ p, state, mood, className }: { p: Person; state: GameState; mood?: number; className?: string }) {
  const look = useMemo(() => personLook(state, p), [state, p]);
  return <Portrait className={`person-face${className ? ` ${className}` : ''}`} look={look} mood={mood ?? p.bond} />;
}

/** Gesicht einer erfundenen Nebenfigur, die nur einen Namen hat (Beraterin, Ermittler, Chirurg …). Gleicher Name, gleiches Gesicht. */
export function NameFace({ name, outfit, age, gender, mood = 60 }: { name: string; outfit?: OutfitId; age?: number; gender?: 'f' | 'm'; mood?: number }) {
  const look = useMemo(() => fremderLook(name, gender ?? genderOf(name), age ?? 30 + (name.length * 7) % 30, outfit, ''), [name, outfit, age, gender]);
  return <Portrait className="person-face name-face" look={look} mood={mood} />;
}

/** Geschlecht aus der Anrede oder grob aus dem Vornamen, nur für das Bild. */
export function genderOf(name: string): 'f' | 'm' {
  if (/^(Frau|Ms|Mrs|Miss)\b/.test(name)) return 'f';
  if (/^(Herr|Mr)\b/.test(name)) return 'm';
  const vorname = name.replace(/^(Dr\.|Prof\.|Professor)\s*/g, '').split(/\s+/)[0] ?? '';
  return /(a|e|in|it|ine|is|ud|ut)$/i.test(vorname) && !/^(Luca|Noah|Mika|Jona|Joshua|Uwe|Ole|Arne|Malte|Hauke|Andre|Mike|Luke|George|Steve|Joe|Dave|Kai|Martin|Benjamin|Justin|Robin|Kevin|Edwin|Dennis|Chris|Boris|Louis)$/i.test(vorname) ? 'f' : 'm';
}
