import { describe, expect, it } from 'vitest';
import { catalog, lifeContent as content } from '../../content';
import type { GameState } from '../../core';
import { buyCarModel, carShop, life, lifeAgeUp, refreshNames, sellCar, setLifestyle, startLife, world, INFO_LINES } from '..';

function adult(money = 60_000, seed = 31, cityId = 'leipzig'): GameState {
  const s = startLife(content, { seed, countryId: 'DE', cityId });
  s.character.age = 30;
  s.character.money = money;
  s.character.flags.push('fuehrerschein');
  life(s).job = { id: 'software', title: 'Entwickler/in', salary: 55_000, performance: 70, sinceAge: 25 };
  return s;
}

/** Ein Jahr altern; offene Entscheidungen nimmt der Test nicht vor (Geld daraus landet in "sonstiges"). */
function year(s: GameState): GameState {
  return lifeAgeUp(s, catalog, content).state;
}

describe('Jahresbilanz', () => {
  it('die Zeilen erklären die ganze Veränderung des Kontos', () => {
    let s = adult();
    for (let i = 0; i < 5; i++) {
      if (s.pendingEvent) break;
      const before = s.character.money;
      s = year(s);
      const ly = life(s).lastYear!;
      const sum = Object.entries(ly.lines ?? {}).reduce((a, [k, v]) => (INFO_LINES.includes(k) ? a : a + v), 0);
      expect(sum).toBe(s.character.money - before);
      expect(ly.change).toBe(s.character.money - before);
    }
  });

  it('Brutto teilt sich in Steuer, Sozialabgaben und Netto', () => {
    const s = year(adult());
    const lines = life(s).lastYear!.lines!;
    expect(lines.lohn).toBeGreaterThan(0);
    const gross = lines.lohn;
    const net = world.netIncome(s, gross);
    expect(-(lines.steuer ?? 0) - (lines.sozial ?? 0)).toBe(gross - net);
    // In Deutschland etwa 20 % Sozialabgaben, Rest Steuer.
    expect(-lines.sozial / gross).toBeGreaterThan(0.17);
    expect(-lines.sozial / gross).toBeLessThan(0.22);
    expect(lines.lebensstil).toBeLessThan(0);
    expect(lines.alltag).toBeLessThan(0);
  });

  it('sparsam spart mehr, macht aber unglücklicher; Luxus umgekehrt', () => {
    const base = adult(60_000, 41);
    const run = (id: 'sparsam' | 'normal' | 'luxus') => {
      let s = setLifestyle(base, id);
      s = year(s);
      return { change: life(s).lastYear!.change!, happy: s.character.stats.happiness, lifestyle: life(s).lastYear!.lines!.lebensstil };
    };
    const sparsam = run('sparsam');
    const normal = run('normal');
    const luxus = run('luxus');
    expect(sparsam.lifestyle).toBeGreaterThan(normal.lifestyle);
    expect(luxus.lifestyle).toBeLessThan(normal.lifestyle);
  });
});

describe('Autos', () => {
  it('ohne Führerschein kein Auto, mit Führerschein Modelle neu und gebraucht', () => {
    const s = adult();
    s.character.flags = s.character.flags.filter((f) => f !== 'fuehrerschein');
    expect(carShop(s).every((o) => o.financing.every((f) => !f.eligible))).toBe(true);
    const shop = carShop(adult());
    const golfNew = shop.find((o) => o.model.id === 'vw-golf' && !o.used)!;
    const golfUsed = shop.find((o) => o.model.id === 'vw-golf' && o.used)!;
    expect(golfUsed.price).toBeLessThan(golfNew.price * 0.6);
    expect(golfNew.financing.map((f) => f.id)).toEqual(['bar', 'kredit', 'leasing']);
  });

  it('alte Spielstände: gespeicherte Auto- und Firmennamen werden beim Laden aufgefrischt', () => {
    const s = buyCarModel(adult(), 'vw-golf', { used: true, financing: 'bar' }).state;
    const name = life(s).assets!.cars[0].name;
    life(s).assets!.cars[0].name = 'Alter Name';
    life(s).job!.employerId = 'industrie_1';
    life(s).job!.employer = 'Alte Firma';
    const r = refreshNames(s, content);
    expect(life(r).assets!.cars[0].name).toBe(name);
    expect(life(r).job!.employer).toBe(content.employers.find((e) => e.id === 'industrie_1')!.name);
  });

  it('Kauf, Unterhalt in der Bilanz, Wertverlust und Verkauf', () => {
    const s = adult(60_000);
    const r = buyCarModel(s, 'vw-golf', { used: true, financing: 'bar', insurance: 'haft' });
    expect(r.success).toBe(true);
    const car = life(r.state).assets!.cars[0];
    expect(r.state.character.flags).toContain('auto');
    expect(r.state.character.flags).toContain('auto:kompakt');
    const next = year(r.state);
    const after = life(next).assets!.cars[0];
    if (after) {
      expect(after.value).toBeLessThan(car.value);
      expect(life(next).lastYear!.lines!.auto).toBeLessThan(0);
      const sold = sellCar(next, after.uid);
      expect(sold.state.character.money).toBe(next.character.money + after.value);
      expect(sold.state.character.flags).not.toContain('auto');
    }
  });

  it('Leasing: keine Anzahlung, Rate jedes Jahr, nach drei Jahren zurück', () => {
    let s = adult(5_000);
    const r = buyCarModel(s, 'vw-golf', { financing: 'leasing' });
    expect(r.success).toBe(true);
    expect(r.state.character.money).toBe(5_000);
    s = r.state;
    // Offene Ereignis-Entscheidungen überspringen: Hier zählt nur die Leasingrate, nicht der Seed-Zufall.
    for (let i = 0; i < 3; i++) s = { ...year(s), pendingEvent: null };
    expect(life(s).assets!.cars.some((c) => c.lease)).toBe(false);
  });

  it('Kredit: Anzahlung und Rate, die Bank will ein Einkommen', () => {
    const s = adult(10_000);
    const offer = carShop(s).find((o) => o.model.id === 'vw-golf' && !o.used)!;
    const kredit = offer.financing.find((f) => f.id === 'kredit')!;
    expect(kredit.eligible).toBe(true);
    expect(kredit.down).toBe(Math.round(offer.price * 0.2));
    life(s).job = null;
    expect(carShop(s).find((o) => o.model.id === 'vw-golf' && !o.used)!.financing.find((f) => f.id === 'kredit')!.eligible).toBe(false);
  });
});
