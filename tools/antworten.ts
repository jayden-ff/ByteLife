/*
 * Weitere Antworten in Kurzform an bestehende Fragen hängen (./bl antwort): Ereignisse, Szenen und Momente mit "options".
 * Format und Kürzel stehen in docs/ereignisse.md, Abschnitt „Antworten in Serie“.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dateien, kurz, lies, ROOT } from './code.ts';
import { MAX_POOL } from '../src/core/pool.ts';
import { enDatei, englisch, format, platzhalterGleich, setzeEnglisch } from './inhalte.ts';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const TRENNER = ' || ';
const EXTRA = 'src/content/de/antworten.json';

/** Kürzel für Wirkungen: h5 = Glück +5, €-30 = 30 Euro weniger, W1 = vars.wild +1. */
const STATS: Record<string, string> = { h: 'happiness', i: 'smarts', l: 'looks', g: 'health', f: 'fitness' };
const FELD: Record<string, string> = { '€': 'moneyLocal', b: 'bond', B: 'bondAll', j: 'jobPerformance', n: 'grades', u: 'underworld', H: 'heat', r: 'fame' };
const VARS: Record<string, string> = { W: 'wild', F: 'fies', Z: 'herz' };
const HOF: Record<string, string> = { V: 'volk', O: 'hof' };
/** Reine Zahlen. Alles andere (Flags, Folgen, Szenen …) gehört zur Geschichte und kann geerbt werden. */
const ZAHLEN = new Set(['stats', 'vars', 'jobPerformance', 'fame', 'bond', 'bondAll', 'grades', 'heat', 'underworld', 'krone', 'moneyLocal', 'image', 'evidence',
  'followersPct', 'salaryBonus', 'salaryPercent', 'moneyPercent', 'petBond', 'elternGeld', 'kidFx', 'samtlyFansPct']);

const einzeln = (s: string): unknown => { try { return JSON.parse(s); } catch { return s; } };
/** `a,b` wird eine Liste, Zahlen bleiben Zahlen. Bei Flags reicht auch ein einzelnes Wort. */
const wert = (k: string, s: string): unknown => {
  try { return JSON.parse(s); } catch { /* keine fertige JSON-Angabe */ }
  if (/["{[]/.test(s)) throw new Error(`„${k}:${s}“ ist kein gültiges JSON`);
  return s.includes(',') || k === 'setFlags' || k === 'clearFlags' ? s.split(',').map(einzeln) : s;
};

function wirkung(s: string): Obj {
  const out: Obj = {};
  for (const t of s.trim().split(/\s+/).filter(Boolean)) {
    const m = /^([a-zA-Z€])(-?\d+(?:\.\d+)?)$/.exec(t);
    const kv = /^(\w+):(.+)$/.exec(t);
    if (m && STATS[m[1]]) (out.stats ??= {})[STATS[m[1]]] = Number(m[2]);
    else if (m && VARS[m[1]]) (out.vars ??= {})[VARS[m[1]]] = Number(m[2]);
    else if (m && HOF[m[1]]) (out.krone ??= {})[HOF[m[1]]] = Number(m[2]);
    else if (m && FELD[m[1]]) out[FELD[m[1]]] = Number(m[2]);
    else if (kv) out[kv[1]] = wert(kv[1], kv[2]);
    else throw new Error(`Unbekanntes Kürzel „${t}“`);
  }
  return out;
}

const geschichte = (effekte: Obj | undefined): Obj => Object.fromEntries(Object.entries(effekte ?? {}).filter(([k]) => !ZAHLEN.has(k)));

/** Was alle vorhandenen Ausgänge gemeinsam auslösen (z. B. ein Flag), muss auch die neue Antwort auslösen. */
function gemeinsam(choices: Obj[]): Obj {
  const alle = choices.flatMap((c) => c.outcomes as Obj[]).map((o) => geschichte(o.effects));
  return Object.fromEntries(Object.entries(alle[0] ?? {}).filter(([k, v]) => alle.every((x) => JSON.stringify(x[k]) === JSON.stringify(v))));
}

interface Ziel { id: string; art: 'ereignis' | 'szene' | 'moment'; datei: string; liste: Obj[]; vorbild: Obj[]; ohneWahl?: Obj }

/** Politik: Wirkungen stehen direkt an der Antwort statt unter "ok". */
const flach = (z: Ziel): boolean => z.art === 'moment' && z.datei.endsWith('/politics.json');

export function antwort() {
  const daten = new Map<string, Obj>();
  const lade = (f: string): Obj => { if (!daten.has(f)) daten.set(f, JSON.parse(lies(f))); return daten.get(f)!; };
  const alle = dateien('src/content/de', /\.json$/);
  const ereignisse = new Map<string, { datei: string; e: Obj }>();
  const szenen = new Map<string, { datei: string; schritt: Obj }>();
  for (const f of alle) {
    if (/\/events[^/]*$/.test(f) && !f.endsWith('events-business.json')) for (const e of lade(f).events) ereignisse.set(e.id, { datei: f, e });
    for (const s of lade(f).scenes ?? []) for (const schritt of s.steps) szenen.set(`${s.kind}/${schritt.id}`, { datei: f, schritt });
  }
  const finde = (id: string): Ziel => {
    if (id.includes('/')) {
      const s = szenen.get(id);
      if (!s) throw new Error(`Szenenfrage ${id} nicht gefunden`);
      return { id, art: 'szene', datei: s.datei, liste: s.schritt.choices, vorbild: s.schritt.choices };
    }
    if (id.includes(':')) {
      const [datei, name] = id.split(':');
      const f = `src/content/de/${datei}.json`;
      const e = (Object.values(lade(f)).flat() as Obj[]).find((x) => x?.id === name && x.options);
      if (!e) throw new Error(`${id} nicht gefunden oder ohne options`);
      return { id, art: 'moment', datei: f, liste: e.options, vorbild: e.options };
    }
    const { datei, e } = ereignisse.get(id) ?? {};
    if (!e) throw new Error(`Ereignis ${id} nicht gefunden`);
    if (!e.choices) return { id, art: 'ereignis', datei: datei!, liste: [], vorbild: [], ohneWahl: e };
    const extra = lade(EXTRA).answers as Obj[];
    let eintrag = extra.find((x) => x.id === id);
    if (!eintrag) extra.push((eintrag = { id, choices: [] }));
    return { id, art: 'ereignis', datei: EXTRA, liste: eintrag.choices, vorbild: e.choices };
  };

  const paare = new Map<string, Map<string, string>>();
  const beruehrt = new Set<string>();
  const warnungen: string[] = [];
  let ziel: Ziel | undefined;
  let aktuell: Obj | undefined;
  let zahl = 0;
  const groessen = new Map<string, number>();
  const deutsch = (s: string): string => {
    const [de, en] = s.trim().split(TRENNER).map((x) => x.trim());
    if (/\{(ctx|stats|effects):/.test(de)) throw new Error('Wirkung in {…} gehört ganz ans Zeilenende, hinter den englischen Text');
    if (!en && !englisch().has(de)) warnungen.push(`Ohne Übersetzung: „${kurz(de, 70)}“`);
    if (en) {
      if (!platzhalterGleich(de, en)) warnungen.push(`Platzhalter verschieden: „${kurz(de, 70)}“`);
      const alt = englisch().get(de);
      // Steht der Text schon anderswo, bleibt dessen Übersetzung, damit nichts Fremdes umformuliert wird.
      const f = enDatei(ziel!.datei);
      if (!paare.has(f)) paare.set(f, new Map());
      paare.get(f)!.set(de, alt ?? en);
    }
    return de;
  };
  const klammer = (s: string, auf: string, zu: string): [string, string] => {
    const t = s.trimEnd();
    const i = t.endsWith(zu) ? t.lastIndexOf(` ${auf}`) : -1;
    return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 2, -1)];
  };

  fs.readFileSync(0, 'utf8').split('\n').forEach((zeile, nr) => {
    if (!zeile.trim() || zeile.startsWith('#')) return;
    try {
      if (zeile[0] === '@') { ziel = finde(zeile.slice(1).trim()); aktuell = undefined; return; }
      if (!ziel) throw new Error('Zuerst @id');
      if (zeile[0] === '=') {
        // Bisher ohne Auswahl: Die vorhandenen Ausgänge gehören ab jetzt zu dieser Antwort.
        const e = ziel.ohneWahl;
        if (!e) throw new Error('„=“ gibt es nur für Ereignisse ohne Auswahl');
        e.choices = [{ label: deutsch(zeile.slice(1)), outcomes: e.outcomes }];
        delete e.outcomes;
        beruehrt.add(ziel.datei);
        ziel = finde(ziel.id);
        aktuell = undefined;
        return;
      }
      if (ziel.ohneWahl) throw new Error(`${ziel.id} hat noch keine Auswahl, zuerst „= Antwort || Answer“ für die vorhandenen Ausgänge`);
      if (zeile[0] === '<') {
        if (!aktuell) throw new Error('Fehlausgang ohne Antwort');
        const [text, w] = klammer(zeile.slice(1), '{', '}');
        aktuell.replyFail = deutsch(text);
        const e = wirkung(w);
        if (flach(ziel)) { aktuell.fail = { ...e, reply: aktuell.replyFail }; delete aktuell.replyFail; }
        else if (ziel.art === 'moment') aktuell.fail = e;
        else { if (e.stats) aktuell.statsFail = e.stats; if (e.ctx) aktuell.ctxFail = e.ctx; if (e.end) aktuell.endFail = true; }
        return;
      }
      if (zeile[0] !== '>') {
        const [text, w] = klammer(zeile, '[', ']');
        const label = deutsch(text);
        const { cost, end, hint, ...bedingung } = wirkung(w);
        aktuell = { label };
        const feld = ziel.art === 'szene' ? 'when' : 'conditions';
        if (Object.keys(bedingung).length) { if (ziel.art === 'moment') Object.assign(aktuell, bedingung); else aktuell[feld] = bedingung; }
        if (cost !== undefined) aktuell.cost = cost;
        if (end !== undefined) aktuell.end = end;
        if (hint !== undefined) aktuell.hint = hint;
        const alt = ziel.liste.findIndex((c) => c.label === label);
        if (alt >= 0) ziel.liste[alt] = aktuell; else ziel.liste.push(aktuell);
        groessen.set(ziel.id, ziel.liste.length + (ziel.art === 'ereignis' ? ziel.vorbild.length : 0));
        beruehrt.add(ziel.datei);
        zahl++;
        return;
      }
      if (!aktuell) throw new Error('Ausgang ohne Antwort');
      const kopf = /^>(\S*)\s+(.*)$/.exec(zeile)!;
      const [text, roh] = klammer(kopf[2], '{', '}');
      const erbt = /(?:^|\s)=(\d+)(?=\s|$)/.exec(roh)?.[1];
      const e = wirkung(roh.replace(/(^|\s)=\d+(?=\s|$)/, ' '));
      const reply = deutsch(text);
      if (ziel.art === 'ereignis') {
        const k = /^(\d+)?(?:=(\d+))?$/.exec(kopf[1]);
        if (!k) throw new Error(`Kopf „${kopf[1]}“`);
        const von = k[2] ?? erbt;
        // =0 erbt gar nichts, =N die Folgen der Antwort N, sonst das, was alle Ausgänge gemeinsam haben.
        const erbe = von === '0' ? {} : von ? geschichte((ziel.vorbild[Number(von) - 1].outcomes as Obj[])[0].effects) : gemeinsam(ziel.vorbild);
        const effects = { ...erbe, ...e };
        (aktuell.outcomes ??= []).push({ ...(k[1] && k[1] !== '1' ? { chance: Number(k[1]) } : {}), text: reply, ...(Object.keys(effects).length ? { effects } : {}) });
        return;
      }
      const probe = /^(?:(\.\d+)|([a-z]+)(\d+))(?::(-?\d+)\/(-?\d+))?$/.exec(kopf[1]);
      if (probe) {
        if (probe[1]) aktuell.chance = Number(probe[1]);
        else if (flach(ziel)) { aktuell.check = probe[2]; aktuell.min = Number(probe[3]); }
        else aktuell.check = probe[2] === 'q' ? { company: 'quality', min: Number(probe[3]) } : { stat: probe[2], min: Number(probe[3]) };
        if (probe[4]) { aktuell.pass = Number(probe[4]); aktuell.fail = Number(probe[5]); }
      } else if (kopf[1]) aktuell.score = Number(kopf[1]);
      aktuell.reply = reply;
      if (ziel.art === 'moment' && !flach(ziel)) aktuell.ok = e; else Object.assign(aktuell, e);
    } catch (fehler) {
      throw new Error(`Zeile ${nr + 1} „${kurz(zeile, 60)}“: ${(fehler as Error).message}`);
    }
  });

  for (const [id, n] of groessen) if (n > MAX_POOL) warnungen.push(`${id}: ${n} Antworten, gemerkt werden nur ${MAX_POOL}`);
  for (const f of beruehrt) fs.writeFileSync(path.join(ROOT, f), `${format(lade(f))}\n`);
  for (const [f, p] of paare) setzeEnglisch(f, p);
  console.log(`${zahl} Antworten eingetragen`);
  if (warnungen.length) console.log([...new Set(warnungen)].join('\n'));
}
