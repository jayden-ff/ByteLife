# Weltdaten (`src/content/world`)

Länder, Städte, Schulsysteme, Hochschulen, Autos und Namen. Gelesen von `src/world` (Wirtschaft, Ort, Abschlüsse) und `src/life/education.ts` (Bildungsweg). Alle Geldbeträge in `schools.json` und `cars.json` sowie Jobgehälter in `content/de/jobs.json` sind **Euro auf deutschem Niveau** und werden mit `localWage`, `localSalary` und `localPrice` auf Land und Stadt umgerechnet. Studiengebühren in `universities.json` stehen direkt in Landeswährung.

| Datei | Inhalt |
| --- | --- |
| `countries.json` | 11 Länder mit Währung, Lohn-, Preis-, Miet- und Autopreisniveau, Steuerkurve, Mindestlohn, Altersgrenzen, Regionen (Bundesländer, Kantone, US-Staaten …) mit Abweichungen (G8/G9, sechsjährige Grundschule, Staatssteuern, Mindestlöhne, gebührenfreies Studium in Schottland) |
| `cities.json` | 216 Städte mit Region, Einwohnern, Kosten- und Lohnfaktor |
| `schools.json` | Abschlüsse (länderübergreifende Ids mit Anzeigenamen je Land, ISCED-Stufe, Gruppen), Schulsysteme je Land, Ausbildungsberufe |
| `universities.json` | 25 Studienfächer (NC über `demand`), Hochschularten, 280 Hochschulen mit Prestige, Gebühren, Mindestnote, Zulassungsquote, SAT |
| `cars.json` | 29 Marken, 84 Modelle, Fahrzeugklassen mit Unterhalt |
| `names.json` | Vor- und Nachnamen je Land |

## Abschluss-Ids (für Jobs und Ereignisse)

`pflichtschule`, `mittlere_reife`, `fachhochschulreife`, `hochschulreife`, `ged`, `ausbildung`, `meister`, `associate`, `bachelor`, `master`, `staatsexamen`, `mba`, `jd`, `md`, `doktor`.
Ein Abschluss erfüllt auch seine `groups` (z. B. `hochschulreife` erfüllt `fachhochschulreife`). Auf der Figur stehen sie als Flags `qual:<id>`, dazu `country:DE`, `region:DE-BY`, `city:muenchen`, `citysize:metropole|grossstadt|mittelstadt|kleinstadt|dorf` und `field:<fach>`.

## Quellen und Lizenz

Die Werte sind von Hand zusammengestellte, gerundete Fakten (Stand etwa 2025) und eigene Schätzungen. Es wurden keine fremden Datensätze kopiert; aus dieser Umgebung waren offene Quellen wie GeoNames, World Bank oder Wikidata nicht erreichbar. Orientierung:

- Einwohner: amtliche Statistiken (Destatis, U.S. Census Bureau, ONS, INSEE, ISTAT, INE, CBS, GUS, TÜİK, Statistik Austria, BFS).
- Löhne, Preisniveau, Mindestlöhne, Abgaben: Eurostat (Preisniveauindizes), OECD (Taxing Wages), nationale Mindestlohngesetze.
- Schulsysteme und Abschlüsse: KMK (Deutschland), Eurydice (EU), ISCED 2011 (UNESCO).
- Studiengebühren: Angaben der Hochschulen bzw. Bundesländer für 2025/26, gerundet.
- Neuwagenpreise: Listenpreise der Hersteller in Deutschland, gerundet.

Namen von Hochschulen, Städten und Automarken sind Fakten. **Logos werden nicht eingebettet**: `logo` ist ein leerer Platzhalter, die Oberfläche zeigt Emojis. Wer echte Logos ergänzen will, braucht die Erlaubnis der Rechteinhaber.

## Annahmen (bitte prüfen)

- Lebenshaltung Einzelperson in Deutschland 15.000 € im Jahr (40 % Miete). Über dem Grundbedarf fließen 35 % des Nettos in den Lebensstil, darunter fällt nur die halbe Lücke an (WG, Wohngeld).
- Fach-NC = `demand` × `strictness` des Landes; Medizin mindestens 0,95.
- Schulformen nach Noten (Deutschland: Gymnasium ab Note 58/100, mit Elternwunsch ab 48 zu 40 %).
- Stipendien an teuren Privatunis zufällig 0 bis 70 % (+20 % bei sehr guten Noten).
