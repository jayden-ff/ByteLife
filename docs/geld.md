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
- Neues Angebot: Eintrag in `business.json` → `offers` (`type`, `price` je Stück, `per` Mehrzahl, `swing` 0,05 ruhig bis 0,48 wild, `minQuality?`). Rivalennamen in `rivals`.
- `events-business.json` (eigenes Format): Platzhalter `{firma} {betrag} {key} {rivale} {angebot}`. Bedingungen zum Markt: `soldOut`, `leftover`, `hot`, `minRival`, `minStrain`, `minShare`, `minOffers`. Wirkungen: `fresh`, `rival`, `strain`, `price`, `next` (Fortsetzung im nächsten Jahr, dort `when.chain`). Zwischenfälle haben `when.incident` und Ids mit `zf_`, sie kommen nur nach Zügen.
- Besonderes für die Lebensbilanz: `highlightsOf` in `business.ts`.

## Felder
- `assets` → `investments`: `kind`, `mean` (reale Rendite), `beta`, `idio`, `buyFee`, `sector?`, `desc?`. Firmen und Coins sind erfunden.
- `business` → `types`: `startCost`, `profit`, `sd`, `beta`, `minSmarts?`, `qualificationsAny?`, `waste` (Verlust bei Resten). `offers`, `rivals` siehe oben.
- `advisors`: `fees` je Stufe, `perks`, `scenes` (wo der Berater als Antwort auftaucht), `lines`, Wirkwerte je Stufe.

Jayden mag Graphen, Zahlen und Chancen, aber verständlich statt nerdig, und Entscheidungen statt Zusehen.
