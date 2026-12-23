import { describe, expect, it } from 'vitest';
import { langsam } from '../../sim/langsam';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  answerPoliticsPrompt,
  autoScene,
  campaignAction,
  closeScene,
  declareCandidacy,
  electionOdds,
  forcePoliticsPrompt,
  joinParty,
  life,
  lifeAgeUp,
  officeDef,
  officeOptions,
  politics,
  politicsPrompt,
  startLife,
  takeOffice,
  type PoliticsContent,
} from '..';
import { runMoveHooks } from '../hooks';
import { runPoliticsSimulation } from '../../sim/politics';

const content = lifeContent;

function adult(countryId = 'DE', age = 30, seed = 7): GameState {
  const s = startLife(content, { seed, countryId });
  s.character.age = age;
  return s;
}

function member(countryId = 'DE', age = 30): GameState {
  const s = joinParty(adult(countryId, age), content, 'buergerbund').state;
  politics(s)!.partyRank = 90;
  politics(s)!.fame = 50;
  return s;
}

/** Wahl für ein Amt auf das nächste Jahr legen. */
function electionNextYear(s: GameState, officeId: string) {
  const def = officeDef(s, content, officeId)!;
  const base = def.tiedTo ?? def.id;
  const term = officeDef(s, content, base)!.term;
  politics(s)!.offsets[base] = (s.character.age + 1) % term;
}

function ageUp(s: GameState): GameState {
  let next = lifeAgeUp(s, catalog, content).state;
  if (life(next).scene) next = closeScene(autoScene(next, content, 'first'));
  const open = pendingChoices(next, catalog);
  if (open) next = choose(next, catalog, open.choices[0].index).state;
  return next;
}

describe('Politik: Inhalte', () => {
  const pc = content.politics as PoliticsContent;
  it('hat für jedes Land ein System mit vorhandenen Parteien', () => {
    for (const [id, cp] of Object.entries(pc.countries)) {
      for (const party of Object.keys(cp.parties)) expect(pc.parties.some((p) => p.id === party), `${id}: ${party}`).toBe(true);
      const sum = Object.values(cp.parties).reduce((a, b) => a + b, 0);
      expect(sum).toBeGreaterThan(0.9);
      expect(sum).toBeLessThan(1.1);
      for (const office of Object.keys(cp.offices)) expect(pc.offices.some((o) => o.id === office), `${id}: ${office}`).toBe(true);
    }
  });
  it('Folgeereignisse und Szenen existieren', () => {
    for (const list of [pc.issues, pc.scandals, pc.offers]) {
      for (const i of list) {
        expect(i.options.length, i.id).toBeGreaterThanOrEqual(2);
        for (const o of i.options) if (o.follow) expect(pc.issues.some((x) => x.id === o.follow!.issue), `${i.id} → ${o.follow.issue}`).toBe(true);
      }
    }
    expect(content.scenes?.some((s) => s.kind === 'debate')).toBe(true);
    expect(content.scenes?.some((s) => s.kind === 'presse')).toBe(true);
  });
  it('nutzt nur erfundene Parteinamen', () => {
    const real = ['CDU', 'CSU', 'SPD', 'FDP', 'AfD', 'Grüne', 'Linke', 'ÖVP', 'FPÖ', 'SVP', 'Republican', 'Democrat', 'Labour', 'Tory', 'PiS'];
    for (const p of pc.parties) for (const r of real) expect(p.name.includes(r), p.name).toBe(false);
  });
});

describe('Politik: Ämter je Land', () => {
  it('Deutschland: Kanzleramt, kein Senat, Bundespräsident über die Versammlung', () => {
    const s = member('DE');
    const ids = officeOptions(s, content).map((o) => o.def.id);
    expect(ids).toContain('regierungschef');
    expect(ids).not.toContain('senat');
    expect(officeDef(s, content, 'praesident')!.kind).toBe('assembly');
    expect(officeOptions(s, content).find((o) => o.def.id === 'regierungschef')!.title).toMatch(/Bundeskanzler/);
  });
  it('USA: Präsident direkt, Senat, kein Regierungschef', () => {
    const s = member('US');
    const ids = officeOptions(s, content).map((o) => o.def.id);
    expect(ids).toContain('senat');
    expect(ids).not.toContain('regierungschef');
    expect(officeDef(s, content, 'praesident')!.minAge).toBe(35);
  });
  it('Großbritannien und Spanien haben kein Präsidentenamt', () => {
    expect(officeDef(member('GB'), content, 'praesident')).toBeNull();
    expect(officeDef(member('ES'), content, 'praesident')).toBeNull();
  });
  it('Ämter brauchen Rückhalt und Erfahrung', () => {
    const s = member('DE');
    politics(s)!.partyRank = 10;
    const parl = officeOptions(s, content).find((o) => o.def.id === 'parlament')!;
    expect(parl.status).toBe('locked');
  });
});

describe('Politik: Partei und Wahl', () => {
  it('Beitritt erst ab 16', () => {
    const r = joinParty(adult('DE', 14), content, 'buergerbund');
    expect(r.success).toBe(false);
  });

  it('Kandidatur, Wahlkampf und Wahl', () => {
    let s = member('DE');
    electionNextYear(s, 'gemeinderat');
    const opt = officeOptions(s, content).find((o) => o.def.id === 'gemeinderat')!;
    expect(opt.status).toBe('open');
    s = declareCandidacy(s, content, 'gemeinderat').state;
    expect(politics(s)!.campaign?.officeId).toBe('gemeinderat');
    const before = electionOdds(s, content, officeDef(s, content, 'gemeinderat')!).chance;
    s = campaignAction(s, content, 'budget_m').state;
    const after = electionOdds(s, content, officeDef(s, content, 'gemeinderat')!).chance;
    expect(after).toBeGreaterThanOrEqual(before);
    s = ageUp(s);
    const p = politics(s)!;
    expect(p.campaign).toBeNull();
    expect(p.elections).toBe(1);
    expect(politicsPrompt(s)?.kind === 'wahl' || politicsPrompt(s)?.kind === 'koalition').toBe(true);
  });

  it('TV-Duell ist eine Szene und wirkt auf den Wahlkampf', () => {
    let s = member('DE');
    electionNextYear(s, 'buergermeister');
    s = declareCandidacy(s, content, 'buergermeister').state;
    s = campaignAction(s, content, 'debatte').state;
    expect(life(s).scene?.kind).toBe('debate');
    s = autoScene(s, content, 'best');
    expect(politics(s)!.campaign!.debate).not.toBeUndefined();
  });

  it('Vollzeitamt beendet den Job', () => {
    const s = member('DE');
    life(s).job = { id: 'x', title: 'Testjob', salary: 40000, performance: 50, sinceAge: 25 };
    takeOffice(s, content, officeDef(s, content, 'parlament')!);
    expect(life(s).job).toBeNull();
    expect(s.character.flags).toContain('imAmt');
  });

  it('Bezüge fließen ins Einkommen', () => {
    let s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'parlament')!);
    const money = s.character.money;
    s = ageUp(s);
    expect(life(s).lastYear!.income).toBeGreaterThan(50_000);
    expect(s.character.money).toBeGreaterThan(money);
  });
});

describe('Politik: Entscheidungen', () => {
  /** Ohne idx zählt die Stelle im ganzen Pool statt der sichtbaren: So ist die erste Antwort immer dieselbe. */
  const wholePool = (s: GameState) => {
    delete politics(s)!.prompt!.data.idx;
    return s;
  };

  it('Mietbremse als Bürgermeister wirkt am Wohnort', () => {
    let s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'buergermeister')!);
    s = wholePool(forcePoliticsPrompt(s, content, 'issue', 'mietbremse'));
    s = answerPoliticsPrompt(s, content, 0).state;
    const p = politics(s)!;
    expect(p.policy.rentFactor).toBeCloseTo(0.92);
    expect(p.laws.some((l) => l.title === 'Mietbremse')).toBe(true);
  });

  it('Bestechung bringt Geld und Verdacht', () => {
    let s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'buergermeister')!);
    s = wholePool(forcePoliticsPrompt(s, content, 'offer', 'bauauftrag'));
    const money = s.character.money;
    s = answerPoliticsPrompt(s, content, 0).state;
    expect(s.character.money).toBeGreaterThan(money);
    expect(politics(s)!.heat).toBeGreaterThan(20);
    expect(s.character.flags).toContain('bestechlich');
  });

  it('Gestehen bei Ermittlungen kostet das Amt', () => {
    let s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'parlament')!);
    politics(s)!.heat = 80;
    s = forcePoliticsPrompt(s, content, 'ermittlung');
    const confess = politicsPrompt(s)!.options.length - 1;
    s = answerPoliticsPrompt(s, content, confess).state;
    expect(politics(s)!.office).toBeNull();
  });

  it('Ministerposten über eine Ernennung', () => {
    let s = member('DE');
    s = forcePoliticsPrompt(s, content, 'ernennung', 'minister');
    s = answerPoliticsPrompt(s, content, 0).state;
    expect(politics(s)!.office?.id).toBe('minister');
    expect(politics(s)!.office?.title).toMatch(/\(/);
  });
});

describe('Politik: Umzug, Haft, alte Spielstände', () => {
  it('Umzug in eine andere Stadt beendet das Bürgermeisteramt', () => {
    const s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'buergermeister')!);
    runMoveHooks(s, { fromCountry: 'DE', fromRegion: 'DE-BE', fromCity: 'berlin', toCountry: 'DE', toRegion: 'DE-BY', toCity: 'muenchen', age: 30, rate: 1 });
    expect(politics(s)!.office).toBeNull();
    expect(politics(s)!.party).toBe('buergerbund');
  });

  it('Umzug ins Ausland beendet die Parteimitgliedschaft und rechnet die Kasse um', () => {
    const s = member('DE');
    politics(s)!.funds = 1000;
    runMoveHooks(s, { fromCountry: 'DE', fromRegion: 'DE-BE', fromCity: 'berlin', toCountry: 'CH', toRegion: 'CH-ZH', toCity: 'zuerich', age: 30, rate: 0.95 });
    expect(politics(s)!.party).toBeNull();
    expect(politics(s)!.funds).toBe(950);
  });

  it('Haft kostet Amt und Partei', () => {
    let s = member('DE');
    takeOffice(s, content, officeDef(s, content, 'parlament')!);
    s.character.flags.push('inHaft');
    life(s).vars = { ...(life(s).vars ?? {}), haftBis: 40, haftJahre: 10 };
    s = ageUp(s);
    expect(politics(s)!.office).toBeNull();
    expect(politics(s)!.party).toBeNull();
  });

  it('Spielstand ohne Politik läuft weiter', () => {
    let s = adult('DE', 30);
    delete (life(s) as { politics?: unknown }).politics;
    for (let i = 0; i < 3; i++) s = ageUp(s);
    expect(politics(s)).toBeNull();
  });
});

describe('Politik: Balance (Seed-Simulation)', () => {
  langsam('Spitzenämter bleiben selten, Einstiegsämter erreichbar', () => {
    const r = runPoliticsSimulation(60, catalog, content, 'ehrlich', 500);
    expect(r.anyOffice).toBeGreaterThan(0.5);
    expect(r.reached.regierungschef + r.reached.praesident).toBeLessThan(30);
  }, 300_000);
});
