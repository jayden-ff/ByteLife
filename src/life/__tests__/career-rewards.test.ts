import { describe, expect, it } from 'vitest';
import { Rng, type GameState } from '../../core';
import { lifeContent } from '../../content';
import { createCharacter, educationPremium, fastTrack, startLevel, hire, jobDef, life, makeJobOffer, offerSalary, switchPremium } from '..';
import { world } from '../../world';

/** 25-jährige Figur mit Master in Maschinenbau an der angegebenen Hochschule. */
function graduate(uni: string, grade = 80, field = 'maschinenbau'): GameState {
  const s = createCharacter({ seed: 3, countryId: 'DE', cityId: 'muenchen' });
  s.character.age = 25;
  const w = world(s);
  w.enrollment = null;
  w.qualifications = [
    { id: 'hochschulreife', grade, age: 18, countryId: 'DE' },
    { id: 'bachelor', grade, age: 21, countryId: 'DE', institutionId: uni, field },
    { id: 'master', grade, age: 23, countryId: 'DE', institutionId: uni, field },
  ];
  life(s).stage = null;
  life(s).decision = null;
  return s;
}

const ingenieur = jobDef(lifeContent, 'ingenieur')!;
const architekt = jobDef(lifeContent, 'architektur')!;

describe('Bildung zahlt sich aus', () => {
  it('Target-Uni und gute Note bringen mehr Gehalt als eine schwache Hochschule', () => {
    const top = educationPremium(graduate('tum'), ingenieur);
    const low = educationPremium(graduate('iu', 50), ingenieur);
    expect(top).toBeGreaterThan(1.1);
    expect(low).toBeLessThan(1);
    expect(offerSalary(graduate('tum'), lifeContent, ingenieur, 0).salary).toBeGreaterThan(offerSalary(graduate('iu', 50), lifeContent, ingenieur, 0).salary * 1.15);
  });

  it('Fast Track nur mit Target-Uni und guter Note', () => {
    expect(fastTrack(graduate('tum', 80, 'architektur'), architekt)).toBe(true);
    expect(fastTrack(graduate('tum', 55, 'architektur'), architekt)).toBe(false);
    expect(fastTrack(graduate('iu', 80, 'architektur'), architekt)).toBe(false);
  });

  it('Fast Track springt nie direkt auf einen Senior-Posten', () => {
    // Ingenieurwesen: Stufe 2 heißt „Senior-Ingenieur/in“, dafür braucht es Berufserfahrung.
    expect(fastTrack(graduate('tum'), ingenieur)).toBe(false);
    expect(startLevel(graduate('tum'), lifeContent, ingenieur)).toBe(0);
  });

  it('Fast Track bleibt bei schwacher Note oder Hochschule aus', () => {
    expect(fastTrack(graduate('tum', 55), ingenieur)).toBe(false);
    expect(fastTrack(graduate('iu'), ingenieur)).toBe(false);
  });
});

describe('Jobwechsel lohnt sich, wenn man gut ist', () => {
  const employed = (performance: number) => {
    const s = graduate('tu-berlin');
    hire(s, lifeContent, ingenieur, 1);
    life(s).job!.performance = performance;
    return s;
  };

  it('Gute Leistung: Wechsel und Abwerbe-Angebote liegen über dem aktuellen Gehalt', () => {
    const s = employed(90);
    const now = life(s).job!.salary;
    expect(switchPremium(s, lifeContent, ingenieur)).toBeGreaterThan(0.05);
    const offer = makeJobOffer(s, lifeContent, new Rng(1), { sector: ingenieur.sector, beat: true });
    expect(offer).not.toBeNull();
    expect(offer!.salary).toBeGreaterThan(now * 1.04);
  });

  it('Schwache Leistung: keine Wechselprämie, keine Abwerbung', () => {
    const s = employed(45);
    expect(switchPremium(s, lifeContent, ingenieur)).toBe(0);
    expect(makeJobOffer(s, lifeContent, new Rng(1), { sector: ingenieur.sector, beat: true })).toBeNull();
  });
});
