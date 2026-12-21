/*
 * Prüft, ob jedes Emoji aus Inhalten und Oberfläche ein eigenes Symbol hat. Aufruf: npm run symbole
 * Fehlende Emojis erscheinen im Spiel als normales Emoji, kaputt geht nichts. Trotzdem bitte in map.ts eintragen.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '../..');
const EMOJI = /[\p{Extended_Pictographic}\u26AD]\uFE0F?[\u{1F3FB}-\u{1F3FF}]?(?:\u200D\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?|\u200D[\u2640\u2642]\uFE0F?)*/gu;
const NOISE = /[\uFE0F\u{1F3FB}-\u{1F3FF}]|\u200D[\u2640\u2642]/gu;

// map.ts als Text lesen: Node löst den Import ohne Dateiendung nicht auf.
const known = new Set([...readFileSync(join(ROOT, 'ui/symbols/map.ts'), 'utf8').matchAll(/^ {2}\w+: '(.*)',$/gm)].flatMap((m) => m[1].split(' ')));

const missing = new Map<string, Set<string>>();
for (const entry of readdirSync(ROOT, { recursive: true, encoding: 'utf8' })) {
  const file = entry.replaceAll('\\', '/');
  if (!/\.(json|tsx?)$/.test(file) || /(^|\/)en\/|symbols\/|\.test\./.test(file)) continue;
  for (const [emoji] of readFileSync(join(ROOT, file), 'utf8').matchAll(EMOJI)) {
    const clean = emoji.replace(NOISE, '');
    if (known.has(clean) || (clean.includes('\u200D') && known.has(clean.split('\u200D')[0]))) continue;
    missing.set(clean, (missing.get(clean) ?? new Set()).add(file));
  }
}
for (const [emoji, files] of missing) console.log(`${emoji}  ${[...files].join(', ')}`);
console.log(missing.size ? `${missing.size} Emojis ohne eigenes Symbol. Bitte in src/ui/symbols/map.ts zuordnen.` : 'Jedes Emoji hat ein eigenes Symbol.');
process.exitCode = missing.size ? 1 : 0;
