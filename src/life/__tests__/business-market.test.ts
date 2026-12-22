import { describe, expect, it } from 'vitest';
import { lifeContent as content } from '../../content';
import { Rng, type GameState } from '../../core';
import {
  acceptPlan, businessDef, businessRecordOf, chiefTime, companyMove, currentBusiness, forceBusinessEvent, answerBusinessPrompt, foundBusiness, goalOptions, life,
  localFactors, MARKET_MEAN, maxOffers, moveInfo, newOffers, planView, setGoal, setPlan, simulateYear, startLife, withMarket, yearBusiness, type Business,
} from '..';

function cafe(money = 400_000): GameState {
  const s = startLife(content, { seed: 21, countryId: 'DE' });
  s.character.age = 30;
  s.character.money = money;
  s.character.stats.smarts = 70;
  life(s).job = null;
  return foundBusiness(s, content, 'cafe', 2, 'Test', 'cafe_kaffee').state;
}
const biz = (s: GameState) => currentBusiness(s)!;
const year = (s: GameState, seed = 5) => { s.character.age += 1; life(s).actionsThisYear = []; yearBusiness(s, content, new Rng(seed), s.character.age); return s; };

describe('Markt und Planung der Firma', () => {
  it('jede Firmenart hat fünf Angebote und Namen für Rivalen', () => {
    for (const t of content.business!.types) {
      expect(t.offers, t.id).toHaveLength(5);
      expect(t.rivals!.length, t.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('Gründung mit gewähltem Angebot, drei Rivalen und fertigem Markt', () => {
    const b = biz(cafe());
    expect(b.lineup!.map((p) => p.id)).toEqual(['cafe_kaffee']);
    expect(b.market!.rivals).toHaveLength(3);
    expect(b.market!.share).toBeGreaterThan(0);
  });

  it('höherer Preis senkt die Nachfrage, Menge bleibt wie geplant', () => {
    const s = cafe();
    const [a] = planView(s, content, { id: 'cafe_kaffee', price: 1 }).lines;
    const [c] = planView(s, content, { id: 'cafe_kaffee', price: 1.4 }).lines;
    expect(c.demand).toBeLessThan(a.demand);
    const p = setPlan(s, content, 'cafe_kaffee', { units: 1234, price: 1.2 });
    expect(planView(p, content).lines[0].units).toBe(1234);
    expect(biz(s).planned).toBeFalsy();
  });

  it('zu wenig geplant heißt ausverkauft, zu viel heißt Reste', () => {
    for (const [f, key] of [[0.3, 'missed'], [2.5, 'wasted']] as const) {
      const s = cafe();
      const b = biz(setPlan(s, content, 'cafe_kaffee', { units: planView(s, content).lines[0].demand * f }));
      b.staff = 60;
      b.plan.autoStaff = false;
      const { k, kw } = localFactors(s);
      const r = simulateYear(b, { def: businessDef(content, 'cafe')!, k, kw, m: MARKET_MEAN, works: true, absent: false, smarts: 70 }, new Rng(4));
      expect(r.report[key]).toBeGreaterThan(0);
      expect(r.report.planned).toBe(true);
      expect(b.planned).toBe(false);
    }
  });

  it('Chef-Zeit ist knapp und kommt im neuen Jahr zurück', () => {
    let s = cafe();
    biz(s).cash = 5_000_000;
    const total = chiefTime(s, biz(s)).total;
    expect(total).toBe(4);
    s = companyMove(s, content, 'entwickeln', newOffers(s, content)[0].offer.id).state;
    s = companyMove(s, content, 'forschung').state;
    s = companyMove(s, content, 'fake').state;
    expect(chiefTime(s, biz(s)).left).toBe(0);
    expect(moveInfo(s, content, 'spion').enabled).toBe(false);
    expect(biz(s).lineup).toHaveLength(2);
    year(s);
    expect(chiefTime(s, biz(s)).left).toBe(4);
  });

  it('Rivalen aufkaufen bringt Reichweite, danach ist der Markt leerer', () => {
    const s = cafe();
    const b = biz(s);
    b.cash = 50_000_000;
    b.market!.rivals[0].power = 20;
    const n = companyMove(s, content, 'uebernehmen', String(b.market!.rivals[0].id)).state;
    expect(biz(n).market!.rivals).toHaveLength(2);
    expect(biz(n).reach).toBe(2);
    expect(businessRecordOf(n, biz(n)).highlights?.length).toBeGreaterThan(0);
  });

  it('Jahresziel wird nach dem Geschäftsjahr abgerechnet', () => {
    let s = cafe();
    const g = goalOptions(s, content);
    expect(g.length).toBeGreaterThanOrEqual(2);
    s = setGoal(acceptPlan(s, content), content, g[0]);
    year(s);
    expect(biz(s).goal).toBeUndefined();
    expect(typeof biz(s).report!.goal!.ok).toBe('boolean');
  });

  it('alte Spielstände ohne Markt laufen weiter', () => {
    const s = cafe();
    const b = biz(s) as Partial<Business>;
    for (const k of ['lineup', 'market', 'report', 'planned'] as const) delete b[k];
    const def = businessDef(content, 'cafe')!;
    expect(withMarket(s, def, biz(s)).lineup).toHaveLength(1);
    expect(planView(s, content).lines).toHaveLength(1);
    expect(biz(s).market).toBeUndefined();
    year(s);
    expect(biz(s).market!.rivals.length).toBeGreaterThan(0);
  });

  it('Fortsetzungen kommen im nächsten Jahr', () => {
    let s = forceBusinessEvent(cafe(), content, 'wette');
    s = answerBusinessPrompt(s, content, 0).state;
    expect(biz(s).queued).toBe('wette_folge');
    year(s);
    expect(biz(s).prompt!.kind).toBe('biz:wette_folge');
  });

  it('mit sehr großem Team passen fünf Angebote ins Sortiment', () => {
    expect(maxOffers({ staff: 120, team: [] })).toBe(5);
  });
});
