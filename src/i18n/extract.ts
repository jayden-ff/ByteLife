/*
 * Sammelt alle deutschen Texte, die eine englische Übersetzung brauchen:
 * - tr`…`-Templates im Code (Schlüssel mit {0}, {1} … für eingesetzte Werte),
 * - Texte in den Inhaltsdateien (src/content/de, src/content/world), außer Ids, Namen und Entwicklernotizen.
 *
 * Aufruf: `npm run i18n` ergänzt fehlende Schlüssel leer in src/i18n/en/*.json und src/content/en/*.json
 * und listet, was noch fehlt. Der Test src/i18n/coverage.test.ts prüft, dass nichts fehlt.
 * Läuft mit Node (Typen werden nur entfernt), daher nur node:-Importe und keine TS-Sondersyntax.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface Extracted {
  /** Zieldatei (relativ zum Projekt) → deutsche Schlüssel */
  files: Map<string, Set<string>>;
}

const CODE_DIRS = ['src/app', 'src/core', 'src/life', 'src/ui', 'src/world', 'src/content'];
const CONTENT_DIRS = ['src/content/de', 'src/content/world'];
/** Dateien ohne Übersetzung: Personen- und Städtenamen. */
const SKIP_CONTENT_FILES = new Set(['names.json']);
/** Felder, die nie übersetzt werden (müssen zu ID_FIELDS in index.ts passen, plus Namen und Notizen). */
export const SKIP_FIELDS = new Set([
  'id', 'ids', 'kind', 'event', 'country', 'countries', 'region', 'regions', 'origin', 'markets', 'freeMovement',
  'flags', 'setFlags', 'clearFlags', 'flagsAll', 'flagsAny', 'flagsNone', 'requiresFlag', 'job', 'jobs', 'role', 'roles',
  'stat', 'field', 'fields', 'qualificationsAny', 'male', 'female', 'last', 'lastNames', 'names', 'cities', 'currency',
  'note', '_doc', 'locale', 'who', 'symbol',
]);
/** Je Datei zusätzlich ausgelassene Felder (Eigennamen). */
const SKIP_FIELDS_BY_FILE: Record<string, string[]> = {
  'cities.json': ['name'],
  'universities.json': ['name', 'short'],
  'employers.json': ['name'],
};

function walkFiles(dir: string, out: string[]) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'en' && e.name !== 'de' && e.name !== 'world') walkFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && e.name !== 'extract.ts') out.push(p);
  }
}

const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', '0': '\0' };

/** Liest ein Template ab src[i] === '`'. Gibt die gekochten Teilstücke und das Ende zurück. */
function readTemplate(src: string, i: number): { quasis: string[]; end: number } {
  const quasis: string[] = [];
  let cur = '';
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      const n = src[i + 1];
      if (n === '\n') { i += 2; continue; }
      if (n === 'u') {
        if (src[i + 2] === '{') {
          const close = src.indexOf('}', i);
          cur += String.fromCodePoint(parseInt(src.slice(i + 3, close), 16));
          i = close + 1;
        } else {
          cur += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
          i += 6;
        }
        continue;
      }
      if (n === 'x') { cur += String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)); i += 4; continue; }
      cur += ESC[n] ?? n;
      i += 2;
      continue;
    }
    if (c === '`') { quasis.push(cur); return { quasis, end: i + 1 }; }
    if (c === '$' && src[i + 1] === '{') {
      quasis.push(cur);
      cur = '';
      i = skipExpression(src, i + 2);
      continue;
    }
    cur += c;
    i++;
  }
  throw new Error('Template ohne Ende');
}

/** Überspringt einen ${…}-Ausdruck (mit verschachtelten Strings, Templates und Klammern). Gibt den Index nach } zurück. */
function skipExpression(src: string, i: number): number {
  let depth = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') {
      i++;
      while (src[i] !== c) i += src[i] === '\\' ? 2 : 1;
      i++;
      continue;
    }
    if (c === '`') { i = readTemplate(src, i).end; continue; }
    if (c === '{') depth++;
    if (c === '}' && --depth === 0) return i + 1;
    i++;
  }
  throw new Error('Ausdruck ohne Ende');
}

/** Alle Schlüssel aus tr`…` in einem Quelltext. */
export function codeKeys(src: string): string[] {
  const keys: string[] = [];
  const re = /(?<![\w$.])tr`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const { quasis } = readTemplate(src, m.index + 2);
    let key = quasis[0];
    for (let k = 1; k < quasis.length; k++) key += `{${k - 1}}` + quasis[k];
    keys.push(key);
  }
  return keys;
}

/** Sieht nach Text für Menschen aus (nicht nach Id, Code oder Zahl). */
export function looksLikeText(s: string): boolean {
  const t = s.trim();
  if (!/[A-Za-zÄÖÜäöüß]{2}/.test(t)) return false;
  if (/^[a-zäöüß0-9_.:\/-]+$/.test(t)) return false;
  if (/^[a-z][A-Za-z0-9]*$/.test(t)) return false;
  if (/^[A-Z0-9_-]+$/.test(t) && t.length <= 6) return false;
  return true;
}

/** Wie in index.ts: Ids sind Strings, String-Listen oder flache String-Objekte. */
function isIdValue(x: unknown): boolean {
  return typeof x === 'string' || (Array.isArray(x) && x.every((y) => typeof y === 'string')) || (!!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((y) => typeof y === 'string'));
}

function contentKeys(data: unknown, file: string, out: Set<string>) {
  const skip = new Set([...SKIP_FIELDS, ...(SKIP_FIELDS_BY_FILE[file] ?? [])]);
  const walk = (v: unknown, translate: boolean) => {
    if (typeof v === 'string') {
      if (translate && looksLikeText(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, translate));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, translate && !(skip.has(k) && isIdValue(x)));
  };
  walk(data, true);
}

/** Zieldatei für Code-Texte: nach Ordner (life, ui, world, core …). */
function codeTarget(file: string): string {
  const dir = file.split(path.sep)[1] ?? 'misc';
  return `src/i18n/en/${dir}.json`;
}

export function extract(root: string): Extracted {
  const files = new Map<string, Set<string>>();
  const add = (target: string, key: string) => {
    if (!files.has(target)) files.set(target, new Set());
    files.get(target)!.add(key);
  };
  const code: string[] = [];
  for (const d of CODE_DIRS) if (fs.existsSync(path.join(root, d))) walkFiles(path.join(root, d), code);
  for (const f of code) {
    const rel = path.relative(root, f);
    for (const k of codeKeys(fs.readFileSync(f, 'utf8'))) add(codeTarget(rel), k);
  }
  for (const d of CONTENT_DIRS) {
    for (const name of fs.readdirSync(path.join(root, d))) {
      if (!name.endsWith('.json') || SKIP_CONTENT_FILES.has(name)) continue;
      const set = new Set<string>();
      contentKeys(JSON.parse(fs.readFileSync(path.join(root, d, name), 'utf8')), name, set);
      const target = `src/content/en/${d.endsWith('world') ? 'world-' : ''}${name}`;
      for (const k of set) add(target, k);
    }
  }
  return { files };
}

/** Platzhalter, die in Original und Übersetzung gleich vorkommen müssen. */
export function placeholders(s: string): string[] {
  return [...s.matchAll(/\{(\d+|€\d+|[a-zA-Z]+)\}/g)].map((m) => m[1]).sort();
}

function readJson(p: string): Record<string, string> {
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
}

/** Ergänzt fehlende Schlüssel leer, entfernt verwaiste. Gibt die Zahl fehlender Übersetzungen je Datei zurück. */
export function sync(root: string): Record<string, number> {
  const { files } = extract(root);
  const missing: Record<string, number> = {};
  for (const [target, keys] of files) {
    const p = path.join(root, target);
    const old = readJson(p);
    const next: Record<string, string> = {};
    for (const k of [...keys].sort((a, b) => a.localeCompare(b, 'de'))) next[k] = old[k] ?? '';
    missing[target] = Object.values(next).filter((v) => !v).length;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(next, null, 1) + '\n');
  }
  return missing;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(path.sep).join('/'))) {
  const missing = sync(process.cwd());
  const total = Object.values(missing).reduce((a, b) => a + b, 0);
  for (const [f, n] of Object.entries(missing)) if (n) console.log(`${f}: ${n} fehlen`);
  console.log(total ? `${total} Übersetzungen fehlen.` : 'Alle Texte haben eine englische Übersetzung.');
}
