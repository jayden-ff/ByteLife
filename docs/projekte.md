# Lebensprojekte (Thema Projekte im Bereich Abenteuer)

Zoo (`zoo.ts`), Casino (`spielbank.ts`), Sammlung und Museum (`sammlung.ts`), Bewegung (`bewegung.ts`), Film (`film.ts`), Motorsport (`rennsport.ts`), Geheimdienst (`agent.ts`), Vermieten (`vermieter.ts`), Beteiligungen (`beteiligungen.ts`), Luxus und Stiftung (`luxus.ts`), eigener Staat (`staat*.ts`). Texte in `projects-<name>.json` und `landlord.json`, Ansichten in `src/ui/components/projects`.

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
- Hängt eine Chance am eigenen Zustand (Stimmung, Kabinett …), trägt die Option `odds` und die Art rechnet sie über ihr `odds(state, …)`. Vorgemerkte Momente meldet die Art über `due`, sie kommen vor allen zufälligen. `boost` hebt die Häufigkeit.

## Beteiligungen an Startups
- Vor dem Einstieg: `meetFounders` (Szene `gruender`). Harte Fragen verraten die Qualität (`ctx.wissen`) und drücken den Preis (`ctx.rabatt`), kosten aber Sympathie. Unter 16 % Sympathie wollen die Gründer dein Geld nicht.
- Danach jedes Jahr: `boardMeeting` (Szene `beirat`). Antworten ändern `ctx.dq` (Qualität, senkt das Pleiterisiko), `ctx.wert` und `ctx.anteil` in Prozent. Dazu `topUp` (höchstens bis 25 % Anteil) und `sellStake`.
- `holdingOdds` rechnet die Chancen für Jahreslauf und Anzeige. Ohne Beirat rutscht die Qualität langsam Richtung Durchschnitt.
- Neue Fragen: `./bl neu gruender scenes/beirat/steps`. Antworten mit `when.ctx.q` hängen an der Qualität (0 bis 100).

## Eigener Staat
`staat.ts` (Zustand, Vorschau, Kabinett, das Rechenmodell steht im Kopfkommentar), `staat-aktionen.ts` (alles, was man antippt), `staat-jahr.ts` (Jahreslauf, Krisen, Anmeldungen). Inhalte in `projects-staat.json`, Ereignisse in `events-staat.json`, Erfolge in `achievements-staat.json`. Ansicht: `StateFounding`, `StateSection`, `StateMap`, `Flagge.tsx`, Farben in `staat.css`.

- **Gründen** ab 18, auf drei Gebieten: Garten (billig, höchstens 12 Anerkennungen), Seefestung (70), Privatinsel (193, muss vorher unter Luxus gekauft sein und gehört danach dem Staat). Umziehen geht nur nach oben. Wer keine Insel hat, kann also trotzdem früh anfangen.
- **Staatsformen:** Nur die Republik wählt (alle vier Jahre). Königreich vererbt sich mit Dynastie, Volksrat stimmt über jedes Gesetz ab, Freibeuterei bringt Beute und Ärger, Alleinherrschaft hat das höchste Umsturzrisiko. Das Königshaus (`krone.ts`) ist ein eigenes System, hier zählt nur der Rang als Vorteil.
- **Gesetze:** fertige (`gesetze`) und eigene aus drei Bausteinen (`wer` × `tat` × `folge`). Deren Wirkung rechnet `eigenesWirkung`, neue Bausteine brauchen nur einen Eintrag. `gut` −1 bis 1 heißt: Die Tat ist lästig oder lieb. Eine Strafe auf Liebes ärgert, ein Orden für Lästiges auch.
- **Nachbarn:** drei erfundene Länder und die alte Heimat. Streit steigt von 0 (friedlich) über Boykott und Blockade bis 4 (Krieg). Blockade, Krieg, Wahl, Umsturz und UNO werden in `faellig` vorgemerkt und kommen als Momente im nächsten Jahr. Der Gipfel ist die Szene `gipfel` (mehr Fragen: `./bl neu projects-staat scenes/gipfel/steps`).
- **Ende:** abgewählt, gestürzt, zurückgetreten, aufgelöst. Außer beim Auflösen läuft das Land ohne dich weiter (`alt`) und kann dich zurückrufen (Bedingung `staatEx`, Effekt `staat: { zurueck: true }`).
- **Geld:** Die Kasse ist kein Vermögen. Bewerber und Geschenke sind im Garten (×0,05) und auf der Festung (×0,4) kleiner. Dein Gehalt läuft über `payProject`.
- **Stellschrauben:** Anerkennung `tempo` in `staatVorschau` (kluge Insel: UNO nach etwa 20 Jahren, alle 193 nach etwa 35, untätige Insel 88 nach 35 Jahren), Umsturz `sturzRisiko`, Wahl `wahlChance`.
- **Farben:** Flaggen speichern Hex ohne `#`, das Feld `c` ist von der Übersetzung ausgenommen.
