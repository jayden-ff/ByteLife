import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isNative, startNative } from './app/native';
import { registerServiceWorker } from './app/registerServiceWorker';
import { getLocale, loadEnglish } from './i18n';
import './ui/styles/index.css';

document.documentElement.lang = getLocale();

// Englische Texte erst laden, dann die App (Inhalte werden beim Laden übersetzt).
// Auf Deutsch wird der Englisch-Chunk gar nicht erst heruntergeladen.
async function start() {
  if (isNative()) {
    try {
      await startNative();
    } catch {
      // Ohne Sicherung läuft das Spiel trotzdem, der Browser-Speicher bleibt die Hauptquelle.
    }
  }
  if (getLocale() === 'en') {
    try {
      await loadEnglish();
    } catch {
      // Ohne Wörterbuch bleibt es bei deutschen Texten, das Spiel läuft trotzdem.
    }
  }
  const { App } = await import('./ui/App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
// In der App liegen alle Dateien schon auf dem Gerät.
if (!isNative()) registerServiceWorker();
