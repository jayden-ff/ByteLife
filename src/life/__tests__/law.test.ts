import { describe, expect, it } from 'vitest';
import { applyEffects, Rng, type GameEvent, type GameState, type Outcome } from '../../core';
import { allEvents, catalog, lifeContent } from '../../content';
import { localPrice, WORLD } from '../../world';
import {
  addPerson, answerMarketPrompt, autoScene, currentScene, LAW_KINDS, LAW_WRONGS, lawAction, lawCases, lawKind, lawRule, life, lifeAgeUp, market, marketPrompt, visibleIndex, openLawCase, peekLaw,
  startLife, type LawActionId, type NewLawCase,
} from '..';
import { runMoveHooks } from '../hooks';

/* Die Akte (law.ts): Fälle anlegen, Fristen, anzeigen, klagen, Vergleich, vergeben. */

function adult(countryId = 'DE', age = 30, seed = 5): GameState {
  const s = startLife(lifeContent, { seed, countryId });
  s.character.age = age;
  s.character.money = 50_000;
  return s;
}
const open = (s: GameState, input: NewLawCase, rng = new Rng(3)) => openLawCase(s, rng, input)!;
const action = (s: GameState, id: LawActionId) => lawCases(s)[0].actions.find((a) => a.id === id);
/** Ein Jahr weiter ohne neue Ereignisse, offene Entscheidungen werden weggeklickt. */
function year(s: GameState): GameState {
  const quiet = { ...catalog, list: [] };
  return lifeAgeUp({ ...s, pendingEvent: null, scheduled: [] }, quiet, lifeContent).state;
}

describe('Akte', () => {
  it('jedes Land hat Regeln, und jeder Fall in den Ereignissen ist bekannt', () => {
    for (const c of WORLD.countries) {
      const r = lawRule(c.id);
      if (c.id !== 'DE') expect(r, c.id).not.toBe(lawRule('DE'));
      expect(r.injury, c.id).toBeGreaterThanOrEqual(1);
      expect(r.civil, c.id).toBeGreaterThanOrEqual(r.dismissal);
    }
    const used = new Set<string>();
    for (const e of allEvents as GameEvent[]) {
      const outcomes: Outcome[] = [...(e.outcomes ?? []), ...(e.choices ?? []).flatMap((c) => c.outcomes)];
      for (const o of outcomes) {
        const v = (o.effects as { legalCase?: string | NewLawCase } | undefined)?.legalCase;
        if (v) used.add(lawKind(typeof v === 'string' ? v : v.kind).id);
        const w = (o.effects as { legalWrong?: string } | undefined)?.legalWrong;
        if (w) expect(LAW_WRONGS.map((x) => x.id)).toContain(w);
      }
    }
    // Diese Fälle legt der Code an (dynasty.ts, familie.ts), alle anderen kommen aus Ereignissen.
    const fromCode = ['pflichtteil', 'sorgerecht'];
    expect([...used, ...fromCode].sort()).toEqual(LAW_KINDS.map((k) => k.id).sort());
  });

  it('Fristen richten sich nach Land und Art, Jugendfälle laufen ab 18', () => {
    expect(open(adult('DE'), { kind: 'pfusch' }).until).toBe(33);
    expect(open(adult('GB'), { kind: 'pfusch' }).until).toBe(36);
    expect(open(adult('ES'), { kind: 'schikane' }).until).toBe(31);
    const kid = adult('GB', 12);
    expect(open(kid, { kind: 'mobbing' }).until).toBe(21);
    expect(action(kid, 'klagen')?.eligible).toBe(false);
    kid.character.age = 18;
    expect(action(kid, 'klagen')?.eligible).toBe(true);
  });

  it('Beweise verblassen, gesicherte langsamer, und nach der Frist ist Schluss', () => {
    let loose = adult('FR', 30);
    let kept = adult('FR', 30);
    for (const s of [loose, kept]) open(s, { kind: 'schimmel' }).evidence = 60;
    kept = lawAction(kept, lifeContent, 1, 'sichern').state;
    expect(peekLaw(kept)!.cases[0].evidence).toBe(80);
    expect(action(kept, 'sichern')).toBeUndefined();
    peekLaw(kept)!.cases[0].evidence = 60;
    for (let i = 0; i < 3; i++) [loose, kept] = [year(loose), year(kept)];
    expect(peekLaw(kept)!.cases[0].evidence).toBeGreaterThan(peekLaw(loose)!.cases[0].evidence);
    // In Haft fragt niemand nach, der Fall verjährt still.
    loose.character.flags.push('inHaft');
    life(loose).vars = { haftBis: 60, haftJahre: 25 };
    for (let i = 0; i < 3; i++) loose = year(loose);
    expect(peekLaw(loose)!.cases).toEqual([]);
    expect(peekLaw(loose)!.stats.expired).toBe(1);
  });

  it('fragt im letzten Jahr der Frist genau einmal, mit höchstens vier Antworten', () => {
    let s = adult('DE', 30);
    open(s, { kind: 'ueberstunden', secured: true });
    for (let i = 0; i < 2; i++) s = year(s);
    expect(marketPrompt(s)?.kind).not.toBe('recht_frist');
    s.character.money = 50_000;
    s = year(s);
    const p = marketPrompt(s)!;
    expect(p.kind).toBe('recht_frist');
    expect(p.options.length).toBeLessThanOrEqual(4);
    expect(p.defaultIndex).toBe(visibleIndex(p, Number(p.data.base) - 1));
    const sued = answerMarketPrompt(s, lifeContent, visibleIndex(p, 0)).state;
    expect(currentScene(sued)?.kind).toBe('klage');
    expect(peekLaw(answerMarketPrompt(s, lifeContent, p.defaultIndex).state)!.cases).toEqual([]);
  });

  it('eine Klage endet mit Sieg, Niederlage oder Vergleich und schließt den Fall', () => {
    const results = { won: 0, lost: 0, settled: 0 };
    for (let seed = 1; seed <= 24; seed++) {
      let s = adult('DE', 30, seed);
      open(s, { kind: 'arbeitsunfall', claim: 10_000 }).evidence = 50;
      const before = s.character.money;
      s = lawAction(s, lifeContent, 1, 'klagen').state;
      expect(s.character.money).toBeLessThan(before);
      s = autoScene(s, lifeContent, 'random');
      const { stats, cases } = peekLaw(s)!;
      expect(cases.length).toBe(stats.lost);
      expect(stats.won + stats.lost + stats.settled).toBe(1);
      for (const k of ['won', 'lost', 'settled'] as const) results[k] += stats[k];
      if (stats.lost) expect(stats.money).toBe(0);
      else expect(stats.money).toBeGreaterThan(0);
    }
    expect(results.won).toBeGreaterThan(0);
    expect(results.lost).toBeGreaterThan(0);
  });

  it('nach einer Niederlage gibt es genau eine Berufung, und nur bei größeren Summen', () => {
    let lostTwice = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let s = adult('DE', 30, seed);
      open(s, { kind: 'arbeitsunfall', claim: seed % 2 ? 10_000 : 1000 }).evidence = 20;
      s = autoScene(lawAction(s, lifeContent, 1, 'klagen').state, lifeContent, 'random');
      if (!peekLaw(s)!.stats.lost) continue;
      if (seed % 2 === 0) {
        expect(peekLaw(s)!.cases).toEqual([]);
        continue;
      }
      expect(marketPrompt(s)?.title).toBe('Noch eine Runde?');
      expect(lawCases(s)[0].yearsLeft).toBe(0);
      expect(peekLaw(answerMarketPrompt(s, lifeContent, marketPrompt(s)!.defaultIndex).state)!.cases).toEqual([]);
      s = answerMarketPrompt(s, lifeContent, visibleIndex(marketPrompt(s)!, 0)).state;
      expect(currentScene(s)?.kind).toBe('klage');
      s = autoScene(s, lifeContent, 'random');
      expect(peekLaw(s)!.cases).toEqual([]);
      if (peekLaw(s)!.stats.lost === 2) lostTwice++;
    }
    expect(lostTwice).toBeGreaterThan(0);
  });

  it('eigenes Unrecht kommt manchmal Jahre später als Post vom Anwalt zurück', () => {
    let letters = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let s = adult('DE', 30, seed);
      applyEffects(s, { legalWrong: 'delle' } as never, new Rng(seed), catalog.effectHandlers);
      expect(lawCases(s)).toEqual([]);
      const wrong = peekLaw(s)!.wrongs?.[0];
      for (let i = 0; i < 4 && marketPrompt(s)?.kind !== 'recht_gegner'; i++) s = year(s);
      const p = marketPrompt(s);
      if (!wrong) {
        expect(p?.kind).not.toBe('recht_gegner');
        continue;
      }
      expect(p?.kind).toBe('recht_gegner');
      expect(s.character.age).toBe(wrong.dueAge);
      letters++;
      for (let i = 0; i < p!.options.length; i++) {
        const next = answerMarketPrompt(s, lifeContent, i).state;
        expect(peekLaw(next)!.wrongs).toEqual([]);
        expect(next.character.money).toBeLessThanOrEqual(s.character.money);
        expect(next.character.money).toBeGreaterThanOrEqual(s.character.money - wrong.claim * 1.6);
      }
    }
    expect(letters).toBeGreaterThan(5);
    expect(letters).toBeLessThan(20);
  });

  it('unbekannte Täter muss erst die Polizei finden', () => {
    let found = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = adult('DE', 40, seed);
      const c = open(s, { kind: 'phishing', secured: true });
      expect(lawCases(s)[0].opponent).toBeNull();
      expect(action(s, 'klagen')?.eligible).toBe(false);
      const r = lawAction(s, lifeContent, c.id, 'anzeigen');
      if (r.success) {
        found++;
        expect(lawCases(r.state)[0].opponent).toBeTruthy();
        expect(action(r.state, 'klagen')?.eligible).toBe(true);
      } else expect(lawCases(r.state)).toEqual([]);
    }
    expect(found).toBeGreaterThan(0);
    expect(found).toBeLessThan(20);
  });

  it('eine Entlassung kommt in die Akte und wird sofort angeboten, eine Abfindung nicht', () => {
    let hit: GameState | undefined;
    for (let seed = 1; seed <= 30 && !hit; seed++) {
      const s = adult('DE', 35, seed);
      life(s).job = { id: 'buero', title: 'Sachbearbeitung', salary: 36_000, performance: 0, sinceAge: 28, employer: 'Musterfirma', employerId: 'x' };
      const next = year(s);
      if (!life(next).job) hit = next;
    }
    const c = lawCases(hit!)[0];
    expect(c.kind).toBe('kuendigung');
    expect(c.yearsLeft).toBe(0);
    expect(c.opponent).toBe('Musterfirma');
    expect(marketPrompt(hit!)?.kind).toBe('recht_frist');

    const s = adult('DE', 35);
    life(s).job = { id: 'buero', title: 'Sachbearbeitung', salary: 36_000, performance: 60, sinceAge: 28, employer: 'Musterfirma' };
    applyEffects(s, { salaryBonus: 50, fire: true } as never, new Rng(1), catalog.effectHandlers);
    expect(peekLaw(s)).toBeUndefined();
  });

  it('Freunde nehmen eine Klage übel, Vergeben bringt euch näher', () => {
    const s = adult();
    const p = addPerson(s, lifeContent, new Rng(1), { role: 'freund', bond: 60 });
    s.subjectId = p.id;
    applyEffects(s, { legalCase: 'leihgeld' } as never, new Rng(1), catalog.effectHandlers);
    expect(lawCases(s)[0].opponent).toBe(`${p.firstName} ${p.lastName}`);
    expect(lawCases(s)[0].claim / localPrice(s, 1000)).toBeCloseTo(1, 1);
    const bond = (x: GameState) => life(x).people!.list.find((q) => q.id === p.id)!.bond;
    expect(bond(lawAction(s, lifeContent, 1, 'klagen').state)).toBe(20);
    const forgiven = lawAction(s, lifeContent, 1, 'vergeben').state;
    expect(bond(forgiven)).toBe(75);
    expect(lawCases(forgiven)).toEqual([]);
  });

  it('im Ausland ruht der Fall, und der Streitwert folgt der Währung', () => {
    const s = adult('DE');
    const c = open(s, { kind: 'kaution', claim: 2000 });
    const claim = c.claim;
    c.country = 'JP';
    expect(action(s, 'klagen')?.reason).toBe('Nur im Land des Vorfalls.');
    expect(market(s).prompt).toBeNull();
    runMoveHooks(s, { fromCountry: 'DE', fromRegion: '', fromCity: '', toCountry: 'JP', toRegion: '', toCity: '', age: 30, rate: 160 });
    expect(lawCases(s)[0].claim).toBe(claim * 160);
  });
});
