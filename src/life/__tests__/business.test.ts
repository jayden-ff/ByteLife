import { describe, expect, it } from 'vitest';
import { catalog, lifeContent as content } from '../../content';
import { Rng, SHOWN, type GameState } from '../../core';
import {
  answerBusinessPrompt,
  BIG_PROJECTS,
  applyRound,
  autoScene,
  branchExperience,
  branchJobs,
  businessDef,
  businessEstate,
  businessEventFits,
  businessHistory,
  businessOffers,
  businessPrompt,
  businessValue,
  candidates,
  changeStaff,
  closeBusiness,
  coverCash,
  currentBusiness,
  experienceYears,
  forceBusinessEvent,
  FOREIGN,
  forecast,
  foundBusiness,
  giveEquity,
  headhunterChance,
  hireKeyPerson,
  inheritBusiness,
  jobDef,
  life,
  lifeAgeUp,
  localFactors,
  MARKET_MEAN,
  netWorth,
  newBusiness,
  roundOffers,
  rounds,
  sceneView,
  sellShares,
  simulateYear,
  startLife,
  startPitch,
  takeLoan,
  yearBusiness,
  type Business,
} from '..';

function adult(money = 300_000, seed = 11): GameState {
  const s = startLife(content, { seed, countryId: 'DE' });
  s.character.age = 30;
  s.character.money = money;
  s.character.stats.smarts = 70;
  return s;
}

function withBusiness(type: string, money = 300_000): GameState {
  const s = foundBusiness(adult(money), content, type, 1).state;
  expect(currentBusiness(s)).not.toBeNull();
  return s;
}

/** Firma direkt einsetzen (ohne Voraussetzungen wie Abschluss oder Führerschein). */
function forcedBusiness(type: string): GameState {
  const s = adult(2_000_000);
  (life(s) as { business?: Business | null }).business = newBusiness(s, businessDef(content, type)!, 200_000, 0, undefined, content);
  return s;
}

const biz = (s: GameState) => currentBusiness(s)!;

describe('Gründung', () => {
  it('Kapital: Startkosten gehen in die Einrichtung, der Rest bleibt in der Kasse', () => {
    const s0 = adult();
    const offer = businessOffers(s0, content).find((o) => o.def.id === 'cafe')!;
    expect(offer.eligible).toBe(true);
    const opt = offer.options[1];
    const s = foundBusiness(s0, content, 'cafe', 1, 'Testcafé').state;
    const b = biz(s);
    expect(b.name).toBe('Testcafé');
    expect(s.character.money).toBe(s0.character.money - opt.own);
    expect(b.cash).toBe(opt.own - offer.cost);
    expect(b.ownership).toBe(1);
    expect(b.sector).toBe('gastro');
    for (const o of offer.options.filter((x) => x.affordable)) {
      expect(o.survival).toBeGreaterThanOrEqual(1);
      expect(o.survival).toBeLessThanOrEqual(99);
    }
  });

  it('mehr Kapital heißt bessere Überlebenschance', () => {
    const offer = businessOffers(adult(), content).find((o) => o.def.id === 'restaurant')!;
    expect(offer.options[2].survival).toBeGreaterThanOrEqual(offer.options[0].survival);
  });

  it('Gründerkredit, wenn das Geld nicht ganz reicht', () => {
    const s0 = adult(20_000);
    const offer = businessOffers(s0, content).find((o) => o.def.id === 'foodtruck')!;
    const i = offer.options.findIndex((o) => o.loan > 0);
    expect(i).toBeGreaterThanOrEqual(0);
    const s = foundBusiness(s0, content, 'foodtruck', i).state;
    expect(biz(s).debt).toBeGreaterThan(0);
  });

  it('Voraussetzungen: Kanzlei nur mit Jura, Kurierdienst nur mit Führerschein', () => {
    const s = adult();
    const offers = businessOffers(s, content);
    expect(offers.find((o) => o.def.id === 'kanzlei')!.eligible).toBe(false);
    expect(offers.find((o) => o.def.id === 'kurier')!.reason).toMatch(/Führerschein/);
  });
});

describe('Geschäftsjahr', () => {
  it('Kasse = vorher + Gewinn − Steuer − Tilgung − Ausschüttung', () => {
    const s = withBusiness('agentur');
    const b = biz(s);
    b.debt = 10_000;
    b.rate = 0.06;
    b.cash = 50_000;
    const def = businessDef(content, b.id)!;
    const { k, kw } = localFactors(s);
    const before = b.cash;
    const debt = b.debt;
    const r = simulateYear(b, { def, k, kw, m: MARKET_MEAN, works: true, absent: false, smarts: 70 }, new Rng(3));
    expect(b.cash).toBeCloseTo(before + r.profit - r.tax - (debt - b.debt) - r.dividend, 0);
    expect(r.revenue).toBeGreaterThan(0);
    expect(r.costs.interest).toBe(600);
  });

  it('Personal passt sich automatisch an die Nachfrage an', () => {
    const s = withBusiness('cafe');
    const b = biz(s);
    b.brand = 95;
    b.quality = 90;
    b.staff = 1;
    const def = businessDef(content, b.id)!;
    const { k, kw } = localFactors(s);
    simulateYear(b, { def, k, kw, m: MARKET_MEAN, works: true, absent: false, smarts: 70 }, new Rng(1));
    expect(b.staff).toBeGreaterThan(1);
    expect(b.utilization).toBeGreaterThan(1);
  });

  it('Kasse leer: erst Kreditrahmen, dann privat, sonst Insolvenz mit Eintrag in der Firmengeschichte', () => {
    const s = withBusiness('restaurant', 400_000);
    const b = biz(s);
    const def = businessDef(content, b.id)!;
    const { k } = localFactors(s);
    b.cash = -50_000;
    const c = coverCash(def, b, k, 0);
    expect(c.borrowed).toBeGreaterThan(0);
    expect(b.debt).toBe(c.borrowed);

    b.cash = -10_000_000;
    b.plan.backstop = false;
    s.character.money = 0;
    yearBusiness(s, content, new Rng(2), 31);
    expect(currentBusiness(s)).toBeNull();
    expect(businessHistory(s).at(-1)!.outcome).toBe('pleite');
    expect(s.character.flags).toContain('firmaPleite');
  });

  it('läuft über viele Jahre im echten Jahreslauf ohne kaputte Zahlen', () => {
    let s = withBusiness('onlineshop');
    for (let i = 0; i < 12; i++) {
      s = lifeAgeUp(s, catalog, content).state;
      s.pendingEvent = null;
      life(s).market!.prompt = null;
      if (businessPrompt(s)) s = answerBusinessPrompt(s, content, 0).state;
      expect(Number.isFinite(netWorth(s))).toBe(true);
      expect(Number.isFinite(s.character.money)).toBe(true);
    }
    const b = currentBusiness(s);
    if (b) {
      expect(b.years.length).toBeGreaterThan(0);
      expect(businessValue(s)).toBe(Math.round(b.valuation * b.ownership));
    }
  });

  it('alte Spielstände (Firma ohne neue Felder) werden ergänzt', () => {
    const s = adult();
    (life(s) as { business?: unknown }).business = { id: 'cafe', name: 'Café', emoji: '☕', foundedAge: 25, invested: 60_000, quality: 55, scale: 1.5, lastProfit: 20_000, avgProfit: 18_000, profits: [[29, 20_000]] };
    yearBusiness(s, content, new Rng(4), 31);
    const b = currentBusiness(s) ?? businessHistory(s).at(-1);
    expect(b).toBeTruthy();
    if (currentBusiness(s)) {
      expect(biz(s).v).toBe(2);
      expect(biz(s).reach).toBe(2);
      expect(Number.isFinite(biz(s).valuation)).toBe(true);
    }
  });

  it('Prognose liefert Chancen zwischen 1 und 99', () => {
    const s = withBusiness('fitness');
    const f = forecast(s, content, biz(s), 100);
    expect(f.profitChance).toBeGreaterThanOrEqual(1);
    expect(f.profitChance).toBeLessThanOrEqual(99);
    expect(f.revenue[0]).toBeLessThanOrEqual(f.revenue[2]);
  });
});

describe('Personal', () => {
  it('Einstellen und Kündigen kosten Geld, Kündigen kostet Stimmung', () => {
    let s = withBusiness('agentur');
    biz(s).cash = 100_000;
    const before = biz(s);
    s = changeStaff(s, content, 2).state;
    expect(biz(s).staff).toBe(before.staff + 2);
    expect(biz(s).cash).toBeLessThan(before.cash);
    expect(biz(s).plan.autoStaff).toBe(false);
    const morale = biz(s).morale;
    s = changeStaff(s, content, -1).state;
    expect(biz(s).morale).toBeLessThan(morale);
  });

  it('Schlüsselperson einstellen, Anteile geben', () => {
    let s = withBusiness('agentur');
    biz(s).cash = 100_000;
    const c = candidates(s, content, 'vertrieb');
    expect(c).toHaveLength(3);
    expect(candidates(s, content, 'vertrieb')[0].name).toBe(c[0].name);
    s = hireKeyPerson(s, content, 'vertrieb', 0).state;
    const p = biz(s).team[0];
    expect(p.role).toBe('vertrieb');
    s = giveEquity(s, content, p.id).state;
    expect(biz(s).ownership).toBeCloseTo(0.99, 5);
    expect(biz(s).team[0].equity).toBeCloseTo(0.01, 5);
  });
});

describe('Finanzierung', () => {
  it('Runde verwässert alle Anteile gleich, Summe bleibt 100 %', () => {
    const s = withBusiness('startup');
    const b = biz(s);
    b.valuation = 2_000_000;
    const cash = b.cash;
    const angel = rounds(content).find((r) => r.id === 'angel')!;
    applyRound(s, content, b, angel, 'Test', 1);
    const amount = Math.round((2_000_000 * 0.15) / 0.85);
    expect(b.cash).toBe(cash + amount);
    expect(b.ownership).toBeCloseTo(0.85, 5);
    expect(b.ownership + b.investors.reduce((x, i) => x + i.share, 0)).toBeCloseTo(1, 6);
    expect(b.rounds).toContain('angel');
  });

  it('Pitch als Szene: angezeigte Chance bei mittlerem Pitch = Chance der Runde', () => {
    const s0 = withBusiness('startup');
    const offer = roundOffers(s0, content).find((o) => o.round.id === 'angel')!;
    expect(offer.eligible).toBe(true);
    const s = startPitch(s0, content, 'angel').state;
    const v = sceneView(s, content)!;
    expect(v.kind).toBe('pitch');
    expect(Math.round(v.startChance * 100)).toBe(offer.chance);
    const done = autoScene(s, content, 'best');
    expect(life(done).scene).toBeUndefined();
    expect(roundOffers(done, content).find((o) => o.round.id === 'angel')?.eligible ?? false).toBe(false);
  });

  it('Kredit erhöht Kasse und Schulden', () => {
    let s = withBusiness('agentur');
    const b0 = biz(s);
    s = takeLoan(s, content, 5_000).state;
    expect(biz(s).cash).toBe(b0.cash + 5_000);
    expect(biz(s).debt).toBe(b0.debt + 5_000);
    expect(biz(s).rate).toBeGreaterThan(0.03);
  });

  it('Börsengang und Aktienverkauf', () => {
    let s = withBusiness('software');
    const b = biz(s);
    b.valuation = 200_000_000;
    applyRound(s, content, b, rounds(content).find((r) => r.id === 'ipo')!, 'Banken', 1);
    expect(b.listed).toBeTruthy();
    expect(s.character.flags).toContain('boersengang');
    const own = b.ownership;
    const money = s.character.money;
    s = sellShares(s, content, 0.05).state;
    expect(biz(s).ownership).toBeCloseTo(own - 0.05, 6);
    expect(s.character.money).toBeGreaterThan(money);
  });

  it('Schließen zahlt den Rest aus und beendet die Firma', () => {
    let s = withBusiness('agentur');
    s = closeBusiness(s, content).state;
    expect(currentBusiness(s)).toBeNull();
    expect(businessHistory(s).at(-1)!.outcome).toBe('geschlossen');
  });
});

describe('Firmen-Ereignisse', () => {
  const TYPES = content.business!.types.map((t) => t.id);

  function prepared(type: string): GameState {
    const s = forcedBusiness(type);
    const b = biz(s);
    b.staff = 6;
    b.debt = 50_000;
    b.rate = 0.06;
    b.lastRevenue = 2_000_000;
    b.foundedAge = 20;
    s.character.age = 30;
    b.team.push({ id: 'k1', role: 'technik', name: 'Ada Test', skill: 60, salary: 70_000, loyalty: 50, sinceAge: 28 });
    return s;
  }

  it('jedes Ereignis ist für eine Firma erreichbar und mit jeder Antwort lösbar', () => {
    const seen = new Set<string>();
    for (const e of content.business!.events) {
      for (const type of e.when?.types ?? [...TYPES, 'neobank', 'hotel']) {
        const s = prepared(type);
        const b = biz(s);
        // Neues: Bauphase, Größe, Beirat, Woche, Ausland, Großprojekt, zweite Firma
        if (e.when?.phase !== 'bau') delete b.build;
        b.stage = e.when?.minStage ?? e.when?.maxStage ?? 1;
        if (e.when?.maxYears !== undefined) b.foundedAge = s.character.age - Math.max(0, Math.min(e.when.maxYears, e.when.minYears ?? 0));
        if (e.when?.hasBoard || e.when?.minTrust !== undefined || e.when?.maxTrust !== undefined) b.board = { trust: e.when.minTrust ?? e.when.maxTrust ?? 50, missed: 0 };
        if (e.when?.minHours) b.week = { produkt: 5, kunden: 2, team: 2, geld: 1 };
        if (e.when?.minRegions) b.regions = FOREIGN.slice(0, e.when.minRegions).map((m) => m.id);
        if (e.when?.project) b.project = { id: BIG_PROJECTS[0].id, step: 0, mode: 'normal', slips: 0 };
        if (e.when?.holding) life(s).firms = [structuredClone(b)];
        if (e.when?.pivoted) b.pivots = 1;
        if (e.when?.hasInvestors && !b.investors.length) b.investors.push({ name: 'VC', round: 'seed', share: 0.2, invested: 1, age: 29 });
        // Sonderfälle: Börse, Beirat, schlechte Stimmung
        if (e.when?.public) b.listed = { ipoAge: 29, sentiment: 1 };
        if (e.when?.ownershipBelow !== undefined) {
          b.ownership = 0.4;
          b.investors.push({ name: 'VC', round: 'seed', share: 0.6, invested: 1, age: 29 });
          b.quality = 30;
        }
        if (e.when?.maxMorale !== undefined) b.morale = 20;
        // Markt: großes Team, zweites Angebot, Chaos, viel verpasst oder übrig, Trend passend
        const w = e.when ?? {};
        if (w.minStaff && w.minStaff > 6) b.staff = w.minStaff;
        if (w.minOffers) b.lineup!.push({ id: businessDef(content, type)!.offers![4].id, price: 1, fresh: 60 });
        if (w.minStrain) b.strain = 80;
        if (w.minShare) b.market!.share = 0.6;
        if (w.soldOut || w.leftover) b.report = { products: [], wasted: 500_000, missed: 900_000, shareBefore: 0.2, share: 0.2, moves: [], planned: true };
        if (w.hot !== undefined) for (const t of Object.values(b.market!.trends)) t.now = w.hot ? 1.6 : 0.5;
        if (w.minRival) for (const r of b.market!.rivals) r.power = 80;
        if (!businessEventFits(s, content, e.id)) continue;
        seen.add(e.id);
        const f = forceBusinessEvent(s, content, e.id);
        const p = businessPrompt(f)!;
        expect(p.options.length).toBe(Math.min(SHOWN, e.options.length));
        expect(p.text).not.toMatch(/\{/);
        for (let i = 0; i < p.options.length; i++) {
          const r = answerBusinessPrompt(f, content, i);
          expect(businessPrompt(r.state)).toBeNull();
          expect(Number.isFinite(netWorth(r.state))).toBe(true);
          expect(r.text).not.toMatch(/\{/);
        }
        break;
      }
    }
    const missing = content.business!.events.map((e) => e.id).filter((id) => !seen.has(id));
    expect(missing).toEqual([]);
  });
});

describe('Branche und Erbe', () => {
  it('eigene Firma zählt als Branchenerfahrung und bringt Jobvorschläge', () => {
    const s = withBusiness('cafe');
    s.character.age = 38;
    const exp = branchExperience(s, content);
    expect(exp[0]).toMatchObject({ sector: 'gastro', founder: true });
    const job = content.jobs.find((j) => j.sector === 'gastro')!;
    expect(experienceYears(s, content, jobDef(content, job.id)!)).toBeCloseTo(8 * 0.75, 5);
    const closed = closeBusiness(s, content).state;
    expect(branchJobs(closed, content).every((o) => o.job.sector === 'gastro')).toBe(true);
    expect(branchJobs(closed, content).length).toBeGreaterThan(0);
    expect(headhunterChance(closed, content)).toBe(0.6);
  });

  it('Erbe: Altersangaben werden verschoben, Wert bleibt', () => {
    const s = withBusiness('agentur');
    const b = biz(s);
    b.profits = [[30, 1000]];
    b.years = [[30, 10, 1, 100, 1, 5]];
    s.character.age = 70;
    const estate = businessEstate(s)!;
    expect(estate.value).toBe(businessValue(s));
    const heir = adult(0, 99);
    heir.character.age = 40;
    const r = inheritBusiness(heir, content, estate, 'fuehren');
    const nb = currentBusiness(r.state) as Business;
    expect(nb.foundedAge).toBe(b.foundedAge - 30);
    expect(nb.profits[0][0]).toBe(0);
    expect(nb.years[0][0]).toBe(0);
    const sold = inheritBusiness(heir, content, estate, 'verkaufen');
    expect(sold.state.character.money).toBe(estate.value);
    expect(currentBusiness(sold.state)).toBeNull();
  });

  it('newBusiness ohne Inhalte ist deterministisch', () => {
    const s = adult();
    const def = businessDef(content, 'cafe')!;
    expect(newBusiness(s, def, 1000, 0)).toEqual(newBusiness(s, def, 1000, 0));
  });
});
