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
