# Weltdaten (`src/content/world`)

Länder, Städte, Schulsysteme, Hochschulen, Autos und Namen. Gelesen von `src/world` (Wirtschaft, Ort, Abschlüsse) und `src/life/education.ts` (Bildungsweg). Alle Geldbeträge in `schools.json` und `cars.json` sowie Jobgehälter in `content/de/jobs.json` sind **Euro auf deutschem Niveau** und werden mit `localWage`, `localSalary` und `localPrice` auf Land und Stadt umgerechnet. Studiengebühren in `universities.json` stehen direkt in Landeswährung.

| Datei | Inhalt |
| --- | --- |
| `countries.json` | 23 Länder auf allen Kontinenten mit Währung, Lohn-, Preis-, Miet- und Autopreisniveau, Steuerkurve, Mindestlohn, Altersgrenzen, Regionen (Bundesländer, Kantone, US-Staaten …) mit Abweichungen (G8/G9, sechsjährige Grundschule, Staatssteuern, Mindestlöhne, gebührenfreies Studium in Schottland) |
| `cities.json` | 341 Städte mit Region, Einwohnern, Kosten- und Lohnfaktor |
| `schools.json` | Abschlüsse (länderübergreifende Ids mit Anzeigenamen je Land, ISCED-Stufe, Gruppen), Schulsysteme je Land, Ausbildungsberufe |
| `universities.json` | 25 Studienfächer (NC über `demand`), Hochschularten, 438 Hochschulen mit Prestige, Gebühren, Mindestnote, Zulassungsquote, SAT |
| `cars.json` | 29 Marken, 84 Modelle, Fahrzeugklassen mit Unterhalt |
| `names.json` | Vor- und Nachnamen je Land (in lateinischer Umschrift) |
| `justice.json` | Strafrecht je Land: Strafmündigkeit, Erwachsenenstrafrecht, Strafmaß-Faktor, Höchststrafe, Bewährung, vorzeitige Entlassung, Deals, Tilgungsfristen im Führungszeugnis, Ermittlungsstärke, Anwaltskosten (eigene, gerundete Annahmen) |
| `law.json` | Zivilrecht je Land für die Akte: Fristen in Spieljahren, Gerichtskosten, wer die Kosten trägt, Faktor auf zugesprochene Summen, Geschworene, Erfolgshonorar |
| `inheritance.json` | Erbschaftssteuer je Land: Freibeträge für Kinder und Ehepartner, Tarif (Stufen- oder Staffeltarif), Besteuerung je Kind oder des ganzen Nachlasses, Verschonung von Betriebsvermögen |

## Abschluss-Ids (für Jobs und Ereignisse)

`pflichtschule`, `mittlere_reife`, `fachhochschulreife`, `hochschulreife`, `ged`, `ausbildung`, `meister`, `associate`, `bachelor`, `master`, `staatsexamen`, `mba`, `jd`, `md`, `doktor`.
Ein Abschluss erfüllt auch seine `groups` (z. B. `hochschulreife` erfüllt `fachhochschulreife`). Auf der Figur stehen sie als Flags `qual:<id>`, dazu `country:DE`, `region:DE-BY`, `city:muenchen`, `citysize:metropole|grossstadt|mittelstadt|kleinstadt|dorf` und `field:<fach>`.

## Quellen und Lizenz

Die Werte sind von Hand zusammengestellte, gerundete Fakten (Stand etwa 2025) und eigene Schätzungen. Es wurden keine fremden Datensätze kopiert; aus dieser Umgebung waren offene Quellen wie GeoNames, World Bank oder Wikidata nicht erreichbar. Orientierung:

- Einwohner: amtliche Statistiken (Destatis, U.S. Census Bureau, ONS, INSEE, ISTAT, INE, CBS, GUS, TÜİK, Statistik Austria, BFS).
- Löhne, Preisniveau, Mindestlöhne, Abgaben: Eurostat (Preisniveauindizes), OECD (Taxing Wages), nationale Mindestlohngesetze.
- Schulsysteme und Abschlüsse: KMK (Deutschland), Eurydice (EU), ISCED 2011 (UNESCO).
- Studiengebühren: Angaben der Hochschulen bzw. Bundesländer für 2025/26, gerundet.
- Neuwagenpreise: Listenpreise der Hersteller in Deutschland, gerundet.

Namen von Hochschulen, Städten und Automarken sind Fakten. **Logos werden nicht eingebettet**: `logo` ist ein leerer Platzhalter, die Oberfläche zeigt Emojis. Wer echte Logos ergänzen will, braucht die Erlaubnis der Rechteinhaber.

## Annahmen (bitte prüfen)

- Lebenshaltung Einzelperson in Deutschland 15.000 € im Jahr (40 % Miete). Über dem Grundbedarf fließen 35 % des Nettos in den Lebensstil, darunter fällt nur die halbe Lücke an (WG, Wohngeld).
- Fach-NC = `demand` × `strictness` des Landes; Medizin mindestens 0,95.
- Schulformen nach Noten (Deutschland: Gymnasium ab Note 58/100, mit Elternwunsch ab 48 zu 40 %).
- Stipendien an teuren Privatunis zufällig 0 bis 70 % (+20 % bei sehr guten Noten).

## Länder außerhalb Europas (seit Dezember 2026)

Kanada, Mexiko, Brasilien, Argentinien, Japan, Südkorea, China, Indien, Vereinigte Arabische Emirate, Südafrika, Nigeria und Australien. Werte gerundet, Stand etwa 2025/26, ohne Gewähr; aus dieser Umgebung waren nur wenige Quellen direkt abrufbar, viele Zahlen sind Schätzungen.

- Mindestlöhne (Stundenlohn in Landeswährung): Kanada Bund 17,75 CAD (Provinzen eigene Werte), Mexiko 315 MXN/Tag (≈ 39/h, Grenzzone höher), Brasilien 1.621 BRL/Monat (≈ 7,4/h), Argentinien ≈ 330.000 ARS/Monat, Japan Landesschnitt 1.121 JPY (Tokio 1.226), Südkorea 10.320 KRW, China je Provinz (Schanghai, Peking, Guangdong höher), Indien nationale Untergrenze ≈ 178 INR/Tag, Südafrika ≈ 30 ZAR, Nigeria 70.000 NGN/Monat, Australien 24,95 AUD. VAE ohne gesetzlichen Mindestlohn (Untergrenze 10 AED geschätzt).
- Lohnniveau (`wageIndex`): Medianlöhne nach OECD, ILO und nationalen Statistikämtern, gerundet. Wechselkurse grob Ende 2025 (Argentinien schwankt stark).
- Preis- und Mietniveau: Für Länder mit niedrigen Löhnen beschreibt `priceIndex` den **lokalen Warenkorb**, nicht den deutschen. Sonst könnte sich in Indien oder Nigeria selbst ein Medianverdiener das Leben nicht leisten. Verhältnis Lebenshaltung zu Medianlohn liegt dadurch zwischen dem deutschen Wert und dem der Türkei.
- Abgaben: effektive Quoten nach OECD Taxing Wages bzw. Steuertarifen; VAE ohne Einkommensteuer, Indien mit großem Freibetrag.
- Schulsysteme vereinfacht nach den nationalen Stufen (z. B. Japan 6-3-3, Korea 6-3-3, China 6-3-3 mit Gaokao, Indien 10+2, Südafrika mit Matric, Nigeria 6-3-3 mit WASSCE und JAMB). Zentrale Aufnahmeprüfungen (Gaokao, Suneung, Kyōtsū-Test, ENEM, CUET, EmSAT, JAMB) zählen wie die YKS zu 60 % für die Studienzulassung.
- Hochschulen: echte Namen, Prestige als eigene Einschätzung (Rankings wie QS/THE als Orientierung), Gebühren für Einheimische an staatlichen Hochschulen (Argentinien, Brasilien, Mexiko öffentlich fast frei; Universität von Buenos Aires ohne Aufnahmeprüfung).
- Justiz: grobe eigene Annahmen (Strafmündigkeit nach nationalem Recht, Ermittlungsstärke und Anwaltskosten geschätzt). Indien, China und Nigeria ohne Tilgung von Einträgen.
- Erbschaftssteuer: Japan (10–55 %, Grundfreibetrag geteilt auf die Erben vereinfacht), Südkorea (10–50 % auf den Nachlass, 500 Mio. KRW Pauschalabzug), Südafrika (20 % über 3,5 Mio. ZAR, 25 % über 30 Mio.), Brasilien (ITCMD 4–8 % je Bundesstaat, vereinfacht gestaffelt). Kanada, Australien, Mexiko, Argentinien, China, Indien, VAE und Nigeria ohne Erbschaftssteuer.
- Politik: Ämter und Wahlsysteme vereinfacht je Land. In China und den VAE gibt es keine freien Wahlen; der Politik-Tab erklärt das statt Ämter anzubieten.

## Zivilrecht (`law.json`, Stand 2026, stark vereinfacht)

Eine Runde ist ein Jahr. Fristen unter einem Jahr (z. B. drei Wochen für die Kündigungsschutzklage in Deutschland) stehen als 0 und gelten nur im selben Lebensjahr. Fälle aus der Kindheit laufen vereinfacht überall ab 18.

- Nachgelesen: Deutschland 3 Jahre (§§ 195, 199 BGB), Großbritannien 6 Jahre Vertrag und 3 Jahre Personenschaden, Frankreich 5 und 10 Jahre, Spanien 1 Jahr außerhalb von Verträgen, Italien 10 und 5, Niederlande 5, Polen 3 Jahre für unerlaubte Handlungen (Vergleichstabelle von Bird & Bird), Japan 5 Jahre, auch für Körperschäden (Chambers Litigation 2026), Mexiko 10 Jahre allgemein und keine Gerichtsgebühren (Chambers Litigation 2027), VAE 3 Jahre für Schäden (Art. 258 des Zivilgesetzbuchs von 2025).
- Kosten: In den USA zahlt jeder seinen Anwalt selbst, in Brasilien trägt der Verlierer meist 10 bis 20 % des Streitwerts, in Japan zahlt in der Regel jede Seite selbst (Federal Judicial Center, Chambers).
- Alle übrigen Werte (`fee`, `loserPays`, `award`, `report`, `complaint`, restliche Länder) sind eigene Einschätzungen und keine Rechtsauskunft.

## Erbschaftssteuer (`inheritance.json`, Stand 2026, gerundet)

- Deutschland: Freibetrag je Kind 400.000 €, Ehepartner 500.000 €, Steuerklasse I mit 7 bis 30 % auf den ganzen Betrag; Firmen zu 85 % verschont (Regelverschonung).
- Österreich (seit 2008), Schweiz (fast alle Kantone für Kinder) und Polen (nächste Angehörige mit Meldung): für Kinder keine Steuer.
- USA: Bundes-Nachlasssteuer 40 % über 15 Mio. $ je Person (ab 2026). Bundesstaaten mit eigener Steuer sind nicht abgebildet.
- Großbritannien: 40 % über 325.000 £ plus 175.000 £, wenn das Wohnhaus an Kinder geht; Ehepartner frei; Betriebe vereinfacht zu 75 % verschont.
- Frankreich: 100.000 € je Kind, 5 bis 45 % gestaffelt; Ehepartner frei; Pacte Dutreil 75 %.
- Italien: 1 Mio. € je Kind, 4 % darüber; Firmen bei Fortführung frei.
- Spanien: stark regional; vereinfacht wie in den Regionen mit 99 % Bonus für Kinder (100.000 € frei, 1 %).
- Niederlande: 26.230 € je Kind, Partner 828.035 €, 10 % bis 158.669 €, darüber 20 % (Belastingdienst 2026); Firmen vereinfacht zu 90 % verschont.
- Türkei: 1 bis 10 % gestaffelt, Freibetrag je Kind etwa 3 Mio. TRY. Werte geschätzt, weil keine amtliche Tabelle für 2026 erreichbar war. Bitte prüfen.
