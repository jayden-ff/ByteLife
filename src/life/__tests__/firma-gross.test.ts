import { describe, expect, it } from 'vitest';
import { catalog, lifeContent as content } from '../../content';
import { Rng, type GameState } from '../../core';
import {
  allFirms,
  bestSheet,
  bigProjects,
  boardMove,
  businessOffers,
  businessPrompt,
  answerBusinessPrompt,
  choosePath,
  crossroads,
  currentBusiness,
  enterMarket,
  foreignMarkets,
  foundBlock,
  foundBusiness,
  grindMove,
  life,
  lifeAgeUp,
  moveCash,
  negotiate,
  openTalks,
  rounds,
  setBuildMode,
  setWeek,
  signSheet,
  siteView,
  sourceMove,
  sourceMoves,
  startLife,
  startProject,
  switchFirm,
  weekHours,
  weekOf,
  type Business,
} from '../index';

function rich(money = 2e8): GameState {
  const s = startLife(content, { seed: 11, countryId: 'DE', firstName: 'Mika', lastName: 'Test' });
  s.character.age = 35;
  s.character.money = money;
  s.character.stats.smarts = 80;
  life(s).stage = 'erwachsen' as never;
  return s;
}
const biz = (s: GameState) => currentBusiness(s)!;

/** Ein Jahr weiter, offene Fragen mit der ersten Antwort. */
function year(s: GameState): GameState {
  delete (life(s) as { decision?: unknown }).decision;
  let n = lifeAgeUp({ ...s, pendingEvent: null }, catalog, content).state;
  if (currentBusiness(n) && businessPrompt(n)) n = answerBusinessPrompt(n, content, 0).state;
  return n;
}

function grown(): GameState {
  const s = foundBusiness(rich(), content, 'software', 2, 'Tippfehler').state;
  const b = biz(s);
  Object.assign(b, { cash: 5e8, stage: 4, lastRevenue: 2e8, valuation: 2e9, years: [[34, 2e8, 2e7, 900, 2e9, 0.3]], staff: 1500 } as Partial<Business>);
  return s;
}

describe('Großes Kapital', () => {
  it('Hotel: Partner und Bank zahlen mit, eröffnet wird erst nach allen Etappen', () => {
    const s0 = rich(5e7);
    const offer = businessOffers(s0, content).find((o) => o.def.id === 'hotel')!;
    const i = offer.options.findIndex((o) => o.id === 'gross');
    let s = foundBusiness(s0, content, 'hotel', i, 'Zur Rechnung').state;
    expect(biz(s).build!.step).toBe(0);
    expect(businessOffers(s, content)[0].eligible).toBe(false);
    s = setBuildMode(s, 'gruendlich');
    expect(siteView(s, content)!.mode).toBe('gruendlich');
    let years = 0;
    while (currentBusiness(s)?.build && years++ < 15) { biz(s).cash += 5e6; s = year(s); }
    expect(biz(s).build).toBeUndefined();
    expect(biz(s).staff).toBeGreaterThan(5);
    s = year(s);
    expect(biz(s).lastRevenue).toBeGreaterThan(0);
  });

  it('kleinere Mischungen kosten Anteile', () => {
    const offer = businessOffers(rich(5e7), content).find((o) => o.def.id === 'hotel')!;
    const mix = offer.options.find((o) => o.partner)!;
    expect(mix.own).toBeLessThan(offer.options.find((o) => o.id === 'gross')!.own);
    expect(mix.share).toBeLessThan(1);
  });
});

describe('Investoren', () => {
  function talks(): GameState {
    const s = foundBusiness(rich(), content, 'robotik', 1, 'Servo').state;
    openTalks(biz(s), rounds(content).find((r) => r.id === 'seed')!, 0.95, 0.2, undefined, 35, new Rng(4));
    return s;
  }

  it('verhandeln und unterschreiben bringt Geld, Beirat und einen neuen Gesellschafter', () => {
    const s = talks();
    const before = biz(s).cash;
    const sheet = bestSheet(biz(s))!;
    const n = negotiate(s, content, sheet.id, 'mehrgeld').state;
    expect(biz(n).talks!.sheets.find((x) => x.id === sheet.id)!.amount).toBeGreaterThan(sheet.amount);
    const r = signSheet(n, content, sheet.id);
    expect(r.success).toBe(true);
    expect(biz(r.state).cash).toBeGreaterThan(before);
    expect(biz(r.state).talks).toBeUndefined();
    expect(biz(r.state).ownership).toBeLessThan(1);
    expect(biz(r.state).investors[0].fund).toBe(sheet.fund);
    const t = boardMove({ ...r.state, extra: { ...r.state.extra } }, content, 'bericht');
    expect(t.text).not.toMatch(/\{/);
  });

  it('ungenutzte Angebote verfallen zum Jahreswechsel', () => {
    expect(biz(year(talks())).talks).toBeUndefined();
  });

  it('jede andere Geldquelle läuft durch', () => {
    const s = foundBusiness(rich(), content, 'robotik', 1, 'Servo').state;
    for (const m of sourceMoves(s, content).filter((x) => x.enabled)) {
      const r = sourceMove(s, content, m.id);
      expect(r.text).not.toMatch(/\{|undefined|NaN/);
    }
  });
});

describe('Gründerwoche', () => {
  it('Stunden bleiben im Rahmen und kosten Kraft', () => {
    let s = foundBusiness(rich(), content, 'software', 2).state;
    for (let i = 0; i < 9; i++) s = setWeek(s, 'produkt', weekOf(s, biz(s)).produkt + 1);
    expect(weekOf(s, biz(s)).produkt).toBe(6);
    s = setWeek(s, 'kunden', 6);
    expect(weekHours(weekOf(s, biz(s)))).toBeLessThanOrEqual(100);
    const r = grindMove(s, content, 'gespraeche');
    expect(biz(r.state).insight ?? 0).toBeGreaterThan(0);
  });
});

describe('Ausbau', () => {
  it('Weichen, Ausland und Großprojekt', () => {
    let s = grown();
    const road = crossroads(s).find((r) => r.open)!;
    s = choosePath(s, content, road.road.id, road.paths[0].id).state;
    expect(biz(s).choices![road.road.id]).toBe(road.paths[0].id);
    const m = foreignMarkets(s, content).find((x) => x.move.enabled)!;
    expect(enterMarket(s, content, m.market.id).text).not.toMatch(/\{/);
    const p = bigProjects(s, content).find((x) => x.move.enabled)!;
    s = startProject(s, content, p.project.id).state;
    for (let i = 0; i < 15 && biz(s).project; i++) { biz(s).cash = 5e8; s = year(s); }
    expect(biz(s).done).toContain(p.project.id);
  });

  it('zweite Firma: gründen, wechseln, Geld verschieben, beide laufen weiter', () => {
    const s0 = grown();
    expect(foundBlock(s0)).toBeTruthy();
    biz(s0).team.push({ id: 'k1', role: 'ceo', name: 'Ada Test', skill: 70, salary: 90_000, loyalty: 60, sinceAge: 34 });
    expect(foundBlock(s0)).toBeUndefined();
    let s = foundBusiness(s0, content, 'cafe', 1, 'Café Zwei').state;
    expect(biz(s).name).toBe('Café Zwei');
    expect(allFirms(s)).toHaveLength(2);
    s = switchFirm(s, 0).state;
    expect(biz(s).name).toBe('Tippfehler');
    const cash = life(s).firms![0].cash;
    s = moveCash(s, 0, 1e5).state;
    expect(life(s).firms![0].cash).toBeGreaterThan(cash);
    s = year(s);
    expect(allFirms(s).every((f) => f.years.length > 0)).toBe(true);
  });
});
