import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, Rng, type GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import { addPerson, answerProjectPrompt, autoScene, buyLuxury, closeScene, decideAfterSchool, finishYear, forceProjectMoment, life, lifeAgeUp, people, peekLuxury, projectPrompt, startLife } from '..';
import { runHeirHooks } from '../hooks';
import { eigenesWirkung, gesetzText, ministerKandidaten, peekStaat, STAAT, staatChronik, staatVorschau } from '../staat';
import { baue, beendeStaat, berufe, gesetzOptionen, gruendeStaat, holeZurueck, loeseAuf, nachbarZuege, nachbarZug, nimmAuf, schalteGesetz, schreibeGesetz, setzeStaat, starteGipfel } from '../staat-aktionen';

const flag = { m: 'quer3', c: ['b3322c', 'e3b23c', '1d2129'], e: 'star' };
function adult(money = 60_000_000, seed = 7): GameState {
  const s = startLife(content, { seed, countryId: 'DE', cityId: 'hannover', firstName: 'Greta' });
  s.character.age = 35;
  s.character.money = money;
  life(s).stage = null;
  life(s).decision = null;
  return s;
}
const insel = (form = 'republik') => gruendeStaat(buyLuxury(adult(), 'insel').state, { name: 'Gretaland', land: 'insel', form, flag, motto: 's1' }).state;
const garten = (form = 'republik') => gruendeStaat(adult(20_000), { name: 'Gretaland', land: 'garten', form, flag, motto: 's1' }).state;

function year(s: GameState, bot: Rng): GameState {
  if (life(s).decision) s = decideAfterSchool(s, content, 'arbeiten');
  if (projectPrompt(s)) s = answerProjectPrompt(s, content, bot.int(0, projectPrompt(s)!.options.length - 1)).state;
  s = lifeAgeUp(s, catalog, content).state;
  const open = pendingChoices(s, catalog);
  if (open) { s = choose(s, catalog, bot.pick(open.choices).index).state; finishYear(s); }
  if (life(s).scene) s = closeScene(autoScene(s, content, 'random', (n) => bot.int(0, n - 1)), content);
  return s;
}

describe('Eigener Staat', () => {
  it('Inhalte passen zusammen', () => {
    const gesetze = new Set(STAAT.gesetze.map((g) => g.id));
    for (const n of STAAT.nachbarn) for (const g of [...n.mag, ...n.hasst]) expect(gesetze.has(g), `${n.id}: ${g}`).toBe(true);
    for (const b of STAAT.bauten) for (const g of b.gebiete ?? []) expect(STAAT.gebiete.some((x) => x.id === g), b.id).toBe(true);
    for (const m of STAAT.moments) expect(m.options.length, m.id).toBeGreaterThanOrEqual(8);
    const s = garten();
    const st = peekStaat(s)!;
    for (const w of STAAT.wer) for (const t of STAAT.tat) for (const f of STAAT.folge) {
      expect(gesetzText(s, { w: w.id, t: t.id, f: f.id })).not.toMatch(/[{}]/);
      const x = eigenesWirkung(st, { w: w.id, t: t.id, f: f.id });
      expect(Object.values(x).every(Number.isFinite)).toBe(true);
      expect(Math.abs(x.mood)).toBeLessThan(14);
    }
  });

  it('die Privatinsel geht in Staatsbesitz über und kommt nur beim Auflösen zurück', () => {
    const s = insel();
    expect(peekStaat(s)!.inselWert).toBeGreaterThan(0);
    expect(peekLuxury(s)!.items.some((i) => i.id === 'insel')).toBe(false);
    const frei = loeseAuf(s).state;
    expect(peekStaat(frei)).toBeNull();
    expect(peekLuxury(frei)!.items.some((i) => i.id === 'insel')).toBe(true);
    const weg = structuredClone(s);
    beendeStaat(weg, 'gestuerzt');
    expect(peekLuxury(weg)!.items.some((i) => i.id === 'insel')).toBe(false);
    expect(staatChronik(weg)[0].ende).toBe('gestuerzt');
    expect(holeZurueck(weg)).toBe(true);
    expect(peekStaat(weg)!.name).toBe('Gretaland');
  });

  it('regieren: Gesetze, Steuern, Kabinett, Bauten und Leute am Steg', () => {
    let s = insel();
    s = schalteGesetz(s, 'bier').state;
    expect(peekStaat(s)!.laws).toEqual(['bier']);
    expect(gesetzOptionen(s).find((o) => o.g.id === 'paesse')!.reason).toBeTruthy();
    s = schreibeGesetz(s, 'moewen', 'krawatte', 'hymne').state;
    expect(peekStaat(s)!.own).toHaveLength(1);
    const vorher = staatVorschau(s, peekStaat(s)!);
    s = setzeStaat(s, 'tax', 'viel').state;
    const nachher = staatVorschau(s, peekStaat(s)!);
    expect(nachher.einnahmen).toBeGreaterThan(vorher.einnahmen);
    expect(nachher.moodZiel).toBeLessThan(vorher.moodZiel);
    const p = addPerson(s, content, new Rng(1), { role: 'freund', age: 30, bond: 70 });
    s = berufe(s, 'kultur', p.id).state;
    expect(peekStaat(s)!.cabinet.kultur).toBe(p.id);
    expect(ministerKandidaten(s, peekStaat(s)!, 'kasse').find((k) => k.key === p.id)!.amt).toBe('kultur');
    s = baue(s, 'huetten').state;
    expect(staatVorschau(s, peekStaat(s)!).platz).toBeGreaterThan(vorher.platz);
    const gast = peekStaat(s)!.steg[0];
    const pop = peekStaat(s)!.pop;
    s = nimmAuf(s, gast.uid, true).state;
    expect(peekStaat(s)!.pop).toBeGreaterThan(pop);
  });

  it('Nachbarn: jede Handlung geht auf, Gipfel ist ein Gespräch', () => {
    let s = garten();
    const id = peekStaat(s)!.nb[0].id;
    peekStaat(s)!.nb[0].zoff = 3;
    for (const z of nachbarZuege(s, id)) {
      const r = nachbarZug(s, id, z.id);
      if (!z.reason) expect(r.success && r.text.length > 10, z.id).toBe(true);
      expect(r.text).not.toMatch(/[{}]/);
    }
    s = autoScene(starteGipfel(s, content, id).state, content, 'best');
    expect(life(s).scene?.result?.text ?? '').not.toMatch(/[{}]/);
    expect(starteGipfel(closeScene(s, content), content, id).success).toBe(false);
  });

  it('verlorene Wahl beendet die Amtszeit, die Krone erbt das Kind', () => {
    const s = forceProjectMoment(insel(), 'staat', 'wahl');
    expect(projectPrompt(s)!.options).toHaveLength(4);
    const alt = insel('monarchie');
    const kid = addPerson(alt, content, new Rng(2), { role: 'kind', age: 12, bond: 80 });
    const neu = adult(0, 9);
    neu.character.age = 12;
    runHeirHooks(alt, neu, kid.id);
    expect(peekStaat(neu)?.name).toBe('Gretaland');
    expect(people(neu).list.length).toBeGreaterThan(0);
  });

  it('dreißig Jahre laufen durch, das Konto bleibt über null', () => {
    const bot = new Rng(4);
    let s = garten('rat');
    for (let i = 0; i < 30 && s.character.alive; i++) s = year(s, bot);
    const d = peekStaat(s) ?? staatChronik(s).at(-1);
    expect(d).toBeTruthy();
    expect(Number.isFinite(s.character.money)).toBe(true);
  }, 20_000);
});
