/* Übersetzungen ergänzen, Typen prüfen und nur die passenden Tests starten. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { codeTexte, extract, sync } from '../src/i18n/extract.ts';
import { dateien, kurz, lies, ROOT } from './code.ts';
import { englisch, platzhalterGleich, setzeEnglisch } from './inhalte.ts';

const lauf = (cmd: string, args: string[], env = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1e8 });
  return { ok: r.status === 0, text: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

/** tr`Deutsch`/​*English*​/ im Code: Übersetzung ins Wörterbuch übernehmen, Kommentar entfernen. */
function ernte(): number {
  let n = 0;
  for (const f of dateien('src', /\.(ts|tsx)$/)) {
    if (f.startsWith('src/i18n/')) continue;
    const src = lies(f);
    const paare = new Map<string, string>();
    let neuerText = '';
    let ab = 0;
    for (const t of codeTexte(src)) {
      const k = /^\/\*\s*([\s\S]*?)\s*\*\//.exec(src.slice(t.ende));
      if (!k) continue;
      paare.set(t.key, (t.key.startsWith(' ') ? ' ' : '') + k[1] + (t.key.endsWith(' ') ? ' ' : '')); // Leerzeichen am Rand gehören zum Text
      neuerText += src.slice(ab, t.ende);
      ab = t.ende + k[0].length;
    }
    if (!paare.size) continue;
    fs.writeFileSync(path.join(ROOT, f), neuerText + src.slice(ab));
    setzeEnglisch(`src/i18n/en/${f.split('/')[1]}.json`, paare);
    n += paare.size;
  }
  return n;
}

/** Fehlende Übersetzungen in fester Reihenfolge, damit Nummern beim Ausfüllen passen. */
function fehlende(): { datei: string; de: string }[] {
  return [...extract(ROOT).files].flatMap(([datei, keys]) => [...keys].filter((k) => !englisch().get(k)).sort().map((de) => ({ datei, de })));
}

export function en() {
  const geerntet = ernte();
  if (geerntet) console.log(`${geerntet} Übersetzungen aus dem Code übernommen`);
  const offen = fehlende();
  const eingabe = process.stdin.isTTY || !fs.fstatSync(0).size && !fs.fstatSync(0).isFIFO() ? '' : fs.readFileSync(0, 'utf8');
  for (const zeile of eingabe.split('\n')) {
    const m = /^(\d+)[ :.\t]+(.+)$/.exec(zeile);
    const ziel = m && offen[Number(m[1]) - 1];
    if (!m || !ziel) continue;
    if (!platzhalterGleich(ziel.de, m[2])) console.log(`Platzhalter verschieden in ${m[1]}`);
    setzeEnglisch(ziel.datei, new Map([[ziel.de, m[2]]]));
  }
  sync(ROOT);
  const rest = fehlende();
  console.log(rest.length ? rest.map((r, i) => `${i + 1} ${r.de}`).join('\n') : 'Alle Texte sind übersetzt.');
  return rest.length === 0;
}

const MAX_TESTS = 50;

/** Testdateien, die zu den geänderten Dateien passen, die nächsten zuerst. */
function passendeTests(geaendert: string[]): string[] {
  const alle = dateien('src', /\.test\.tsx?$/).filter((f) => !f.startsWith('src/sim/'));
  const out = new Set<string>(geaendert.filter((f) => alle.includes(f)));
  const nimm = (re: RegExp) => alle.filter((f) => re.test(f)).forEach((f) => out.add(f));
  if (geaendert.some((f) => f.startsWith('src/'))) nimm(/i18n\/coverage/);
  if (geaendert.some((f) => f.startsWith('src/content/'))) nimm(/content\/(content|world-events)\.test/);
  for (const f of geaendert) {
    const name = path.basename(f).replace(/\.\w+$/, '');
    const bereich = f.split('/')[1];
    // events-law.json → law, politics-events.ts → politics
    for (const wort of name.split('-').filter((w) => w.length > 2 && w !== 'events')) nimm(new RegExp(`/${wort}[^/]*\\.test`));
    if (bereich === 'core') nimm(/src\/core\//);
    if (bereich === 'meta' || /achievements|challenges/.test(name)) nimm(/src\/meta\//);
    if (bereich === 'ui') nimm(/src\/ui\//);
    if (bereich === 'world' || f.includes('/world/')) nimm(/src\/world\//);
    if (name.startsWith('projects-')) nimm(/projects\.test/);
  }
  return [...out];
}

const zaehle = (f: string) => (lies(f).match(/^\s*(it|test)(\.\w+)?\(/gm) ?? []).length;

export function check(namen: string[]) {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) lauf('npm', ['ci', '--no-audit', '--no-fund']);
  let gut = en();
  const tsc = lauf('npx', ['tsc', '--noEmit']);
  console.log(tsc.ok ? 'Typen ok' : tsc.text.split('\n').slice(0, 25).join('\n'));
  gut &&= tsc.ok;

  const symbole = lauf('node', ['src/ui/symbols/check.ts']).text.trim();
  if (!symbole.startsWith('Jedes Emoji')) console.log(kurz(symbole, 600));

  const basis = lauf('git', ['merge-base', 'HEAD', 'origin/main']).text.trim() || 'HEAD';
  const geaendert = lauf('git', ['-c', 'core.quotepath=off', 'diff', '--name-only', basis]).text.split('\n').concat(lauf('git', ['ls-files', '-o', '--exclude-standard']).text.split('\n')).filter(Boolean);
  const auswahl = namen.length ? dateien('src', /\.test\.tsx?$/).filter((f) => namen.some((n) => f.includes(n))) : passendeTests(geaendert);
  const tests: string[] = [];
  let anzahl = 0;
  for (const f of auswahl) if (anzahl + zaehle(f) <= MAX_TESTS) { tests.push(f); anzahl += zaehle(f); }
  if (tests.length) {
    const r = lauf('npx', ['vitest', 'run', '--reporter=dot', ...tests]);
    const zeilen = r.text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((z) => z.trim());
    console.log(r.ok ? `Tests ok: ${anzahl} in ${tests.map((f) => path.basename(f).split('.')[0]).join(', ')}` : kurz(zeilen.slice(0, 60).join('\n'), 5000));
    gut &&= r.ok;
  }
  const rest = auswahl.filter((f) => !tests.includes(f));
  if (rest.length) console.log(`Nicht gestartet (über ${MAX_TESTS}): ${rest.map((f) => path.basename(f).split('.')[0]).join(', ')}`);
  process.exitCode = gut ? 0 : 1;
}

const SIM: Record<string, [string, string, number]> = {
  aktiv: ['quick', 'QSIM', 200], krimi: ['crime-quick', 'CSIM', 200], ruhm: ['fame-report', 'FSIM', 60], politik: ['politics-report', 'PSIM', 96],
  sport: ['careers', 'KSIM', 100], firma: ['business-report', 'BSIM', 200], laender: ['countries', 'CSIM', 30], erfolge: ['achievements-report', 'ACHSIM', 100],
};

export function sim(art = 'aktiv', anzahl?: string) {
  const s = SIM[art];
  if (!s) return console.log(`Arten: ${Object.keys(SIM).join(', ')}`);
  const r = lauf('npx', ['vitest', 'run', `src/sim/${s[0]}.test.ts`, '--silent=false', '--reporter=dot', ...(art === 'sport' ? ['-t', 'Bericht'] : [])], { LANGSAM: '1', [s[1]]: anzahl ?? String(s[2]) });
  console.log(r.text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((z) => z.trim() && !/^\s*(RUN|Test Files|Tests|Start at|Duration|stdout)/.test(z)).join('\n'));
}
