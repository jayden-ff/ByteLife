# Menschen, Dynastie, Haustiere, Reisen, Gestrandet, Lebensziele, Königshaus

## Menschen (`people.ts`)
Jede Person hat Rolle, Alter und Bindung 0 bis 100, die ohne Pflege sinkt. Neue Personen nur über `addPerson` (Vorname passend zum Land, nie doppelt). `Person.estate` ist bekanntes Vermögen für das Erbe, `otherParentId` der andere Elternteil.
Aktionen aus anderen Modulen: `registerInteractions` (`untat.ts`, `nacht.ts`), mit `dark: true` hinter „Hinterhältig“, `chance` wird angezeigt.
Nachtleben (`nacht.ts`, `nacht.json`, ab 18): Szene `nacht` einmal im Jahr, intime Aktionen mit Partner, Ex und Bekannten. Wer vergeben ist, riskiert das Flag `affaere`. Flags `wilde_nacht`, `peinlich_tattoo`.
Glück pendelt sich auf eine Grundzufriedenheit ein (`wellbeing.ts`: Partner, Freunde, Kinder, Hobbys, Rücklagen, Stress, Gesundheit).

## Schulklasse (`klasse.ts`, `klasse.json`, `events-klasse`, `events-klassevonfrueher`)
Ab der Einschulung acht feste Mitschüler (zwei je Clique, jeder mit Typ) und Lehrkräfte. Sie liegen in `life.klasse.list`, nicht im Bekanntenkreis; `joinCircle` holt sie bei Freundschaft oder Beziehung nach `people.list`, `Person.schule` bleibt. Der Jahreslauf besetzt Rivale (ab 8) und Schwarm (ab 12), mischt beim Schulwechsel zwei Plätze neu und gibt beim Abschluss jedem einen Beruf (`spaeter`). Schulfreunde aus `yearPeople` und `addPerson` kommen zuerst aus der Klasse.
- Person im Ereignis: `subject: { klasse: "rivale" | "schwarm" | "lehrer" | "schueler" | "freund" | <typ> }`, auch als Liste. Mit `new` daneben gibt es Ersatz, wenn niemand passt (alte Spielstände).
- Bedingungen: `klasse` (`true` in der Schulzeit, `"frueher"` danach), `klassenrolle`, `clique`. Effekt `klassenrolle: { clown: 1 }`, ab 3 Punkten steht der Ruf fest, nach der Schule bleibt das Flag `rolle_<id>`.
- Alle sind minderjährig: Schwärmereien bleiben harmlos. Lehrkräfte bleiben Lehrkräfte, sie werden nie Freunde, Partner oder Ziel von `nacht.ts`.

## Freunde und Ex leben weiter (`schicksal.ts`, `schicksal.json`, `events-wiedersehen`)
Freunde, Ex und Bekannte ab 18 haben eine Lage (`Person.fate`: 13 Lagen von `normal` über `reich` und `haft` bis `wald`, `geht` = Chance im Jahr, dass sie endet, `nach` = wohin), dazu Liebe und Kinder. Gewürfelt wird mit einem eigenen Rng aus Seed und Alter, der Seed-Zufall des Lebens bleibt gleich.
- **Kontakt verlieren**: Freundschaften unter Bindung 9 enden leise, `loseTouch` (auch über „Kontakt abbrechen“ und den Effekt `subjectLeaves`) legt die Person in `life.frueher`. `living()` kennt sie dann nicht mehr, `personById` schon, `subjectAlive` ist falsch. Ab Bindung 25 (`BACK_BOND`, Effekt `bond`) gehört sie wieder dazu.
- **Offene Rechnungen**: `remember(state, p, { gut, boese, schuld })`. „Mit Geld helfen“ zählt als `gut`, Trennung, Streit und Untaten als `boese`, „Geld leihen“ als `schuld` in Euro (4 % Zinsen). Neue Aktionen mit Folgen dort eintragen.
- **Wiedersehen**: `planReunion` holt etwa alle fünf Jahre jemanden zurück und wählt aus `events-wiedersehen` (`wied_`, `weight: 0`, ohne `subject`) ein passendes Ereignis. Neues Ereignis: nur anlegen, die Bedingung `schicksal` genügt.
- Bedingung `schicksal`: `lage`, `rolle`, `jahre` (Funkstille, Standard ab 4), `nah: true` (auch ohne Funkstille), `gut`, `boese`, `schuld`, `liebe` (`true`, `false`, `"ehe"`), `kinder`, `bond`, `tot`, `ueberraschung` (unbekanntes Kind mit der Ex).
- Effekt `schicksal`: `lage`, `gut`, `boese`, `zahlt` (Anteil der Schulden, danach ist alles erledigt), `liebe` (`"weg"`, `"ehe"`), `weg` (`"bruch"`, `"ganz"`), `kind: true`.
- Platzhalter: `{jahre}` „12 Jahre“, `{jahren}` „12 Jahren“, `{schuld}`, `{neueliebe}`, `{lage}`.
- Anzeige: Abschnitt „Von früher“ (`FrueherSection`) zeigt nur, was die Figur weiß (`fate.bekannt`). Die Wahrheit kommt beim Nachforschen oder am Lebensende (`fateToday`).

## Rückhalt der Eltern (`elternhilfe.ts`, `events-eltern`, `world/parents.json`)
Hängt am Glück bei der Geburt: Wohlstand (`people(state).wealth`) mal Art der Eltern (`parentStyle`: sparsam, normal, grosszuegig, leistung nach Noten, fest aus Seed und Name), dazu Land, Bindung, Geschwister im Studium. Sichtbar im Thema Menschen und bei jeder Uni in der Auswahl.
- `pocketMoney` Taschengeld je Monat (6 bis 17, in Schule und Ausbildung bis 24), `studySupport` Anteil an den Bildungskosten (Höchstbetrag je Wohlstand, bis 27), Führerschein über `costFactor('fuehrerschein')`. Alles läuft in der Bilanz unter `eltern`.
- Je Land in `parents.json`: `pocket`, `study` (Faktoren), `duty` (Unterhaltspflicht: nach Streit bleibt die Hälfte).
- Effekte: `elternPlus` (Stufe mehr oder weniger, vor 18 Taschengeld, danach Studium), `elternStop` (Jahre ohne Geld), `elternGeld` (Euro für eine mittlere Familie, passt sich dem Wohlstand an, keinen Betrag in den Text schreiben), `familyWealthStep` (+1 oder -1). Bedingung `elternArt`.

## Kinder und Enkel (`kinder.ts`, `kinder.json`, `events-kinder`)
Jedes Kind und jeder Enkel (Rolle `enkel`, `parentId`) hat zwei Züge, fünf Werte und ab 18 einen Weg mit vier Stufen (`Person.kid`). Ohne gespeicherte Daten liefert `kidOf` feste Werte aus Seed und Name, deshalb laufen alte Stände weiter.
- Jahreslauf: Sätze zum Charakter (`traits.lines` für 1 bis 5, 6 bis 12, 13 bis 17), Weg mit 18 nach Zügen, Wert, Bindung und Erziehung (`nudge`), Auf- und Abstieg, Partner, Hochzeit (`kind_hochzeit`), Enkel (`enkelkind` beim ersten). Urenkel gibt es nicht als Personen.
- Aktionen mit `raise: true` stehen hinter „Erziehen“ (unter 18) oder „Einmischen“.
- Kind für ein Ereignis wählen: `subject: { role: "kind", kid: { trait, path, level, stats, adopted, twin, partner, kids } }`. Dieselbe Angabe als Bedingung `kid` für Antworten. Effekt `kidFx: { stats, nudge, path, level, partner: "weg" }`.
- Geburt immer über `haveChild` (4 % Zwillinge, `twinId`). Wer als Kind weiterspielt, übernimmt dessen Werte, Partner und Kinder (`knownFamily` in `dynasty.ts`).
- Adoption (`adoption.ts`, 25 bis 58 Jahre, auch allein): Szene `adoption`, Flag `adoption_liste`, nach 1 bis 3 Jahren `adoption_anruf`, Effekt `adopt: [Alter, …]`, `origin: "adoption"`. Klinik und Leihmutter hängen am Partner, wenn `childChance` klein oder 0 ist.

## Hochzeit (`hochzeit.ts`, `hochzeit.json`)
Szene `hochzeit` nach dem Antrag oder über den Effekt `scene: { kind: "hochzeit" }` (nach `subjectRole: "ehepartner"`). Sechs Fragen: Budget, Gäste (`ctx.gaeste`), Jawort, Katastrophe, Rede, Finale. Verheiratet ist man schon vorher, das Ergebnis steht in `Person.wedding` und den Flags `hochzeit_traum`, `hochzeit_schoen`, `hochzeit_chaos`, `hochzeit_geplatzt`. Pro Gast gibt es ein Geldgeschenk. Fragen zum Ex brauchen `when.ctx.ex`, Name über `{gegner}`.

## Sorgerecht und Testament (`familie.ts`, `events-familie`)
- Sorgerecht (`sorge_*`) beginnt nach einer Trennung mit minderjährigen Kindern über `breakUp`. Effekt `custody` (`ich`, `ex`, `beide`, `gericht`), Bedingung `custody` (Wert oder `true`).
  `breakUp` plant `sorge_start` fürs nächste Jahr, Ergebnis in `person.custody`. Ein verlorenes Verfahren wird ein Fall in der Akte, `registerCaseWon` (`law.ts`) hängt Folgen an gewonnene Klagen.
- Effekt `testament` (`gleich` oder `subject`). `willFor()` liefert gerecht, alleinerbe oder pflicht, ohne Testament wird gleich geteilt. Verteilt wird der Nachlass in `estatePlan` (`dynasty.ts`).

## Dynastie (`dynasty.ts`, `events-dynasty`)
Nach dem Tod als Kind weiterspielen, Zustand `state.extra.dynasty`. Steuersätze nur in `world/inheritance.json`, Rechnung in `inheritance.ts`.
Flags: `dynastie` (ab 2. Generation), `dynastie3`, `erbstreit` (Alleinerbe mit Geschwistern), `erbstueck`, `familienfirma`, `reicheFamilie`, `geerbt`.

## Haustiere (`haustiere.ts`, `haustiere.json`, `events-tiere`)
Arten (Preis, Kosten im Jahr, Lebenserwartung, Glück), Eigenarten mit Sätzen für den Lebenslauf, Namen, Tricks. Bedingung `pet` (`true`, `false` oder Arten), Platzhalter `{tier}`, Effekte `pet` (neues Tier), `petBond`, `petGone`. Höchstens zwei Tiere, `{tier}` und `pet` meinen immer das erste lebende.

## Reisen (`reisen.ts`, `reisen.json`)
`regions` (gleiche Region ist günstig), `events` je Land: Ids der Ereignisse, die auf einer Reise dorthin passen. Sie müssen ohne Schule, Job und eigene Wohnung im Land funktionieren. Eigene Reise-Ereignisse mit `weight: 0` in `events-reisen`. Eine Weltlage kann Reisen sperren (`travelBlock`).

## Gestrandet (`insel.ts`, `insel-heim.ts`, `insel.json`, `events-insel`, `ui/components/insel`)
Absturz oder Untergang ist selten (`insel_absturz`, `insel_untergang`, zusammen in etwa jedem zwanzigsten Leben). Wer es darauf anlegt, bucht unter Verreisen den Rundflug (`PROPELLER_RISIKO`). Der Zustand liegt in `life.insel`, solange er da ist, zeigt `App.tsx` nur die Insel. Überlebte Aufenthalte stehen in `life.inseln`.
- **Zug:** eine Tat an einem Ort (`inselTaten`), danach vergehen Tage (`TAGE`, erst 1, später 26), die Gruppe isst, trinkt und hilft (`versorge`). Danach kommt ein Schiff in Sicht (`sicht` in `insel.json`) oder zu 82 % ein Vorfall. Nach 20 Zügen kommt immer ein Frachter.
- **Werte:** Wasser, Essen, Frieden. Bei 0 sinkt die echte Gesundheit, dann sterben auch andere. Wenig Frieden macht faul, unter 26 zerfällt die Gruppe in zwei Feuer (`insel_v_spaltung`).
- **Gruppe:** fünf echte Personen, davon ein oder zwei aus dem eigenen Leben, der Rest aus `typen` (jeder kann etwas, `kann`). Bindung = Vertrauen.
- **Weg nach Hause:** Signal und Sichtung, Funkgerät (3 Teile), Floß ab `FLOSS_AB`, Geheimnis der Insel (`geheimnisse`, je Aufenthalt eines von acht, Ereignis `insel_g_<id>`, Ende mit derselben Id), oder bleiben (`kannBleiben`).
- **Neuer Vorfall:** `./bl neu events-insel` mit Id `insel_v_…` und Bedingung `insel` (sonst käme er im normalen Leben). Bedingung: `{ zug, wasser, essen, frieden, lager, floss, signal, funk, gold, leute, tote, drueben: {min,max}, ort, hat, art, chef: "ich"|"person"|"keiner", geheim, kann, name: true|false }`. Effekt `insel`: Zahlen für `wasser essen frieden floss signal lager funk gold health happiness fitness alle`, dazu `ding`, `weg`, `chef`, `feuer: 2|1` (trennen, vereinen), `ende`, `start`. Person: `"subject": {"insel": "camper"}` (Typ, `true`, `feind`, `freund`, `flirt`, `leben`, `partner`, `ex`, `chef`, `drueben`). Text: `{tag}`, `{anfuehrer}`, `{insel}` nur mit `name: true`.
- **Danach:** `heimkehr` rechnet Beziehung, Job, Ruhm und Geld ab, Spätfolgen kommen als `insel_n_…` über Jahre. Bots spielen mit `autoInsel`.

## Lebensziele (`ziele.ts`)
Stehen als Code in `GOALS`: Fortschritt und nächster Schritt, höchstens 31 Zeichen.

## Königshaus (`krone.ts`, `krone.json`, `events-krone`)
Je Land ein erfundenes Reich (`reiche`, Id = Länderkürzel klein, alle sächlich: „das {reich}“). Hinein kommt man durch Geburt (Auswahl beim Start, sonst 1,5 %) oder durch einen Partner mit dem Effekt `krone: { adel: true }`. Zustand `life.krone`, sichtbar im Thema Menschen (`CrownSection`).
- **Rang** wird immer abgeleitet (`kroneRank`), nie gespeichert: `prinz`, `erbe`, `herrscher`, `kindkoenig`, `regent` (Kind trägt die Krone, unter 18), `gemahl`, `angeheiratet`, `verlobt`, `exil`, `buergerlich`, `ex`. Beim Einheiraten entscheidet die Rolle des Partners unter Menschen.
- **Thronfolge** `succession`: alle vor der Figur (`line`), Figur, Kinder (gewähltes zuerst) mit ihren Kindern, jüngere Geschwister. Nichten und Neffen drängeln sich vor. `registerHeirHook` gibt den Platz in der Dynastie weiter.
- **Ansehen** `volk` und `hof`: Termine (`pflichten`, drei im Jahr), ein Erlass im Jahr (`erlasse`). Unter 40 beim Volk oder 30 am Hof droht der Umsturz (`coupRisk`), eine Verfassung schützt.
- Bedingung `krone`: `true`/`false`, Rang, Liste oder `{ rang, volk, hof, jahre, via }`. Effekt `krone`: `volk`, `hof`, `adel`, `abdanken`, `sturz`, `thron`, `uebergabe`, `nachfolger`, `raeumen`, `verfassung`.
- Pflichtmomente (Gewicht 500) hängen an `kr_hochzeit`, `kr_kroenung`, `kr_umsturz`, `kr_uebergabe`, `kr_kronrat`: Jeder Ausgang muss das Flag löschen. Dauerhaft: `kr_adel`, `kr_gekroent`, `kr_gestuerzt`, `kr_verzicht`.
- Platzhalter `{reich}`, `{land}`, `{krontitel}`, `{monarch}` nur in Ereignissen mit Bezug zur Krone.
