/* Code finden und lesen: Karte der Module, Umriss einer Datei, einzelne Symbole. */
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const lies = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

export function dateien(dir: string, muster: RegExp, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) dateien(p, muster, out);
    else if (muster.test(e.name)) out.push(p);
  }
  return out;
}

const istTest = (f: string) => /\.test\.tsx?$/.test(f);
const codeDateien = () => [...dateien('src', /\.(ts|tsx)$/), ...dateien('tools', /\.ts$/)];
export const kurz = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Dateien zu einer Angabe wie „law“, „law.ts“ oder „src/life/law.ts“. */
export function findeDatei(name: string, alle = codeDateien()): string[] {
  const n = name.replace(/^\.\//, '');
  const genau = alle.filter((f) => f === n || f.endsWith(`/${n}`) || f.replace(/\.\w+$/, '').endsWith(`/${n}`));
  return genau.length ? genau : alle.filter((f) => f.toLowerCase().includes(n.toLowerCase()));
}

/** Erster Satz des Kopfkommentars: der freie Block oben, sonst der erste Doc-Kommentar. */
function zweck(src: string): string {
  const block = /^\/\*(?!\*)([\s\S]*?)\*\//m.exec(src) ?? /^\/\*\*([\s\S]*?)\*\//m.exec(src);
  if (!block) return '';
  const text = block[1].split('\n').map((l) => l.replace(/^\s*\*? ?/, '').trim());
  while (text.length && !text[0]) text.shift();
  const ende = text.indexOf('');
  return text.slice(0, ende < 0 ? undefined : ende).join(' ').trim();
}

export function karte(filter?: string) {
  const re = filter ? new RegExp(filter, 'i') : null;
  let ordner = '';
  for (const f of codeDateien().filter((x) => !istTest(x))) {
    const src = lies(f);
    const z = zweck(src);
    if (re && !re.test(f) && !re.test(z)) continue;
    if (path.dirname(f) !== ordner) console.log(`${(ordner = path.dirname(f))}/`);
    console.log(` ${path.basename(f)} ${src.split('\n').length}: ${kurz(z, re ? 200 : 90)}`);
  }
}

interface Symbol { name: string; von: number; bis: number; doc: number; kopf: string }

/** Deklarationen und Anmeldungen (register…) auf oberster Ebene. Verlässt sich auf saubere Einrückung. */
export function symbole(src: string): Symbol[] {
  const z = src.split('\n');
  const out: Symbol[] = [];
  const re = /^(?:export )?(?:default )?(?:async )?(?:function\*?|const|let|class|interface|type|enum) ([\w$]+)/;
  for (let i = 0; i < z.length; i++) {
    const m = re.exec(z[i]) ?? /^(register\w*|on\w+)\(/.exec(z[i]);
    if (!m) continue;
    // Gehört dazu, bis die nächste Zeile ganz links etwas anderes als eine schließende Klammer hat.
    let bis = i;
    while (bis + 1 < z.length && (!z[bis + 1] || /^[\s}\])`]/.test(z[bis + 1]))) bis++;
    while (bis > i && !z[bis].trim()) bis--;
    let doc = i;
    if (i > 0 && /\*\/\s*$/.test(z[i - 1])) {
      doc = i - 1;
      while (doc > 0 && !/^\/\*/.test(z[doc])) doc--;
    }
    out.push({ name: m[1], von: i + 1, bis: bis + 1, doc: doc + 1, kopf: z[i].replace(/\s*\{\s*$/, '') });
    i = bis;
  }
  return out;
}

export function umriss(name: string, filter?: string) {
  const re = filter ? new RegExp(filter, 'i') : null;
  const treffer = findeDatei(name);
  if (!treffer.length) return console.log(`Keine Datei zu „${name}“.`);
  if (treffer.length > 4) return console.log(treffer.join('\n'));
  for (const f of treffer) {
    const src = lies(f);
    console.log(`${f} ${src.split('\n').length}: ${kurz(zweck(src), 300)}`);
    for (const s of symbole(src)) {
      if (re && !re.test(s.kopf)) continue;
      console.log(` ${s.von}-${s.bis} ${kurz(s.kopf.replace(/^export /, '+').replace(/\bfunction /, '').replace(/state: GameState/g, 'state').replace(/content: LifeContent/g, 'content'), 170)}`);
    }
  }
  console.log('(+ = exportiert)');
}

/** Quelltext eines Symbols mit Kommentar. „datei:name“ grenzt ein. */
export function zeigCode(name: string): boolean {
  const [datei, sym] = /^[^:]+:[\w$]+$/.test(name) ? name.split(':') : [null, name];
  if (!/^[\w$]+$/.test(sym)) return false;
  let gefunden = false;
  for (const f of datei ? findeDatei(datei) : codeDateien()) {
    const src = lies(f);
    if (!src.includes(sym)) continue;
    for (const s of symbole(src)) {
      if (s.name !== sym) continue;
      gefunden = true;
      console.log(`${f}:${s.von}-${s.bis}\n${src.split('\n').slice(s.doc - 1, s.bis).join('\n')}`);
    }
  }
  return gefunden;
}

/** Ausschnitt um den Treffer, damit lange Zeilen nicht die Ausgabe füllen. */
export function ausschnitt(zeile: string, re: RegExp, breite = 150): string {
  const t = zeile.trim();
  const i = Math.max(0, t.search(re));
  if (t.length <= breite) return t;
  const start = Math.max(0, Math.min(i - 40, t.length - breite));
  return `${start ? '…' : ''}${t.slice(start, start + breite)}${start + breite < t.length ? '…' : ''}`;
}

export function sucheCode(muster: string, max = 40) {
  const re = new RegExp(muster, 'i');
  let n = 0;
  const rest: string[] = [];
  for (const f of codeDateien()) {
    const treffer = lies(f).split('\n').flatMap((z, i) => (re.test(z) ? [`  ${i + 1} ${ausschnitt(z, re)}`] : []));
    if (!treffer.length) continue;
    if (n >= max || istTest(f)) { rest.push(`${path.basename(f)} ${treffer.length}×`); continue; }
    console.log(f);
    console.log(treffer.slice(0, 8).join('\n'));
    if (treffer.length > 8) console.log(`  … ${treffer.length - 8} weitere`);
    n += Math.min(8, treffer.length);
  }
  if (rest.length) console.log(`auch in: ${kurz(rest.join(', '), 400)}`);
}
