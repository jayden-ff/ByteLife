# Länder, Abschlüsse, Umzug, Weltlage

Logik: `src/world` (Ort, Wirtschaft, Steuern), `src/life/world.ts` (Brücke für die Lebensmodule), `education.ts` (Bildungsweg), `character.ts` (Start), `relocation.ts` (Umzug), `weltlage.ts`. Zustand `state.extra.world` (Land, Region, Stadt, Abschlüsse, Aussehen).

Beträge in `schools`, `cars` und `jobs` sind Euro auf deutschem Niveau und werden umgerechnet. Studiengebühren in `universities` stehen in Landeswährung.

## Abschluss-Ids
`pflichtschule`, `mittlere_reife`, `fachhochschulreife`, `hochschulreife`, `ged`, `ausbildung`, `meister`, `associate`, `bachelor`, `master`, `staatsexamen`, `mba`, `jd`, `md`, `doktor`.
Ein Abschluss erfüllt auch seine `groups` (z. B. `hochschulreife` erfüllt `fachhochschulreife`). Auf der Figur stehen sie als Flags `qual:<id>`, dazu `country:DE`, `region:DE-BY`, `city:muenchen`, `citysize:metropole|grossstadt|mittelstadt|kleinstadt|dorf` und `field:<fach>`.

## Neues Land
Einträge in `countries`, `cities` (mindestens 8), `universities` (mindestens 8), `names`, `schools` (`systems` und `qualifications.names`), `justice`, `law`, `inheritance`, dazu in `de/housing.json` (`propertyTax`, `rateAdjust`, `countryLanguage`, `visa`), `de/politics.json` (`countries` oder `closed`), `de/military.json` und vier Ereignisse in `events-world` (Id mit Länderkürzel, `country`, Gewicht 4 oder 10).
- Bei niedrigen Löhnen beschreibt `priceIndex` den lokalen Warenkorb, sonst kann ein Medianverdiener nicht leben. `economy.test.ts` prüft das.
- Aufteilung der Abgaben: `SOCIAL` in `src/world/economy.ts`. Zentrale Prüfungen: `CENTRAL_EXAMS` in `education.ts`.
- Keine echten Logos (Markenrecht), `logo` bleibt leer.
- Vergleich aller Länder: `./bl sim laender`. Quellen und Annahmen zu den Zahlen: `docs/welt-quellen.md`, nur lesen, wenn Werte geändert werden.

## Weltlage (`weltlage.ts`, `weltlage.json`)
Etwa alle zehn Jahre verändert ein großes Ereignis für ein bis drei Jahre das ganze Spiel, nie zwei zugleich. Lesen mit `weltlage(state)`.
- Felder: `hint`, `end` (Lebenslauf), `short` (Hinweis, höchstens 30 Zeichen), `topic`, `years`, `weight`, `living` (Mehrkosten als Anteil), `cost` (fest, Euro), `jobs` (Faktor je Sektor, `*` für übrige), `salary`, `layoff`, `illness`, `noTravel`, `notIn`.
- Ereignisse in `events-weltlage` (`lage_*`): je Lage und Land genau ein Startereignis (Gewicht 5000) und mindestens zwei weitere (Gewicht 45).
- `ab`: zufällig erst ab diesem Kalenderjahr. `einmal`: Jahrhundertereignis (13 Stück, von Kernfusion bis zur Welt ohne Kaffee), Gewicht 0,013. Zusammen erlebt etwa jedes fünfte Leben eines, in einer Familie kommt jedes nur einmal vor. **Kommt ein neues dazu, alle Gewichte senken**, damit die Summe bei etwa 0,17 bleibt.
- `FEST` und `GASTGEBER` in `weltlage.ts`: Lagen, die es wirklich gab (Ölkrise 1973, Pandemie 2020, KI 2023, Weltturniere im Gastgeberland).

## Kalender und echte Geschehnisse (`zeit.ts`, `events-zeit`, `events-promi`)
Jedes Leben hat einen Jahrgang (`life.jahrgang`, 1950 bis `HEUTE` = 2026, wählbar beim neuen Leben, sonst gewürfelt), das Spieljahr ist `jahr(state)`. Ohne Angabe (Tests, Bots) beginnt ein Leben 2026. Ein Kind, das weiterspielt, lebt im selben Kalender weiter. Beträge gelten immer in heutiger Kaufkraft.
- Bedingung `jahr`: Zahl, Liste oder `{ min, max, alle }` (`alle: 4` = jedes vierte Jahr ab `min`). Bedingung `erlebt: "zeit_mond"`: Dieses Ereignis hat die Figur selbst erlebt.
- **Echte Geschichte** (`zeit_`): nur im echten Jahr. Gewicht 3000 für Jahrhundertmomente (Mondlandung, Mauerfall, 11. September), 60 bis 200 für den Rest, das ergibt 10 bis 30 %. Fakten prüfen. Tragödien sachlich und mitfühlend, keine Witze, keine absurden Antworten.
- **Zukunft**: erfunden, mit `min` und Gewicht um 0,5 (je Leben 5 bis 10 %). Feste Himmelstermine stimmen: Apophis 2029, Halley 2061, Sonnenfinsternis 2081.
- **Echte Menschen** (`promi_`, Politik in `zeit_`): Name leicht verändert, sodass man sie erkennt (Tayla Swiftly, IRunSpeed). Sie treten immer harmlos und sympathisch auf: nie 18+, keine Straftaten, keine Vorwürfe, keine erfundenen politischen Aussagen. Keine echten Marken. `jahr` begrenzt, wann es sie gibt. Gewicht um 0,35, in Summe etwa 20: Gut jedes zweite Leben trifft jemanden. **Kommen neue dazu, alle Gewichte senken.** Für Leben vor 2000 gibt es eigene (Elvis Pressluft, Beetles, Bob Rossi).
- **Kleine Katastrophen** (`kata_`, `events-katastrophe`): ohne Jahr, dürfen komisch sein, solange niemand stirbt. Gewicht um 0,25, etwa jedes vierte Leben erlebt eine. Große Katastrophen mit echten Opfern gehören zur echten Geschichte und bleiben ernst.
- **Technik zur rechten Zeit**: `epoche()` liest aus dem deutschen Text, ab wann er möglich ist (Handy 1997, Streaming 2009, KI 2022, genannte Jahreszahlen), und sperrt Ereignisse und Antworten davor. Neue Wörter in `EPOCHEN` ergänzen. Berufe: `JOB_AB` in `career.ts`, soziale Medien ab 2005, Samtly ab 2016.
