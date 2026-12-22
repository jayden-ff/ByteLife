import { describe, expect, it } from 'vitest';
import { catalog, lifeContent } from '../../content';
import { lifeWood } from '../../meta';
import { playLife } from '../../sim/simulate';
import { businessTypes, cvEntries, endBusiness, estateItems, eulogy, firmReviews, foldLedger, funeral, life, lifeChapters, lifeLedger, netWorth, newBusiness, peopleGroups } from '..';

const s = playLife(3, catalog, lifeContent, 'aktiv').state;

describe('Lebensbilanz', () => {
  it('nimmt laufende und frühere Firmen in den Lebenslauf auf', () => {
    const x = structuredClone(s);
    const def = businessTypes(lifeContent)[0];
    const firm = (name: string, from: number) => ({ ...newBusiness(x, def, 50_000, 0, name, lifeContent), foundedAge: from, years: [[from + 1, 100, 10, 500, 2, 5], [from + 2, 200, 30, 900, 3, 5]] as never });
    life(x).businessHistory = [];
    life(x).business = firm('Alt GmbH', 30);
    endBusiness(x, 'verkauft', 1234);
    life(x).business = firm('Neu GmbH', 45);
    const reviews = firmReviews(x);
    expect(reviews.map((f) => [f.name, f.outcome, f.revenueTotal, f.best?.[1]])).toEqual([['Alt GmbH', 'verkauft', 300, 30], ['Neu GmbH', 'laufend', 300, 30]]);
    expect(cvEntries(x).filter((e) => e.kind === 'firma').map((e) => e.from)).toEqual([30, 45]);
  });

  it('zählt jede Jahresbilanz genau einmal', () => {
    const x = structuredClone(s);
    const before = lifeLedger(x).lines.lohn;
    foldLedger(life(x));
    foldLedger(life(x));
    expect(lifeLedger(x).lines.lohn).toBe(before);
    expect(before).toBeGreaterThan(0);
  });

  it('kommt mit alten Spielständen und leeren Leben zurecht', () => {
    const x = structuredClone(s);
    const l = life(x);
    delete l.lifeLedger; delete l.lastYear; delete l.history; delete l.people; delete l.assets;
    l.career = [];
    l.businessHistory = [{ id: 'x', name: 'Uralt', emoji: '🏢', sector: '', fromAge: 30, toAge: 40, outcome: 'pleite', peakValue: 5, peakStaff: 1 }];
    expect(firmReviews(x)[0].revenueTotal).toBe(0);
    expect(eulogy(x, lifeContent).speaker).toBeNull();
    expect(peopleGroups(x).love).toEqual([]);
    expect(funeral(x).guests).toBeGreaterThanOrEqual(0);
    expect(lifeChapters(x, [0, 6, 18]).length).toBe(3);
    expect(lifeWood(x, lifeContent).id).toBeTruthy();
  });

  it('teilt das Vermögen vollständig auf', () => {
    expect(Math.abs(estateItems(s).reduce((a, b) => a + b.value, 0) - netWorth(s))).toBeLessThan(10);
  });
});
