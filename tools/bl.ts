/*
 * ./bl: Werkzeug zum schnellen Finden, Lesen und Ändern, ohne große Dateien zu öffnen. Aufruf ohne Argumente zeigt die Hilfe.
 * Alle Ausgaben entstehen frisch aus Code und Inhalten und sind absichtlich kurz.
 */
import { karte, sucheCode, umriss, zeigCode } from './code.ts';
import { antwort } from './antworten.ts';
import { flagInhalt, liste, neu, sucheInhalt, weg, zeigInhalt } from './inhalte.ts';
import { check, en, sim } from './pruefen.ts';

const HILFE = `./bl karte [filter]            Module: Zeilen, Datei, Zweck
./bl umriss <datei> [filter]   Funktionen und Typen mit Zeilenbereich
./bl zeig <name|id> …          Quelltext eines Symbols oder Inhalt eines Eintrags ("Deutsch || English")
./bl suche <regex>             Treffer in Code und Inhalten, gekürzt
./bl liste [datei] [filter]    Einträge einer Inhaltsdatei, eine Zeile je Eintrag
./bl flag <flag>               wer ein Flag setzt, löscht oder verlangt
./bl neu <datei> [liste] <<E   Einträge anlegen oder ersetzen (JSON, Texte als "Deutsch || English")
./bl antwort <<E              weitere Antworten in Serie anhängen (Kurzform: docs/ereignisse.md)
./bl weg <id> …                Einträge löschen
./bl en [<<E]                  fehlende Übersetzungen zeigen oder ausfüllen ("nr Text" je Zeile)
./bl check [testname …]        Übersetzungen, Typen und passende Tests (höchstens 50)
./bl sim [art] [anzahl]        Balance: aktiv krimi ruhm politik sport firma laender erfolge
./bl bild [--hilfe]            Screenshot im Handyformat aus einem erzeugten Spielstand`;

const [befehl, ...args] = process.argv.slice(2);
const brauche = (n: number) => {
  if (args.length < n) {
    console.error(HILFE.split('\n').find((z) => z.startsWith(`./bl ${befehl}`)));
    process.exit(1);
  }
};

switch (befehl) {
  case 'karte': karte(args[0]); break;
  case 'umriss': brauche(1); umriss(args[0], args[1]); break;
  case 'zeig': {
    brauche(1);
    for (const name of args) {
      // Beides zeigen: Ein Name kann Funktion und Eintrag zugleich sein.
      const code = zeigCode(name);
      if (!zeigInhalt(name) && !code) console.log(`„${name}“ nicht gefunden. Ähnliches: ./bl suche ${name}`);
    }
    break;
  }
  case 'suche': brauche(1); sucheCode(args.join(' ')); sucheInhalt(args.join(' ')); break;
  case 'liste': liste(args[0], args[1]); break;
  case 'flag': brauche(1); flagInhalt(args[0]); sucheCode(`['"\`]${args[0]}['"\`]`); break;
  case 'neu': brauche(1); neu(args[0], args[1]); break;
  case 'antwort': antwort(); break;
  case 'weg': brauche(1); weg(args); break;
  case 'en': en(); break;
  case 'check': check(args); break;
  case 'sim': sim(args[0], args[1]); break;
  case 'bild': await (await import('./bild.ts')).bild(args); break;
  default: console.log(HILFE);
}
