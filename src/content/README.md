# Inhalte (Daten)

Alle Spielinhalte liegen als JSON unter `src/content/<sprache>/`. `index.ts` baut daraus den Ereigniskatalog (geprüft mit `validateEvents`) und die Daten für das Lebensmodul (`src/life`). Das Ereignisformat steht auch in `src/core/README.md`.

## events.json
Ereignis: `{ id, title, text, conditions?, weight?, once?, choices?, outcomes? }`

- `conditions`: `minAge`, `maxAge`, `stats: { smarts: { min, max } }`, `money: { min, max }`, `flagsAll`, `flagsNone`, `inSchool`, `hasJob`
- `choices`: `[{ id?, label, conditions?, outcomes }]`. Ohne `choices` ist das Ereignis rein informativ und hat direkt `outcomes`.
- `outcomes`: `[{ chance, text, effects }]`. `chance` ist ein relatives Gewicht.
- `effects`: `stats: { happiness: 5 }` (Delta oder `[min, max]`), `money`, `setFlags`, `clearFlags`, `death`.
  Zusätzlich für Schule und Job: `grades` (Delta auf Schulnoten 0 bis 100), `jobPerformance` (Delta), `salaryPercent` (Gehalt in Prozent ändern).

Stats: `happiness`, `smarts`, `looks`, `health`, `fitness` (0 bis 100), `money` (frei).

## jobs.json
`requires.education` ist die Mindeststufe aus `education.json` → `levels` (Reihenfolge zählt). `stress` (1 bis 10) senkt jährlich Glück und Gesundheit.

## education.json
Nur noch die alten Bildungsstufen (`levels`) für Jobanforderungen. Schulformen, Abschlüsse und Hochschulen je Land liegen in `world/` (siehe `world/README.md`).

## names.json
Alt. Namen und Städte kommen jetzt aus `world/names.json` und `world/cities.json`.

## world/
Länder, Städte, Preise, Schulsysteme, Hochschulen, Autos, Namen. Siehe `world/README.md`.

Alle Texte sind eigene Inhalte.
