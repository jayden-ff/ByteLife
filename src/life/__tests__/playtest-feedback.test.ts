import { describe, expect, it } from 'vitest';
import { langsam } from '../../sim/langsam';
import { Rng, repeatFactor, type GameEvent, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  addPerson, contentment, createCharacter, finishYear, genderTitle, happinessFactors, hire, jobDef, jobOffers, life,
  makeJobOffer, people, promote, startLife, summarizeLife, worthSeries, yearWellbeing, endJob, recordHistory, isUnderqualifiedFor,
} from '..';
import { localPrice, world } from '../../world';
import { playLife } from '../../sim/simulate';

/*
 * Rückmeldungen aus einem kompletten Testspiel (Dezember 2026): Wiederholungen, Namen, Texte, Geld vs. Vermögen,
 * Karriere in der Lebensbilanz, Glück im Alter, Jobangebote, Geldfluss.
 */

function adult(seed = 5, age = 30): GameState {
  const s = startLife(lifeContent, { seed, countryId: 'DE', cityId: 'hannover', firstName: 'Greta' });
  s.character.age = age;
  life(s).stage = null;
  life(s).decision = null;
  world(s).enrollment = null;
  return s;
}

function informatikBachelor(): GameState {
  const s = createCharacter({ seed: 11, countryId: 'DE', cityId: 'hannover' });
  s.character.age = 22;
  const w = world(s);
  w.enrollment = null;
  w.qualifications = [
    { id: 'hochschulreife', grade: 95, age: 18, countryId: 'DE' },
    { id: 'bachelor', grade: 100, age: 22, countryId: 'DE', institutionId: 'tum', field: 'informatik' },
  ];
  life(s).stage = null;
  life(s).decision = null;
  s.character.stats.happiness = 80;
  return s;
}

describe('Wiederholungen', () => {
  it('jedes erlebte Mal senkt das Gewicht eines Ereignisses', () => {
    const s = adult();
    const ev = { id: 'x', title: 'x', text: 'x', outcomes: [{}] } as GameEvent;
    expect(repeatFactor(s, ev)).toBe(1);
    s.eventCounts = { x: 2 };
    expect(repeatFactor(s, ev)).toBeLessThan(0.2);
  });

  langsam('kein Ereignis und keine Geld-Entscheidung kommt öfter als dreimal in einem Leben', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { state } = playLife(seed, catalog, lifeContent, 'aktiv');
      const counts: Record<string, number> = {};
      // Gewicht 0 kommt nie zufällig, sondern je Anlass: vier Kinder, vier Hochzeiten.
      for (const e of state.character.log) if (e.eventId && catalog.byId.get(e.eventId)?.weight !== 0) counts[e.eventId] = (counts[e.eventId] ?? 0) + 1;
      expect(Math.max(0, ...Object.values(counts))).toBeLessThanOrEqual(3);
      const prompts = (state.extra.life as { market?: { promptCounts?: Record<string, number> } }).market?.promptCounts ?? {};
      for (const [kind, n] of Object.entries(prompts)) if (kind !== 'crash') expect(n, kind).toBeLessThanOrEqual(3);
    }
  });
});

describe('Namen', () => {
  it('neue Bekannte heißen nie wie die Figur oder wie Familienmitglieder, auch verstorbene', () => {
    const s = adult();
    const rng = new Rng(7);
    const family = people(s).list.map((p) => p.firstName);
    for (let i = 0; i < 15; i++) {
      const before = new Set([s.character.firstName, ...people(s).list.map((p) => p.firstName)]);
      const p = addPerson(s, lifeContent, rng, { role: 'bekannt', gender: 'f', origin: 'nachbarschaft' });
      expect(before.has(p.firstName)).toBe(false);
    }
    expect(family.length).toBeGreaterThan(0);
  });
});

describe('Texte', () => {
  it('Berufsbezeichnungen passen zum Geschlecht', () => {
    expect(genderTitle('Architekt/in', 'f')).toBe('Architektin');
    expect(genderTitle('Architekt/in', 'm')).toBe('Architekt');
    expect(genderTitle('Angestellte/r Zahnarzt/-ärztin', 'f')).toBe('Angestellte Zahnärztin');
    expect(genderTitle('Angestellte/r Zahnarzt/-ärztin', 'm')).toBe('Angestellter Zahnarzt');
    expect(genderTitle('Bankkaufmann/-frau', 'f')).toBe('Bankkauffrau');
    expect(genderTitle('Psychologe/Psychologin', 'f')).toBe('Psychologin');
    expect(genderTitle('Head of Engineering', 'f')).toBe('Head of Engineering');
  });

  it('der eigene Job wird geschlechtsrichtig gespeichert', () => {
    const s = adult();
    people(s).playerGender = 'f';
    hire(s, lifeContent, jobDef(lifeContent, 'architektur')!, 0);
    expect(life(s).job!.title).toBe('Architektin');
  });

  it('kein Ergebnistext beginnt mit Auslassungspunkten (im Lebenslauf fehlt sonst der Anfang)', () => {
    for (const ev of catalog.list) {
      const outs = [...(ev.outcomes ?? []), ...(ev.choices ?? []).flatMap((c) => c.outcomes)];
      for (const o of outs) expect(o.text ?? '', ev.id).not.toMatch(/^…/);
    }
  });
});

describe('Geld und Vermögen', () => {
  it('das Vermögen des laufenden Jahres folgt sofort dem Kontostand', () => {
    const s = adult();
    recordHistory(s);
    const before = worthSeries(s).values.at(-1)!;
    s.character.money -= 7300;
    expect(worthSeries(s).values.at(-1)).toBe(before - 7300);
  });

  it('ein Konto im Minus wird im Lebenslauf gemeldet', () => {
    const s = adult();
    life(s).lastYear = { income: 0, expenses: 0 };
    s.character.money = -582;
    finishYear(s);
    expect(s.character.log.at(-1)!.text).toMatch(/Minus/);
    const n = s.character.log.length;
    finishYear(s);
    expect(s.character.log.length).toBe(n);
  });
});

describe('Lebensbilanz', () => {
  it('zeigt alle Stationen einer Karriere, nicht nur die letzte', () => {
    const s = adult(5, 22);
    hire(s, lifeContent, jobDef(lifeContent, 'software')!, 0);
    for (let i = 0; i < 3; i++) {
      s.character.age += 3;
      promote(s, lifeContent);
    }
    endJob(s, 'rente');
    const c = summarizeLife(s).career[0];
    expect(c.steps!.length).toBe(4);
    expect(c.steps![0].title).toMatch(/Junior/);
    expect(c.steps![3].fromAge).toBe(31);
  });
});

describe('Glück im Alter', () => {
  it('Vermögen, Partner und Ruhestand ziehen tiefes Glück wieder nach oben', () => {
    const s = adult(5, 66);
    life(s).retired = true;
    s.character.money = localPrice(s, 400_000);
    s.character.stats.happiness = 5;
    s.character.stats.health = 70;
    const target = contentment(s, lifeContent);
    expect(target).toBeGreaterThan(45);
    for (let i = 0; i < 8; i++) yearWellbeing(s, lifeContent, 66 + i);
    expect(s.character.stats.happiness).toBeGreaterThan(30);
  });

  it('erklärt, was fehlt, mit einem Tipp zum Gegensteuern', () => {
    const s = adult(5, 66);
    for (const p of people(s).list) p.bond = 10;
    const f = happinessFactors(s, lifeContent);
    expect(f.find((x) => x.id === 'einsam')?.tip).toBeTruthy();
  });

  it('auch einsam und krank fällt Glück nicht dauerhaft auf 0', () => {
    const s = adult(5, 75);
    for (const p of people(s).list) p.bond = 5;
    s.character.money = 0;
    s.character.stats.health = 15;
    s.character.stats.happiness = 0;
    for (let i = 0; i < 6; i++) yearWellbeing(s, lifeContent, 75 + i);
    expect(s.character.stats.happiness).toBeGreaterThanOrEqual(10);
  });
});

describe('Jobangebote', () => {
  it('eine frische Informatikerin bekommt keine Aushilfsjobs angeboten', () => {
    const s = informatikBachelor();
    const clown = jobOffers(s, lifeContent).find((o) => o.job.id === 'clown')!;
    expect(clown.belowQualification).toBe(true);
    expect(isUnderqualifiedFor(s, jobDef(lifeContent, 'software')!)).toBe(false);
    const rng = new Rng(3);
    for (let i = 0; i < 40; i++) {
      life(s).offers = [];
      const o = makeJobOffer(s, lifeContent, rng);
      if (o) expect(['clown', 'callcenter', 'kasse']).not.toContain(o.jobId);
    }
  });

  it('kein Einstieg direkt als Senior ohne Berufserfahrung', () => {
    const s = informatikBachelor();
    for (const o of jobOffers(s, lifeContent).filter((x) => x.eligible)) expect(o.title, o.job.id).not.toMatch(/senior/i);
  });
});

