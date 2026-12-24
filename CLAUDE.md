# NextLife

Textbasierter Lebenssimulator als PWA fürs iPhone. TypeScript, React, Vite, Vitest. Hobbyprojekt von Jayden, Texte und Kommentare auf Deutsch.

## Arbeitsweise
- **Tempo und neue Features zuerst.** Fehler sind hier nicht kritisch. Kein langes Testen, Messen oder Optimieren.
- Vor dem Push einmal `./bl check`. Nie die ganze Testsuite lokal starten, die läuft in der CI. Balance (`./bl sim`) nur bei Änderungen an Geld, Gehältern oder Sterblichkeit.
- Ein Push auf `main` veröffentlicht automatisch, wenn Kerntests und Build durchlaufen.
- **Erst mergen, wenn der Check `pruefung` am Pull Request grün ist** (Kerntests und Build, etwa 1 Minute). Schlägt erst der Lauf auf `main` fehl, ist das Update nicht online und Jayden bekommt eine Mail.
- `pruefung` und `balance` verschicken keine Mails: Dort ist der Lauf immer grün, nur der Check wird rot. Also den Check ansehen, nicht den Lauf: `gh api repos/{owner}/{repo}/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.conclusion]|@tsv'`.

## Lesen, ohne Tokens zu verbrennen
Inhalte und Übersetzungen sind über 2,5 MB groß, einzelne Module 70 KB. **Nie ganze Dateien aus `src/content`, `src/i18n/en` oder große Module öffnen, dort kein `cat` und kein `grep`.** Stattdessen `./bl` (ohne Argumente: Hilfe):

| Ziel | Befehl |
| --- | --- |
| Wo liegt etwas? | `./bl karte recht` (Module mit Zweck), `./bl suche Kaution` (Code und Texte, beide Sprachen) |
| Datei verstehen | `./bl umriss housing`, gefiltert `./bl umriss housing miet` |
| Funktion oder Eintrag lesen | `./bl zeig lawAction recht_kaution` |
| Was gibt es schon? | `./bl liste events-law`, `./bl liste scenes interview` |
| Wer nutzt ein Flag? | `./bl flag geerbt` |
| Ansicht prüfen | `./bl bild --alter 30 --thema wohnen` (mehr: `--hilfe`), dann `/tmp/bild.png` ansehen |

Zum Ändern im Code nur den Zeilenbereich aus `umriss` lesen, dann editieren.

## Schreiben, beide Sprachen in einem Schritt
Deutsch ist die Quelle, Englisch Pflicht. Inhalte über `./bl neu`, Texte als `Deutsch || English`:

```sh
./bl neu events-law <<'TEXT'
{"id":"recht_x","title":"Titel || Title","text":"… || …","emoji":"🔑","conditions":{"minAge":18},"weight":2,"cooldown":12,
 "choices":[["Antwort || Answer",[3,"Geht gut. || Works.",{"moneyLocal":500}],[1,"Geht schief. || Fails."]],
            ["Nur ab 30 || Only from 30",{"conditions":{"minAge":30}},["Ein Ausgang. || One outcome."]]]}
TEXT
```
- Kurzform: Antwort `["Text", {Zusatz}?, Ausgang, …]`, Ausgang `[Gewicht?, "Text", {Effekte}?]`. `zeig` druckt dieselbe Form: ausgeben, ändern, zurück an `neu` (gleiche Id ersetzt).
- **Große Pools:** Neue Ereignisse, Szenenfragen und Momente bekommen 8 bis 10 sehr verschiedene Antworten (vernünftig, frech, warm, absurd). Zu sehen sind immer vier davon, zuerst die noch nie gezeigten.
- Mehr Antworten für Vorhandenes (Ereignisse, Szenen, Firma, Politik, Projekte, Fenster wie Börsencrash oder Klage) in Serie: `./bl antwort`, Kurzform in `docs/ereignisse.md`.
- Andere Listen mit Pfad: `./bl neu scenes scenes/interview/steps`. Eine neue Datei `events-<thema>` wird angelegt und automatisch geladen.
- Im Code die Übersetzung direkt anhängen: `` tr`Du zahlst ${x}.`/*You pay {0}.*/ ``. `./bl check` trägt sie ein und entfernt den Kommentar.
- Fehlt etwas, zeigt `./bl en` nummerierte Texte. Ausfüllen über die Eingabe: `1 English text` je Zeile.

## Aufbau
- `src/core` Spielkern (Zustand, Zufall mit Seed, Ereignisse), `src/life` alle Systeme, `src/world` Länder und Preise, `src/meta` Erfolge, `src/ui` Oberfläche, `src/app` Speichern und `useGame`, `src/sim` Bots für die Balance.
- `src/content/de` Inhalte, `src/content/world` Länderdaten. Die `en`-Ordner ändert nur `./bl`.
- Systeme kennen sich nicht direkt, sie melden sich in `src/life/hooks.ts` an (Kosten, Vermögen, Umzug, Jahreslauf, Bekanntheit …).
- Neues System: Datei in `src/life` mit einem Satz Zweck im Kopfkommentar, Zeile in `src/life/index.ts`, optionales Feld in `LifeData` (`src/life/types.ts`), Kosten zusätzlich in `lineInfo` (`FinanceCard.tsx`), ein Absatz im passenden `docs/`.

## Vorher lesen, je nach Thema
| Thema | Datei |
| --- | --- |
| Ereignisse, Ketten, Szenen, Bedingungen, Effekte, Platzhalter, Chaos-Modus | `docs/ereignisse.md` |
| Geld, Börse, Firma, Wohnen, Autos, Berater | `docs/geld.md` |
| Menschen, Erbe, Dynastie, Königshaus, Sorgerecht, Haustiere, Reisen, Insel, Lebensziele | `docs/familie.md` |
| Duell zu zweit (zwei Leben an einem Handy) | `docs/duell.md` |
| Jobs, Hobbys, Sport, Militär, Politik, Ruhm, Schönheits-OPs, Musik | `docs/karriere.md` |
| Akte (Klagen, Anzeigen), Kriminalität, Haft | `docs/recht.md` |
| Projekte (Zoo, Casino, Film, eigener Staat …) | `docs/projekte.md` |
| Länder, Abschlüsse, Umzug, Weltlage, Kalender, echte Geschehnisse, Promis | `docs/welt.md` |
| Erfolge, Challenges, Sammlung | `docs/erfolge.md` |
| Oberfläche, Symbole, neue Ansichten | `docs/ui.md` |
| Balance messen, Stellschrauben, Kennzahlen | `docs/balance.md` |

## Fallstricke
- Geld in Inhalten ist Euro auf deutschem Niveau: Effekt `moneyLocal`, im Text `{€50}`, im Code `localPrice` und `localSalary`. Nie `money` in Ereignissen.
- Logik nie an Anzeigetexte hängen, nur an Ids. Ids klein und ohne Leerzeichen.
- Namen im Text nur im Nominativ („Du verklagst Herr Möller“ ist falsch). Berufstitel in Doppelform („Architekt/in“).
- Neue Ereignisse verschieben den Seed-Zufall. Fällt dadurch ein Seed-Test, den Seed im Test wechseln, nicht die Logik.
- Alte Spielstände müssen laden: neue Felder optional, beim Lesen Standardwerte setzen.
- Hauptansicht ruhig halten: kein neuer Bereich. Neues kommt als Ereignis, als Fall oder als Abschnitt in ein vorhandenes Thema.
