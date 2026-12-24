/* Bühne einer Entscheidung: Kulisse, eigene Figur, Beteiligte und Symbol stehen hinter dem ersten Hügel. */
import { useMemo, type CSSProperties } from 'react';
import type { GameState } from '../../core';
import { Portrait } from '../symbols/Face';
import { variantOf } from '../symbols/look';
import { shapeFor } from '../symbols/Sym';
import { besetzung, type Darsteller } from './besetzung';
import { KULISSEN, kulisseFuer, type Frage, type KulisseId } from './kulissen';

/** Symbole, die selbst nur Menschen zeigen: überflüssig, sobald die echten danebenstehen. */
export const MENSCH = /^(person|people|family|baby|twins|shrug|wave)$/;

export function Kulisse({ id }: { id: KulisseId }) {
  return <svg className="kulisse" viewBox="0 0 390 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: KULISSEN[id] }} />;
}

function Figur({ d, i, blick }: { d: Darsteller; i: number; blick: number }) {
  return <span className="buehne-figur" style={{ '--h': d.hoehe, '--i': i } as CSSProperties}><Portrait ganz look={d.look} mood={d.mood} blick={blick} /></span>;
}

export function Buehne({ state, frage, subjectId }: { state: GameState; frage: Frage; subjectId?: string | null }) {
  const { id, title, text, emoji } = frage;
  const bild = useMemo(() => {
    const kulisse = kulisseFuer(frage, state.character.age, variantOf(id ?? title));
    return { kulisse, ...besetzung(state, frage, kulisse, subjectId) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, id, title, text, emoji, subjectId]);
  return (
    <div className="buehne" aria-hidden="true" data-zahl={1 + bild.andere.length} key={title}>
      <Kulisse id={bild.kulisse} />
      <div className="buehne-leute">
        <Figur d={bild.ich} i={0} blick={1} />
        {!(bild.andere.length && emoji && MENSCH.test(shapeFor(emoji) ?? '')) && <span className="buehne-ding">{emoji ?? '❓'}</span>}
        {bild.andere.map((d, i) => <Figur key={d.key} d={d} i={i + 1} blick={-1} />)}
      </div>
    </div>
  );
}
