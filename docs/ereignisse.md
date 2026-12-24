# Ereignisse, Ketten und Szenen

Dateien `src/content/de/events-*.json` werden automatisch geladen. Übersicht mit Altersfenster und Gewicht: `./bl liste events-<thema>`. Ton: realistisch, die Eskalation darf chaotisch und lustig sein. Alles sind eigene Inhalte, nichts aus anderen Spielen.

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
- Musik: `musik: false` oder `{ aktiv, minFans, song, ende … }`, Effekt gleichen Namens (siehe `docs/karriere.md`)
- Eigener Staat: `staat: true/false` oder `{ minStaaten, minPop, form }`, `staatEx: true` (ein früheres Land läuft ohne dich). Effekt `staat: { gruenden, zurueck, mood, recog, kasse, unruhe, heimat, pop }`, Platzhalter `{staat}` und `{altstaat}` (siehe `docs/projekte.md`)
- Weltlage: `weltlage: "ki"` oder `{ id, first: true }`. Kalender: `jahr`, `erlebt` (siehe `docs/welt.md`). Familie: `custody`, `pet`, `kid`, `schicksal` (siehe `docs/familie.md`)
- 18+: `adult: true` (Figur, Beziehung und beteiligte Person volljährig, Schalter an). Pflicht dazu: `minAge` ab 18 und bei `subject` ebenfalls `minAge` ab 18, sonst lädt das Spiel nicht. `samtlyFans {min,max}` (laufendes Profil), `coup: true` (schon einen gewagt), `bahn` (kriminelle Laufbahn: `true`, `false` oder `{ id, stufe, spur, streit, jobs, ex, legende, freund }`)
- Schönheits-OPs: `schoen: { ops?, maske?, pfusch?, bekannt?, frisch?, hat?: [ids], note?: ["traum","gut","schief","pfusch"], klinik?: [ids] }`. `frisch` (höchstens ein Jahr her), `hat`, `note` und `klinik` müssen auf denselben Eingriff passen (siehe `docs/karriere.md`)
- Wesen: `wesen: "charmant"` oder Liste, passt bei mindestens einem Zug (Ids in `wesen.json`). Beide Schlüssel gehen auch in `when` von Szenen.

## Effekte
- Kern: `stats` (Zahl oder `[min, max]`), `setFlags`, `clearFlags`, `death` (Ursache), `followUp: { event, inYears, keepSubject? }`
- Geld und Job: `moneyLocal`, `moneyPercent`, `grades`, `jobPerformance`, `salaryPercent`, `salaryBonus` (Prozent des Jahresgehalts), `promote`, `fire`, `jobOffer: { sector: "subject"|"current"|<id>, jobs?, levelUp?, salary? }`
- Eltern: `elternPlus`, `elternStop`, `elternGeld`, `familyWealthStep` (siehe `docs/familie.md`)
- Kriminelle Laufbahn: `bahn: { start, xp, spur, streit, verlust, geschenk, freund, neuerCop, ende: "raus"|"legende" }`, im Text `{kommissar}`, `{rivale}`, `{rang}`
- Menschen: `bond`, `bondAll` (Zahl für alle Nahestehenden, `{ role, delta }` für eine Rolle), `subjectRole`, `subjectLeaves`, `subjectDies`, `breakUp`, `addPerson`, `custody`, `testament`, `kidFx`, `schicksal`, `adopt`, `pet`, `petBond`, `petGone`
- Sonst: `vars` (Zähler addieren), `jail` (Jahre), `scene: { kind: "party" }`
- Schönheits-OPs: `schoen: { maske?, pfusch?: "weg", bekannt? }`, Eingriff geschenkt: `scene: { kind: "klinik", eingriff?, klinik? }`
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
- Frage `{ id, group, text, mood?, when?, sector?, jobs?, choices }`. `when` wie Bedingungen, dazu `countries` und `ctx`. Sichtbar sind immer höchstens vier Antworten aus dem Pool (siehe „Antwort-Pools“). Antworten mit `end` oder mit `deal`, `confess`, `snitch`, `noWinNoFee` im `ctx` sind eigene Zweige: Von jedem steht immer eine da.
- Antwort `{ label, score, when?, check?: { stat, min }, chance?, pass?, fail?, reply, replyFail?, cost?, stats?, ctx?, end? }`. Die Punkte ergeben die Leistung 0 bis 1.
- Platzhalter: `{sprecher}` `{stelle}` `{firma}` `{tat}` `{gericht}` `{anstalt}` `{beruf}` `{gegner}` `{streitwert}`.
- Boni klein halten (Bewerbung höchstens +5 % Gehalt, Gehaltsgespräch `pct` höchstens +1), sonst kippt die Balance.
- Verrückte Geschichten: Szene `unfug` (`unfug.json`). Neue Geschichte: Eintrag in `stories` (`n` fortlaufend, Ausgänge `good`, `mid`, `bad`), vier Fragen mit `when.ctx.story`, Start per Ereignis in `events-verrueckt`: `scene: { kind: "unfug", story: 3 }`.
- Neue Art: `registerSceneKind`. Antworten von Beratern: `registerSceneExtras`.

## Entscheidungen mit echten Beträgen
Geldfragen (Crash, Steuerprüfung, Klage) rechnen mit Depot und Firma und liegen deshalb im Code: `registerPrompt` in `src/life/prompts.ts`. Höchstens eine pro Jahr, ohne Antwort gilt `defaultIndex`.

Auch diese Fenster haben Pools. Die festen Antworten stehen im Code, die zusätzlichen in `prompts.json` (`src/life/fenster.ts` mischt sie ein und löst sie auf). Eintragen mit `./bl antwort` und `@prompts:<id>`, z. B. `@prompts:crash`. Schlüssel in `{…}`:
- `as` tut, was eine feste Antwort tut (Nummer oder Name) und zählt als derselbe Zweig. Mit `still` ohne deren Text.
- `pay` bucht einen Anteil des Betrags (`{betrag}`, Schlüssel `base` am Fenster), negativ gibt es Geld. Dazu alle Wirkungen für Ereignisse.
- `[when:{"sieg":1}]` hinter der Antwort: nur, wenn das Fenster diese Angabe hat. `politik` ändert Zustimmung und Partei, `firma` die eigene Firma, z. B. `firma:{"morale":5}` (Schlüssel: `BizEffects` in `business-events.ts`).
- Am Fenster: `fest` nennt feste Antworten, die immer dastehen. `frei` hält Plätze für Abwechslung frei, ohne die Angabe bleibt jede feste Entscheidung immer möglich. `book` ist der Posten in der Jahresübersicht.
- Einstiegstexte abwechseln, ohne den Seed-Zufall zu verschieben: ``anders(s, 'crash', [tr`…`, tr`…`])`` in `prompts.ts` nimmt bei jedem Mal den nächsten.

## 18+ Inhalte (`volljaehrig.ts`, `events-nacht`)
Frech und anzüglich, nie explizit, nur Text. Alles läuft über `adultOk(state, …personen)`: Figur, Beziehung und jede genannte Person ab 18, Schalter in den Einstellungen an. Neue Bekanntschaften in solchen Inhalten immer mit `minAge: 18`, Kinder kommen darin nicht vor, auch nicht als Pointe.

## Wege und Wiederspielwert
- **Wesen** (`wesen.ts`): zwei angeborene Züge je Leben, dazu ein erworbener aus `vars` `wild`, `fies`, `herz` (ab 5). Ausgänge zählen sie mit `vars: { wild: 1 }` hoch. Unter der Antwort steht, welcher Zug sie freischaltet.
- **Antwort-Pools** (`src/core/pool.ts`): Ereignisse, Szenen und Momente haben große Pools, zu sehen sind immer `SHOWN` = 4. Zuerst kommt, was noch nie zu sehen war (`state.gezeigt`, wird in neue Leben mitgenommen), eine ursprüngliche Antwort ist immer dabei. Jedes Ereignis hat einen Pool, Ereignisse ohne Auswahl gibt es nicht mehr. Neue Fragen gleich mit 8 bis 10 Antworten anlegen, höchstens 30 (`MAX_POOL`). Höchstens die Hälfte der neuen Antworten mit `wesen`, sonst sehen die meisten Leben zu wenig davon. Antworten müssen allein verständlich sein, die Nachbarn wechseln.
- **Zusätzliche Antworten** (`antworten.json`, Liste `answers`): `{ id: <Ereignis>, choices: [...] }` wird beim Laden hinten an das Ereignis gehängt. So bleibt das Original unverändert. Setzen alle ursprünglichen Ausgänge dasselbe Flag (z. B. `erbe_geklaert`), muss die neue Antwort es auch setzen.
- **Antworten in Serie** (`./bl antwort < datei`): hängt beide Sprachen auf einmal an Ereignisse, Szenen und Momente an (Firma, Ruhm, Vermieten, Politik, Projekte). Gleiche Beschriftung am selben Ziel ersetzt die alte Antwort. Hat ein Ereignis noch keine Auswahl, macht `= Antwort || Answer` als erste Zeile aus seinen Ausgängen die erste Antwort. Neue Antworten erben, was alle ursprünglichen Ausgänge gemeinsam an der Geschichte ändern, `{=0 …}` erbt nichts, `{=2 …}` die Folgen der zweiten.

```
@event_id                          oder @date/d_rechnung (Szene/Frage), @projects-zoo:zoo_baby (Datei:Moment)
Antwort || Answer [cost:50]        Zusatzfelder in eckigen Klammern
>2 Klappt. || Works. {h5 €-30}     Ereignis: Gewicht, Text, Wirkung (h Laune, g Gesundheit, € Geld)
> Klappt nicht. || Fails. {h-3}
```

  Wirkungen in `{…}` stehen immer ganz am Zeilenende, hinter dem englischen Text. In Szenen heißen sie `{ctx:{"stil":2} stats:{"happiness":3}}`. `evidence` ändert in Strafsachen die Beweise GEGEN die Figur, in `recht_`-Ereignissen also nie verwenden.
  In Szenen und Momenten steht vorn die Probe, `<` ist das Scheitern: `>.6 Text` (Chance), `>smarts50 Text` (Wert), `>q45 Text` (Qualität der Firma); in Szenen mit Punkten: `>.6:3/-1 Text`. Momente nutzen die Schlüssel ihrer Datei: `{cash:-0.3 brand:4 effects:{"stats":{"happiness":3}}}`.
- **Schnapsidee** (`schnapsidee.ts`): Kachel im Thema Ich, dreimal im Jahr. Zieht aus `events-ideen` (`idee_…`, `weight: 0`, kommt nur dort) und aus noch nicht erlebten `irre_`, `krimi_`, `unfug_`, `nacht_` und `pfad_` Ereignissen mit Gewicht.
- **Lebenswege** (`events-wege`, auch `nacht_film`, `nacht_minister`, `pfad_tot`, `pfad_mars`, `pfad_million`): Geschichten über mehrere Jahre. Jedes Ende setzt genau ein Flag `weg_…` und braucht einen Eintrag in `wege.json` (Sammelalbum). `wege.test.ts` prüft beides.

## Bereiche verbinden (`events-quer`, `nachhall.ts`)
Job, Privatleben, Kriminelles, Ruhm, Politik und Haft sollen Folgen füreinander haben. Dafür gibt es drei Bausteine:
- **Querereignisse** (`quer_`): Jedes berührt mindestens zwei Bereiche, in der Bedingung und in den Folgen (z. B. `hasJob` und `inOrg`, Wirkung auf `jobPerformance` und `bondAll`). Gewicht 4 bis 6 für allgemeine Lagen, 9 bis 12, wenn die Bedingung selten passt. Der Bot erlebt im Schnitt vier bis fünf je Leben.
- **Gefallen**: Das Flag `gefallen_gut` (jemand aus der Unterwelt schuldet dir etwas) oder `gefallen_offen` (du schuldest etwas) kann jedes Ereignis setzen. `quer_gefallen_gut` und `quer_gefallen_offen` lösen es ein und wirken dann in einem anderen Bereich.
- **Nachhall** (`src/life/nachhall.ts`): kleine Wirkung ohne Frage, höchstens eine im Jahr, mit einer 🔗-Zeile im Lebenslauf (Trennung drückt die Leistung im Job, Fahndung stört die Beziehung). Neuer Nachhall: Eintrag in `ECHOES` mit zwei Zeilen. Eigener Zufall, der Seed-Zufall verschiebt sich nicht.

Dazu gehören die Bedingungen `taten {min,max}` (begangene Straftaten, auch unentdeckte), `eigeneFirma`, `hobby` (true oder Ids) und `amt` (politisches Amt).

## Kindheit, die zurückkommt
- `events-kleinkind` (`klein_`, 1 bis 6 Jahre) und `events-jugend` (`jung_`, 6 bis 17) planen mit `followUp` und langen Fristen (`inYears: [12, 26]`) Ereignisse im Erwachsenenleben. Diese stehen in `events-spaeter` (`spaet_`, `weight: 0`, `minAge` ab 18). Frist und Mindestalter müssen zusammenpassen, sonst verfällt die Folge.
- Braucht die Folge eine Person von früher: `keepSubject` (Freunde) oder am Folgeereignis `subject: { new: "bekannt", origin: "schule" }`. Der Kern sucht sie erst, wenn das Ereignis kommt.
- **Erpressung** (`events-erpressung`, `erpr_`): Ein Jugendereignis setzt `aufnahme_<art>` und plant `erpr_<art>`. Danach laufen `erpr_nachschlag`, `erpr_uebergabe`, `erpr_leak` und `erpr_taeter` für alle Arten gemeinsam. Jedes Ende löscht alle `aufnahme_`-Flags, `erpressung_gestellt` steht für ein Ende mit Haltung (Grabrede). Neue Art: beides anlegen und das Flag in allen Enden und in `erpr_promi` ergänzen.
- Aufnahmen aus Kindheit und Jugend zeigen nur Peinliches oder Verbotenes (Lied, Streich, Diebstahl, Schummeln). Nie Nacktheit oder Sexuelles, auch nicht angedeutet.

## Später einsteigen (`spaetstart.ts`)
`startLifeAt` spielt die Jahre bis 6, 10, 14 oder 18 mit `lifeAgeUp` und zufälligen Antworten durch. Alle Systeme mit Jahreslauf sind dadurch automatisch dabei. Die Frage des Einstiegsjahres bleibt offen. Neue Startalter: `START_AGES` und `STARTS` in `CharacterCreator.tsx`.

## Chaos-Modus (`chaos.ts`, `chaos.json`, `events-chaos.json`)
Freiwillig beim Anlegen: ein ganzes Leben mit einer von zwölf Sonderregeln (`regeln` in `chaos.json`). Stand der Regel in `life.chaos` (`chaosOf`), ohne Regel bleibt alles wie immer, auch der Seed-Zufall. Erben bekommen eine neue Regel, das Leben des Tages nie eine.

| Regel | Was sie tut |
| --- | --- |
| `ehrlich` | Sperrt gelogene Antworten (`isLie` erkennt sie am deutschen Text, in Ereignissen und Szenen). Eine Antwort bleibt immer frei. |
| `huhn` | Bei jeder dritten Entscheidung zählt eine andere Antwort. |
| `jung` | Der Körper altert rückwärts (`bodyAge` in `hooks.ts`: Gesundheit, Krankheiten, Gesicht). |
| `konto` | Silvester ist das Konto leer, Angelegtes bleibt. |
| `termin` | Fester Todestag, vorher rettet `chaosGuard` jedes Mal. |
| `orakel` | `previewChoice` zeigt unter jeder Antwort das genaue Ergebnis, Glück höchstens 69. |
| `jobs`, `wuerfel`, `star` | Jährlich neuer Beruf, vertauschte Werte, geliehener Ruhm. |
| `doppelt` | Zweites Ereignis im Jahr, Zwillinge, das erste Sterben zählt nicht. |
| `pech` | Schlechte Ausgänge bringen Geld, gute kosten bis zu einem Zehntel des Kontos. |
| `show` | Quote steigt mit `vars.wild` und `vars.fies`, unter 20 greifen die Autoren ein (`wendung`). |

- Antworten laufen über `lifeChoose` und `chaosAnswer`, nie direkt über `choose`, sonst greift die Regel nicht.
- Eigene Ereignisse heißen `chaos_<regel>_…`, Gewicht 0, einmalig. `planEvent` plant sie alle fünf Jahre oder später ein, ein neues braucht nur den Eintrag. Platzhalter `{huhn}`, `{star}`, `{todestag}`, `{ziel}`, `{koerper}`, `{alter}`.
- Neue Regel: Eintrag in `regeln`, Id in `ChaosId`, Jahreswirkung in `YEAR`, Kurzzeile in `chaosStatus`, drei Ereignisse, ein Erfolg in `achievements-chaos.json`. Auswahl, Vorstellung und Sammelalbum kommen von selbst.
