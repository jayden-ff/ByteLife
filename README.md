<div align="center">

<img src="public/icons/icon.svg" width="96" alt="">

# ByteLife

**Ein ganzes Leben, ein Jahr nach dem anderen — direkt im Browser.**

### ▶️ [Jetzt spielen: jayden-ff.github.io/ByteLife](https://jayden-ff.github.io/ByteLife/)

Keine Werbung, kein Account, keine Installation. Auf dem iPhone einfach in Safari öffnen
und über **Teilen → Zum Home-Bildschirm** als App ablegen — danach läuft ByteLife
auch offline im Vollbild.

</div>

---

## Was ist ByteLife?

ByteLife ist ein textbasierter Lebenssimulator: Du wirst geboren, gehst zur Schule,
triffst Entscheidungen — und jedes Jahr ist eine neue Runde voller Ereignisse.
Ob Traumkarriere, eigene Firma, Sportstar, Politiker oder Krimineller:
Dein Leben entwickelt sich aus deinen Entscheidungen, deinem Glück und ein
bisschen Zufall. Wenn du stirbst, geht es mit deinen Kindern weiter —
als Dynastie über Generationen.

## Was dich erwartet

- 🎓 **Bildung & Karriere** — Schule, Studium und Ausbildung in über 100 Ländern,
  Jobs vom Nebenjob bis zum Vorstand, eigene Firmen gründen und führen
- 🏆 **Ruhm & Sport** — Profisport, Musik, Film und Social Media: Werde berühmt
  (oder berüchtigt) und verwalte Fans, Agenten und Skandale
- 🏛️ **Politik & Militär** — Wahlkämpfe, Ämter und Entscheidungen für ein ganzes
  Land, oder eine Laufbahn bei der Armee
- 🕶️ **Crime** — von kleinen Delikten bis zur eigenen Organisation, inklusive
  Gefängnis, Prozessen und dem Risiko, erwischt zu werden
- 🌍 **Welt-Simulation** — Länder mit eigener Wirtschaft, Städten, Schulen,
  Universitäten, Autos, Justiz und Erbschaftssteuer; Umzug inklusive
- 👨‍👩‍👧 **Beziehungen & Dynastie** — Freunde, Partner, Kinder, Erbschaften und
  ein Stammbaum, der über Generationen weiterwächst
- 💶 **Geld & Besitz** — Immobilien als Vermieter, Investments, Casino, Luxus,
  Sammlungen und Projekte vom Startup bis zum Zoo
- 🎯 **Achievements & Challenges** — Erfolge, Sammlungen und Herausforderungen
  über alle Leben hinweg
- 🇩🇪🇬🇧 **Deutsch & Englisch** — komplett in beiden Sprachen spielbar

Jedes Leben ist anders: Ereignisse, Szenen und Systeme greifen ineinander,
und Simulations-Tests spielen tausende Leben durch, damit die Balance stimmt.

## Technik

ByteLife ist eine **Progressive Web App (PWA)** und läuft komplett auf deinem
Gerät — Spielstände bleiben lokal im Browser, es gibt keinen Server und kein Tracking.

| | |
| --- | --- |
| Frontend | React 19 + TypeScript (strict) |
| Build | Vite, gehostet auf GitHub Pages |
| Spielkern | Reines TypeScript ohne Framework, Zufall mit Seed |
| Oberfläche | Eigene Symbole statt Emojis, Aufbau und Bausteine in [src/ui/README.md](src/ui/README.md) |
| Inhalte | JSON-Dateien, getrennt nach Sprache (Deutsch/Englisch) |
| Tests | Vitest — inklusive Simulationen ganzer Leben |
| Offline | Service Worker mit Cache, installierbar als App |

Jeder Push auf `main` baut, testet und veröffentlicht automatisch die
[Live-Version](https://jayden-ff.github.io/ByteLife/).

## Über das Projekt

ByteLife ist ein **Hobbyprojekt** von Jayden — gebaut aus Spaß an
Lebenssimulatoren, mit eigenen Inhalten und eigenen Systemen statt Kopie.
Es wächst laufend weiter: neue Ereignisse, neue Systeme, neue Länder.

Viel Spaß beim Leben! 🍀
