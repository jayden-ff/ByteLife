# Jobs, Hobbys, Sport, Militär, Politik, Ruhm

## Jobs (`career.ts`, `jobs.json`)
`sector`, `requires` (`qualificationsAny`, `fields`, `minIsced`, `cleanRecord`, Alter, Flags), `selectivity`, `stress` 1 bis 10, `skills`, `levels` (Titel, Euro-Gehalt, Mindestjahre, Abschluss). `sideJobs` ab 13, `categories` ordnet Sektoren.
- Arbeitgeber in `employers.json`: erfunden, Emoji statt Logo. Jeder Beruf braucht mindestens einen.
- Titel in Doppelform, `genderTitle` macht die Einzelform daraus.
- Wechselgehälter sind über `switchCeiling` gedeckelt.
- Laufbahn mit eigener Logik: Job in `jobs.json`, dazu `registerOwnCareer` und `own-job.ts` (`enterOwnJob`, `updateOwnJob`, `leaveOwnJob`).

## Hobbys (`hobbies.ts`, `hobbies.json`)
Höchstens drei, Stufen Neuling bis Meister. `perks` (health, grades, dating, renovierung, sprache, politik, kochen), `sector` (Kontakte), `compete` (Wettbewerb ab Fortgeschritten), `income` ab Könner.

## Sport (`sport.ts`, `sport.json`)
Talent wird beim ersten Probetraining gezogen, Profiangebote ab Stärke der Stufe 1. Zustand `life.sport`, Job-Id `profisport`.
Flags: `sportverein`, `sport_profi`, `sport_star`, `sport_nationalteam`, `sport_titel`, `sport_weltmeister`, `sport_gold`, `sport_verletzung_karriereende`, `doping`, `ex_profi`, `trainerschein`.

## Militär (`military.ts`, `military.json`)
`countries` je Land: `mode` (`pflicht`, `fragebogen`, `freiwillig`, `registrierung`, `los`), `genders`, `months`, `pay`, `civil`, `info` (Text im Reiter, nicht `note`, das wird nicht übersetzt). Laufbahnen, Ränge, Einsätze, Orden und Lehrgänge als Daten. Job-Ids `militaer`, `zivildienst`.
Flags: `soldat`, `gedient`, `veteran`, `reservist`, `einsatz`, `orden_tapferkeit`, `offizier`, `general`, `spezialkraefte`, `ptbs`, `pilotenschein`, `sanitaeter`, `it_sicherheit`.

## Politik (`politics.ts`, `politics-events.ts`, `politics.json`)
Ämter: `gemeinderat`, `buergermeister`, `landtag`, `landeschef`, `parlament`, `senat` (US, CH), `minister`, `regierungschef`, `praesident`. Titel, Amtszeit und Wahlart je Land unter `countries`, Länder ohne freie Wahlen unter `closed`.
- Flags: `politiker`, `imAmt`, `amt:<id>`, `warImAmt`, `parteichef`, `bestechlich`.
- Gesetze wirken über `life.politics.policy` (`rentFactor`, `propertyTaxFactor`, `buildFactor`, `policeFactor`).
- Im Jahreslauf ist `character.age` noch das alte Alter, deshalb `now(state)` nutzen.

## Ruhm (`fame.ts`, `fame-state.ts`, `fame-moments.ts`, `fame.json`)
Bekanntheit 0 bis 100 ist das Maximum aus Followern, Beruf, Politik, Flags und `registerFameSource`. Lesen mit `fameScore(state)`. Accounts ab 13, Werbeverträge ab 16.
- `posts`: `fit` je Plattform, `skills`, `virality`, `risk`, `image`, `engagement`, `cost`, `needs`, Texte `texts`, `viral`, `flop` mit `{likes}`. `moments`: `when`, `options` mit `check`, `adv`, `fx`. `jobFame` und `flagFame` geben Bekanntheit durch Beruf oder Flags.
- Flags: `creator`, `viral`, `follower_100k`, `follower_1m`, `verifiziert`, `promi`, `superstar`, `sponsor`, `skandal`, `ruhm_preis`.

## Samtly (`samtly.ts`, `samtly.json`, ab 18)
Erfundene Bezahlplattform für Erotik-Creator, Abschnitt im Thema Ruhm. Drehs (drei im Jahr, mit Studio vier) bringen Fans, Güte aus Werten, Routine und Abwechslung. Abos laufen über `registerIncome` und werden wie Gehalt versteuert, 20 % behält die Plattform. Mit Maske weniger Fans, aber eher geheim. Sonderwünsche sind kleine Extra-Aufträge.
- Neuer Dreh: Eintrag in `shoots` (`skill`, `heat` 1 bis 3, `cost?`, `partner?`, `fans?`, `texts`, `flop`). Neuer Wunsch: `wishes`.
- Flags: `samtly`, `samtly_bekannt` (Umfeld weiß es), `samtly_star` (ab 5.000 Fans), `ex_samtly`.

## Schönheits-OPs (`schoenheit.ts`, `schoenheit.json`, `events-schoenheit.json`, ab 18)
Zustand `life.schoenheit`, Ansicht `BeautySection.tsx` im Thema Ich. Kleine Eingriffe wirken sofort, Operationen laufen als Szene `klinik` (Gruppen empfang, wunsch, risiko, optag). Pro Jahr je einmal.
- **Klinik** (`hinterhof`, `ausland`, `praxis`, `promi`): `faktor` Preis, `basis` Chance, `pfusch` Anteil unter den Fehlschlägen, `ruhe` Verschwiegenheit gegenüber der Presse. Schild, Arzt und Bewertung stehen je Leben fest. `mod` der Bewertung verschiebt die echte Chance, die Anzeige verrät es nicht.
- **Szene:** Punkte heben die Chance, dazu `ctx` `sicher` (Sorgfalt), `stil` (minus natürlich, plus auffällig), `laut` (Presse), `rabatt` (je 5 % zurück). Fragen nur für eine Klinik: `when.ctx.stufe` 1 bis 4.
- **Ergebnis:** `traum`, `gut`, `schief`, `pfusch`. Pfusch legt einen Fall an (`schoenheitspfusch`, im Hinterhof `hinterhofpfusch` und ein Jahr später `schoen_entzuendung`) und schaltet die Korrektur frei.
- **Maske** 0 bis 100: Jeder Eingriff macht künstlicher, der nächste bringt weniger, ab 80 schadet er. Eingriffe mit `haelt` lassen nach und nehmen ihren Anteil wieder mit.
- **Neuer Eingriff:** Eintrag in `eingriffe` mit `gut`, `schief`, `pfusch` und bei `haelt` auch `ende`. `nur` begrenzt die Kliniken, `setzt` vergibt ein Flag (`elfenohren`, `doppelgaenger`, `neues_gesicht`). Ein neues Gesicht senkt Fahndungsdruck und Beweise.
- Spuren im gezeichneten Gesicht: `faceWork` und `Face.tsx`.

## Musik (`src/life/musik.ts`, `projects-musik.json`, `events-musik.json`)
Band oder Solokarriere ab 13, Zustand `life.musik`, Ansicht `MusicSection.tsx` unter Abenteuer, Projekte. Nebenbei oder als eigener Beruf (`registerOwnCareer`, Id `musik`).
- **Kein Aktionslimit**, dafür Spannung: Jede Aktion hebt `stress`. Ab 35 kann nach jeder Aktion ein Krach kommen (Momente `mus_k_…` mit Gewicht 0). Freier Abend und Auszeit senken sie. Bandmitglieder sind echte Personen, unter Bindung 15 steigen sie aus.
- **Songs** haben eine Güte aus Können, Talent, Thema und Besetzung. Themen über Partner, Ex, Eltern oder Kind brauchen die Person und wirken auf sie (`reaction`). Ab fünf freien Songs gibt es ein Album.
- **Fans**: immer über `addFans`. `audience()` ist die Obergrenze aus Können, Talent und den fünf besten Songs (etwa 500 bis 20 Mio.), dazu bremst es innerhalb eines Jahres. Talent begrenzt auch das Können (`skillCap`). Zum Einstellen der Schwierigkeit zuerst diese beiden ändern.
- **Tour** ist eine Szene (`tour` in `projects-musik.json`, Liste `scenes`). `ctx`: `stress`, `ruf`, `fans` und `geld` in Prozent, `bond` für die Band. Bedingungen `band` und `gross` (ab Stadion).
- **Label**: `klein`, `indie`, `major`, `hai`. Der Vorschuss wird mit dem Anteil verrechnet, das Hai-Label nimmt auch von Gagen. Mit Anwalt gibt es eine Warnung.
- **Ende und Comeback**: `status: 'ende'`, ab zwei Jahren Pause ist ein Comeback möglich, je länger weg, desto mehr Fans kommen zurück.
- **In Ereignissen**: Bedingung `musik: false` (nie Musik gemacht) oder `{ aktiv, ende, band, solo, minFans, maxFans, minPeak, vertrag, song, hit, album, stress, jahreWeg, beruf }`. Effekt `musik: { start: { genre?, solo?, mit? }, fans, ruf, stress, skill, katalog, alle, mate, song, comeback, solo, aus, frei }`, `fans` und `katalog` in Prozent. Platzhalter `{band}` und `{hit}`.
