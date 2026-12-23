# Lebensprojekte (Thema Projekte im Bereich Abenteuer)

Zoo (`zoo.ts`), Casino (`spielbank.ts`), Sammlung und Museum (`sammlung.ts`), Bewegung (`bewegung.ts`), Film (`film.ts`), Motorsport (`rennsport.ts`), Geheimdienst (`agent.ts`), Vermieten (`vermieter.ts`), Beteiligungen (`beteiligungen.ts`), Luxus und Stiftung (`luxus.ts`). Texte in `projects-<name>.json` und `landlord.json`, Ansichten in `src/ui/components/projects`.

## Neue Art
1. `src/life/<name>.ts` mit `registerProjectKind({ id, status, active, when, fx, moments … })` (`projects.ts`), in `src/life/index.ts` eintragen.
2. `projects-<name>.json` mit `moments`: `{ id, emoji, title, text, when?, weight?, options: [{ label, chance | check: { stat, min }, adv?, when?, ok, fail?, reply, replyFail? }] }`. Allgemein gelten `minAge`, `maxAge`, `flag`, `noFlag`, `partner`, `minStat`, den Rest prüft die Art selbst.
3. Ansicht in `components/projects`, Eintrag in `SECTIONS` von `ProjectsTab.tsx`.
4. Erfolge in `achievements-projekte.json`.

## Regeln
- Gewinne über `payProject` (25 % Steuer), Werte über `registerWealth`. Die Kasse von Bewegung und Stiftung zählt nicht zum Vermögen.
- Regie, Motorsport und Geheimdienst sind Berufe mit eigener Logik (`own-job.ts`).
- Namenlisten werden nicht übersetzt: `SKIP_FIELDS_BY_FILE` in `src/i18n/extract.ts`.
- Mitglieder der Bewegung sind weiblich (`femaleName`), Mieter gemischt, also neutral formulieren.
- `projects.test.ts` spielt jeden Moment einmal durch.

## Beteiligungen an Startups
- Vor dem Einstieg: `meetFounders` (Szene `gruender`). Harte Fragen verraten die Qualität (`ctx.wissen`) und drücken den Preis (`ctx.rabatt`), kosten aber Sympathie. Unter 16 % Sympathie wollen die Gründer dein Geld nicht.
- Danach jedes Jahr: `boardMeeting` (Szene `beirat`). Antworten ändern `ctx.dq` (Qualität, senkt das Pleiterisiko), `ctx.wert` und `ctx.anteil` in Prozent. Dazu `topUp` (höchstens bis 25 % Anteil) und `sellStake`.
- `holdingOdds` rechnet die Chancen für Jahreslauf und Anzeige. Ohne Beirat rutscht die Qualität langsam Richtung Durchschnitt.
- Neue Fragen: `./bl neu gruender scenes/beirat/steps`. Antworten mit `when.ctx.q` hängen an der Qualität (0 bis 100).
