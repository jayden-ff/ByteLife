import { changeLocale, getLocale, LOCALES, tr, type Locale } from '../../i18n';

/** Sprachwahl als Chips. Ein Wechsel speichert die Wahl und lädt neu; der Spielstand bleibt erhalten. */
export function LanguagePicker({ onChange = changeLocale }: { onChange?: (locale: Locale) => void }) {
  const current = getLocale();
  return (
    <div className="chip-row" role="radiogroup" aria-label={tr`Sprache`}>
      {LOCALES.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={l.id === current}
          className="chip"
          onClick={() => l.id !== current && onChange(l.id)}
        >
          <span aria-hidden="true">{l.emoji}</span> {l.label}
        </button>
      ))}
    </div>
  );
}

/** Einstellungen: vorerst die Sprache. */
export function SettingsSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="settings-title" className="sheet-title">⚙️ {tr`Einstellungen`}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{tr`Schließen`}</button>
        </div>
        <p className="sheet-kicker">🌐 {tr`Sprache`}</p>
        <LanguagePicker />
        <p className="muted small settings-note">
          {tr`Dein Spielstand bleibt erhalten. Bereits geschriebene Einträge im Lebenslauf bleiben in der Sprache, in der sie entstanden sind.`}
        </p>
      </div>
    </div>
  );
}
