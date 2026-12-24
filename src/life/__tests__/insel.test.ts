import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, Rng, type GameState } from '../../core';
import { catalog, lifeContent as content } from '../../content';
import { citiesOf } from '../../world';
import { amFeuer, drueben, finishYear, INSEL_ENDEN, INSEL_GEHEIMNISSE, INSEL_SICHT, INSEL_TYPEN, inselHandeln, inselHeim, inselOf, inselOrte, inselSicht, inselSichtAntwort, inselTaten, inselTipp, inselWeiter, life, lifeAgeUp, startChaos, startLife, strande } from '..';

function gestrandet(seed: number, art: 'flug' | 'schiff' = 'flug'): GameState {
  let s = startLife(content, { seed, countryId: 'DE', cityId: citiesOf('DE')[0].id });
  s.character.age = 30;
  s.character.stats = { happiness: 60, smarts: 55, looks: 50, health: 80, fitness: 55 };
  s = structuredClone(s);
  strande(s, content, new Rng(seed), art);
  return s;
}

/** Spielt zufällig bis zur Heimkehr oder zum Tod und sammelt alle Texte. */
function spiele(s: GameState, seed: number, texte: string[], ids: string[] = []): GameState {
  const rng = new Rng(seed * 7 + 1);
  for (let i = 0; i < 200 && s.character.alive; i++) {
    const open = pendingChoices(s, catalog);
    if (open) {
      ids.push(open.event.id);
      texte.push(open.event.title, open.event.text, ...open.choices.map((c) => c.label));
      expect(open.choices.length, open.event.id).toBeGreaterThanOrEqual(3);
      s = choose(s, catalog, rng.pick(open.choices).index).state;
      texte.push(s.character.log[s.character.log.length - 1].text);
      continue;
    }
    const d = inselOf(s);
    if (!d) return s;
    if (d.letzt?.text) texte.push(d.letzt.text);
    if (d.heim) { texte.push(...d.heim.map((h) => h.text)); s = inselWeiter(s, catalog); continue; }
    if (d.ende) { s = inselHeim(s); continue; }
    const sicht = inselSicht(s);
    if (sicht) { expect(sicht.options.length).toBeGreaterThanOrEqual(3); s = inselSichtAntwort(s, rng.int(0, sicht.options.length - 1)); continue; }
    expect(inselOrte(s).map((o) => o.id)).toContain(inselTipp(s));
    const taten = inselTaten(s).filter((t) => !t.grund);
    for (const t of taten) texte.push(t.label, t.hint);
    const next = inselHandeln(s, catalog, rng.pick(taten).id);
    expect(next).not.toBe(s);
    s = next;
  }
  return s;
}

describe('Gestrandet', () => {
  it('endet immer, auch bei zufälligem Spiel, und lässt keine Platzhalter stehen', () => {
    const texte: string[] = [];
    let zurueck = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = spiele(gestrandet(seed, seed % 3 ? 'flug' : 'schiff'), seed, texte);
      finishYear(s);
      expect(inselOf(s), `Seed ${seed}`).toBeUndefined();
      expect(life(s).inseln).toHaveLength(1);
      if (s.character.alive) zurueck++;
      else expect(life(s).inseln![0].ende).toBe('tot');
    }
    expect(zurueck).toBeGreaterThan(10);
    for (const t of new Set(texte)) { expect(t).not.toMatch(/[{}]|undefined|NaN/); expect(t.length).toBeGreaterThan(0); }
  });

  it('jedes Geheimnis hat ein Ereignis und ein Ende, jeder Typ einen Vorfall, jede Sichtung genug Antworten', () => {
    for (const g of INSEL_GEHEIMNISSE) {
      expect(catalog.byId.get(`insel_g_${g.id}`)?.choices?.length, g.id).toBeGreaterThanOrEqual(8);
      expect(INSEL_ENDEN.some((e) => e.id === g.id), g.id).toBe(true);
    }
    for (const t of INSEL_TYPEN) expect(catalog.byId.has(`insel_v_${t.id}`), t.id).toBe(true);
    for (const s of INSEL_SICHT) expect(s.options.length, s.id).toBeGreaterThanOrEqual(8);
    // Ohne Aufenthalt darf kein Vorfall in ein normales Leben geraten.
    for (const e of catalog.list) if (e.id.startsWith('insel_v_')) expect((e.conditions as { insel?: unknown })?.insel, e.id).toBeTruthy();
  });

  it('bei zu wenig Frieden zerfällt die Gruppe, am anderen Feuer sitzen die mit dem wenigsten Vertrauen', () => {
    const s = gestrandet(4);
    const d = inselOf(s)!;
    s.pendingEvent = { eventId: 'insel_v_spaltung', choiceIndexes: [0, 1, 2, 3], subjectId: d.leute[0].id };
    amFeuer(s, d).forEach((p, i) => { p.bond = 20 + i * 15; });
    const next = choose(s, catalog, 0).state;
    const nd = inselOf(next)!;
    expect(drueben(next, nd).length).toBeGreaterThan(0);
    expect(Math.max(...drueben(next, nd).map((p) => p.bond))).toBeLessThanOrEqual(Math.min(...amFeuer(next, nd).map((p) => p.bond)));
  });

  it('das Leben läuft auch weiter, wenn niemand die Insel zu Ende spielt, und kennt alte Spielstände ohne Insel', () => {
    const s = gestrandet(8);
    const next = lifeAgeUp(s, catalog, content).state;
    expect(inselOf(next)).toBeUndefined();
    if (next.character.alive) expect(next.character.age).toBe(31);
    const alt = gestrandet(9);
    delete life(alt).insel;
    expect(inselTaten(alt)).toEqual([]);
    expect(inselHandeln(alt, catalog, 'abend')).toBe(alt);
  });

  it('wen eine Sonderregel vor dem Tod rettet, der bleibt mit neuen Vorräten auf der Insel', () => {
    let s = gestrandet(5);
    startChaos(s, 'termin', 'wahl', content);
    life(s).chaos!.ziel = 80;
    Object.assign(inselOf(s)!, { wasser: 0, essen: 0 });
    s.pendingEvent = null;
    s.character.stats.health = 1;
    s = inselHandeln(s, catalog, 'abend');
    expect(s.character.alive).toBe(false);
    finishYear(s);
    expect(s.character.alive).toBe(true);
    expect(inselOf(s)!.wasser).toBeGreaterThanOrEqual(25);
    expect(lifeAgeUp(s, catalog, content).state.character.age).toBe(31);
  });
});
