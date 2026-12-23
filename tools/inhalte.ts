/* Inhalte (JSON) finden, lesen und ändern. Einträge sind Objekte mit id (bei Szenen kind), egal wie tief sie liegen. */
import fs from 'node:fs';
import path from 'node:path';
import { placeholders, SKIP_CONTENT_FILES, SKIP_FIELDS_BY_FILE } from '../src/i18n/extract.ts';
import { ID_FIELDS, isIdValue, looksLikeText } from '../src/i18n/text.ts';
import { ausschnitt, dateien, kurz, lies, ROOT } from './code.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };
interface Eintrag { datei: string; pfad: string; id: string; wert: Obj; liste: Json[]; index: number }

const TRENNER = ' || ';
const istObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export const alleDateien = () => [...dateien('src/content/de', /\.json$/), ...dateien('src/content/world', /\.json$/)];
const lade = (f: string): Json => JSON.parse(lies(f));
const kennung = (v: Json): string | null => (istObj(v) ? ((typeof v.id === 'string' && v.id) || (typeof v.kind === 'string' && v.kind) || null) : null);

/** Eine Zeile je kleinem Wert, große Werte werden Ebene für Ebene aufgeteilt. So bleiben Diffs und Treffer kurz. */
export function format(v: Json, ebene = 0): string {
  const eng = JSON.stringify(v);
  if (typeof v !== 'object' || v === null || (ebene > 0 && eng.length <= 500)) return eng;
  const pad = ' '.repeat(ebene + 1);
  const teile = Array.isArray(v) ? v.map((x) => format(x, ebene + 1)) : Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${format(x, ebene + 1)}`);
  if (!teile.length) return eng;
  const [auf, zu] = Array.isArray(v) ? '[]' : '{}';
  return `${auf}\n${teile.map((t) => pad + t).join(',\n')}\n${' '.repeat(ebene)}${zu}`;
}
const schreibe = (f: string, v: Json) => fs.writeFileSync(path.join(ROOT, f), `${format(v)}\n`);

export function eintraege(datei: string, daten = lade(datei)): Eintrag[] {
  const out: Eintrag[] = [];
  const geh = (v: Json, pfad: string) => {
    if (Array.isArray(v)) {
      v.forEach((x, index) => {
        const id = kennung(x);
        if (id) out.push({ datei, pfad, id, wert: x as Obj, liste: v, index });
        geh(x, id ? `${pfad}/${id}` : pfad);
      });
    } else if (istObj(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'object') geh(x, pfad ? `${pfad}/${k}` : k);
  };
  geh(daten, '');
  return out;
}

// Englische Texte ----------------------------------------------------------

/** Reihenfolge wie im Spiel (src/i18n/en.ts): Bei doppelten Texten gewinnt die Übersetzung der Inhalte. */
export const enDateien = () => [...dateien('src/i18n/en', /\.json$/), ...dateien('src/content/en', /\.json$/)];
let woerterbuch: Map<string, string> | null = null;
export const englisch = () => (woerterbuch ??= new Map(enDateien().flatMap((f) => Object.entries(JSON.parse(lies(f)) as Record<string, string>).filter(([, v]) => v))));

/** Übersetzbare Texte abbilden, Ids und Namen unverändert lassen (gleiche Regeln wie extract.ts). */
function texte(v: Json, datei: string, fn: (s: string) => string): Json {
  const name = path.basename(datei);
  const aus = new Set([...ID_FIELDS, ...(SKIP_FIELDS_BY_FILE[name] ?? [])]);
  const geh = (x: Json, an: boolean): Json => {
    if (typeof x === 'string') return an && (x.includes(TRENNER) || looksLikeText(x)) ? fn(x) : x;
    if (Array.isArray(x)) return x.map((y) => geh(y, an));
    if (istObj(x)) return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, geh(y, an && !(aus.has(k) && isIdValue(y)))]));
    return x;
  };
  return geh(v, !SKIP_CONTENT_FILES.has(name));
}

export const enDatei = (f: string) => `src/content/en/${f.includes('/world/') ? 'world-' : ''}${path.basename(f)}`;

/** Trägt Übersetzungen ein. Steht der deutsche Text schon in einer anderen Datei, gilt überall die neue Fassung. */
export function setzeEnglisch(ziel: string, paare: Map<string, string>) {
  for (const f of new Set([ziel, ...enDateien()])) {
    const alt: Record<string, string> = fs.existsSync(path.join(ROOT, f)) ? JSON.parse(lies(f)) : {};
    let neuerStand = false;
    for (const [de, en] of paare) if ((f === ziel || de in alt) && alt[de] !== en) { alt[de] = en; neuerStand = true; }
    if (!neuerStand) continue;
    const sortiert = Object.fromEntries(Object.entries(alt).sort(([a], [b]) => a.localeCompare(b, 'de')));
    fs.writeFileSync(path.join(ROOT, f), `${JSON.stringify(sortiert, null, 1)}\n`);
  }
  woerterbuch = null;
}

const PRONOMEN = new Set(['sie', 'Sie', 'ihr', 'ihre']);
export const platzhalterGleich = (de: string, en: string) => {
  const p = (s: string) => placeholders(s).filter((x) => !PRONOMEN.has(x)).join();
  return p(de) === p(en);
};

// Kurzform für Ereignisse --------------------------------------------------
// Antwort: ["Text", {Zusatzfelder}?, Ausgang, …], Ausgang: [Gewicht?, "Text", {Effekte}?]

export function kuerze(e: Obj): Obj {
  const ausgang = (o: Json): Json => {
    if (!istObj(o) || Object.keys(o).some((k) => !['chance', 'text', 'effects'].includes(k)) || typeof o.text !== 'string') return o;
    return [...(o.chance === 1 || o.chance === undefined ? [] : [o.chance]), o.text, ...(istObj(o.effects) && Object.keys(o.effects).length ? [o.effects] : [])];
  };
  const aus = { ...e };
  if (Array.isArray(e.outcomes)) aus.outcomes = e.outcomes.map(ausgang);
  if (Array.isArray(e.choices) && e.choices.every((c) => istObj(c) && Array.isArray(c.outcomes))) {
    aus.choices = (e.choices as Obj[]).map(({ label, outcomes, ...rest }) => [label, ...(Object.keys(rest).length ? [rest] : []), ...(outcomes as Json[]).map(ausgang)]);
  }
  return aus;
}

export function entkuerze(e: Obj): Obj {
  const ausgang = (o: Json): Json => {
    if (!Array.isArray(o)) return o;
    const [chance, text, effects] = typeof o[0] === 'number' ? o : [1, ...o];
    return { ...(chance === 1 ? {} : { chance }), text, ...(effects ? { effects } : {}) };
  };
  const voll = { ...e };
  if (Array.isArray(e.outcomes)) voll.outcomes = e.outcomes.map(ausgang);
  if (Array.isArray(e.choices)) {
    voll.choices = e.choices.map((c) => {
      if (!Array.isArray(c)) return c;
      const [label, ...rest] = c;
      const zusatz = istObj(rest[0]) && !('text' in rest[0]) ? (rest.shift() as Obj) : {};
      return { ...zusatz, label, outcomes: rest.map(ausgang) };
    });
  }
  return voll;
}

// Befehle ------------------------------------------------------------------

export function zeigInhalt(id: string): boolean {
  let da = false;
  for (const f of alleDateien()) {
    if (!lies(f).includes(`"${id}"`)) continue;
    for (const e of eintraege(f)) {
      if (e.id !== id) continue;
      da = true;
      const text = format(kuerze(texte(e.wert, f, (s) => (englisch().has(s) ? s + TRENNER + englisch().get(s) : s)) as Obj));
      console.log(`${path.basename(f)} ${e.pfad}\n${text.length > 9000 ? `${text.slice(0, 9000)}\n… gekürzt, Teile einzeln zeigen` : text}`);
    }
  }
  return da;
}

const titel = (w: Obj) => String(w.title ?? w.name ?? w.label ?? w.text ?? '');

function findeInhalt(name: string): string[] {
  const alle = alleDateien();
  const genau = alle.filter((f) => path.basename(f, '.json') === name.replace(/\.json$/, ''));
  return genau.length ? genau : alle.filter((f) => path.basename(f).includes(name));
}

export function liste(name?: string, filter?: string) {
  const treffer = name ? findeInhalt(name) : alleDateien();
  const re = filter ? new RegExp(filter, 'i') : null;
  if (treffer.length !== 1) {
    // Übersicht: je Datei die Listen mit Anzahl.
    for (const f of treffer) {
      const daten = lade(f);
      const l = istObj(daten) ? Object.entries(daten).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => `${k} ${Object.keys(v as object).length}`) : [];
      console.log(`${path.basename(f)}: ${kurz(l.join(', '), 160)}`);
    }
    return;
  }
  const alle = eintraege(treffer[0]);
  const gefiltert = re ? alle.filter((e) => re.test(e.id) || re.test(titel(e.wert)) || re.test(e.pfad)) : alle;
  let pfad = '';
  for (const e of gefiltert.slice(0, 250)) {
    if (e.pfad !== pfad) console.log(`${(pfad = e.pfad)}`);
    const c = istObj(e.wert.conditions) ? e.wert.conditions : {};
    const alter = c.minAge !== undefined || c.maxAge !== undefined ? ` ${c.minAge ?? ''}–${c.maxAge ?? ''}` : '';
    console.log(` ${e.id}: ${kurz(titel(e.wert), 60)}${alter}${e.wert.weight !== undefined ? ` w${e.wert.weight}` : ''}`);
  }
  if (gefiltert.length > 250) console.log(`… ${gefiltert.length - 250} weitere, Filter angeben`);
}

export function sucheInhalt(muster: string, max = 30) {
  const re = new RegExp(muster, 'i');
  const zeilen: string[] = [];
  for (const f of alleDateien()) {
    if (!re.test(lies(f)) && ![...englisch().values()].some((v) => re.test(v))) continue;
    const geh = (v: Json, ort: string) => {
      if (typeof v === 'string') {
        const en = englisch().get(v);
        if (re.test(v)) zeilen.push(`  ${path.basename(f, '.json')} ${ort}: ${ausschnitt(v, re, 120)}`);
        else if (en && re.test(en)) zeilen.push(`  ${path.basename(f, '.json')} ${ort}: ${ausschnitt(en, re, 120)}`);
      } else if (Array.isArray(v)) v.forEach((x) => geh(x, kennung(x) ?? ort));
      else if (istObj(v)) for (const [k, x] of Object.entries(v)) if (k !== 'id') geh(x, ort || k);
        else if (re.test(String(x))) zeilen.push(`  ${path.basename(f, '.json')} ${x}`);
    };
    geh(lade(f), '');
  }
  const eindeutig = [...new Set(zeilen)];
  if (eindeutig.length) console.log(`Inhalte (${eindeutig.length})\n${eindeutig.slice(0, max).join('\n')}`);
  if (eindeutig.length > max) console.log(`  … ${eindeutig.length - max} weitere`);
}

const FLAG_FELDER: Record<string, string> = { setFlags: 'setzt', clearFlags: 'löscht', flagsAll: 'verlangt', flagsAny: 'verlangt eins', flagsNone: 'schließt aus', requiresFlag: 'verlangt', flag: 'verlangt', noFlag: 'schließt aus' };

export function flagInhalt(flag: string) {
  const funde: Record<string, Set<string>> = {};
  for (const f of alleDateien()) {
    if (!lies(f).includes(`"${flag}"`)) continue;
    const geh = (v: Json, ort: string) => {
      if (Array.isArray(v)) v.forEach((x) => geh(x, kennung(x) ?? ort));
      else if (istObj(v)) {
        for (const [k, x] of Object.entries(v)) {
          if (FLAG_FELDER[k] && (x === flag || (Array.isArray(x) && x.includes(flag)))) (funde[FLAG_FELDER[k]] ??= new Set()).add(`${path.basename(f, '.json')}/${ort}`);
          else geh(x, ort || k);
        }
      }
    };
    geh(lade(f), '');
  }
  for (const [art, orte] of Object.entries(funde)) console.log(`${art} (${orte.size}): ${kurz([...orte].join(', '), 700)}`);
}

/** Liest mehrere JSON-Werte hintereinander, auch über mehrere Zeilen. */
function leseWerte(text: string): Json[] {
  const out: Json[] = [];
  let puffer = '';
  let fehler = '';
  for (const zeile of text.split('\n')) {
    puffer += `${zeile}\n`;
    if (!puffer.trim()) { puffer = ''; continue; }
    try {
      const v = JSON.parse(puffer.trim().replace(/,$/, '')) as Json;
      out.push(...(Array.isArray(v) ? v : [v]));
      puffer = '';
    } catch (e) {
      fehler = String((e as Error).message);
    }
  }
  if (puffer.trim()) throw new Error(`Kein gültiges JSON ab „${kurz(puffer.trim(), 80)}“: ${fehler}`);
  return out;
}

export function neu(name: string, listenPfad?: string) {
  const basis = name.replace(/\.json$/, '');
  const ziel = findeInhalt(basis).find((f) => path.basename(f, '.json') === basis) ?? `src/content/de/${basis}.json`;
  const daten: Json = fs.existsSync(path.join(ROOT, ziel)) ? lade(ziel) : { [listenPfad ?? 'events']: [] };
  const paare = new Map<string, string>();
  const warnungen: string[] = [];
  let angelegt = 0;
  let ersetzt = 0;
  for (const roh of leseWerte(fs.readFileSync(0, 'utf8'))) {
    const id = kennung(roh);
    if (!id) throw new Error(`Eintrag ohne id: ${kurz(JSON.stringify(roh), 80)}`);
    const wert = texte(entkuerze(roh as Obj), ziel, (s) => {
      const [de, englischerText] = s.split(TRENNER);
      if (englischerText) {
        const alt = englisch().get(de);
        if (alt && alt !== englischerText) warnungen.push(`Übersetzung geändert: „${kurz(de, 50)}“ war „${kurz(alt, 50)}“`);
        if (!platzhalterGleich(de, englischerText)) warnungen.push(`Platzhalter verschieden: „${kurz(de, 70)}“`);
        paare.set(de, englischerText);
      } else if (!englisch().has(de)) warnungen.push(`Ohne Übersetzung: „${kurz(de, 70)}“`);
      return de;
    });
    const da = eintraege(ziel, daten).filter((e) => e.id === id && (!listenPfad || e.pfad === listenPfad));
    if (da.length > 1) throw new Error(`${id} gibt es mehrfach, Liste angeben: ${da.map((e) => e.pfad).join(', ')}`);
    if (da.length) { da[0].liste[da[0].index] = wert; ersetzt++; continue; }
    // Ohne Angabe: die erste Liste mit Einträgen (bei Ereignisdateien „events“).
    const listen = eintraege(ziel, daten);
    const liste = listenPfad
      ? (listen.find((e) => e.pfad === listenPfad)?.liste ?? holeListe(daten, listenPfad))
      : (listen[0]?.liste ?? (istObj(daten) ? Object.values(daten).find(Array.isArray) : undefined));
    if (!liste) throw new Error(`Liste „${listenPfad}“ nicht gefunden. Übersicht: ./bl liste ${basis}`);
    liste.push(wert);
    angelegt++;
  }
  schreibe(ziel, daten);
  if (paare.size) setzeEnglisch(enDatei(ziel), paare);
  console.log(`${path.basename(ziel)}: ${angelegt} neu, ${ersetzt} ersetzt, ${paare.size} Übersetzungen`);
  if (warnungen.length) console.log([...new Set(warnungen)].join('\n'));
}

/** Leere Liste über ihren Pfad finden (Segmente sind Felder oder Ids). */
function holeListe(daten: Json, pfad: string): Json[] | undefined {
  let v: Json | undefined = daten;
  for (const s of pfad.split('/')) v = Array.isArray(v) ? v.find((x) => kennung(x) === s) : istObj(v) ? v[s] : undefined;
  return Array.isArray(v) ? v : undefined;
}

export function weg(namen: string[]) {
  for (const name of namen) {
    const [datei, id] = name.includes(':') ? name.split(':') : [null, name];
    const treffer = (datei ? findeInhalt(datei) : alleDateien()).filter((f) => lies(f).includes(`"${id}"`)).flatMap((f) => eintraege(f)).filter((e) => e.id === id);
    if (treffer.length !== 1) {
      console.log(treffer.length ? `${id} gibt es mehrfach, bitte datei:id angeben: ${treffer.map((e) => path.basename(e.datei)).join(', ')}` : `${id} nicht gefunden`);
      continue;
    }
    const f = treffer[0].datei;
    const daten = lade(f);
    const e = eintraege(f, daten).find((x) => x.id === id)!;
    e.liste.splice(e.index, 1);
    schreibe(f, daten);
    console.log(`${id} aus ${path.basename(f)} entfernt`);
  }
}

/** Alle Inhaltsdateien einheitlich umbrechen. */
export function formatiereAlle() {
  for (const f of alleDateien()) schreibe(f, lade(f));
}
