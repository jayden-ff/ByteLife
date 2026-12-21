/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Trägt nach dem Build alle erzeugten Dateien und eine Build-Kennung in dist/sw.js ein.
 * So lädt der Service Worker die App beim ersten Besuch komplett vor, spätere Starts kommen
 * sofort aus dem Cache, und jeder neue Build räumt den alten Cache selbst auf.
 */
function serviceWorkerPrecache(): Plugin {
  let outDir = 'dist';
  const files: string[] = [];
  return {
    name: 'sw-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      // Nur der Kern wird vorgeladen. Inhalts- und Sprach-Chunks landen beim ersten
      // echten Laden im Runtime-Cache (siehe sw.js) und bleiben danach offline verfügbar.
      files.push(
        ...Object.keys(bundle).filter(
          (f) =>
            !f.endsWith('.map') &&
            f !== 'index.html' &&
            !/assets\/(content-de|content-world|i18n-en|life-systems)-/.test(f),
        ),
      );
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      const list = [...files].sort();
      const html = readFileSync(resolve(outDir, 'index.html'));
      const version = createHash('sha256').update(list.join('\n')).update(html).digest('hex').slice(0, 10);
      const sw = readFileSync(swPath, 'utf8')
        .replace("'__BUILD_VERSION__'", JSON.stringify(version))
        .replace('[/* __PRECACHE_FILES__ */]', JSON.stringify(list.map((f) => `./${f}`)));
      writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  // Relative Pfade: funktioniert auf jedem Hosting-Unterpfad (GitHub Pages: /ByteLife/) und später in einer Capacitor-Hülle.
  base: './',
  // Eigene JSX-Laufzeit: ersetzt Emojis in Texten durch die Symbole aus src/ui/symbols.
  plugins: [react({ jsxImportSource: '#ui' }), serviceWorkerPrecache()],
  server: { host: true },
  preview: { host: true },
  build: {
    // iOS Safari 16+ reicht; spart Umwandlungen für alte Browser.
    target: ['es2022', 'safari16'],
    rolldownOptions: {
      output: {
        // React in eigener Datei: ändert sich selten und bleibt bei Inhalts-Updates im Cache.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Inhalte getrennt cachen: Code-Updates laden keine Spieltexte neu und umgekehrt.
            { name: 'content-de', test: /src[\\/]content[\\/]de[\\/]/ },
            { name: 'content-world', test: /src[\\/]content[\\/]world[\\/]/ },
            { name: 'i18n-en', test: /src[\\/](i18n[\\/]en|content[\\/]en)[\\/]/ },
            // Große, selten geänderte Systeme in eigener Datei.
            { name: 'life-systems', test: /src[\\/]life[\\/](politics|military|sport|fame)[^\\/]*\.ts$/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    // Simulationen vieler Leben laufen nur mit LANGSAM=1 (siehe src/sim/langsam.ts).
    exclude: ['node_modules/**', ...(process.env.LANGSAM ? [] : ['src/sim/**', 'src/i18n/english.test.ts'])],
    // Auf dem GitHub-Runner (2 Kerne) dauern Simulationen deutlich länger als lokal.
    testTimeout: 30_000,
  },
});
