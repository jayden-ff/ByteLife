# Inhalte (Daten)

Alle Spielinhalte liegen als JSON unter `src/content/<sprache>/`. `index.ts` baut daraus den Ereigniskatalog (geprüft mit `validateEvents`) und die Daten für das Lebensmodul (`src/life`). Das Ereignisformat steht auch in `src/core/README.md`.

## Ereignisse
`events.json` (Kindheit, Schule, Alltag), `events-job.json` (berufsabhängig), `events-people.json` (Familie, Freunde, Partner, Kinder), `events-misc.json` (Wohnort, Gesundheit, Sucht, Haft, Alter), `events-social.json` (Freunde, Kollegen, lustige und situative Ereignisse), `events-crime.json` (Ermittlungen, Unterwelt, Haft, Bewährung), `events-sport.json` (Jugend- und Profisport), `events-military.json` (Wehrdienst, Truppe, Veteranen), `events-chains.json` (Ketten über mehrere Jahre, siehe unten), `events-germany.json` (Deutschland-Alltag: Bahn, Festival, Fußballverein, Urlaub mit Freunden, nur mit `country: ["DE"]`), `events-world.json` (je vier Ereignisse für die 22 anderen Länder, Id mit Länderkürzel, z. B. `jp_hanami`; Gewicht 4, bei kurzen Altersfenstern 10, damit man pro Leben etwa vier davon erlebt), `events-law.json` (Unrecht, das in der Akte landet, siehe `law.json`), `events-weltlage.json` (Weltlagen). Jedes Ereignis mit Auswahl hat mindestens drei Antworten.

Ereignis: `{ id, title, text, emoji?, conditions?, weight?, once?, cooldown?, subject?, choices?, outcomes? }`

- `weight: 0` heißt: kommt nur als Folgeereignis (`followUp`), nie zufällig.
- `cooldown`: frühestens nach so vielen Jahren wieder (statt `once`).
- `subject`: eine beteiligte Person. Vorhandene Person `{ role: "freund", minBond: 40 }`, mehrere Rollen `{ roles: ["kollege", "chef"] }` oder neue Person `{ new: "bekannt", ageRange: [-5, 10] }`. Weitere Felder: `origin`, `maxBond`, `minAge`, `maxAge`, `gender: "partner"`.
- `choices`: `[{ id?, label, conditions?, outcomes }]`. Ohne `choices` hat das Ereignis direkt `outcomes`.
- `outcomes`: `[{ chance, text, effects }]`. `chance` ist ein relatives Gewicht.

### Ketten (`events-chains.json`)
Eine Kette erzählt eine Geschichte in 3 bis 5 Ereignissen über mehrere Jahre. `src/content/chains.test.ts` prüft diese Regeln:
- Genau ein Auslöser mit `weight > 0`, alle weiteren Schritte `weight: 0`. Alle Schritte `once`, so kommt keiner doppelt.
- Der Auslöser setzt das Flag `kette_<name>` nur, wenn es weitergeht (`followUp` mit `keepSubject`). Jeder letzte Schritt löscht es wieder.
- Folgeschritte verlangen das Flag, `subjectAlive: true` und nicht `inHaft`. Fehlt etwas davon, endet die Kette still.
- Eine neue Person (`subject.new`) bleibt nur mit `subjectRole` über das Jahr hinaus im Spiel, sonst findet `keepSubject` niemanden.
- Ketten: `geheimnis_*` (Jugendgeheimnis, mit einem Freund), `rivale_*` (Rivalität ab der Schule), `erbe_*` (Erbschaftsstreit mit Schwester oder Bruder, nach dem Flag `geerbt`, nicht in der Dynastie). `erbe_geklaert` heißt: Der Streit ums Erbe ist erledigt, auch für das Einzel-Ereignis `erbe_streit`.

### Bedingungen
Kern: `minAge`, `maxAge`, `stats`, `money`, `flagsAll`, `flagsAny`, `flagsNone`, `inSchool`, `hasJob`.
Lebensmodul: `job` (Job-Ids), `sector`, `jobLevel {min,max}`, `jobYears`, `performance`, `sideJob`, `retired`, `everJob`, `country`, `minIsced`, `qual`, `hasRole`, `hasPartner`, `married`, `children`, `youngestChild`, `subjectBond`, `subjectAlive` (beteiligte Person lebt und ist noch im Leben der Figur), `familyWealth`, `vars: { ruf: { min: 2 } }`, `gender`.
Kriminalität: `underworld {min,max}` (Ruf in der Unterwelt 0 bis 100), `wanted {min,max}` (Fahndungsstufe 0 bis 5), `openCase` (laufende Ermittlung), `inOrg` (Mitglied einer Organisation), `record` (Eintrag im Führungszeugnis).
Ruhm: `fame {min,max}` (Bekanntheit 0 bis 100, auch durch Beruf, Politik oder Sport).
Sport: `sport: { stage?: ["jugend","amateur","profi","ende"], pro?, tier?: {min,max}, sports?: [ids], kind?: "team"|"solo", injured?, national? }`.
Militär: `militaer: { active?, service?: ["wehrdienst","zeit","beruf","zivildienst"], track?: [ids], branch?: [ids], rank?: {min,max}, veteran?, study? }`.
Wohnen: `rents` (wohnt zur Miete, nicht bei den Eltern).

### Effekte
Kern: `stats` (Delta oder `[min, max]`), `money`, `setFlags`, `clearFlags`, `death`, `followUp: { event, inYears, keepSubject? }`.
Lebensmodul: `grades`, `jobPerformance`, `salaryPercent`, `salaryBonus` (Monatsgehälter), `moneyLocal` (deutsche Euro, regional umgerechnet; in Ereignissen immer statt `money` nehmen, Beträge im Text als `{€50}`), `moneyPercent`, `promote`, `fire`, `bond`, `bondAll`, `subjectRole`, `subjectLeaves`, `subjectDies`, `breakUp`, `addPerson`, `vars` (Zähler addieren), `jail` (Jahre), `scene` (öffnet eine Szene: `{ kind: "party" }`, siehe `scenes.json`), `jobOffer` (`{ sector: "subject" | "current" | <sektor>, jobs?, levelUp?, salary? }`: Jobangebot ohne Bewerbungsgespräch, ein Jahr gültig).
Ruhm: `fame` (Bekanntheit addieren), `followersPct` (Follower aller Accounts in Prozent), `image` (Ansehen addieren, nur wenn es schon Ruhm-Daten gibt).
Sport: `sport: { form?, skill?, offers?: n, quit?, ban?: Jahre }` (Zahl oder `[min, max]`). Militär: `militaer: { merit?, medal?: id, mission?: true, promote?: true, ptbs?: true }` (`promote` befördert höchstens ein Jahr früher, nicht ohne Beurteilung).
Kriminalität: `underworld` (Ruf addieren), `heat` (Fahndungsdruck), `evidence` (Beweislage aller offenen Akten), `investigate` (`{ crime, evidence? }`: Ermittlung starten), `arrest` (Festnahme wegen der stärksten Akte, öffnet das Verhör), `closeCases`, `joinOrg` (Id oder `true`), `leaveOrg`.
Recht: `legalCase` (Fallart aus `law.json` oder `{ kind, secured?: true, claim?: Euro, claimPercent? }`) legt einen Fall in die Akte. `claimPercent` nimmt den Anteil vom Guthaben, deshalb vor `moneyPercent` und vor `fire` schreiben. `legalWrong` (Id aus `law.json`, Liste `wrongs`) merkt sich ein Unrecht der Figur. In gut der Hälfte der Fälle kommt Jahre später Post vom Anwalt.

### Platzhalter in Texten
`{name}` `{voll}` `{rolle}` `{Rolle}` `{sie}` `{Sie}` `{ihr}` `{ihre}` `{beruf}` der beteiligten Person, `{partner}`, `{job}`, `{firma}`, `{stadt}`. Geschlechtsformen: `{g:weiblich|männlich}` für die Spielfigur, `{s:weiblich|männlich}` für die beteiligte Person.

## jobs.json
Berufe mit `sector`, `requires` (Abschlüsse `qualificationsAny`, Fächer `fields`, `minIsced`, `cleanRecord`, Alter, Flags), `selectivity` (Grundchance einer Bewerbung), `stress` (1 bis 10), `skills` (Gewichtung der Werte) und `levels` (Karrierestufen mit Titel, deutschem Euro-Grundgehalt, Mindestjahren und optionalem Abschluss). Gehälter werden über die Welt regional umgerechnet. `sideJobs` sind Nebenjobs ab 13.

`categories` ordnet die Sektoren in Berufsfelder (Reiter im Karriere-Menü): `{ id, name, emoji, sectors }`.

## scenes.json
Interaktive Szenen, Frage für Frage: `interview` (Bewerbungsgespräch), `date`, `raise` (Gehaltsgespräch), `court` (Gericht, mit Deal-Angebot), `verhoer` (Verhör nach einer Festnahme), `anhoerung` (Anhörung zur vorzeitigen Entlassung), `license` (Führerscheinprüfung), `party`, `escape` (Ausbruch). Logik in `src/life/scenes.ts`.

- Szene: `{ kind, flow: [[stepId, ...], ...] }`. Pro Slot im `flow` wird eine Frage gezogen; Fragen mit passendem `sector` oder `jobs` kommen viermal so oft.
- Frage: `{ id, text, mood?, when?, sector?, jobs?, show?, choices }`. `when` filtert wie Bedingungen (Alter, Werte, Sektor, Flags, `countries` für Länder, `ctx` für Szenenwerte wie `level` beim Gespräch oder `olderBy` beim Date). `show: 4` zieht aus einem größeren Antwort-Pool vier zufällige Antworten in zufälliger Reihenfolge.
- Gegen Wiederholungen: Die letzten etwa drei Szenen je Art merkt sich das Spiel (`life.sceneSeen`); diese Fragen kommen nur noch mit 8 % des normalen Gewichts dran. Beim Date stehen Branche (`sector`) und Beruf des Gegenübers im Kontext, `when.sectors` bezieht sich dort also auf das Date.
- Antwort: `{ label, score, when?, check?: { stat, min }, chance?, pass?, fail?, reply, replyFail?, cost?, stats?, statsFail?, ctx?, ctxFail?, end?, endFail? }`. `check` würfelt gegen einen Wert (Chance 0,5 + (Wert − min)/50, begrenzt auf 8 bis 92 %), `chance` ist reines Glück. Bei Erfolg zählt `pass` statt `score`, sonst `fail`.
- Die Summe der Punkte ergibt die Leistung (0 bis 1); jede Szenenart rechnet sie in ihre Erfolgschance um. `ctx` sammelt Folgen (z. B. `salary` beim Gespräch, `hangover` auf der Party).
- Platzhalter: `{sprecher}`, `{stelle}`, `{firma}`, `{tat}`, `{gericht}`, `{anstalt}`, `{beruf}` (Beruf des Dates) und alle Ereignis-Platzhalter.

## law.json
Fallarten für die Akte (`src/life/law.ts`): `claim` (Streitwert in deutschen Euro, mit `months` in Monatsgehältern), `limit` (welche Frist aus `world/law.json` gilt: `civil`, `injury`, `dismissal`), `crime` (0 nicht anzeigbar, 1 kleinere Tat, 2 Betrug und Ähnliches), `against` (`person`, `firma`, `vermieter`, `unbekannt`), `evidence` (Beweislage am Anfang), `secure` und `secureCost` (Beweise sichern), `solvent` (Chance, dass die Gegenseite sofort zahlt). `clues` sind neue Spuren in alten Fällen. Die Verhandlung ist die Szene `klage` in `scenes.json`; dort gibt es zusätzlich `{gegner}` und `{streitwert}` und im `ctx` den Bereich (`jugend`, `arbeit`, `wohnen`, `geld`). Mit `against` `klinik`, `finanzamt` oder `stadt` bekommt die Gegenseite den Namen der Stadt.

## weltlage.json
Weltlagen (`src/life/weltlage.ts`): Etwa alle zehn Jahre verändert ein großes Ereignis für ein bis drei Jahre das ganze Spiel, nie zwei zugleich. Zustand in `life.weltlage`, lesen mit `weltlage(state)`.
- Felder: `hint` und `end` (Lebenslauf), `short` (Hinweis auf der Hauptansicht, höchstens etwa 30 Zeichen) und `topic` (wohin er führt), `years` (Dauer), `weight`, `living` (Mehrkosten als Anteil der Lebenshaltung), `cost` (feste Mehrkosten in deutschen Euro), `jobs` (Faktor auf Bewerbungen je Sektor, `*` für alle übrigen), `salary` (Gehaltsplus in Prozent pro Jahr), `layoff` (Risiko pro Jahr, die Stelle zu verlieren), `illness` (Risiko, krank zu werden), `noTravel` (sperrt Reisen über `travelBlock` in `hooks.ts`), `notIn` (Länder ohne diese Lage).
- Ereignisse dazu in `events-weltlage.json` (Ids `lage_*`), Bedingung `weltlage: "ki"` oder `{ "id": "ki", "first": true }` für das erste Jahr. Jede Lage braucht in jedem Land genau ein Startereignis (Gewicht 5000) und mindestens zwei weitere (Gewicht 45). Die Naturkatastrophe hat vier Startereignisse je nach Land. Geprüft in `weltlage.test.ts`.
- Keine echten Kriege, Politiker oder Krankheiten.

## reisen.json und Lebensziele
- `reisen.json`: `regions` (gleiche Region = günstig) und `events` je Land: Ids der Ereignisse, die auf einer Reise dorthin passen. Sie müssen ohne Schule, Job oder eigene Wohnung im Land funktionieren. Eigene Reise-Ereignisse stehen mit `weight: 0` in `events-reisen.json`. Logik: `src/life/reisen.ts`.
- Lebensziele stehen als Code in `src/life/ziele.ts` (`GOALS`: Fortschritt und nächster Schritt, höchstens 31 Zeichen).

## Familie und Haustiere
- `events-familie.json`: Sorgerecht (`sorge_*`, beginnt nach einer Trennung mit minderjährigen Kindern über `breakUp`) und Testament. Wirkungen `custody` (`ich`, `ex`, `beide`, `gericht`), `testament` (`gleich` oder `subject`), Bedingung `custody` (Wert oder true). Logik: `src/life/familie.ts`, Verteilung des Nachlasses in `estatePlan` (`dynasty.ts`).
- `haustiere.json`: Arten (Preis, Kosten im Jahr, Lebenserwartung, Glück), Eigenarten mit Sätzen für den Lebenslauf, Namen, Tricks. `events-tiere.json` (`tier_*`): Bedingung `pet` (true, false oder Arten), Platzhalter `{tier}`, Wirkungen `pet` (neues Tier), `petBond`, `petGone`. Logik: `src/life/haustiere.ts`.

## employers.json
Fiktive Arbeitgeber mit Emoji als Logo-Slot, Branche, Ansehen 1 bis 5 und optional `jobs` (nur diese Berufe). Keine echten Firmennamen oder Logos.

## fields.json
Studien- und Ausbildungsfächer. Die Welt nutzt die Ids als `qualifications[].field`.

## diseases.json, crimes.json, hobbies.json, assets.json
Krankheiten (Grundrisiko, Altersverdopplung, Risikofaktoren, Behandlung), Straftaten (siehe unten), Hobbys (Werte, Kosten, Talent ab Können 70), Autoklassen, Immobilien, Geldanlagen und Kreditbedingungen. Preise sind deutsche Euro und werden regional umgerechnet.

### assets.json: Geldanlagen und Firmen
- `investments`: `kind` (cash, bond, fund, stock, gold, crypto), `mean` (erwartete reale Rendite pro Jahr), `beta` (wie stark die Anlage dem Markt folgt, 1 = wie der Markt, negativ = gegenläufig), `idio` (eigene Schwankung), `buyFee` (Kaufgebühr als Anteil), optional `sector` und `desc`. Die Jahresrendite ist `mean + beta * (Marktrendite - Marktschnitt) + idio * Zufall`, die Marktrendite kommt aus den Marktphasen in `src/life/market.ts`. Firmen und Coins sind erfunden.
- `businesses`: eigene Firmen mit `startCost`, typischem Jahresgewinn `profit` bei mittlerer Qualität, Schwankung `sd`, Konjunkturabhängigkeit `beta`, optional `minSmarts`, `qualificationsAny` und `startup` (verbrennt erst Geld, baut Traktion auf). Logik in `src/life/business.ts`.
- Geld-Entscheidungen im Jahreslauf (Crash, Hype, heißer Tipp, Startup-Beteiligung, Bankberater, Mieter, Sanierung, Firmenmomente) stehen in `src/life/prompts.ts`, weil sie mit echten Depot- und Firmenbeträgen rechnen.

### hobbies.json: Hobbys mit Stufen
- `levels`: Stufen nach Können (Neuling bis Meister). Je Hobby `category` (für Zufallsmomente in `moments`), `perks` (health, grades, dating, renovierung, sprache, politik, kochen), `sector` (Kontakte für Bewerbungen ab Fortgeschritten), `compete` (Wettbewerb ab Fortgeschritten, `prize` in Euro) und `income` (Nebeneinkommen ab Könner, `base` = Euro pro Jahr als Meister, zählt als Brutto). Logik in `src/life/hobbies.ts`.

### advisors.json: Berater
- `advisors`: `{ id, emoji, name, minAge, fees: [Stufe 1, 2, 3] (Euro pro Jahr), tiers, pitch, perks, scenes, lines }` plus Wirkwerte je Stufe (`relief`, `returnBonus`, `buyDiscount`, `rentBonus`, `health`). `scenes` nennt Szenenarten, in denen der Berater als eigene Antwort auftaucht; `lines` enthält die Antworten je Art (`{berater}` = Name). Angestellte Berater setzen das Flag `berater_<id>`, nutzbar in Ereignissen und Szenen-Antworten.
- `lawsuits`: Anlässe für die Klage-Entscheidung. Logik und Steuerprüfung/Klage in `src/life/advisors.ts`.

### fame.json: Ruhm und Social Media
- `platforms` (Reichweite `discovery`, `virality`, `decay` ohne Posts, `sponsor`, `ads` Werbegeld je Follower, `risk`, `market` Sättigung), `tiers` (Stufen nach Bekanntheit), `posts` (`fit` je Plattform, `skills`, `virality`, `risk`, `image`, `engagement`, `cost`, `needs`, Texte `texts`/`viral`/`flop` mit `{likes}`), `brands` (Werbepartner, `dubious` kostet Ansehen), `jobFame` und `flagFame` (Bekanntheit durch Beruf oder Flags), `moments` (Entscheidungen wie Shitstorm, Paparazzi, Talkshow: `when`, `options` mit `check`, `adv` für Berater, `fx`).
- Logik: `src/life/fame.ts` (Posten, Deals, Jahreslauf), `src/life/fame-state.ts` (Daten, Bekanntheit), `src/life/fame-moments.ts` (Entscheidungen). Andere Module melden Bekanntheit über `registerFameSource` (hooks.ts) und lesen sie mit `fameScore`.
- Flags für andere Module: `creator`, `viral`, `follower_100k`, `follower_1m`, `verifiziert`, `promi`, `superstar`, `sponsor`, `skandal`, `ruhm_preis`.

### sport.json: Leistungssport
- `sports`: `{ id, name, emoji, kind: team|solo, pay (Gehaltsfaktor), injury (Verletzungsfaktor), minPro, peak, retire, hobby?, skills, popularity je Region }`. `tiers` je Art (Amateurliga bis Spitzenklub, Stärke `level` und Grundgehalt in Euro). `clubs` sind erfundene Vereinsnamen je Region, `injuries` (Ausfall, Stärkeverlust, Karriereende-Risiko, `severe` öffnet ab 18 eine Entscheidung), `competitions` (Namen der Wettbewerbe), `scenes` (Probetraining, Finale).
- Talent je Sportart wird beim ersten Probetraining gezogen (rechtsschief, Sterne 1 bis 5). Die Stärke wächst bis zum Talent (plus Extra-Training und Internat), Profiangebote kommen ab Stärke ≈ Stufe 1. Logik in `src/life/sport.ts`, Job-Id `profisport` (eigene Laufbahn über `registerOwnCareer`).
- Flags: `sportverein`, `sport_profi`, `sport_star`, `sport_nationalteam`, `sport_jugendnational`, `sport_titel`, `sport_weltmeister`, `sport_gold`, `sport_medaille_weltspiele`, `sport_verletzung_karriereende`, `doping`, `ex_profi`, `trainerschein`. Kassenbuch: `sport`.

### military.json: Wehrpflicht und Militär
- `countries` je Land: `force`, `mode` (`pflicht`, `fragebogen`, `freiwillig`, `registrierung`, `los`), `genders`, `months`, `pay` (Faktor auf 2.600 € Wehrsold im Monat), `civil` (Ersatzdienst), `deferMax`, `buyout`, `lottery`, `partTime`, `ersatz` (Abgabe wie in der Schweiz), `exemptFlags`, `short` (freiwilliger Kurzdienst), `info` (Text im Reiter). Stand Dezember 2026, Quellen: Bundesregierung/BMVg (Wehrdienst-Modernisierungsgesetz: Fragebogen für Männer ab 2026, Dienst freiwillig), französischer Service national (Ankündigung August 2026), Länderseiten der Streitkräfte.
- `branches` (Teilstreitkräfte, `hidden` für Spezialkräfte), `tracks` (Mannschaften 4, Unteroffiziere 8, Offiziere 13 Jahre), `ranks` je Laufbahn (Sold in Euro, Mindestjahre, Beurteilung, Chance, nötiger Lehrgang, Marine- und Sanitätsnamen), `missions` (Gefahr 0 bis 5, steuerfreie Zulage), `medals` (Orden und Abzeichen), `courses`, `studyFields`, `scenes` (Auswahlverfahren, Einsatz).
- Logik in `src/life/military.ts`, Job-Ids `militaer` und `zivildienst`. Flags: `soldat`, `gedient`, `veteran`, `reservist`, `einsatz`, `orden_tapferkeit`, `offizier`, `general`, `spezialkraefte`, `ptbs`, `pilotenschein`, `sanitaeter`, `it_sicherheit`, `militaer_studium`, `zivildienst`, `fuehrerschein`. Kassenbuch: `militaer` (Zulagen, Übergangsbeihilfe), `wehrersatz`.

### crimes.json: Kriminalität
- `crimes`: `{ id, category, name, emoji, desc, minAge, loot | lootSalary, success, skill, minStat?, caught, severity (1 bis 5), evidence: [min, max], plan?, crew?, minRep?, rep?, needsJob?, sectors?, needsBusiness?, requiresFlag?, hidden? }`. `hidden` taucht nicht in der Liste auf (z. B. `bestechung`, `vorteilsnahme` für die Politik).
- `categories` (mit `flagrant`: Anteil der Entdeckungen auf frischer Tat), `organizations` (Gruppen der Unterwelt mit ihren Taten), `ranks` (Rang, nötiger Ruf, Jahreseinkommen in deutschen Euro), `factions` (Gruppen in der Haft).
- Logik: `src/life/crime.ts` (Taten, Planung, Unterwelt), `src/life/justice.ts` (Ermittlung, Verhör, Gericht, Strafmaß, Bewährung, Führungszeugnis, Schwarzgeld), `src/life/prison.ts` (Haftalltag). Strafrecht je Land in `world/justice.json`.
- Flags für andere Module: `inHaft`, `gesucht`, `bewaehrung`, `vorbestraft` (sichtbarer Eintrag), `warVorbestraft`, `verraeter`, `unterwelt`, `pate`.

### projects-*.json und landlord.json: Lebensprojekte (Reiter ✨ Projekte)
- Eigene ByteLife-Inhalte (eigene Namen, Texte und Regeln): `projects-zoo.json`, `projects-casino.json`, `projects-museum.json` (Sammlung, Museum, Schwarzmarkt), `projects-movement.json` (Bewegung), `projects-film.json`, `projects-racing.json`, `projects-agent.json`, `projects-startups.json`, `projects-luxury.json` (Luxus, Stiftung, Reichenliste) und `landlord.json` (Mieter mit Namen, Eigenschaften, Vermieter-Momente).
- Jede Datei hat `moments`: `{ id, emoji, title, text, when?, weight?, options: [{ label, chance | check: { stat, min }, adv?, when?, ok, fail?, reply, replyFail? }] }`. `ok`/`fail` sind Wirkungen der Art (`money` mal `amount`, `effects` wie bei Ereignissen, dazu artspezifische Schlüssel). Platzhalter wie `{tier}`, `{titel}`, `{mieter}`, `{betrag}` füllt die Art. Allgemeine Bedingungen: `minAge`, `maxAge`, `flag`, `noFlag`, `partner`, `minStat`; den Rest prüft die Art selbst (siehe `when` in der jeweiligen Datei unter `src/life/`).
- Logik je Art in `src/life/` (`zoo.ts`, `spielbank.ts`, `sammlung.ts`, `bewegung.ts`, `film.ts`, `rennsport.ts`, `agent.ts`, `vermieter.ts` + `tenants.ts`, `beteiligungen.ts`, `luxus.ts`), Anmeldung über `registerProjectKind` in `projects.ts`. Gewinne laufen über `payProject` (25 % Steuer), Werte über `registerWealth` ins Vermögen. Filmregie, Motorsport und Geheimdienst sind Berufe mit eigener Logik (`regie`, `rennfahrer`, `agent`, siehe `own-job.ts`).
- Flags für Erfolge stehen in `achievements-projekte.json`. Namenlisten (`codenames`, `teamNames`, `studios`, `richFirst` …) werden nicht übersetzt, siehe `SKIP_FIELDS_BY_FILE` in `src/i18n/extract.ts`.

## education.json
Nur noch die alten Bildungsstufen (`levels`) für Jobanforderungen. Schulformen, Abschlüsse und Hochschulen je Land liegen in `world/` (siehe `world/README.md`).

## names.json
Alt. Namen und Städte kommen jetzt aus `world/names.json` und `world/cities.json`.

## world/
Länder, Städte, Preise, Schulsysteme, Hochschulen, Autos, Namen. Siehe `world/README.md`.

## Balance prüfen
`npm run sim` spielt je 500 Leben mit aktiver und passiver Spielweise und druckt Verteilungen (Lebensdauer, Vermögen, Karrierestufen, Todesursachen, nie gesehene Ereignisse). `src/sim/balance.test.ts` hält grobe Leitplanken in der normalen Testsuite, `src/sim/crime.test.ts` die für einen Bot, der fast jedes Jahr eine Tat begeht (Bericht: `CSIM=200 npx vitest run src/sim/crime-quick.test.ts --silent=false`). Sport- und Militär-Bots: `KSIM=100 npx vitest run src/sim/careers.test.ts -t Bericht --silent=false` (optional `KSIM_COUNTRY=US`).

Alle Texte sind eigene Inhalte.

## Dynastie (`de/events-dynasty.json`)

Familienereignisse über Generationen. `src/life/dynasty.ts` setzt beim Weiterspielen als Kind die Flags `dynastie` (ab 2. Generation), `dynastie3` (ab 3.), `erbstreit` (Alleinerbe mit lebenden Geschwistern), `erbstueck`, `familienfirma` und `reicheFamilie`. Neue Rolle `grosseltern` (`hasRole`, `subject`).
Zusätzliche Platzhalter: `{elternteil}` / `{Elternteil}` („deine Mutter“, „dein Vater“, der verstorbene Elternteil), `{ahn}` (dessen Vorname), `{familie}` (Familienname der Dynastie), `{erbstueck}` / `{Erbstueck}`.
