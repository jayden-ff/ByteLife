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
- Keine echten Kriege, Politiker oder Krankheiten.
