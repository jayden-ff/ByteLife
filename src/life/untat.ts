/*
 * Fiese Aktionen gegen einzelne Personen: bestehlen, Gerüchte, erpressen, prügeln, sabotieren, aus dem Weg räumen.
 * Hängen über registerInteractions an der Person. Taten zählen wie jede Straftat (eine pro Jahr, Ermittlung über
 * justice.ts). Gewalt und Erpressung nur gegen Erwachsene, nie gegen Kinder.
 */
import type { GameState, Rng } from '../core';
import { arrest, justice, openCase } from './justice';
import { breakUp, people, personAge, personDies, registerInteractions, remember, type Interaction, type Person } from './people';
import type { LifeContent } from './types';
import { addStat, clamp, hasFlag, life, setFlag, formatMoney } from './util';
import { world } from './world';
import { tr } from '../i18n';

const rep = (s: GameState) => life(s).justice?.rep ?? 0;
const st = (s: GameState) => s.character.stats;

interface Deed extends Interaction {
  /** Chance, dass es klappt, und dass es auffliegt (bei Erfolg / Misserfolg). */
  chance: number;
  found: [number, number];
  /** Id in crimes.json. Ohne crime ist es nur gemein, nicht strafbar. */
  crime?: string;
}

/** Vier Wege, jemanden loszuwerden. Bewusst albern und ohne Einzelheiten. */
const KILL: { id: string; emoji: string; label: string; base: number; cost?: number; minRep?: number; ok: (n: string) => string; fail: (n: string) => string; cause: string }[] = [
  { id: 'tat_klavier', emoji: '🎹', label: tr`Klavier aus dem dritten Stock`, base: 0.35, cost: 1500, cause: tr`fallendes Klavier`,
    ok: (n) => tr`Ein letzter Akkord in C-Dur. ${n} hat ihn noch gehört.`,
    fail: (n) => tr`Das Klavier trifft einen Hydranten. ${n} schaut nach oben. Direkt zu dir.` },
  { id: 'tat_kreuzfahrt', emoji: '🛳️', label: tr`Kreuzfahrt mit niedriger Reling`, base: 0.5, cost: 3500, cause: tr`tragischer Ausflug an Deck`,
    ok: (n) => tr`„Schau mal, ein Delfin!“ Es war kein Delfin. ${n} kommt nicht zum Frühstücksbuffet.`,
    fail: (n) => tr`${n} kann hervorragend schwimmen und noch besser schreien.` },
  { id: 'tat_profi', emoji: '🕴️', label: tr`Jemanden anrufen, der jemanden kennt`, base: 0.72, cost: 40_000, minRep: 25, cause: tr`ungeklärte Umstände`,
    ok: (n) => tr`Der Profi schickt eine Postkarte ohne Text. ${n} ist weg.`,
    fail: (n) => tr`Der Profi hat die Hausnummer verwechselt und bittet um Verständnis. ${n} bittet die Polizei um Schutz.` },
  { id: 'tat_risotto', emoji: '🍄', label: tr`Selbst gekochtes Pilzrisotto`, base: 0.45, cost: 40, cause: tr`Pilzrisotto`,
    ok: (n) => tr`${n} nimmt noch Nachschlag. Du nimmst nur Salat.`,
    fail: (n) => tr`Ihr habt die Teller vertauscht. ${n} ruft den Notarzt, für dich.` },
];

function deeds(state: GameState, p: Person): Deed[] {
  const age = state.character.age;
  const pAge = personAge(state, p);
  if (age < 14 || p.role === 'kind' || p.role === 'enkel' || hasFlag(state, 'inHaft')) return [];
  const s = st(state);
  const out: Deed[] = [];
  const add = (d: Omit<Deed, 'dark'>) => out.push({ ...d, chance: clamp(d.chance, 0.05, 0.92), dark: true });
  if (pAge >= 12) add({ id: 'geruecht', emoji: '🗣️', label: tr`Gerücht streuen`, chance: 0.4 + s.smarts / 250, found: [0, 0] });
  if (life(state).actionsThisYear.includes('tat')) return out;
  if (pAge >= 16) add({ id: 'bestehlen', emoji: '🧤', label: tr`Bestehlen`, chance: 0.35 + s.smarts / 250 + p.bond / 500, found: [0.1, 0.5], crime: 'bestehlen_person' });
  if ((p.role === 'chef' || p.role === 'kollege') && life(state).job && age >= 18) add({ id: 'sabotage', emoji: '🪛', label: tr`Sabotieren`, chance: 0.3 + s.smarts / 200, found: [0.08, 0.4], crime: 'sabotage' });
  if (age < 18 || pAge < 18) return out;
  add({ id: 'pruegeln', emoji: '🥊', label: tr`Prügelei anfangen`, chance: 0.15 + s.fitness / 140, found: [0.35, 0.35], crime: 'koerperverletzung' });
  add({ id: 'erpressen', emoji: '✂️', label: tr`Erpressen`, chance: 0.2 + s.smarts / 220 + rep(state) / 300, found: [0.15, 0.6], crime: 'erpressung' });
  for (const k of KILL) if (!k.minRep || rep(state) >= k.minRep) add({ id: k.id, emoji: k.emoji, label: k.label, cost: k.cost ? world.localPrice(state, k.cost) : undefined, chance: k.base * (0.75 + s.smarts / 200), found: k.id === 'tat_profi' ? [0.25, 0.55] : [0.45, 0.85], crime: 'mord' });
  return out;
}

/** Tat verbuchen, entdecken lassen, ermitteln oder gleich festnehmen. Gibt den Zusatztext zurück. */
function consequences(state: GameState, content: LifeContent, rng: Rng, d: Deed, ok: boolean, loot = 0): string {
  const def = content.crimes.find((c) => c.id === d.crime);
  if (!def) return '';
  const j = justice(state);
  life(state).actionsThisYear.push('tat');
  j.stats.committed += 1;
  if (ok) j.stats.success += 1;
  (j.stats.kinds ??= {})[def.id] = (j.stats.kinds[def.id] ?? 0) + 1;
  j.heat = clamp(j.heat + def.severity * (ok ? 2 : 5), 0, 100);
  if (ok) j.rep = clamp(j.rep + (def.rep ?? 1), 0, 100);
  if (!rng.chance(ok ? d.found[0] : d.found[1])) return '';
  const flagrant = !ok && rng.chance(0.35);
  const cs = openCase(state, content, rng, { crimeId: def.id, title: def.name, emoji: def.emoji, severity: def.severity, evidence: rng.int(30, 60) + (flagrant ? 30 : 0), loot });
  if (!flagrant) return ` ${tr`Die Polizei stellt Fragen.`}`;
  arrest(state, content, rng, cs, { flagrant: true });
  return ` ${tr`Auf frischer Tat ertappt!`}`;
}

/** Die Person will nichts mehr mit der Figur zu tun haben. */
function rupture(state: GameState, p: Person) {
  if (p.role === 'partner' || p.role === 'ehepartner') breakUp(state, p, tr`${p.firstName} hat genug und ist weg.`);
  p.bond = 0;
  remember(state, p, { boese: 2 });
}

registerInteractions({
  options: deeds,
  run: (state, content, p, action, rng) => {
    const d = action as Deed;
    const n = p.firstName;
    const ok = rng.chance(d.chance);
    const kill = KILL.find((k) => k.id === d.id);
    if (kill) {
      let text = ok ? kill.ok(n) : kill.fail(n);
      if (ok) {
        personDies(state, p, state.character.age, kill.cause, rng);
        setFlag(state, 'moerder', true);
        addStat(state, 'happiness', -6);
      } else {
        rupture(state, p);
        if (kill.id === 'tat_risotto') addStat(state, 'health', -12);
      }
      text = `${kill.emoji} ${text}`;
      return { success: ok, text: text + consequences(state, content, rng, d, ok) };
    }
    switch (d.id) {
      case 'geruecht': {
        const others = people(state).list.filter((x) => x.alive && !x.temp && x.id !== p.id && x.role !== 'kind' && x.role !== 'enkel');
        if (!ok) {
          p.bond = clamp(p.bond - rng.int(12, 25), 0, 100);
          return { success: false, text: tr`Das Gerücht kommt über drei Ecken zurück, mit deinem Namen dran. ${n} ist stinksauer.` };
        }
        addStat(state, 'happiness', 3);
        if (others.length) { const o = rng.pick(others); o.bond = clamp(o.bond + 3, 0, 100); }
        return { success: true, text: rng.pick([
          tr`Alle glauben jetzt, ${n} schläft mit Socken in Sandalen. Freiwillig.`,
          tr`Bis Freitag wissen alle: ${n} hat angeblich eine Affäre mit einer Schaufensterpuppe.`,
          tr`Laut Buschfunk wurde ${n} aus einem Streichelzoo verbannt. Niemand fragt, warum.`,
        ]) };
      }
      case 'bestehlen': {
        if (!ok) { rupture(state, p); return { success: false, text: tr`Deine Hand steckt noch in der Jacke, als ${n} hereinkommt.` + consequences(state, content, rng, d, false) }; }
        const loot = world.localPrice(state, rng.int(4, 60) * 25);
        state.character.money += loot;
        p.bond = clamp(p.bond - 4, 0, 100);
        remember(state, p, { boese: 1 });
        return { success: true, text: tr`Du erleichterst ${n} um ${formatMoney(loot, state)}. „Komisch, ich hatte doch …“` + consequences(state, content, rng, d, true, loot) };
      }
      case 'sabotage': {
        const job = life(state).job;
        if (!ok) { if (job) job.performance = clamp(job.performance - 15, 0, 100); p.bond = clamp(p.bond - 25, 0, 100); return { success: false, text: tr`Du vertauschst die Präsentation und erwischst deine eigene. ${n} klatscht langsam.` + consequences(state, content, rng, d, false) }; }
        if (job) job.performance = clamp(job.performance + 10, 0, 100);
        return { success: true, text: rng.pick([
          tr`In der Vorstandssitzung läuft statt der Zahlen das Karaokevideo von ${n}. Du wirkst plötzlich sehr seriös.`,
          tr`Der Bürostuhl von ${n} sinkt bei jedem wichtigen Satz. Niemand nimmt ${n} mehr ernst.`,
        ]) + consequences(state, content, rng, d, true) };
      }
      case 'pruegeln': {
        rupture(state, p);
        addStat(state, 'health', ok ? -3 : -12);
        addStat(state, 'happiness', ok ? 3 : -5);
        return { success: ok, text: (ok
          ? tr`Zwei Minuten Gerangel, ein zerrissenes Hemd, ein Sieg nach Punkten. ${n} humpelt davon.`
          : tr`${n} macht seit Jahren Kickboxen. Das hättest du vorher fragen können.`) + consequences(state, content, rng, d, ok) };
      }
      default: {
        rupture(state, p);
        if (!ok) return { success: false, text: tr`„Mit den Fotos? Die habe ich selbst gepostet“, sagt ${n} und wählt eine Nummer.` + consequences(state, content, rng, d, false) };
        const loot = world.localPrice(state, rng.int(15, 120) * 100);
        state.character.money += loot;
        return { success: true, text: tr`Ausgeschnittene Buchstaben, ein Schließfach, ${formatMoney(loot, state)}. ${n} grüßt dich nie wieder.` + consequences(state, content, rng, d, true, loot) };
      }
    }
  },
});
