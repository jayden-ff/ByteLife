import { memo, useMemo } from 'react';
import type { Appearance, Gender } from '../../world';
import { lookOf, type Look, type Stil } from './look';
import type { OutfitId } from './outfits';
import { zeichne, type Miene } from './portrait';

export { variantOf } from './look';

interface PortraitProps extends Miene {
  look: Look;
  /** Halbfigur statt rundem Kopfbild. */
  ganz?: boolean;
  className?: string;
}

/** Selbst gezeichnete Figur aus einem fertigen Aussehen (look.ts). */
export const Portrait = memo(function Portrait({ look, ganz, className, mood, alive, blick, work }: PortraitProps) {
  const html = useMemo(() => zeichne(look, { mood, alive, blick, work }), [look, mood, alive, blick, work]);
  const name = ganz ? 'figur' : 'face';
  return <svg className={className ? `${name} ${className}` : name} viewBox={ganz ? '-3 -5 54 81' : '0 0 48 48'} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: html }} />;
});

interface Props extends Miene {
  age: number;
  gender?: Gender;
  /** 0 bis 5, 0 = neutral. */
  skin?: number;
  hair?: Appearance['hair'];
  eyes?: Appearance['eyes'];
  /** Feste Zahl der Person, bestimmt Frisur, Kleidung und alles Übrige. */
  variant?: number;
  stil?: Stil;
  outfit?: OutfitId;
  ganz?: boolean;
  className?: string;
}

/** Gesicht aus einzelnen Angaben: altert mit der Figur, zeigt Haut, Haare, Kleidung und Stimmung. */
export function Face({ age, gender = 'diverse', skin, hair, eyes, variant = 0, stil, outfit, ...rest }: Props) {
  const key = JSON.stringify(stil ?? 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useMemo(() => lookOf({ n: stil?.n ?? variant, gender, age, haut: skin, haar: hair, augen: eyes, stil, outfit }), [age, gender, skin, hair, eyes, variant, key, outfit]);
  return <Portrait look={look} {...rest} />;
}
