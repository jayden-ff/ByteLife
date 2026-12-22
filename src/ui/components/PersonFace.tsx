import type { GameState } from '../../core';
import { personAge, type Person, type Role } from '../../life';
import { world } from '../../world';
import { Face, variantOf } from '../symbols/Face';

const FAMILY: Role[] = ['mutter', 'vater', 'geschwister', 'kind', 'grosseltern', 'enkel'];
const HAIR = ['schwarz', 'braun', 'blond', 'rot', 'braun', 'schwarz'] as const;
const EYES = ['braun', 'blau', 'grün', 'braun', 'grau'] as const;

/** Gesicht einer Person: Familie ähnelt der Figur, alle anderen bekommen ein festes eigenes Aussehen. */
export function PersonFace({ p, state }: { p: Person; state: GameState }) {
  const v = variantOf(p.id + p.firstName);
  const look = world(state).appearance;
  const family = FAMILY.includes(p.role) && p.origin !== 'adoption' && look;
  return (
    <Face
      className="person-face"
      age={personAge(state, p)}
      gender={p.gender === 'f' ? 'female' : 'male'}
      skin={family ? look.skinTone : 1 + (v % 5)}
      hair={family && v % 3 !== 0 ? look.hair : HAIR[v % HAIR.length]}
      eyes={family && v % 2 ? look.eyes : EYES[v % EYES.length]}
      mood={p.bond}
      variant={v}
    />
  );
}
