# ByteLife

Textbasierter Lebenssimulator im Browser. Eine Figur lebt von der Geburt bis zum Tod, jedes Jahr ist eine Runde mit Ereignissen und Entscheidungen. Eigene Inhalte, keine Werbung, für das iPhone optimiert.

## Loslegen

```bash
npm install
npm run dev        # Entwicklungsserver, auch im WLAN erreichbar (Adresse steht in der Konsole)
npm test           # Tests
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal ansehen
```

## Ordner

| Ordner | Inhalt |
| --- | --- |
| `src/core` | Spielkern in reinem TypeScript, ohne React. Zustand, Zufall mit Seed, Altern, Ereignisse. Siehe `src/core/README.md`. |
| `src/content/de` | Spielinhalte als JSON (Ereignisse usw.), nach Sprache getrennt. |
| `src/i18n` | UI-Texte. `locales/de.json` ist die Referenz, `en.json` folgt später; fehlende Texte fallen auf Deutsch zurück. |
| `src/app` | Verbindung zwischen Kern und UI: `useGame`, Speichern im `localStorage`, Service Worker. |
| `src/ui` | React-Komponenten und `styles.css` (Theme über CSS-Variablen in `:root`). |
| `public` | Manifest, Icons, Service Worker. |

## Auf dem iPhone testen

Die App ist eine PWA. In Safari öffnen, dann **Teilen → Zum Home-Bildschirm**. Sie startet danach im Vollbild mit eigenem Icon und funktioniert offline.

Live-Version: **https://jayden-ff.github.io/ByteLife/**. Jeder Push auf `main` baut und veröffentlicht sie über `.github/workflows/pages.yml` (in den Repo-Einstellungen unter Pages muss als Quelle „GitHub Actions“ gewählt sein).

Zum Ausprobieren im WLAN: `npm run build && npm run preview` und die angezeigte Netzwerkadresse auf dem iPhone öffnen. Offline-Modus und „Zum Home-Bildschirm“ brauchen HTTPS, also eine gehostete Version (z. B. GitHub Pages, Netlify oder Vercel).

Später lässt sich dieselbe App mit [Capacitor](https://capacitorjs.com) als native iOS-App verpacken und über TestFlight verteilen. Dafür braucht es einen Mac mit Xcode und einen Apple-Developer-Account.

## Annahmen im Grundgerüst

- Plattform: Web-App/PWA zuerst, native Hülle später.
- Sprache: nur Deutsch, Englisch über `src/i18n/locales/en.json` und `src/content/en/` vorbereitet.
- `src/content/de/events.json` enthält nur Platzhalter-Ereignisse.
- Spielstand: ein Speicherplatz im `localStorage`.
