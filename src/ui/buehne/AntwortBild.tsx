/* Bild vor einer Antwort: das Gesicht, wenn jemand Bekanntes beim Namen genannt wird, sonst ein Symbol. */
import type { ReactNode } from 'react';
import type { GameState } from '../../core';
import { life } from '../../life';
import { PersonFace } from '../components/PersonFace';
import { antwortBild } from './antwortbild';

/** Person aus dem eigenen Leben, deren Vorname als ganzes Wort im Text steht. */
export function genannt(state: GameState, text: string) {
  return life(state).people?.list.find((p) => p.firstName.length > 2 && text.includes(p.firstName) && new RegExp(`(^|[^\\p{L}])${p.firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^\\p{L}]|$)`, 'u').test(text));
}

export function antwortBildFuer(state: GameState, label: string): ReactNode {
  const p = genannt(state, label);
  if (p) return <PersonFace p={p} state={state} />;
  return antwortBild(label);
}
