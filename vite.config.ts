/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
      // Alles, was zum Starten nötig ist, damit die App gleich nach einem Update offline läuft.
      // Nur Englisch landet erst beim echten Laden im Cache (siehe sw.js), ohne geht es auf Deutsch weiter.
      files.push(
        ...Object.keys(bundle).filter(
          (f) =>
            !f.endsWith('.map') &&
            f !== 'index.html' &&
            !/assets\/i18n-en-/.test(f),
        ),
      );
    },
    closeBundle() {
      if (!existsSync(resolve(outDir, 'index.html'))) return; // Build abgebrochen, die eigentliche Meldung soll sichtbar bleiben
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

/**
 * Die Startdatei darf Inhalte und Spielsysteme nicht direkt laden: Sonst werden ihre Texte übersetzt, bevor das
 * englische Wörterbuch da ist, und bleiben deutsch. Außerdem bliebe der Bildschirm beim Start länger leer.
 */
function leanEntry(): Plugin {
  return {
    name: 'lean-entry',
    apply: 'build',
    generateBundle(_options, bundle) {
      const seen = new Set<string>();
      const visit = (file: string) => {
        const chunk = bundle[file];
        if (seen.has(file) || chunk?.type !== 'chunk') return;
        seen.add(file);
        chunk.imports.forEach(visit);
      };
      for (const c of Object.values(bundle)) if (c.type === 'chunk' && c.isEntry) visit(c.fileName);
      const heavy = [...seen].filter((f) => {
        const c = bundle[f];
        return c.type === 'chunk' && c.moduleIds.some((id) => /src[\\/](content|life|meta|world)[\\/]/.test(id));
      });
      if (heavy.length) this.error(`Die Startdatei lädt Spielinhalte direkt: ${heavy.join(', ')}. Gruppen in codeSplitting prüfen.`);
    },
  };
}

export default defineConfig({
  // Relative Pfade: funktioniert auf jedem Hosting-Unterpfad (GitHub Pages: /<Repo-Name>/) und später in einer Capacitor-Hülle.
  base: './',
  // Eigene JSX-Laufzeit: ersetzt Emojis in Texten durch die Symbole aus src/ui/symbols.
  plugins: [react({ jsxImportSource: '#ui' }), leanEntry(), serviceWorkerPrecache()],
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
            // Sprache und Startcode für sich, sonst landen sie in der Datei der Spielsysteme (siehe leanEntry).
            { name: 'start', test: /src[\\/](i18n[\\/](index\.ts|text\.ts|locales[\\/])|app[\\/](native|brand)\.ts)/, priority: 10 },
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
