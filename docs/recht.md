# Akte, Kriminalität und Haft

## Akte (`src/life/law.ts`)
Unrecht, das der Figur passiert, liegt als Fall in der Akte, bis sie handelt oder die Frist abläuft. Zustand `life.law`, höchstens 5 offene Fälle. Lesen `lawCases(state)`, handeln `lawAction(state, content, caseId, 'sichern|klagen|vergleich|anzeigen|vergeben|ablegen')`.
- **Neuer Fall:** Effekt `"legalCase": "kaution"` in einem Ereignis (`events-law`, Ids `recht_*`).
- **Neue Fallart:** Eintrag in `law` → `kinds`: `claim` (Streitwert in Euro, mit `months` Monatsgehälter), `limit` (Frist aus `world/law.json`: `civil`, `injury`, `dismissal`), `crime` (0 nicht anzeigbar, 1 kleinere Tat, 2 Betrug), `against` (`person`, `firma`, `vermieter`, `unbekannt`, `klinik`, `finanzamt`, `stadt`), `evidence` (Start), `secure` und `secureCost`, `solvent` (Chance, dass sofort gezahlt wird). `clues` sind Spuren in alten Fällen.
- **Eigenes Unrecht:** Effekt `"legalWrong": "delle"`. In gut der Hälfte der Fälle kommt Jahre später Post vom Anwalt.
- Unbekannte Täter erst anzeigen, dann klagen. Beweise verblassen, im letzten Jahr fragt das Spiel genau einmal. Berufung einmal, im selben Jahr, ab 2.500 €.
- Die Klage ist die Szene `klage` in `scenes.json`. Kündigungen legen über `registerDismissalHook` selbst einen Fall an.
- Ansicht `tabs/CaseSection.tsx` im Bereich Ich, ohne Fall unsichtbar.
- Jayden hat entschieden: kein Bonus des Anwalts auf die Vergleichschance.

## Kriminalität
`crime.ts` (Taten, Planung, Unterwelt), `justice.ts` (Ermittlung, Verhör, Gericht, Strafmaß, Bewährung, Führungszeugnis, Schwarzgeld, Flucht ins Ausland), `prison.ts` (Haftalltag). Zustand `life.justice`, entsteht erst bei Kontakt.
- `crimes` → `crimes`: `{ id, category, name, emoji, desc, minAge, loot | lootSalary, success, skill, minStat?, caught, severity (1 bis 5), evidence: [min, max], plan?, crew?, minRep?, rep?, needsJob?, sectors?, needsBusiness?, requiresFlag?, hidden? }`. `hidden` steht nicht in der Liste und wird vom Code ausgelöst (Bestechung, Artenschmuggel, Raubkunst …).
- Strafrecht je Land in `world/justice.json`.
- Andere Systeme starten eine Ermittlung mit `openCase(…)`. `hasVisibleRecord` prüft das Führungszeugnis.
- Flags: `inHaft`, `gesucht`, `bewaehrung`, `vorbestraft` (sichtbarer Eintrag), `warVorbestraft`, `verraeter`, `unterwelt`, `pate`, `exil`.
- Beute und Schwarzgeld sind Landeswährung, `registerMoveHook` rechnet sie beim Umzug um.
- Balance: Kriminelle wurden anfangs Multimillionäre. Dagegen wirken Einziehung bei Urteil, Schwarzgeld-Verbrauch 45 % im Jahr und Haftkosten. Bericht: `./bl sim krimi`.
- Großer Coup (`coup.ts`, `coup.json`, ab 18): Einbruch als Szene in sieben Schritten. Ziel mit `minRep`, `base`, `loot`. Kontext `laerm` bringt Ermittler, `beute` hebt den Anteil. Zählt als Tat des Jahres (`tat`). Flag `coup_geschafft`.
- Fiese Taten gegen Personen (`untat.ts`): Gerücht, Diebstahl, Sabotage, Prügelei, Erpressung, tödliche „Unfälle“. Stehen an der Person hinter „Hinterhältig“, nie gegen eigene Kinder, Gewalt und Erpressung nur unter Erwachsenen. Flag `moerder`.
- Kriminelle Laufbahnen (`laufbahn.ts`, Inhalte `laufbahn.json`, Ereignisse `events-laufbahn`): zehn Wege (Hacker, Drogen, Diebe, Betrug, Schmuggel, Autos, Fälschen, Geldwäsche, Raub, Schattenwelt) mit je sechs Rängen. Zustand `life.bahn`, Ansicht `BahnSection.tsx` im Thema Risiko.
  - Jedes Jahr drei Aufträge. Es gibt keine feste Grenze, aber jeder weitere Auftrag im Jahr ist schwerer und riskanter (`done`). `BAHN_XP` sind die Schwellen der Ränge, ab 92 Können wartet auf dem höchsten Rang das große Finale.
  - Ein Auftrag ist die Szene `auftrag`. Fragen gelten für alle oder über `when.ctx.bahn` (Zahl `n` der Laufbahn). Kontext `laerm` bringt Ermittler, `beute` hebt den Anteil, `bonus` hebt die Chance in Punkten.
  - `spur` (0 bis 100) ist die Fährte des Ermittlers. Ab 90 droht am Jahresende eine Razzia. `streit` ist der Ärger mit dem Rivalen, ab 50 sinkt das Nebeneinkommen.
  - Neue Laufbahn: Eintrag in `bahnen` mit freier Nummer `n`, dazu `lauf_start_<id>` und `lauf_seite_<id>` (Ende `weg_seite_<id>` in `wege.json`).
  - Immer als Spielszene erzählen, nie als Anleitung: keine Rezepte, Mengen oder nachmachbaren Schritte.
