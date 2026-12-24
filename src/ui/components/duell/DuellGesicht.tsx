/* Gesicht eines der beiden Spieler, nach dem Steckbrief der letzten Übergabe. */
import type { Steckbrief } from '../../../life';
import { Face } from '../../symbols/Face';

export function DuellGesicht({ b, className, mood }: { b: Steckbrief; className?: string; mood?: number }) {
  return <Face className={className} age={b.age} alive={b.alive} gender={b.look?.gender ?? (b.gender === 'f' ? 'female' : 'male')} skin={b.look?.skinTone} hair={b.look?.hair} eyes={b.look?.eyes} stil={b.look?.stil} mood={mood ?? b.stats.happiness} />;
}
