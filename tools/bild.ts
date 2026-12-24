/* Screenshot im Handyformat: baut im Browser einen Spielstand, öffnet die gewünschte Ansicht und fotografiert sie. */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT } from './code.ts';

const HILFE = `./bl bild [Optionen]   → /tmp/bild.png
--alter 30       bis zu diesem Alter spielen     --land DE    --seed 7
--thema wohnen   Bereich öffnen (Ids siehe src/ui/areas.ts)
--ereignis id    Ereignis als offene Frage zeigen
--js "s.character.money = 5e5"   Spielstand s ändern (l = s.extra.life, L = src/life, C = src/content, K = src/core)
--klick "Text"   danach auf ein Element tippen (mehrfach möglich, auch "css=.firm-tabs > :nth-child(3)")
--geraet "iPhone SE"  --dunkel  --en  --ganz (ganze Seite)  --nach /tmp/x.png`;

const PORT = 5199;
const URL_ = `http://localhost:${PORT}/`;

async function server() {
  const an = () => fetch(URL_).then((r) => r.ok, () => false);
  if (await an()) return null;
  const p = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore', detached: true });
  for (let i = 0; i < 100 && !(await an()); i++) await new Promise((r) => setTimeout(r, 200));
  return p;
}

export async function bild(args: string[]) {
  const o: Record<string, string> = {};
  const klicks: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const k = args[i].replace(/^--/, '');
    const wert = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : '1';
    if (k === 'klick') klicks.push(wert);
    else o[k] = wert;
  }
  if (o.hilfe) return console.log(HILFE);
  const { chromium, devices } = createRequire(import.meta.url)('playwright');
  const vite = await server();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ ...devices[o.geraet ?? 'iPhone 13'], defaultBrowserType: undefined, colorScheme: o.dunkel ? 'dark' : 'light' });
    const fehler: string[] = [];
    page.on('pageerror', (e: Error) => fehler.push(e.message));
    page.on('console', (m: { type(): string; text(): string }) => m.type() === 'error' && fehler.push(m.text()));
    await page.goto(URL_);
    if (o.en) await page.evaluate(() => localStorage.setItem('bytelife.locale', 'en')).then(() => page.reload());
    await page.evaluate(async (p: Record<string, string>) => {
      (globalThis as Record<string, unknown>).process ??= { env: {} }; // die Simulation liest Schalter aus process.env
      const lade = (m: string) => import(/* @vite-ignore */ m);
      const [L, C, K, S, B, M] = await Promise.all(['/src/life/index.ts', '/src/content/index.ts', '/src/core/index.ts', '/src/app/storage.ts', '/src/sim/simulate.ts', '/src/meta/index.ts'].map(lade));
      const ziel = Number(p.alter ?? 30);
      const start = (seed: number) => L.startLife(C.lifeContent, { seed, countryId: p.land ?? 'DE', firstName: 'Mika', lastName: 'Sommer' });
      let s: any = null;
      // Der Bot der Balance-Simulation lebt bis zum Zielalter; stirbt er vorher, geht es mit dem nächsten Seed weiter.
      for (let seed = Number(p.seed ?? 7); !s; seed++) {
        const halt = (x: { character: { age: number } }) => {
          if (x.character.age >= ziel) { s = structuredClone(x); throw new Error('Zielalter'); }
          return x;
        };
        try { B.playLife(seed, C.catalog, C.lifeContent, 'aktiv', start(seed), halt); } catch (e) { if (!s) throw e; }
      }
      const l = s.extra.life;
      if (p.js) s = (await new Function('s', 'l', 'L', 'C', 'K', `return (async () => { ${p.js}; return s; })()`)(s, l, L, C, K)) ?? s;
      if (p.ereignis) {
        const e = C.allEvents.find((x: { id: string }) => x.id === p.ereignis);
        if (!e?.choices) throw new Error(`Ereignis ${p.ereignis} fehlt oder hat keine Auswahl`);
        // Person wie im Spiel: passende Rolle aus dem Leben, sonst irgendwer.
        const leute = l.people?.list ?? [];
        const rollen = e.subject ? [e.subject.role ?? e.subject.roles ?? (typeof e.subject === 'string' ? e.subject : 'freund')].flat() : [];
        const wer = e.subject && (leute.find((x: { role: string; alive: boolean }) => x.alive && rollen.includes(x.role)) ?? leute.find((x: { alive: boolean }) => x.alive));
        s.pendingEvent = { eventId: e.id, choiceIndexes: e.choices.slice(0, 4).map((_: unknown, i: number) => i), subjectId: wer?.id };
        s.subjectId = wer?.id ?? null;
      }
      // Erfolge schon verbuchen, damit weder Hinweise noch eine lange Zeile im Lebenslauf das Bild füllen.
      const log = structuredClone(s.character.log);
      M.trackAchievements(s, C.lifeContent);
      s.character.log = log;
      S.saveGame(s);
    }, o);
    await page.reload();
    await page.addStyleTag({ content: '.meta-toast{display:none!important}' });
    await page.waitForSelector('.life, .end, .creator', { timeout: 15000 }).catch(() => {});
    if (o.thema) {
      const [bereich, thema] = await page.evaluate(async (id: string) => {
        const A = await import(/* @vite-ignore */ '/src/ui/areas.ts' as string);
        const a = A.areaOfTopic(id);
        return [a.label, a.topics.length > 1 ? a.topics.find((t: { id: string }) => t.id === id).label : ''];
      }, o.thema);
      await page.locator('nav.dial').getByRole('button', { name: bereich, exact: true }).click();
      if (thema) await page.locator('.area').getByText(thema, { exact: true }).first().click();
    }
    for (const k of klicks) await (k.startsWith('css=') ? page.locator(k) : page.getByText(k)).first().click({ timeout: 6000 });
    await page.waitForTimeout(900);
    const nach = o.nach ?? '/tmp/bild.png';
    if (o.ganz) {
      const h = await page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollHeight)));
      await page.setViewportSize({ width: 390, height: Math.min(h + 200, 6000) });
      await page.waitForTimeout(300);
    }
    await page.screenshot({ path: nach });
    console.log(nach);
    if (fehler.length) console.log(`Fehler im Browser:\n${[...new Set(fehler)].slice(0, 5).join('\n').slice(0, 1500)}`);
  } finally {
    await browser.close();
    if (vite?.pid) process.kill(-vite.pid);
  }
}
