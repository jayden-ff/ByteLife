import { useRef, useState } from 'react';
import { changeLocale, getLocale, LOCALES, tr, type Locale } from '../../i18n';
import type { GameState } from '../../core';
import { exportFileName, exportSave, MAX_IMPORT_BYTES, type SaveError, type SaveResult } from '../../app/storage';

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

function importErrorText(error: SaveError): string {
  switch (error) {
    case 'too-large':
      return tr`Die Datei ist zu groß für einen Spielstand.`;
    case 'unsupported-version':
      return tr`Dieser Spielstand stammt aus einer anderen Spielversion und kann hier nicht geladen werden.`;
    default:
      return tr`Das ist kein gültiger ByteLife-Spielstand. Dein aktueller Stand bleibt unverändert.`;
  }
}

/** Spielstand als Datei sichern (Export) oder aus einer Datei wiederherstellen (Import). */
function SaveSection({ state, onImportSave }: { state?: GameState | null; onImportSave?: (text: string) => SaveResult }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const download = () => {
    if (!state) return;
    const blob = new Blob([exportSave(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName();
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(tr`Spielstand exportiert.`);
  };

  const pick = async (file: File | undefined) => {
    if (!file || !onImportSave) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setFeedback(importErrorText('too-large'));
      return;
    }
    if (state && !window.confirm(tr`Aktuellen Spielstand durch den importierten ersetzen? Der bisherige Stand wird als Backup behalten.`)) return;
    const result = onImportSave(await file.text());
    setFeedback(result.ok ? tr`Spielstand importiert.` : importErrorText(result.error));
  };

  return (
    <>
      <p className="sheet-kicker">💾 {tr`Spielstand`}</p>
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" onClick={download} disabled={!state}>
          {tr`Exportieren`}
        </button>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => fileRef.current?.click()} disabled={!onImportSave}>
          {tr`Importieren`}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={tr`Spielstand-Datei auswählen`}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <p className="muted small settings-note">
        {tr`Exportiere deinen Spielstand als Datei, um ihn zu sichern oder auf ein anderes Gerät mitzunehmen. Beim Import bleibt der bisherige Stand als Backup erhalten.`}
      </p>
      {feedback && (
        <p className="small settings-note" role="status">
          {feedback}
        </p>
      )}
    </>
  );
}

/** Einstellungen: Sprache und Spielstand (Export/Import). */
export function SettingsSheet({
  onClose,
  state,
  onImportSave,
}: {
  onClose: () => void;
  state?: GameState | null;
  onImportSave?: (text: string) => SaveResult;
}) {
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
        <SaveSection state={state} onImportSave={onImportSave} />
      </div>
    </div>
  );
}
