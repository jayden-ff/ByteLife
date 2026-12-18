import { tr } from '../../../i18n';

/** 🏆 in der Kopfzeile, mit Zähler für Neues seit dem letzten Blick in die Übersicht. */
export function TrophyButton({ unseen, onClick }: { unseen: number; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost btn-icon trophy-btn" onClick={onClick} aria-label={unseen > 0 ? tr`Erfolge, ${unseen} neu` : tr`Erfolge`}>
      <span key={unseen} className={unseen > 0 ? 'trophy-emoji is-new' : 'trophy-emoji'} aria-hidden="true">🏆</span>
      {unseen > 0 && <span className="trophy-badge" aria-hidden="true">{unseen > 99 ? '99+' : unseen}</span>}
    </button>
  );
}
