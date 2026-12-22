# Ereignisse, Ketten und Szenen

Dateien `src/content/de/events-*.json` werden automatisch geladen. Übersicht mit Altersfenster und Gewicht: `./bl liste events-<thema>`. Ton: realistisch, die Eskalation darf chaotisch und lustig sein. Alles sind eigene Inhalte, nichts aus BitLife.

## Ereignis
`{ id, title, text, emoji?, conditions?, weight?, once?, cooldown?, subject?, choices? | outcomes? }`
- Entweder `choices` (mindestens drei Antworten) oder `outcomes` (wirkt sofort). `chance` und `weight` sind relative Gewichte.
- Übliches Gewicht 1 bis 3, Länder-Ereignisse 4, bei kurzem Altersfenster 10. `weight: 0`: nur als Folge (`followUp`).
- `cooldown`: Jahre bis zur Wiederholung. Ohne Angabe dämpft der Kern (×0,35 je Mal, höchstens dreimal im Leben).
- `subject`, die beteiligte Person: vorhanden `{ role: "freund", minBond: 40 }` oder `{ roles: [...] }`, neu `{ new: "bekannt", ageRange: [-5, 10] }`. Weiter: `origin`, `maxBond`, `minAge`, `maxAge`, `gender: "partner"`. Eine neue Person verschwindet zum Jahreswechsel, wenn kein `subjectRole` gesetzt wird.
- Ein `pendingEvent` von Hand (Tests) braucht `choiceIndexes` aus `availableChoiceIndexes`, sonst lädt der Spielstand nicht.
- In Haft kommen nur Ereignisse, die `inHaft` ausdrücklich nennen.

## Bedingungen
- Kern: `minAge`, `maxAge`, `stats`, `money`, `flagsAll`, `flagsAny`, `flagsNone`, `inSchool`, `hasJob`
- Leben: `job` (Ids), `sector`, `jobLevel {min,max}`, `jobYears`, `performance`, `sideJob`, `retired`, `everJob`, `country`, `minIsced`, `qual`, `hasRole`, `hasPartner`, `married`, `children`, `youngestChild`, `subjectBond`, `subjectAlive`, `familyWealth`, `vars: { ruf: { min: 2 } }`, `gender`, `rents`
- Kriminalität: `underworld`, `wanted` (0 bis 5), `openCase`, `inOrg`, `record`. Ruhm: `fame {min,max}`
- Sport: `sport: { stage?: ["jugend","amateur","profi","ende"], pro?, tier?, sports?, kind?: "team"|"solo", injured?, national? }`
- Militär: `militaer: { active?, service?: ["wehrdienst","zeit","beruf","zivildienst"], track?, branch?, rank?, veteran?, study? }`
- Weltlage: `weltlage: "ki"` oder `{ id, first: true }`. Familie: `custody`, `pet` (siehe `docs/familie.md`)
- 18+: `adult: true` (Figur, Beziehung und beteiligte Person volljährig, Schalter an). Pflicht dazu: `minAge` ab 18 und bei `subject` ebenfalls `minAge` ab 18, sonst lädt das Spiel nicht. `samtlyFans {min,max}` (laufendes Profil), `coup: true` (schon einen gewagt)

## Effekte
- Kern: `stats` (Zahl oder `[min, max]`), `setFlags`, `clearFlags`, `death` (Ursache), `followUp: { event, inYears, keepSubject? }`
- Geld und Job: `moneyLocal`, `moneyPercent`, `grades`, `jobPerformance`, `salaryPercent`, `salaryBonus` (Prozent des Jahresgehalts), `promote`, `fire`, `jobOffer: { sector: "subject"|"current"|<id>, jobs?, levelUp?, salary? }`
- Menschen: `bond`, `bondAll`, `subjectRole`, `subjectLeaves`, `subjectDies`, `breakUp`, `addPerson`, `custody`, `testament`, `pet`, `petBond`, `petGone`
- Sonst: `vars` (Zähler addieren), `jail` (Jahre), `scene: { kind: "party" }`
- Samtly: `samtlyFansPct`, `samtlyKnown` (Umfeld weiß Bescheid), `samtlyClose`
- Ruhm: `fame`, `followersPct`, `image`. Sport: `sport: { form?, skill?, offers?, quit?, ban? }`. Militär: `militaer: { merit?, medal?, mission?, promote?, ptbs? }`
- Kriminalität: `underworld`, `heat`, `evidence`, `investigate: { crime, evidence? }`, `arrest`, `closeCases`, `joinOrg`, `leaveOrg`
- Recht: `legalCase` (Fallart oder `{ kind, secured?, claim?, claimPercent? }`, vor `moneyPercent` und `fire` schreiben), `legalWrong` (Id aus `law.json`, Liste `wrongs`)

Eigene Schlüssel: `registerLifeCondition` und `registerLifeEffect` in `src/life/rules.ts`.

## Platzhalter
Person: `{name}` `{voll}` `{rolle}` `{Rolle}` `{sie}` `{Sie}` `{ihr}` `{ihre}` `{beruf}`. Figur: `{partner}` `{job}` `{firma}` `{stadt}` `{tier}`. Betrag: `{€50}`. Geschlecht: `{g:weiblich|männlich}` für die Figur, `{s:weiblich|männlich}` für die Person.
Dynastie: `{elternteil}` / `{Elternteil}`, `{ahn}`, `{familie}`, `{erbstueck}` / `{Erbstueck}`.
Im Englischen müssen dieselben Platzhalter vorkommen, außer den Pronomen.

## Ketten (`events-chains.json`)
Eine Geschichte in 3 bis 5 Ereignissen über mehrere Jahre. `chains.test.ts` prüft sie, neue Ketten dort in `CHAINS` eintragen.
- Genau ein Auslöser mit Gewicht, alle weiteren `weight: 0`, alle `once`.
- Der Auslöser setzt `kette_<name>`, wenn es weitergeht (`followUp` mit `keepSubject`). Jeder letzte Schritt löscht das Flag.
- Folgeschritte brauchen das Flag, `subjectAlive: true` und `flagsNone: ["inHaft"]`. Der Kern verwirft fällige Folgen, deren Bedingungen nicht passen, statt sie aufzuschieben.

## Szenen (`scenes.json`, Logik `src/life/scenes.ts`)
Gespräch Frage für Frage, Arten siehe `./bl liste scenes`.
- `{ kind, flow: [[gruppe, …], …], steps }`. Je Slot wird eine Frage gezogen, passender `sector` oder `jobs` zählt vierfach. Zuletzt gestellte Fragen kommen kaum wieder.
- Frage `{ id, group, text, mood?, when?, sector?, jobs?, show?, choices }`. `when` wie Bedingungen, dazu `countries` und `ctx`. `show: 4` zieht vier Antworten aus einem größeren Pool.
- Antwort `{ label, score, when?, check?: { stat, min }, chance?, pass?, fail?, reply, replyFail?, cost?, stats?, ctx?, end? }`. Die Punkte ergeben die Leistung 0 bis 1.
- Platzhalter: `{sprecher}` `{stelle}` `{firma}` `{tat}` `{gericht}` `{anstalt}` `{beruf}` `{gegner}` `{streitwert}`.
- Boni klein halten (Bewerbung höchstens +5 % Gehalt, Gehaltsgespräch `pct` höchstens +1), sonst kippt die Balance.
- Verrückte Geschichten: Szene `unfug` (`unfug.json`). Neue Geschichte: Eintrag in `stories` (`n` fortlaufend, Ausgänge `good`, `mid`, `bad`), vier Fragen mit `when.ctx.story`, Start per Ereignis in `events-verrueckt`: `scene: { kind: "unfug", story: 3 }`.
- Neue Art: `registerSceneKind`. Antworten von Beratern: `registerSceneExtras`.

## Entscheidungen mit echten Beträgen
Geldfragen (Crash, Steuerprüfung, Klage) rechnen mit Depot und Firma und liegen deshalb im Code: `registerPrompt` in `src/life/prompts.ts`. Höchstens eine pro Jahr, ohne Antwort gilt `defaultIndex`.

## 18+ Inhalte (`volljaehrig.ts`, `events-nacht`)
Frech und anzüglich, nie explizit, nur Text. Alles läuft über `adultOk(state, …personen)`: Figur, Beziehung und jede genannte Person ab 18, Schalter in den Einstellungen an. Neue Bekanntschaften in solchen Inhalten immer mit `minAge: 18`, Kinder kommen darin nicht vor, auch nicht als Pointe.
