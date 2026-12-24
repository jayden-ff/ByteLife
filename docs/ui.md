# Oberfläche

Leitidee **Jahresringe**: Ein Leben wächst als Scheibe, jedes Jahr ein Ring. Farbe = Lebensphase, Helligkeit = Glück, Breite = Zahl der Erlebnisse. Die ganze Oberfläche trägt die Farbe der aktuellen Phase (`theme.ts`).

## Regeln

- **Füllstand = Wert.** Pegel, Chance und Bindung füllen ihre Fläche. Keine zusätzlichen Balken daneben.
- **Flächen laufen über die volle Breite** (`.job-list`, Hügel) oder wachsen aus einem Rand (Hauptknopf rechts, Aktionen links). Keine schwebenden Karten, keine Schatten, keine Verläufe.
- **Schmale Handys:** Alles muss auch bei 320 px passen (`@media (max-width: 374px)` am Ende von `life.css` und `parts.css`).
- **Hauptaktion im Daumenbereich**, Tippflächen mindestens 44 px, Eingaben mindestens 16 px Schrift.
- **Farben nur über Variablen**: `--ground`, `--strong`, `--ink`, daraus `--page`, `--row`, `--row-2`, `--muted`, dazu `--good`, `--mid`, `--low`, `--alarm`. Damit stimmen Dunkelmodus und alle Phasen von selbst.
- **Ruhe**: Die Hauptansicht zeigt nur Pegel, Lebenslauf, höchstens drei Hinweise und die Scheibe. Neues bekommt keinen eigenen Reiter, sondern einen Platz in einem der sechs Bereiche und bei Bedarf einen Hinweis.
- **Knospen** (`places.ts`): bis zu vier schnelle Wege am Rand der Scheibe. Laufende Firma, Projekte, Ämter und Karrieren wachsen von selbst, oft Besuchtes auch, der Spross im Kopf eines Themas heftet an oder löst. Ein neues System, das jedes Jahr Pflege braucht, in `running()` eintragen. Plätze verschieben sich nie.
- **Wiederkommen**: Bereiche öffnen das zuletzt besuchte Thema an der alten Scrollposition (nur Dringendes ab `weight` 50 geht vor). Reiter innerhalb eines Themas mit `useKept` aus `kept.ts` statt `useState`, dann bleiben sie offen.

## Neue Inhalte einbauen

| Was | Wie |
| --- | --- |
| Ereignis, Geld-, Firmen-, Politik-Frage | Nichts zu tun. `DecisionSheet` macht aus Titel, Text und Antworten automatisch Frage und Hügel, `chance` füllt den Hügel, `hint` steht darunter. |
| Gespräch in mehreren Schritten | Als Szene anlegen (`src/life/scenes.ts`, Texte unter `src/content/de`), `SceneSheet` zeigt sie. |
| Neue Art von Frage | In `App.tsx` in `nextPrompt()` ergänzen. Es ist immer nur eine Frage offen. |
| Neue Ansicht | Komponente in `components/tabs`, Thema in `areas.ts`, Zeile in `AreaPage.tsx`. Bausteine: `section.activity-section` mit `h3.section-title`, `<List className="job-list">` mit `li.job`, `.chip-row`, `.segmented`, `ChanceBar`, `LineChart`. |
| Ansicht nur bei Bedarf (z. B. offene Akte) | Abschnitt in einem vorhandenen Thema, der `null` liefert, solange nichts vorliegt. Dazu `registerAgendaSource()` in `agenda.ts`: Der Hinweis führt direkt hin, ab `weight` 50 bekommt der Bereich einen Punkt. |
| Dialog von unten | `<Sheet title onClose>`. |
| Lange Liste | `<List>` kürzt ab 8 Einträgen von selbst. |
| Person | `<PersonFace p state>`. Nebenfigur, die nur einen Namen hat (Beraterin, Ermittler): `<NameFace name outfit>`, gleicher Name, gleiches Gesicht. |

## Symbole

In Daten und Texten weiter Emojis schreiben. Die JSX-Laufzeit (`jsx/`) ersetzt sie beim Anzeigen durch eigene Symbole. Flaggen bleiben Emojis.

- `npm run symbole` listet Emojis ohne eigenes Symbol. Zuordnen in `symbols/map.ts`.
- Neues Symbol in `symbols/shapes.ts`: Raster 24 × 24, höchstens drei Töne. Klassen `a` (Tinte), `b` (Phasenfarbe), `c` (hell) für Flächen, `s`, `t`, `u` für Linien in denselben Tönen.
- Direkt im Code: `<Sym id="lock" />`.

## Gesichter, Kleidung und Kulissen

Alles hier ist reine Anzeige: kein Zufallszug, keine Spiellogik, nichts im Spielstand außer dem selbst gewählten Stil (`appearance.stil`).

- **Aussehen** folgt fest aus einer Zahl (`variantOf`, meist Id und Vorname). `symbols/look.ts` macht daraus Haut, Haare, Kleidung, Brille, Schmuck, `symbols/portrait.ts` zeichnet, rund (nur Kopf und Kragen) oder ganz. `symbols/person.ts` kennt den Spielstand: Familie ähnelt der Figur, Beruf und Anlass bestimmen die Kleidung.
- **Neue Frisur, Kopfbedeckung, Brille, neues Outfit:** ein Eintrag in `symbols/frisuren.ts` oder `symbols/outfits.ts`. Im Kleiderschrank (`Kleiderschrank.tsx`) steht es dann von selbst, Berufskleidung zusätzlich in `berufsOutfit`.
- **Bühne über den Antworten** (`ui/buehne`): `besetzung.ts` sucht, wer dabei ist (Person des Ereignisses, Vornamen und Verwandte im Text, sonst Rollen wie Polizistin oder Ärztin), `kulissen.ts` wählt den Ort nach Emoji, Text und Id. Für neue Ereignisse ist nichts zu tun. Passt ein Ort nicht, in `REGELN` ein Wort ergänzen, für eine neue Nebenrolle eine Zeile in `ROLLEN`.
- **Bild vor einer Antwort:** `antwortbild.ts` ordnet Wörter Symbolen zu, wörtliche Rede bekommt eine Sprechblase. Wird jemand aus dem eigenen Leben beim Vornamen genannt, steht dort das Gesicht. Dasselbe gilt für Einträge im Lebenslauf.
- **Gespräche:** `Gegenueber.tsx` legt je Szenenart fest, wer gegenübersitzt.

## Szenen, Erinnerungsbilder und Effekte

Alles in `ui/panorama`, reine Anzeige aus dem Spielstand, kein Zufallszug.

- **Szene oben in jedem Bereich:** `szenen.ts` hat je Thema (`THEMEN`) und je Projekt (`PROJEKT`) eine Funktion, die Hintergrund, Teile und Menschen beschreibt. Raster 390 × 150, sichtbar sind die unteren 128, `x` ist die Mitte, `y` der Abstand vom Boden. Neues Thema oder Projekt: dort eine Funktion ergänzen, der Test „Szenen“ meldet Lücken. Der Staat hat seine eigene Karte (`StateMap`).
- **Himmel:** Tag, Abend und Nacht nach der Uhr des Geräts (im Dunkelmodus immer Nacht), Jahreszeit nach Monat und Land. Im Dezember Lichter und Baum, an den Feiertagen Weihnachtsmützen, Ende Oktober ein Kürbis, an Silvester Feuerwerk. Nachts trägt der Bereich `data-licht='nacht'`, Titel und Reiter werden hell.
- **Bewegung:** `tut` an einem Teil wählt eine Bewegung aus `styles/panorama.css`. Nur `transform` und `opacity`, höchstens etwa sechs bewegte Teile je Szene. Außerhalb des Bildes ruht alles (`data-ruht`), bei „Bewegung reduzieren“ steht alles still.
- **Dinge:** `dinge.ts` zeichnet Häuser, Autos, Tiere, Firmensitze und Geld in echten Farben. In Listen über `<Bildchen art="haus|auto|tier" …>`, Berufe über `<IchAls>` (du in Arbeitskleidung). Fenster tragen die Klasse `f` und leuchten nachts.
- **Erinnerungsbilder:** `erinnerung.ts` macht aus gespeicherten Daten (Hochzeitsalter, Kinder, Todesfälle, `cvEntries`) höchstens ein Bild je Jahr für den Lebenslauf und das Album am Lebensende. Nie an Texten festmachen. Sie stehen still.
- **Effekte:** `Funken.tsx` vergleicht zwei Spielstände (`effektFuer`) und lässt Münzen, Herzen oder Konfetti fliegen, höchstens 16 Teilchen für rund eine Sekunde.

## Aufbau

`App.tsx` Hülle und offene Fragen, `components/life` Hauptansicht (Kopf, Lebenslauf, Scheibe, Lebensende), `components/tabs` und Geschwister die Themen, `styles/` getrennt nach Grundlagen, Hauptansicht, Entscheidungen, Bereichen und Einzelteilen.

Die Startdatei lädt erst die Sprache und dann das Spiel. Deshalb darf sie nichts aus `src/content`, `life`, `meta` oder `world` direkt einbinden, sonst bleiben im Englischen Texte deutsch. `leanEntry` in `vite.config.ts` bricht den Build ab, wenn das passiert.

Teures (Simulationen, Chancen) nie beim Öffnen einer Ansicht für alle Zeilen rechnen, sondern erst, wenn es gezeigt wird (Vorbild `LateChance` in `BusinessTab.tsx`).

## Lebensende

`EndView` zeigt Scheibe und Name, darunter `LifeSummaryView` mit fünf Reitern (`components/summary`): Rückblick, Lebenslauf, Menschen, Geld, Erfolge. Alle Daten kommen aus `src/life/summary.ts`, nichts wird aus Anzeigetexten erraten.

- **Rückblick**: Holzart (`src/meta/holz.ts`), Grabrede (`src/life/grabrede.ts`: Themen mit Gewicht, die vier stärksten kommen vor, es spricht die lebende Person mit der stärksten Bindung), Kapitel je Lebensphase (`lifeChapters`: feste Wegmarken zuerst, dann seltene Ereignisse).
- **Lebenslauf**: `cvEntries` sammelt Abschlüsse, Stellen, eigene Firmen, Ämter, Haft, Projekte und Ruhestand auf einer Zeitachse. Neue Laufbahn: dort eine Zeile ergänzen.
- **Firmen**: `businessRecordOf` (business.ts) hebt Geschäftsjahre, Investoren und Schlüsselpersonen auf. Besonderes als fertiger Satz in `highlights` erscheint von selbst bei der Firma.
- **Geld**: `lifeLedger` addiert die Jahresbilanzen des ganzen Lebens (`foldLedger` in finance.ts), Beschriftung über `lineInfo`.

## Name und Pflichtangaben
Der Name steht in `src/app/brand.ts`, dazu in `index.html`, `public/manifest.webmanifest` und `public/datenschutz.html`. Speicherschlüssel behalten alte Namen. Datenschutz, Kontakt und Lizenzen stehen in den Einstellungen, die öffentliche Seite für die Stores ist `public/datenschutz.html`. Neue Abhängigkeiten in `public/lizenzen.txt` ergänzen. Der Service Worker zeigt die gespeicherte App auch dann, wenn die Adresse 404 liefert.

## App für iOS und Android
Capacitor-Hülle in `ios/` und `android/`, App-Id `io.github.jaydenff.lebenssimulator` (vor dem ersten Hochladen änderbar, danach nie mehr). `npm run app` baut das Spiel und kopiert es in beide Hüllen. `src/app/native.ts` sichert Spielstände zusätzlich in den Preferences, teilt Dateien und behandelt die Zurück-Taste. Der Workflow `App` baut beide Fassungen ohne Signatur und legt eine Test-APK ab. Zum Veröffentlichen fehlen noch die Konten bei Apple und Google samt Signatur.
