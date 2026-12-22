/*
 * Lebenswege: verzweigte Geschichten über mehrere Jahre (content/de/events-wege.json). Jedes Ende setzt ein Flag "weg_…".
 * Das Sammelalbum "Lebenswege" zeigt über alle Leben, welche Enden schon gefunden sind.
 */
import raw from '../content/de/wege.json';
import { localize, tr } from '../i18n';
import { registerAlbum, registerMetric } from '../meta/registry';

export interface PathEnd { id: string; emoji: string; title: string }
export const PATH_ENDS = (localize(raw) as unknown as { ends: PathEnd[] }).ends;

registerAlbum({
  id: 'wege', emoji: '🔀', title: tr`Lebenswege`, order: 8,
  items: () => PATH_ENDS,
  collect: (c) => PATH_ENDS.filter((e) => c.state.character.flags.includes(e.id)).map((e) => e.id),
});
registerMetric('wege', (c) => PATH_ENDS.filter((e) => c.state.character.flags.includes(e.id)).length);
