import { EMOJI_TO_SHAPE } from './map';
import { SHAPES, type ShapeId } from './shapes';

/** Ein eigenes Symbol. Größe kommt aus der Schriftgröße (1.2em), Farben aus der Lebensphase. */
export function Sym({ id, className }: { id: ShapeId; className?: string }) {
  return <svg className={className ? `sym ${className}` : 'sym'} viewBox="0 0 24 24" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: SHAPES[id] }} />;
}

/** Findet ganze Emojis, auch zusammengesetzte (Hautton, ZWJ, Darstellungszeichen). Flaggen sind ausgenommen. */
const EMOJI = /[\p{Extended_Pictographic}\u26AD]\uFE0F?[\u{1F3FB}-\u{1F3FF}]?(?:\u200D\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?|\u200D[\u2640\u2642]\uFE0F?)*/gu;
const NOISE = /[\uFE0F\u{1F3FB}-\u{1F3FF}]|\u200D[\u2640\u2642]/gu;

export function shapeFor(emoji: string): ShapeId | undefined {
  const clean = emoji.replace(NOISE, '');
  return EMOJI_TO_SHAPE.get(clean) ?? (clean.includes('\u200D') ? EMOJI_TO_SHAPE.get(clean.split('\u200D')[0]) : undefined);
}

export type TextPart = string | { shape: ShapeId };

const cache = new Map<string, TextPart[] | null>();

/** Zerlegt einen Text in Text und Symbole. null, wenn nichts zu ersetzen ist. */
export function splitSymbols(text: string): TextPart[] | null {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const parts: TextPart[] = [];
  let from = 0;
  for (const m of text.matchAll(EMOJI)) {
    const shape = shapeFor(m[0]);
    if (!shape) continue;
    if (m.index > from) parts.push(text.slice(from, m.index));
    parts.push({ shape });
    from = m.index + m[0].length;
  }
  const result = parts.length === 0 ? null : from < text.length ? [...parts, text.slice(from)] : parts;
  if (cache.size > 4000) cache.clear();
  cache.set(text, result);
  return result;
}
