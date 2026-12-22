import { useRef, useState } from 'react';
import { changeLocale, getLocale, LOCALES, tr, type Locale } from '../../i18n';
import { Sheet } from './Sheet';
import type { GameState } from '../../core';
import { adultContent, setAdultContent } from '../../life';
import { APP_NAME, CONTACT_URL } from '../../app/brand';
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
      return tr`Das ist kein gültiger Spielstand. Dein aktueller Stand bleibt unverändert.`;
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
      <h3 className="section-title">{tr`Spielstand`}</h3>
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
        {tr`Exportiere deinen Spielstand samt Erfolgen als Datei, um ihn zu sichern oder auf ein anderes Gerät mitzunehmen. Beim Import bleibt der bisherige Stand als Backup erhalten, Erfolge werden zusammengeführt.`}
      </p>
      {feedback && (
        <p className="small settings-note" role="status">
          {feedback}
        </p>
      )}
    </>
  );
}

/** 18+ Inhalte an oder aus. Unabhängig davon kommen sie nie vor, solange die Figur minderjährig ist. */
function AdultSection() {
  const [on, setOn] = useState(adultContent);
  const set = (v: boolean) => { setAdultContent(v); setOn(v); };
  return (
    <>
      <h3 className="section-title">{tr`18+ Inhalte`}</h3>
      <div className="chip-row" role="radiogroup" aria-label={tr`18+ Inhalte`}>
        <button type="button" role="radio" aria-checked={on} className="chip" onClick={() => set(true)}>{tr`An`}</button>
        <button type="button" role="radio" aria-checked={!on} className="chip" onClick={() => set(false)}>{tr`Aus`}</button>
      </div>
      <p className="muted small settings-note">{tr`Freche Ereignisse, wilde Nächte und Samtly. Nur Text, nie explizit und erst, wenn deine Figur 18 ist.`}</p>
    </>
  );
}

/** Datenschutz, Kontakt und Lizenzen. Dieselben Angaben stehen für die Stores in public/datenschutz.html. */
function AboutSection() {
  const [licenses, setLicenses] = useState<string | null>(null);
  const load = () => {
    if (licenses !== null) return setLicenses(null);
    fetch('./lizenzen.txt')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then(setLicenses)
      .catch(() => setLicenses(tr`Die Lizenzen ließen sich nicht laden.`));
  };
  return (
    <>
      <h3 className="section-title">{tr`Datenschutz`}</h3>
      <p className="muted small settings-note">
        {tr`${APP_NAME} sammelt keine Daten. Spielstände, Erfolge und Einstellungen bleiben auf deinem Gerät. Es gibt kein Konto, keine Werbung und kein Tracking.`}
      </p>
      <p className="muted small settings-note">
        {tr`Im Browser lädt das Spiel von GitHub Pages. GitHub verarbeitet dabei technische Daten wie deine IP-Adresse.`}
      </p>
      <h3 className="section-title">{tr`Über das Spiel`}</h3>
      <p className="muted small settings-note">
        {tr`Alle Figuren, Firmen und Marken sind erfunden, Ähnlichkeiten sind Zufall. Städte und Hochschulen gibt es wirklich, ihre Werte im Spiel sind geschätzt.`}
      </p>
      <div className="chip-row">
        <a className="btn btn-secondary btn-small" href={CONTACT_URL} target="_blank" rel="noreferrer">{tr`Kontakt`}</a>
        <button type="button" className="btn btn-secondary btn-small" aria-expanded={licenses !== null} onClick={load}>{tr`Open-Source-Lizenzen`}</button>
      </div>
      {licenses && <pre className="licenses">{licenses}</pre>}
    </>
  );
}

/** Einstellungen: Sprache, 18+ Inhalte, Spielstand (Export/Import), Datenschutz und Lizenzen. */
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
    <Sheet title={tr`Einstellungen`} onClose={onClose}>
        <h3 className="section-title">{tr`Sprache`}</h3>
        <LanguagePicker />
        <p className="muted small settings-note">
          {tr`Dein Spielstand bleibt erhalten. Bereits geschriebene Einträge im Lebenslauf bleiben in der Sprache, in der sie entstanden sind.`}
        </p>
        <AdultSection />
        <SaveSection state={state} onImportSave={onImportSave} />
        <AboutSection />
    </Sheet>
  );
}
