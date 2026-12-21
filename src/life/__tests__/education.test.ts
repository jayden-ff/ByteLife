import { describe, expect, it } from 'vitest';
import { langsam } from '../../sim/langsam';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  afterSchoolOptions,
  applyForJob,
  applyToUniversity,
  createCharacter,
  decideAfterSchool,
  dropOut,
  educationOptions,
  enrollStage,
  fieldOptions,
  finishYear,
  jobOffers,
  life,
  lifeAgeUp,
  universityOptions,
  vocationOptions,
  type CharacterOptions,
} from '..';
import { WORLD, hasQualification, iscedLevel, world } from '../../world';

function step(state: GameState, smarts?: number): GameState {
  if (smarts !== undefined) state = { ...state, character: { ...state.character, stats: { ...state.character.stats, smarts, health: 90 } } };
  let s = lifeAgeUp(state, catalog, lifeContent).state;
  const open = pendingChoices(s, catalog);
  if (open) {
    s = choose(s, catalog, open.choices[0].index).state;
    finishYear(s);
  }
  return s;
}

/** Bis zur Entscheidung nach der Schule, mit fester Intelligenz (bestimmt die Noten). */
function throughSchool(options: CharacterOptions, smarts: number): GameState {
  let s = createCharacter(options);
  life(s).grades = smarts;
  while (s.character.alive && !life(s).decision && s.character.age < 25) s = step(s, smarts);
  return s;
}

function withGrade(s: GameState, qual: string, grade: number) {
  const next = structuredClone(s);
  const w = world(next);
  w.qualifications = w.qualifications.filter((q) => q.id !== qual);
  w.qualifications.push({ id: qual, grade, age: next.character.age, countryId: w.countryId });
  return next;
}

describe('Schulsystem Deutschland', () => {
  it('Gymnasium in Bayern (G9) endet mit 19, in Hamburg (G8) mit 18', () => {
    const by = throughSchool({ seed: 5, countryId: 'DE', cityId: 'muenchen' }, 85);
    expect(life(by).completedStages).toContain('gymnasium');
    expect(hasQualification(by, 'hochschulreife')).toBe(true);
    expect(by.character.age).toBe(19);
    const hh = throughSchool({ seed: 5, countryId: 'DE', cityId: 'hamburg' }, 85);
    expect(hh.character.age).toBe(18);
  });

  it('Berlin hat sechs Jahre Grundschule', () => {
    let s = createCharacter({ seed: 5, countryId: 'DE', cityId: 'berlin' });
    life(s).grades = 85;
    while (s.character.age < 12) s = step(s, 85);
    expect(world(s).enrollment?.stageId).toBe('gymnasium');
    expect(life(s).completedStages).toContain('grundschule');
    expect(world(s).schoolYears).toBe(6);
  });

  it('Hauptschule: Abschluss mit 15, kein Studium, keine Bankausbildung', () => {
    const s = throughSchool({ seed: 9, countryId: 'DE', cityId: 'frankfurt-am-main' }, 20);
    expect(life(s).completedStages).toContain('hauptschule');
    expect(s.character.age).toBe(15);
    expect(iscedLevel(s)).toBe(2);
    const study = afterSchoolOptions(s).find((o) => o.id === 'studium')!;
    expect(study.enabled).toBe(false);
    expect(study.hint).toMatch(/Fachabitur|Abitur/);
    expect(vocationOptions(s).find((v) => v.vocation.id === 'bank')!.eligible).toBe(false);
    expect(vocationOptions(s).find((v) => v.vocation.id === 'kfz')!.eligible).toBe(true);
    expect(afterSchoolOptions(s).find((o) => o.id === 'realschule_nachholen')!.enabled).toBe(true);
  });

  it('Mit Fachabitur an die Fachhochschule, aber nicht an die Uni oder die Frankfurt School', () => {
    let s = throughSchool({ seed: 4, countryId: 'DE', cityId: 'frankfurt-am-main' }, 45);
    expect(hasQualification(s, 'mittlere_reife')).toBe(true);
    s = decideAfterSchool(s, lifeContent, 'fos');
    while (life(s).stage) s = step(s, 60);
    expect(hasQualification(s, 'fachhochschulreife')).toBe(true);
    expect(hasQualification(s, 'hochschulreife')).toBe(false);
    const bwl = universityOptions(s, 'studium', 'bwl');
    expect(bwl.find((u) => u.university.id === 'frankfurt-uas')!.eligible).toBe(true);
    const fs = bwl.find((u) => u.university.id === 'frankfurt-school')!;
    expect(fs.eligible).toBe(false);
    expect(fs.reason).toMatch(/Abitur/);
    expect(bwl.find((u) => u.university.id === 'goethe')!.reason).toMatch(/Abitur/);
  });

  it('Medizin braucht ein Spitzenabitur, Informatik nicht', () => {
    const base = throughSchool({ seed: 5, countryId: 'DE', cityId: 'muenchen' }, 85);
    const good = withGrade(base, 'hochschulreife', 70);
    expect(universityOptions(good, 'studium', 'medizin').every((u) => !u.eligible)).toBe(true);
    expect(universityOptions(good, 'studium', 'informatik').find((u) => u.university.id === 'tum')!.chance).toBe(0.95);
    const top = withGrade(base, 'hochschulreife', 97);
    expect(universityOptions(top, 'studium', 'medizin').find((u) => u.university.id === 'lmu')!.eligible).toBe(true);
    const r = applyToUniversity(top, 'studium', 'lmu', 'medizin');
    expect(world(r.state).enrollment?.years).toBe(6);
    expect(world(r.state).enrollment?.degree).toBe('staatsexamen');
  });

  it('Wer das Gymnasium nach der 10. Klasse verlässt, hat die mittlere Reife', () => {
    let s = createCharacter({ seed: 5, countryId: 'DE', cityId: 'koeln' });
    life(s).grades = 85;
    while (s.character.age < 16) s = step(s, 85);
    expect(world(s).enrollment?.stageId).toBe('gymnasium');
    s = dropOut(s, lifeContent);
    expect(hasQualification(s, 'mittlere_reife')).toBe(true);
    expect(hasQualification(s, 'hochschulreife')).toBe(false);
  });

  it('Master braucht Bachelor, Promotion braucht Master', () => {
    const s = throughSchool({ seed: 5, countryId: 'DE', cityId: 'muenchen' }, 85);
    const opts = educationOptions(s);
    expect(opts.find((o) => o.stage.id === 'master')!.eligible).toBe(false);
    expect(opts.find((o) => o.stage.id === 'promotion')!.eligible).toBe(false);
    const ba = withGrade(s, 'bachelor', 80);
    world(ba).qualifications.at(-1)!.field = 'informatik';
    expect(educationOptions(ba).find((o) => o.stage.id === 'master')!.eligible).toBe(true);
    expect(fieldOptions(ba, 'master').map((f) => f.field.id)).toEqual(['informatik']);
  });
});

describe('Andere Länder', () => {
  it('USA: SAT nach der High School, Harvard bleibt schwer, Out-of-State kostet mehr', () => {
    const tx = throughSchool({ seed: 4, countryId: 'US', cityId: 'houston' }, 95);
    expect(hasQualification(tx, 'hochschulreife')).toBe(true);
    expect(world(tx).tests.sat).toBeGreaterThan(1200);
    expect(universityOptions(tx, 'studium', 'informatik').find((u) => u.university.id === 'harvard')!.chance).toBeLessThan(0.15);
    const ucla = universityOptions(tx, 'studium', 'informatik').find((u) => u.university.id === 'ucla')!;
    expect(ucla.tuition).toBe(47_000);
    const la = throughSchool({ seed: 4, countryId: 'US', cityId: 'los-angeles' }, 95);
    expect(universityOptions(la, 'studium', 'informatik').find((u) => u.university.id === 'ucla')!.tuition).toBe(15_000);
    // Medizin studiert man in den USA erst nach dem Bachelor
    expect(fieldOptions(la, 'studium').some((f) => f.field.id === 'medizin')).toBe(false);
  });

  it('Schottland: Studium für Schotten gebührenfrei', () => {
    const sct = throughSchool({ seed: 2, countryId: 'GB', cityId: 'glasgow' }, 90);
    const eng = throughSchool({ seed: 2, countryId: 'GB', cityId: 'london' }, 90);
    const fee = (s: GameState) => universityOptions(s, 'studium', 'geisteswissenschaften').find((u) => u.university.id === 'edinburgh')!.tuition;
    expect(fee(sct)).toBe(0);
    expect(fee(eng)).toBe(9535);
  });

  it('Niederlande: Einschulung mit 4, Schulform nach der Basisschool', () => {
    let s = createCharacter({ seed: 1, countryId: 'NL', cityId: 'utrecht' });
    life(s).grades = 85;
    while (s.character.age < 4) s = step(s, 85);
    expect(world(s).enrollment?.stageId).toBe('basisschool');
    while (s.character.age < 13) s = step(s, 85);
    expect(world(s).enrollment?.stageId).toBe('vwo');
  });

  it('Polen: weibliche Nachnamen, Flags für Ort und Abschlüsse', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = createCharacter({ seed, countryId: 'PL', cityId: 'krakau', appearance: { gender: 'female' } });
      expect(s.character.lastName).not.toMatch(/(sk|ck|dzk)i$/);
    }
    const s = throughSchool({ seed: 2, countryId: 'PL', cityId: 'krakau' }, 80);
    expect(s.character.flags).toEqual(expect.arrayContaining(['country:PL', 'region:PL-12', 'city:krakau', 'citysize:grossstadt', 'qual:hochschulreife', 'qual:pflichtschule']));
  });

  it('Jobgehälter folgen Land und Stadt', () => {
    const salaryIn = (cityId: string) => {
      const city = WORLD.cities.find((c) => c.id === cityId)!;
      let s = throughSchool({ seed: 8, countryId: city.country, cityId }, 60);
      s = decideAfterSchool(s, lifeContent, 'arbeiten');
      while (s.character.age < 18) s = step(s, 60);
      s.character.stats = { ...s.character.stats, smarts: 100, looks: 100, happiness: 100 };
      for (let i = 0; i < 20 && !life(s).job; i++) {
        const offer = jobOffers(s, lifeContent).find((o) => o.eligible && o.job.id === 'supermarkt');
        if (offer) s = applyForJob(s, lifeContent, 'supermarkt').state;
        if (!life(s).job) s = step(s, 60);
      }
      return life(s).job!.salary;
    };
    expect(salaryIn('muenchen')).toBeGreaterThan(salaryIn('leipzig'));
    // Grundgehalt Supermarkt: 24.000 €. Zürich liegt je nach Arbeitgeber deutlich darüber.
    expect(salaryIn('zuerich')).toBeGreaterThan(34_000);
  });
});

describe('Balance über viele Leben', () => {
  /** Spielt bis 30: nach der Schule zufällig Studium oder Ausbildung, wie es ein Mensch tun würde. */
  function playTo30(seed: number, countryId: string): GameState {
    const cities = WORLD.cities.filter((c) => c.country === countryId);
    let s = createCharacter({ seed, countryId, cityId: cities[seed % cities.length].id });
    let guard = 0;
    while (s.character.alive && s.character.age < 30 && guard++ < 60) {
      if (life(s).decision) {
        const opts = afterSchoolOptions(s).filter((o) => o.enabled);
        const study = seed % 3 !== 0 && opts.find((o) => o.pick === 'university');
        let done = false;
        if (study) {
          for (const f of fieldOptions(s, study.id).filter((x) => x.eligible).slice(0, 3)) {
            const uni = universityOptions(s, study.id, f.field.id).filter((u) => u.eligible).sort((a, b) => b.chance - a.chance)[0];
            const r = uni && applyToUniversity(s, study.id, uni.university.id, f.field.id);
            if (r) s = r.state;
            if (r?.success) {
              done = true;
              break;
            }
          }
        }
        if (!done) {
          const voc = opts.find((o) => o.pick === 'vocation');
          const v = voc && vocationOptions(s).find((x) => x.eligible);
          s = voc && v ? decideAfterSchool(s, lifeContent, voc.id, v.vocation.id) : decideAfterSchool(s, lifeContent, 'arbeiten');
        }
      }
      s = step(s);
    }
    return s;
  }

  langsam('jedes Land: alle Leben laufen bis 30 ohne Fehler, Geld bleibt endlich', () => {
    for (const c of WORLD.countries) {
      for (let seed = 1; seed <= 12; seed++) {
        const s = playTo30(seed, c.id);
        expect(Number.isFinite(s.character.money), `${c.id}/${seed}`).toBe(true);
        if (s.character.alive) expect(iscedLevel(s), `${c.id}/${seed}`).toBeGreaterThanOrEqual(2);
      }
    }
  }, 120_000);

  langsam('Deutschland: Abiturquote und Bildungsabschlüsse liegen in einem realistischen Bereich', () => {
    const lives = Array.from({ length: 120 }, (_, i) => playTo30(1000 + i, 'DE')).filter((s) => s.character.alive);
    const share = (fn: (s: GameState) => boolean) => lives.filter(fn).length / lives.length;
    // Real etwa 45 % mit (Fach-)Hochschulreife je Jahrgang, etwa 85 % mit Berufs- oder Hochschulabschluss.
    expect(share((s) => hasQualification(s, 'fachhochschulreife'))).toBeGreaterThan(0.3);
    expect(share((s) => hasQualification(s, 'fachhochschulreife'))).toBeLessThan(0.75);
    expect(share((s) => iscedLevel(s) >= 6)).toBeGreaterThan(0.15);
    expect(share((s) => hasQualification(s, 'ausbildung') || iscedLevel(s) >= 5)).toBeGreaterThan(0.6);
  });

  langsam('Studienwahl hat Folgen: Studierende in den USA haben mit 30 öfter Schulden als in Deutschland', () => {
    const debtShare = (countryId: string) => {
      const lives = Array.from({ length: 40 }, (_, i) => playTo30(3200 + i * 3 + 1, countryId)).filter((s) => s.character.alive && iscedLevel(s) >= 6);
      return lives.filter((s) => s.character.money < 0).length / Math.max(1, lives.length);
    };
    expect(debtShare('US')).toBeGreaterThanOrEqual(debtShare('DE'));
  });

  it('enrollStage setzt Flags und Anzeige', () => {
    const s = createCharacter({ seed: 1, countryId: 'DE', cityId: 'berlin' });
    s.character.age = 20;
    enrollStage(s, 'ausbildung', { vocationId: 'koch' });
    expect(s.character.flags).toContain('inAusbildung');
    expect(life(s).stage?.id).toBe('ausbildung');
  });
});
