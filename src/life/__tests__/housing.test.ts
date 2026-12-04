import { describe, expect, it } from 'vitest';
import { catalog, lifeContent as content } from '../../content';
import type { GameState } from '../../core';
import { citiesOf } from '../../world';
import {
  applyMove,
  baselineRent,
  buyProperty,
  chooseRental,
  convertCurrency,
  foreclose,
  housing,
  housingCosts,
  life,
  lifeAgeUp,
  migrateState,
  movePreview,
  netWorth,
  propertyOffers,
  registerMoveHook,
  relocate,
  renovate,
  renovationQuote,
  sellProperty,
  startLife,
  setLetting,
  visaChance,
  world,
} from '..';
import { Rng } from '../../core';

function adult(money = 200_000, seed = 21): GameState {
  const s = startAt(seed);
  s.character.age = 32;
  s.character.money = money;
  s.character.stats.smarts = 70;
  life(s).job = { id: 'software', title: 'Entwickler/in', salary: 70_000, performance: 70, sinceAge: 25 };
  return s;
}

function startAt(seed: number): GameState {
  return startLife(content, { seed, countryId: 'DE', cityId: 'leipzig' });
}

describe('Wohnen', () => {
  it('die passende Mietwohnung kostet nichts extra, größere mehr, Eltern weniger', () => {
    const s = adult();
    housing(s);
    expect(housingCosts(s, 32)).toBe(0);
    const big = chooseRental(s, 'luxus');
    expect(big.success).toBe(true);
    expect(housingCosts(big.state, 32)).toBeGreaterThan(0);
    const wg = chooseRental(s, 'wg');
    expect(housingCosts(wg.state, 32)).toBeLessThan(0);
  });

  it('Kauf kostet Eigenkapital plus Nebenkosten, Eigentum spart die Miete', () => {
    const s = adult();
    const offer = propertyOffers(s, content).find((o) => o.id === 'wohnung_klein')!;
    const fin = offer.financing.find((f) => f.def.id === 'f20')!;
    expect(fin.eligible).toBe(true);
    const r = buyProperty(s, content, 'wohnung_klein', { financing: 'f20', moveIn: true });
    expect(r.success).toBe(true);
    expect(s.character.money - r.state.character.money).toBe(fin.cash);
    const h = life(r.state).assets!.homes[0];
    expect(h.debt).toBe(fin.loan);
    expect(housing(r.state).homeUid).toBe(h.uid);
    // Ohne Miete: Wohnkosten = laufende Kosten − Miete im Grundbedarf.
    expect(housingCosts(r.state, 32)).toBeLessThan(h.upkeep + 2_000);
    expect(baselineRent(r.state)).toBeGreaterThan(0);
  });

  it('Bank lehnt zu hohe Raten ab', () => {
    const s = adult(400_000);
    life(s).job!.salary = 25_000;
    const villa = propertyOffers(s, content).find((o) => o.id === 'villa')!;
    expect(villa.financing.find((f) => f.def.id === 'f20')!.eligible).toBe(false);
  });

  it('Renovierung kostet Geld, hebt Zustand und Wert; Selbermachen ist billiger, aber riskanter', () => {
    const s = buyProperty(adult(800_000), content, 'haus', { financing: 'bar', moveIn: true }).state;
    s.character.money = 300_000;
    const h = life(s).assets!.homes[0];
    const pro = renovationQuote(s, h.uid, 'maler', 'meister');
    const diy = renovationQuote(s, h.uid, 'maler', 'selbst');
    expect(diy.cost).toBeLessThan(pro.cost);
    expect(diy.success).toBeLessThan(pro.success);
    expect(renovationQuote(s, h.uid, 'dach', 'selbst').eligible).toBe(false);
    const r = renovate(s, h.uid, 'kern', 'meister');
    const after = life(r.state).assets!.homes[0];
    expect(r.state.character.money).toBeLessThan(s.character.money);
    expect(after.value).toBeGreaterThan(h.value);
    expect(after.condition).toBeGreaterThan(h.condition!);
    expect(renovationQuote(r.state, h.uid, 'kern', 'meister').eligible).toBe(false);
  });

  it('Vermieten bringt Miete, Verkauf löst den Kredit ab', () => {
    let s = buyProperty(adult(), content, 'wohnung_klein', { financing: 'f20', moveIn: false }).state;
    const uid = life(s).assets!.homes[0].uid;
    s = setLetting(s, uid, 'fair').state;
    let got = 0;
    for (let i = 0; i < 4; i++) {
      s = lifeAgeUp(s, catalog, content).state;
      s.pendingEvent = null;
      if (life(s).market) life(s).market!.prompt = null;
      got = Math.max(got, life(s).assets!.homes[0]?.rentIncome ?? 0);
    }
    expect(got).toBeGreaterThan(0);
    const before = s.character.money;
    const sold = sellProperty(s, uid);
    expect(life(sold.state).assets!.homes).toHaveLength(0);
    expect(sold.state.character.money).not.toBe(before);
  });

  it('Zwangsversteigerung: Immobilie weg, Flag gesetzt', () => {
    const s = buyProperty(adult(), content, 'wohnung_klein', { financing: 'f20', moveIn: true }).state;
    const h = life(s).assets!.homes[0];
    foreclose(s, h, new Rng(1));
    expect(life(s).assets!.homes).toHaveLength(0);
    expect(s.character.flags).toContain('zwangsversteigert');
    expect(housing(s).homeUid).toBeNull();
  });

  it('alte Spielstände: selbst bewohnte Immobilie wird erkannt und ergänzt', () => {
    const s = adult();
    life(s).assets = { cars: [], homes: [{ uid: 'h1', id: 'haus', name: 'Haus', value: 500_000, debt: 100_000, payment: 20_000, rentSaved: 20_000, rentIncome: 0, upkeep: 6_500, boughtAge: 28 }], investments: [], nextId: 2 };
    delete (life(s) as { housing?: unknown }).housing;
    const m = migrateState(s);
    const h = life(m).assets!.homes[0];
    expect(housing(m).homeUid).toBe('h1');
    expect(h.condition).toBeDefined();
    expect(h.cityId).toBe('leipzig');
    expect(h.letting).toBeNull();
    expect(Number.isFinite(netWorth(m))).toBe(true);
  });
});

describe('Umzug', () => {
  it('Vorschau zeigt Kosten, Job und Visum', () => {
    const s = adult();
    const p = movePreview(s, content, 'muenchen');
    expect(p.abroad).toBe(false);
    expect(p.rent.change).toBeGreaterThan(0);
    expect(p.job.has).toBe(true);
    expect(p.visa.needed).toBe(false);
    const us = movePreview(s, content, getCityIn('US'));
    expect(us.abroad).toBe(true);
    expect(us.visa.needed).toBe(true);
    expect(us.currency?.to).toBe('USD');
    expect(visaChance(s, 'FR').chance).toBe(1);
  });

  it('Umzug ins Ausland rechnet alles in die neue Währung um und ruft die Hooks', () => {
    let seen: number | null = null;
    registerMoveHook((_s, m) => {
      seen = m.rate;
    });
    let s = buyProperty(adult(), content, 'wohnung_klein', { financing: 'f20', moveIn: true }).state;
    const worthEur = netWorth(s);
    s = structuredClone(s);
    const report = applyMove(s, content, getCityIn('PL'), { keepJob: false });
    expect(world.countryId(s)).toBe('PL');
    expect(seen).toBe(report.rate);
    expect(report.rate).toBeGreaterThan(1);
    expect(Math.abs(netWorth(s) / report.rate - worthEur) / worthEur).toBeLessThan(0.01);
    expect(life(s).job).toBeNull();
    expect(housing(s).homeUid).toBeNull();
    expect(life(s).assets!.homes[0].letting).toBe('markt');
    expect(housing(s).homesick).toBeGreaterThan(0);
  });

  it('relocate im Land wechselt die Stadt', () => {
    const s = adult();
    const r = relocate(s, content, 'hamburg');
    expect(r.success).toBe(true);
    expect((r.state.extra.world as { cityId: string }).cityId).toBe('hamburg');
    expect(r.state.character.money).toBeLessThan(s.character.money);
  });

  it('convertCurrency mit Faktor 1 ändert nichts', () => {
    const s = adult();
    const before = JSON.stringify(s);
    convertCurrency(s, 1);
    expect(JSON.stringify(s)).toBe(before);
  });
});

function getCityIn(country: string): string {
  return citiesOf(country)[0].id;
}
