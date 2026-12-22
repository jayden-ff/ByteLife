# Menschen, Dynastie, Haustiere, Reisen, Lebensziele, Königshaus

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

## Rückhalt der Eltern (`elternhilfe.ts`, `events-eltern`, `world/parents.json`)
Hängt am Glück bei der Geburt: Wohlstand (`people(state).wealth`) mal Art der Eltern (`parentStyle`: sparsam, normal, grosszuegig, leistung nach Noten, fest aus Seed und Name), dazu Land, Bindung, Geschwister im Studium. Sichtbar im Thema Menschen und bei jeder Uni in der Auswahl.
- `pocketMoney` Taschengeld je Monat (6 bis 17, in Schule und Ausbildung bis 24), `studySupport` Anteil an den Bildungskosten (Höchstbetrag je Wohlstand, bis 27), Führerschein über `costFactor('fuehrerschein')`. Alles läuft in der Bilanz unter `eltern`.
- Je Land in `parents.json`: `pocket`, `study` (Faktoren), `duty` (Unterhaltspflicht: nach Streit bleibt die Hälfte).
- Effekte: `elternPlus` (Stufe mehr oder weniger, vor 18 Taschengeld, danach Studium), `elternStop` (Jahre ohne Geld), `elternGeld` (Euro für eine mittlere Familie, passt sich dem Wohlstand an, keinen Betrag in den Text schreiben), `familyWealthStep` (+1 oder -1). Bedingung `elternArt`.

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

## Lebensziele (`ziele.ts`)
Stehen als Code in `GOALS`: Fortschritt und nächster Schritt, höchstens 31 Zeichen.

## Königshaus (`krone.ts`, `krone.json`, `events-krone`)
Je Land ein erfundenes Reich (`reiche`, Id = Länderkürzel klein, alle sächlich: „das {reich}“). Hinein kommt man durch Geburt (Auswahl beim Start, sonst 1,5 %) oder durch einen Partner mit dem Effekt `krone: { adel: true }`. Zustand `life.krone`, sichtbar im Thema Menschen (`CrownSection`).
- **Rang** wird immer abgeleitet (`kroneRank`), nie gespeichert: `prinz`, `erbe`, `herrscher`, `kindkoenig`, `regent` (Kind trägt die Krone, unter 18), `gemahl`, `angeheiratet`, `verlobt`, `exil`, `buergerlich`, `ex`. Beim Einheiraten entscheidet die Rolle des Partners unter Menschen.
- **Thronfolge** `succession`: alle vor der Figur (`line`), Figur, Kinder (gewähltes zuerst), Enkel, jüngere Geschwister. Nichten und Neffen drängeln sich vor. `registerHeirHook` gibt den Platz in der Dynastie weiter.
- **Ansehen** `volk` und `hof`: Termine (`pflichten`, drei im Jahr), ein Erlass im Jahr (`erlasse`). Unter 40 beim Volk oder 30 am Hof droht der Umsturz (`coupRisk`), eine Verfassung schützt.
- Bedingung `krone`: `true`/`false`, Rang, Liste oder `{ rang, volk, hof, jahre, via }`. Effekt `krone`: `volk`, `hof`, `adel`, `abdanken`, `sturz`, `thron`, `uebergabe`, `nachfolger`, `raeumen`, `verfassung`.
- Pflichtmomente (Gewicht 500) hängen an `kr_hochzeit`, `kr_kroenung`, `kr_umsturz`, `kr_uebergabe`, `kr_kronrat`: Jeder Ausgang muss das Flag löschen. Dauerhaft: `kr_adel`, `kr_gekroent`, `kr_gestuerzt`, `kr_verzicht`.
- Platzhalter `{reich}`, `{land}`, `{krontitel}`, `{monarch}` nur in Ereignissen mit Bezug zur Krone.
