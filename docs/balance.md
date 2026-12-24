# Balance

`./bl sim [art] [anzahl]` druckt einen kurzen Bericht: `aktiv` (Standard), `krimi`, `ruhm`, `politik`, `sport`, `firma`, `laender`, `erfolge`. Ausführlich: `npm run sim`. Leitplanken stehen in `src/sim/*.test.ts` und laufen nur in der CI. Sie halten die Veröffentlichung nicht auf.

## Zielwerte (Bot „aktiv“, der alles optimiert)
- Vermögen beim Tod im Median 130.000 bis 270.000 €, 12 bis 20 % werden einmal Millionär, Lebensdauer um 77.
- Dynastie: Median unter 2 Mio. je Generation. Der Test schwankt, im Zweifel mit `SIM_N=120` gegen `main` vergleichen.
- Stand 2026-12-22, nach den Lebenswegen: Median 310.000 bis 360.000 € bei 60 bis 90 Leben, also über dem Ziel. Ursache sind die vielen Gewinne aus neuen Ereignissen (ohne sie 203.000 €), weil der Bot jeden früh anlegt. Danach alle neuen Gewinne um 35 % gekürzt, die Leitplanken in `src/sim` halten wieder. Neue Ereignisse deshalb sparsam mit `moneyLocal`, ab 10.000 € nur am Ende einer Geschichte.
- Stand 2026-12-23, `./bl sim aktiv 300` vor und nach den Antwort-Pools: 27 % und 27 % Millionäre, Median 349.000 und 319.000 €, Lebensdauer beide Male 77. Die Pools verschieben die Balance nicht. Neue Antworten bringen im Mittel weniger Geld als die ursprünglichen (rund 300 statt 550 € je Ereignis mit Geld), so soll es bleiben.
- Stand 2026-12-24: Lebensstil von 0,82 auf 0,84, weil 26 % der Leben Millionär wurden. Mit 320 aktiven Leben danach 20 % Millionäre, Median 271.000 €, Lebensdauer 78, im Minus 6 %. Leitplanken spielen jetzt 160 statt 80 Leben, damit sie nicht mehr vom Zufall rot werden.
- Stand 2026-12-24, nach Schönheits-OPs, Querereignissen und Wiedersehen: Lebensstil von 0,84 auf 0,85, weil die Leitplanke bei 160 Leben 29 % Millionäre zeigte. Mit 640 aktiven Leben (Seeds ab 5000 und ab 9000) waren es 24 %, Median rund 260.000 €, danach 22 % und 215.000 €. Zwei Blöcke zu 320 Leben lagen dabei bis zu 5 Punkte auseinander: kleine Änderungen nur mit mehreren Seed-Blöcken beurteilen.
- Kriminell um 225.000 €, Korruption lohnt im Mittel nicht. Vollzeit-Creator: 35 % erreichen 1 Mio. Follower, 2 % werden Superstar. Sport-Bot: 52 % Profi, 14 % erste Liga.

## Stellschrauben
- `finance.ts` Lebensstil (0,85), Pflege, Rente. `market.ts` Phasen (rund 5 % real). `career.ts` Beförderung und `switchCeiling`. `core/game.ts` Sterblichkeit.
- `fame.ts`: `viralChance`, Wachstum 0,018. `sport.ts`: Talentformel. `military.ts`: Deckel für die Beurteilung.

## Was schon schiefging
- Einnahmen direkt aufs Konto statt über Brutto ließen das Vermögen explodieren.
- Haushaltskosten vom Lebensstil abziehen: Median 560.000 €, 39 % Millionäre. Lebensstil 0,78 statt 0,82: Median +60 %.
- Kredite ohne `registerCommitment`: 37 % Zwangsversteigerungen.
- Schalter für den Wohn-Bot: `HOFF=all|rent|buy|move|eltern`.
