# Geld, Firma, Wohnen, Autos, Berater

## Regeln
- Geld im Spielstand ist Landeswährung. Beträge in Daten sind Euro auf deutschem Niveau, umgerechnet mit `localPrice`, `localWage`, `localSalary`. Anzeige: `formatMoney(wert, state)`.
- **Jeder Geldfluss gehört in die Jahresbilanz:** laufende Kosten mit `registerHouseholdCost(fn, key)`, direkte Kontobuchungen mit `book(state, key, betrag)`. Zeile dazu in `FinanceCard.tsx` (`lineInfo`), sonst landet sie unter „sonstiges“.
- Raten und Unterhalt zusätzlich mit `registerCommitment`, sonst zahlt niemand Kredite ab. Werte, die zum Vermögen zählen: `registerWealth`.
- Steuervorteile gehen mit `registerTaxRelief` direkt aufs Konto, nicht in den Lebensstil.
- Nebeneinkommen als Brutto in `life.ts` einrechnen, nie direkt aufs Konto, sonst explodiert das Vermögen.

## Module
- `finance.ts` Jahresbilanz und Lebensstil. `LIFESTYLES.normal` 0,82 ist kalibriert, nicht senken.
- `market.ts` Börse mit fünf Phasen: Rendite = `mean + beta · (Markt − Schnitt) + idio · Zufall`. `investing.ts` bündelt den Jahreslauf, `prompts.ts` stellt Geldfragen, `history.ts` liefert Graphen.
- `business*.ts` eigene Firma, siehe unten. `survivalChance` und `forecast` rechnen mit denselben Regeln wie das Spiel. `branch.ts` Branchenerfahrung.
- `housing.ts` und `housing.json`: Die passende Wohnung steckt im Grundbedarf, nur Abweichung kostet. Neue Mietstufen, Renovierungen und Schäden nur als JSON. `vermieter.ts`, `tenants.ts` und `landlord.json`: Mieter (Texte geschlechtsneutral). `relocation.ts`: Umzug, Ortswechsel immer über `applyMove`.
- `cars.ts` mit Modellen aus `world/cars.json`. Automarken, Firmen und Produkte im Spiel sind immer erfunden, nie echte Namen. `refreshNames` frischt gespeicherte Namen beim Laden auf. `casino.ts` Glücksspiel.
- `advisors.ts` und `advisors.json`: sieben Berater in drei Stufen, `advisorTier(state, id)`, Flags `berater_<id>`, `registerCostFactor` für Rabatte. Anheuern zieht absichtlich keinen Zufall.

## Eigene Firma
Ablauf im Jahr: Plan (Preis und Menge je Angebot) → Personal passt sich an → Nachfrage würfelt → verkauft, Reste oder ausverkauft → Rivalen ziehen.
- `business.ts` Kernmodell (`simulateYear`), `business-market.ts` Angebote, Trends, Rivalen (rein rechnerisch), `business-moves.ts` alles, was du als Chef entscheidest: `planView`/`setPlan`, `companyMove` (Entwickeln, Marktforschung, Angreifen, Aufkaufen, schmutzige Tricks …), Jahresziele. `business-year.ts` Jahreslauf und Chef-Aktionen, dazu `-team`, `-finance`, `-events`.
- **Trubel statt Aktionslimit** (`strain`, 0 bis 100): Alles geht jederzeit und beliebig oft (Jayden mag keine begrenzten Aktionen, also nie wieder ein Kontingent oder „dieses Jahr schon gemacht“). Jeder Zug bringt Trubel (`load`, verrechnet in `troubleOf`), ab 30 droht nach jedem Zug sofort ein Zwischenfall (`incidentRisk`, `stir`), über `CALM` (25) leiden Tempo und Qualität (`chaos`). Zum Jahreswechsel bleibt gut die Hälfte. Wiederholungen im selben Jahr wirken halb so stark (`fade`). Neue Aktionen immer mit `load`: klein 7 bis 13, groß 20, Ausbau über 30.
- Nächstes Jahr steht im Trend schon fest (`next`), die Oberfläche darf nur `est` und `err` zeigen. Prognosen vorher mit `blurFuture` verwischen.
- Ohne Plan (`planned` falsch) schätzt das Team mit Fehler (`planSlop`). Bots planen nie, `DEMAND_SCALE` ist darauf geeicht: nach Änderungen `./bl sim firma`.
- Ausschnitt der Firma nie direkt lesen, sondern `withMarket(state, def, b)`: alte Stände haben noch keinen Markt.
- Neue Firmenart: `types`, mindestens fünf `offers`, eine Liste in `rivals`.
- Neues Angebot: Eintrag in `business.json` → `offers` (`type`, `price` je Stück, `per` Mehrzahl, `swing` 0,05 ruhig bis 0,48 wild, `minQuality?`). Rivalennamen in `rivals`.
- `events-business.json` (eigenes Format): Platzhalter `{firma} {betrag} {key} {rivale} {angebot}`. Bedingungen zum Markt: `soldOut`, `leftover`, `hot`, `minRival`, `minStrain`, `minShare`, `minOffers`. Wirkungen: `fresh`, `rival`, `strain`, `price`, `next` (Fortsetzung im nächsten Jahr, dort `when.chain`). Zwischenfälle haben `when.incident` und Ids mit `zf_`, sie kommen nur nach Zügen.
- Besonderes für die Lebensbilanz: `highlightsOf` in `business.ts`.

### Großes Kapital, Investoren, Holding
Daten in `firma.json` (Größenstufen, Weichen, Großprojekte, Auslandsmärkte, Klauseln, Fonds), geladen von `business-data.ts`. Dort sammelt `modsOf(b)` alle dauerhaften Wirkungen aus Weichen, Projekten, Ausland und Woche: neue Wirkungen immer dort eintragen, nie einzeln verrechnen.
- **Bauphase** (`business-build.ts`): Arten mit `build` in `business.json` verkaufen erst, wenn alle Etappen stehen (`b.build`). Rückschlag kostet ein Drittel, danach klappt es eher. Zu wenig Kasse heißt Baustopp, nie Pleite. `heavy` ist Großes Geld mit Geldmix (`mixOptions` in `business-capital.ts`: eigenes Geld, Partner, Bank, Förderung, je nach Gründerruf), `vc` sind Startups, deren Runden die Etappen bezahlen. `capitalNeed` enthält die laufenden Kosten der Bauzeit.
- **Finanzierung** (`business-funding.ts`): Ein gelungener Pitch legt Angebote mehrerer Fonds auf den Tisch (`b.talks`), Geld fließt erst mit `signSheet`. Jeder Verhandlungszug kostet bei einem Nein Geduld, zum Jahreswechsel verfällt alles. Klauseln wirken beim Verkauf (`saleShare`), bei der nächsten Runde (`schutz`) und als Veto (`vetoBlock`). Beirat: `b.board.trust`, unter 25 ohne eigene Mehrheit droht der Rauswurf. Bots nehmen `bestSheet`.
- **Gründerwoche** (`business-grind.ts`): zehn Blöcke zu zehn Stunden, neben dem Job drei. Ab 70 Stunden zahlt die Figur mit Gesundheit, Glück und Nähe (`weekToll`). `insight` (Kundenwissen) verrät früh, ob die Idee ankommt, und macht den Pivot sicherer.
- **Ausbau** (`business-strategy.ts`): Weichen öffnen sich mit der Größenstufe (`stageOf`, einmal erreicht bleibt sie), Großprojekte laufen in Etappen wie der Bau.
- **Holding**: `life.business` ist die Firma, die du selbst führst, `life.firms` sind die übrigen (höchstens 6 zusammen, nur mit Geschäftsführung). Wer über alle Firmen rechnet, nimmt `allFirms(state)`.
- Ereignisse dazu: Bedingungen `phase` (`bau` nur im Bau, `immer` beides, ohne Angabe nur nach der Eröffnung), `vc`, `heavy`, `minStage`, `maxStage`, `maxYears`, `project`, `hasBoard`, `minTrust`, `maxTrust`, `minHours`, `minRegions`, `holding`, `pivoted`, `crowd`. Wirkungen `trust`, `insight`, `fit`, `build`, `calmNow`, `give`. Beträge auch als `start`, `site`, `value`.
- Eichen: `TYPEN=hotel,airline JAHRE=15 ./bl sim firma`, mit `VC=1` samt Finanzierungsrunden.

## Felder
- `assets` → `investments`: `kind`, `mean` (reale Rendite), `beta`, `idio`, `buyFee`, `sector?`, `desc?`. Firmen und Coins sind erfunden.
- `business` → `types`: `startCost`, `profit`, `sd`, `beta`, `minSmarts?`, `qualificationsAny?`, `waste` (Verlust bei Resten). `offers`, `rivals` siehe oben.
- `advisors`: `fees` je Stufe, `perks`, `scenes` (wo der Berater als Antwort auftaucht), `lines`, Wirkwerte je Stufe.

Jayden mag Graphen, Zahlen und Chancen, aber verständlich statt nerdig, und Entscheidungen statt Zusehen.
