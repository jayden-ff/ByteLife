# Duell zu zweit

Zwei Menschen leben abwechselnd an einem Handy: gleicher Jahrgang, gleiche Stadt, zwei volle Leben. Sie können sich helfen, ärgern, herausfordern, Geld leihen, heiraten, gemeinsame Kinder haben und nach dem Tod spuken. Ohne Duell passiert in keinem dieser Module etwas, normale Leben behalten ihren Seed-Zufall.

| Datei | Aufgabe |
| --- | --- |
| `src/life/duell.ts` | Grundlage: Start, Steckbrief, Übergabe (`weitergeben`), Spiegelbild des Mitspielers, Kinder, Erbe |
| `src/life/duell-taten.ts` | Alles, was man miteinander anstellt, dazu Fragen, Antworten und Geisterstunde |
| `src/content/de/duell.json` | Aktionen, Antwortpools, Anträge, Wettkämpfe, Geister |
| `src/meta/duell.ts` | Abrechnung: fünf Teile wie beim Leben des Tages plus Duell, je höchstens 200 |
| `src/app/duell-storage.ts` | Duell und Einzelleben nebeneinander: eins läuft, das andere wartet |
| `src/ui/components/duell` | Anlegen, Übergabe und Abrechnung, Abschnitt im Thema Menschen |

## Aufbau
- Wer dran ist, ist der ganz normale Spielstand. Das wartende Leben liegt als JSON in `state.extra.duell.andere`. Speichern, Export und Import nehmen deshalb immer beide mit.
- Direkt anfassen darf man nur das Leben, das dran ist. Alles für das andere geht als `Post` in `duell.post` und kommt bei der Übergabe an: `text` sofort, der Rest als Frage (`duellFrage`, `beantworteDuell`).
- Vom anderen Leben sieht man den `Steckbrief` (`gegner(d)`), Stand der letzten Übergabe. Mehr Werte: dort ergänzen, nie `andere` auspacken.
- Der andere Mensch steht als Person `mitspieler` mit `spieler: true` in der Liste. Werte kommen nur aus dem Steckbrief (`spiegeln`), übliche Aktionen, Schicksal und Tod aus dem Zufall sind für diese Person gesperrt. Neue Systeme, die Menschen altern, sterben oder weggehen lassen, prüfen `p.spieler`.
- Gemeinsame Kinder tragen in beiden Leben dieselbe Nummer (`Person.duell`), Name und Tod gleicht die Übergabe ab.
- `duell.schirm` steuert die Vollbilder: Übergabe, Neuigkeiten, Geist, Abrechnung.

## Regeln
- Standard: ab 6, Wechsel alle 2 Jahre, Schluss mit 50. Wählbar sind Einstieg, Takt, Ende und gleich oder verschieden reiche Familien.
- Jede Aktion geht einmal je Zug. Hilfe bringt 10 Punkte, eine unentdeckte Gemeinheit 15, ein Sieg 25, Kneifen dem anderen einen halben Sieg.
- Entdeckung: `spur` der Aktion plus 16 Prozentpunkte je weiterer Gemeinheit im selben Zug. Wer nicht auffliegt, heißt beim Opfer „Jemand“. Das Opfer kann nachforschen oder beschuldigen. Aktionen mit `zufall` kommen selten auch ohne Täter vor, damit Beschuldigen ein Risiko bleibt.
- Wettkämpfe: drei Taktiken im Kreis (jede schlägt die nächste), dazu die Werte aus `werte` und etwas Glück.
- Ist jemand tot, spielt die andere Person allein weiter. Alle fünf Jahre ist Geisterstunde.
- Bei einer Scheidung gibt der reichere Mensch ein Drittel des Unterschieds ab. Geerbt wird je nach Beziehung: Eheleute die Hälfte (ohne Kinder alles), Paare ein Zehntel, enge Freunde 3 Prozent.

## Neue Inhalte
```sh
./bl neu duell aktionen <<'TEXT'
{"id":"wecker","art":"fies","emoji":"⏰","name":"Wecker verstellen || Change the alarm","hint":"… || …","ab":6,"spur":0.4,"zufall":true,
 "wirkung":{"stats":{"happiness":-3}},"ich":"{name} kommt zu spät. || {name} is late.","text":"{wer} hat deinen Wecker verstellt. || {wer} changed your alarm.",
 "antworten":[{"label":"… || …","text":"… || …","ich":{"stats":{"happiness":2}}}]}
TEXT
```
- `ich` steht im Lebenslauf der handelnden Person, `text` ist die Frage beim Ziel. `{name}` ist immer das Gegenüber, `{wer}` der Name oder „Jemand“, `{betrag}` Geld.
- Zwei eigene Antworten je Aktion reichen, zwei weitere kommen aus dem Pool (`nett`, `fies`, `anonym`, `bitte`). `probe` macht eine Antwort unsicher, `du` und `sag` wirken zurück auf die andere Person.
- `wenn` grenzt nach der Lage des Ziels ein (Job, Schule, Haft, Partner), `fern` erlaubt die Aktion aus einer anderen Stadt, `sonder` hängt an Code.
- Neue Wettkämpfe, Anträge und Geister genauso, Liste `wettkaempfe`, `antraege`, `geister`. Anträge brauchen zusätzlich einen Fall in `annehmen`.
- Erfolge: Prüfung `duell` (`true`, `freunde`, `feinde`, `ehe`, `ex`, `kind`) und die Metriken `duellSiege`, `duellStreiche`, `duellPunkte`, siehe `achievements-duell.json`.
