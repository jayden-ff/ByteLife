# Erfolge, Wochen-Challenges und Sammlung

Alles in `src/meta` ist unabhängig von der Oberfläche. Inhalte liegen als JSON in `src/content/de/`, die Logik prüft sie nach jedem Schritt.

| Datei | Aufgabe |
| --- | --- |
| `registry.ts` | Typen, Punkte je Seltenheit/Stufe, Register für Metriken, Prüfungen, Erfolge, Challenges, Alben |
| `conditions.ts` | Bedingungen auswerten (`testCondition`), prüfen (`validateCondition`), Fortschritt (`conditionProgress`) |
| `life-metrics.ts` | Alle Metriken und Prüfungen über ein Leben, Gedächtnis (`mem`) für Werte, die wieder verschwinden, Sammelalben |
| `achievements.ts` | `trackAchievements(state, content)`: neue Erfolge eintragen, Zeile im Lebenslauf |
| `challenges.ts` | Drei Challenges je Kalenderwoche (leicht, mittel, schwer), auf jedem Gerät gleich |
| `collection.ts` | Sammlung über alle Leben (localStorage `bytelife.collection.v1`, der alte Name bleibt wegen vorhandener Spielstände; steckt auch im Export): Erfolge, Alben, Challenges, Rekorde, Rang |

## Eigene Erfolge anlegen (z. B. für einen neuen Bereich)

1. Datei `src/content/de/achievements-<bereich>.json` anlegen. Sie wird automatisch geladen (`src/content/meta.ts`).

   ```json
   {
     "version": 1,
     "achievements": [
       { "id": "erster_auftritt", "category": "ruhm", "emoji": "🎤", "rarity": "bronze",
         "title": "Erster Auftritt", "description": "Zum ersten Mal auf einer Bühne gestanden.", "when": { "flag": "buehne" } }
     ]
   }
   ```

   Neue Kategorien kommen unter `"categories": [{ "id", "emoji", "title", "order" }]` in dieselbe Datei. Ids sind kleingeschrieben und nie übersetzt; doppelte Ids werfen beim Laden einen Fehler.
2. Braucht der Erfolg eine eigene Zahl, die Metrik im eigenen Modul anmelden. Direkt aus `src/meta/registry.ts` importieren, nicht aus `src/meta`, dann entsteht kein Import-Zyklus:

   ```ts
   import { registerMetric } from '../meta/registry';
   registerMetric('auftritte', (ctx) => peekStage(ctx.state)?.shows ?? 0, 'count');
   ```
3. `npm run i18n` ausführen und die englischen Texte in `src/content/en/achievements-<bereich>.json` füllen.
4. Mit `ACHSIM=100 npx vitest run src/sim/achievements-report.test.ts --silent=false` prüfen, wie oft Bot-Leben den Erfolg schaffen, und die Seltenheit danach wählen.

Seltenheit und Punkte: bronze 10, silber 25, gold 50, platin 100. Grobe Richtschnur aus der Simulation: bronze ab etwa 30 % der Bot-Leben, silber 8 bis 30 %, gold 1 bis 8 %, platin darunter oder nur mit gezieltem Spiel. `"secret": true` versteckt Titel und Beschreibung bis zum Freischalten.

## Bedingungen (`when`)

Alle Schlüssel eines Objekts müssen zutreffen.

- Metrik mit Zahl: mindestens dieser Wert, z. B. `{ "peakMoneyEur": 1000000 }`. Mit Spanne: `{ "age": { "min": 30, "max": 39 } }`.
- Prüfung mit Argument: z. B. `{ "flag": "promi" }`, `{ "qual": ["ausbildung", "meister"] }`, `{ "office": "praesident" }`, `{ "noFlag": "raucher" }`.
- `byAge: n`: nur bis einschließlich Alter n. `fromAge: n`: erst ab Alter n. `dead: true`: erst am Lebensende.
- `all: [...]`, `any: [...]`, `not: {...}` verschachteln Bedingungen.

Geldbeträge in Metriken mit `Eur` sind in Euro umgerechnet (Wechselkurs aus `countries.json`), damit Ziele in jedem Land gleich schwer sind. Die Liste aller Metriken und Prüfungen steht in `life-metrics.ts`; `validateCondition` (und damit `src/meta/__tests__/meta.test.ts`) meldet unbekannte Schlüssel.

## Wochen-Challenges

`src/content/de/challenges*.json` mit `{ id, level: "leicht" | "mittel" | "schwer", emoji, title, description, when }`. Jede Woche wird je Stufe eine gezogen; innerhalb eines Durchlaufs durch den Pool wiederholt sich keine. Challenges gelten für jedes Leben in der Woche, auch für ein neues. Punkte: 30, 60, 120, alle drei in einer Woche +50.

## Holzarten

`holz.ts` wählt am Lebensende eine von 18 Holzarten. Jede hat eine `score`-Funktion über die Metriken, die höchste gewinnt, Kiefer (30) ist der Normalfall. Gefundene Arten landen im Sammelalbum. Neue Art: Eintrag in `WOODS`, Form aus `TreePic.tsx`.

## Leben des Tages

`src/meta/tag.ts`: Aus der Nummer des Tages (23.12.2026 = 1, Ortszeit) folgen Seed, Land und Wohlstand der Familie, also auf jedem Gerät dieselbe Figur ab der Geburt. Das laufende Leben trägt die Nummer in `state.extra.tag`. Am Ende gibt es fünf Teile zu je höchstens 200 Punkten (Alter, Geld, Glück, Menschen, Erfolge), Formeln in `dailyResult`. Der erste Durchgang des Tages zählt.

Vergleich ohne Server: `encodeDaily` packt Punkte, Vermögen, Name und Jahresringe in einen Link (`#tag=…`), `decodeDaily` liest Link, Code oder ganzen Text. Ergebnisse und das geparkte normale Leben liegen in `src/app/daily-storage.ts`, die Ansicht in `src/ui/components/daily`. Startet man es aus einem laufenden Leben, wartet dieses und geht danach weiter (`restart` in `useGame.ts`). Ein neues Land in `countries.json` mischt die Reihenfolge der Tage neu.
