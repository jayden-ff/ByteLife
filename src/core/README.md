# Spielkern (`src/core`)

Reines TypeScript ohne UI-Abhängigkeiten. Alle Funktionen geben einen neuen Zustand zurück und verändern den alten nicht.

## Ablauf

```ts
import { createCatalog, newLife, ageUp, choose, pendingChoices } from './core';
import events from '../content/de/events.json';

const catalog = createCatalog(events, { effectHandlers: { /* grades: (state, value, rng) => ... */ } });
let state = newLife({ seed: 1234, firstName: 'Mia', lastName: 'Berg' });

state = ageUp(state, catalog).state;          // ein Jahr: altern, Drift, Todesprüfung, max. ein Ereignis
const open = pendingChoices(state, catalog);  // null oder { event, choices: [{ index, id, label }] }
if (open) state = choose(state, catalog, open.choices[0].index).state;
```

`GameState` ist reines JSON und kann direkt gespeichert werden. Er enthält den Zustand des Zufallsgenerators, ein geladener Stand läuft also exakt gleich weiter.

## Ereignisformat

```jsonc
{
  "id": "lotto", "title": "Lottoschein", "text": "Kaufst du einen?",
  "weight": 1, "once": false,
  "conditions": { "minAge": 18, "maxAge": 99, "stats": { "smarts": { "min": 20 } }, "money": { "min": 5 },
                  "flagsAll": [], "flagsNone": [], "inSchool": false, "hasJob": true },
  "choices": [
    { "id": "kaufen", "label": "Kaufen", "conditions": {},
      "outcomes": [ { "chance": 99, "text": "Leider nichts.", "effects": { "money": -5 } },
                    { "chance": 1,  "text": "Gewonnen!",     "effects": { "money": 100000, "stats": { "happiness": [10, 30] } } } ] }
  ]
}
```

- Entweder `choices` (Spieler wählt) oder `outcomes` (wirkt sofort), nie beides.
- `chance` und `weight` sind relative Gewichte, keine Prozent.
- Stats: `happiness`, `smarts`, `looks`, `health`, `fitness` (0 bis 100, geklemmt). `money` ist nicht geklemmt.
- Effektwerte sind eine Zahl oder `[min, max]` (gewürfelt).
- `effects`: `stats`, `money`, `setFlags`, `clearFlags`, `death` (Ursache als Text oder `true`), plus registrierte Zusatzeffekte.
- `inSchool` / `hasJob` prüfen die gleichnamigen Flags.
- `flagsAny`: mindestens eines der Flags muss gesetzt sein.
- `cooldown`: Ereignis frühestens nach so vielen Jahren wieder. `weight: 0`: nur als Folgeereignis.
- `followUp: { event, inYears, keepSubject? }` plant ein Ereignis für später; geplante Ereignisse haben Vorrang vor dem Zufall.
- `subject`: wird über den `subjectResolver` des Katalogs aufgelöst (beteiligte Person). Texte laufen durch `formatText` des Katalogs.
- Zusätzliche Bedingungsschlüssel prüft `conditionHandlers` mit Zugriff auf den Zustand. `eventFilter` kann Ereignisse ganz ausblenden (z. B. in Haft).
- `validateEvents(data, { extraEffectKeys, extraConditionKeys, allowSubject })` liefert alle Fehler als lesbare Liste, auch Folgeereignisse ohne Ziel.

## Annahmen (bitte prüfen)

- Startwerte gleichverteilt 10 bis 90, Glück 50 bis 100.
- Natürliche Drift pro Jahr: Fitness sinkt ab 30, Gesundheit ab 50 (ab 70 schneller), Aussehen ab 60; Intelligenz steigt bis 18; Glück schwankt um ±2.
- Sterblichkeit: `0,000028 · e^(0,0956 · Alter)` (an die deutsche Sterbetafel angelehnt), skaliert mit `1,5 − Gesundheit/100`. Gesundheit 0 ist sofort tödlich, mit 120 ist Schluss.
- Höchstens ein Ereignis pro Jahr; passt keins, passiert nichts.
