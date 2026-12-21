/* Kurze Hinweise von oben: neue Erfolge, Challenges, Ränge, Rekorde. */
import { useEffect } from 'react';
import type { MetaEvent } from '../../../meta';
import { tr } from '../../../i18n';
import { formatMetric, formatPoints, LEVEL_INFO, RARITY_INFO } from './metaFormat';

/** Wie lange ein Hinweis stehen bleibt. */
const SHOW_MS = 2800;

function describe(e: MetaEvent): { emoji: string; kicker: string; title: string; detail: string; tone: string } {
  switch (e.kind) {
    case 'achievement':
      return {
        emoji: e.emoji,
        kicker: e.isNew ? tr`Neuer Erfolg` : tr`Erfolg wiederholt`,
        title: e.title,
        detail: `${RARITY_INFO[e.rarity].medal} ${RARITY_INFO[e.rarity].label}${e.isNew ? tr` · +${formatPoints(e.points)} Punkte` : ''}`,
        tone: e.rarity,
      };
    case 'bulk':
      return { emoji: '🏆', kicker: tr`Neue Erfolge`, title: tr`${e.count} Erfolge freigeschaltet`, detail: e.emojis.join('') + tr` · +${formatPoints(e.points)} Punkte`, tone: 'gold' };
    case 'challenge':
      return { emoji: e.emoji, kicker: tr`🎯 Wochen-Challenge geschafft`, title: e.title, detail: `${LEVEL_INFO[e.level].emoji} ${LEVEL_INFO[e.level].label} · +${formatPoints(e.points)}`, tone: 'challenge' };
    case 'perfectWeek':
      return { emoji: '🌟', kicker: tr`Perfekte Woche`, title: tr`Alle drei Challenges geschafft`, detail: tr`Bonus +${formatPoints(e.points)} Punkte`, tone: 'challenge' };
    case 'rank':
      return { emoji: e.emoji, kicker: tr`Neuer Rang`, title: e.title, detail: tr`Weiter so!`, tone: 'rank' };
    case 'record':
      return { emoji: e.emoji, kicker: tr`Neuer Rekord`, title: e.title, detail: formatMetric(e.value, e.unit), tone: 'rank' };
  }
}

/** Kurze Hinweise oben am Bildschirm, einer nach dem anderen. Tippen schließt sofort. */
export function MetaToasts({ events, onDone }: { events: MetaEvent[]; onDone: () => void }) {
  const current = events[0];
  useEffect(() => {
    if (!current) return;
    const t = window.setTimeout(onDone, SHOW_MS);
    return () => window.clearTimeout(t);
  }, [current, onDone]);
  if (!current) return null;
  const d = describe(current);
  return (
    <div className="meta-toast-wrap" aria-live="polite">
      <button type="button" key={d.kicker + d.title + d.detail} className={`meta-toast tone-${d.tone}`} onClick={onDone}>
        <span className="meta-toast-emoji" aria-hidden="true">{d.emoji}</span>
        <span className="meta-toast-text">
          <span className="meta-toast-kicker">{d.kicker}</span>
          <span className="meta-toast-title">{d.title}</span>
          <span className="meta-toast-detail">{d.detail}</span>
        </span>
        {events.length > 1 && <span className="meta-toast-more">+{events.length - 1}</span>}
      </button>
    </div>
  );
}
