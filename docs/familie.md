# Menschen, Dynastie, Haustiere, Reisen, Lebensziele

## Menschen (`people.ts`)
Jede Person hat Rolle, Alter und Bindung 0 bis 100, die ohne Pflege sinkt. Neue Personen nur über `addPerson` (Vorname passend zum Land, nie doppelt). `Person.estate` ist bekanntes Vermögen für das Erbe, `otherParentId` der andere Elternteil.
Aktionen aus anderen Modulen: `registerInteractions` (`untat.ts`, `nacht.ts`), mit `dark: true` hinter „Hinterhältig“, `chance` wird angezeigt.
Nachtleben (`nacht.ts`, `nacht.json`, ab 18): Szene `nacht` einmal im Jahr, intime Aktionen mit Partner, Ex und Bekannten. Wer vergeben ist, riskiert das Flag `affaere`. Flags `wilde_nacht`, `peinlich_tattoo`.
Glück pendelt sich auf eine Grundzufriedenheit ein (`wellbeing.ts`: Partner, Freunde, Kinder, Hobbys, Rücklagen, Stress, Gesundheit).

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
