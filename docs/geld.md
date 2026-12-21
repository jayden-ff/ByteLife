# Geld, Firma, Wohnen, Berater, Erbe

## Regeln
- Geld im Spielstand ist Landeswährung. Beträge in Daten sind Euro auf deutschem Niveau, umgerechnet mit `localPrice`, `localWage`, `localSalary`. Anzeige: `formatMoney(wert, state)`.
- **Jeder Geldfluss gehört in die Jahresbilanz:** laufende Kosten mit `registerHouseholdCost(fn, key)`, direkte Kontobuchungen mit `book(state, key, betrag)`. Zeile dazu in `FinanceCard.tsx` (`lineInfo`), sonst landet sie unter „sonstiges“.
- Raten und Unterhalt zusätzlich mit `registerCommitment`, sonst zahlt niemand Kredite ab. Werte, die zum Vermögen zählen: `registerWealth`.
- Steuervorteile gehen mit `registerTaxRelief` direkt aufs Konto, nicht in den Lebensstil.
- Nebeneinkommen als Brutto in `life.ts` einrechnen, nie direkt aufs Konto, sonst explodiert das Vermögen.

## Module
- `finance.ts` Jahresbilanz und Lebensstil. `LIFESTYLES.normal` 0,82 ist kalibriert, nicht senken.
- `market.ts` Börse mit fünf Phasen: Rendite = `mean + beta · (Markt − Schnitt) + idio · Zufall`. `investing.ts` bündelt den Jahreslauf, `prompts.ts` stellt Geldfragen, `history.ts` liefert Graphen.
- `business*.ts` eigene Firma: `business.json` (Arten, Runden, Rollen), `events-business.json` (eigenes Format). `survivalChance` rechnet mit denselben Regeln wie das Spiel. `branch.ts` Branchenerfahrung.
- `housing.ts` und `housing.json`: Die passende Wohnung steckt im Grundbedarf, nur Abweichung kostet. Neue Mietstufen, Renovierungen und Schäden nur als JSON. `vermieter.ts`, `tenants.ts` und `landlord.json`: Mieter (Texte geschlechtsneutral). `relocation.ts`: Umzug, Ortswechsel immer über `applyMove`.
- `cars.ts` mit Modellen aus `world/cars.json`. `casino.ts` Glücksspiel.
- `advisors.ts` und `advisors.json`: sieben Berater in drei Stufen, `advisorTier(state, id)`, Flags `berater_<id>`, `registerCostFactor` für Rabatte. Anheuern zieht absichtlich keinen Zufall.
- `dynasty.ts` als Kind weiterspielen, `inheritance.ts` mit Steuersätzen in `world/inheritance.json`. Zustand `state.extra.dynasty`. Flags: `dynastie` (ab 2. Generation), `dynastie3`, `erbstreit`, `erbstueck`, `familienfirma`, `reicheFamilie`, `geerbt`. Ereignisse in `events-dynasty.json`.

## Felder
- `assets` → `investments`: `kind`, `mean` (reale Rendite), `beta`, `idio`, `buyFee`, `sector?`, `desc?`. Firmen und Coins sind erfunden.
- `business` → `types`: `startCost`, `profit`, `sd`, `beta`, `minSmarts?`, `qualificationsAny?`, `startup?`.
- `advisors`: `fees` je Stufe, `perks`, `scenes` (wo der Berater als Antwort auftaucht), `lines`, Wirkwerte je Stufe.

Jayden mag Graphen, Zahlen und Chancen, aber verständlich statt nerdig, und Entscheidungen statt Zusehen.
