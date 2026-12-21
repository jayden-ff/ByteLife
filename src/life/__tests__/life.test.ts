import { describe, expect, it } from 'vitest';
import { langsam } from '../../sim/langsam';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  afterSchoolOptions,
  applyForJob,
  decideAfterSchool,
  doQuickAction,
  dropOut,
  finishYear,
  jobOffers,
  life,
  lifeAgeUp,
  quickActions,
  retire,
  startLife,
  summarizeLife,
  vocationOptions,
  fieldOptions,
  universityOptions,
  applyToUniversity,
} from '..';
import { citiesOf } from '../../world';

function step(state: GameState): GameState {
  let s = lifeAgeUp(state, catalog, lifeContent).state;
  const open = pendingChoices(s, catalog);
  if (open) {
    s = choose(s, catalog, open.choices[0].index).state;
    finishYear(s);
  }
  return s;
}

/** Nach der Schule: Studium, wenn eine Hochschule zusagt, sonst Ausbildung, sonst arbeiten. */
function decide(s: GameState, preferStudy = true): GameState {
  const options = afterSchoolOptions(s).filter((o) => o.enabled);
  const study = preferStudy && options.find((o) => o.pick === 'university');
  if (study) {
    for (const f of fieldOptions(s, study.id).filter((x) => x.eligible)) {
      const uni = universityOptions(s, study.id, f.field.id).find((u) => u.eligible);
      if (!uni) continue;
      const r = applyToUniversity(s, study.id, uni.university.id, f.field.id);
      s = r.state;
      if (r.success) return s;
    }
  }
  const voc = options.find((o) => o.pick === 'vocation');
  const job = voc && vocationOptions(s).find((v) => v.eligible);
  if (voc && job) return decideAfterSchool(s, lifeContent, voc.id, job.vocation.id);
  return decideAfterSchool(s, lifeContent, 'arbeiten');
}

function ageTo(state: GameState, age: number, preferStudy = false): GameState {
  let s = state;
  while (s.character.alive && s.character.age < age) {
    if (life(s).decision) s = decide(s, preferStudy);
    s = step(s);
  }
  return s;
}

/** Spielt ein ganzes Leben: nach der Schule Ausbildung, danach immer auf passende Jobs bewerben. */
function playLife(seed: number): GameState {
  let s = startLife(lifeContent, { seed });
  let guard = 0;
  while (s.character.alive) {
    if (guard++ > 200) throw new Error('Leben endet nicht');
    const l = life(s);
    if (l.decision) s = decide(s, seed % 2 === 0);
    if (!life(s).job && !life(s).retired) {
      const offer = jobOffers(s, lifeContent).find((o) => o.eligible);
      if (offer) s = applyForJob(s, lifeContent, offer.job.id).state;
    }
    const sport = quickActions(s).find((a) => a.id === 'sport' && a.enabled);
    if (sport) s = doQuickAction(s, 'sport').state;
    s = step(s);
  }
  return s;
}

describe('startLife', () => {
  it('setzt Name, Wohnort und Lebensmodul reproduzierbar', () => {
    const a = startLife(lifeContent, { seed: 7 });
    const b = startLife(lifeContent, { seed: 7 });
    expect(a).toEqual(b);
    expect(citiesOf('DE').map((c) => c.name)).toContain(life(a).city);
    expect(life(a).education).toBe('none');
  });
});

describe('Schule', () => {
  it('beginnt mit 6 und setzt inSchool schon im ersten Schuljahr', () => {
    const s = ageTo(startLife(lifeContent, { seed: 3 }), 6);
    if (!s.character.alive) return;
    expect(life(s).stage?.id).toBe('grundschule');
    expect(s.character.flags).toContain('inSchool');
  });

  it('führt je nach Schulform mit 15 bis 19 zum Schulabschluss und einer Entscheidung', () => {
    let s = startLife(lifeContent, { seed: 11 });
    while (s.character.alive && !life(s).decision) s = step(s);
    expect(s.character.alive).toBe(true);
    expect(s.character.age).toBeGreaterThanOrEqual(15);
    expect(s.character.age).toBeLessThanOrEqual(19);
    expect(life(s).education).toBe('schulabschluss');
    expect(s.character.flags).not.toContain('inSchool');
    expect(() => lifeAgeUp(s, catalog, lifeContent)).toThrow();
  });

  it('Ausbildung dauert drei Jahre und gibt den Abschluss', () => {
    let s = startLife(lifeContent, { seed: 11 });
    while (s.character.alive && !life(s).decision) s = step(s);
    const voc = vocationOptions(s).find((v) => v.eligible)!;
    s = decideAfterSchool(s, lifeContent, 'ausbildung', voc.vocation.id);
    const start = s.character.age;
    s = ageTo(s, start + 3);
    expect(life(s).education).toBe('ausbildung');
    expect(life(s).stage).toBeNull();
  });

  it('Studium läuft über die Hochschulbewerbung', () => {
    let s = startLife(lifeContent, { seed: 11 });
    while (s.character.alive && !life(s).decision) s = step(s);
    expect(() => decideAfterSchool(s, lifeContent, 'studium')).toThrow();
  });

  it('Abbrechen geht erst ab 16', () => {
    const s = ageTo(startLife(lifeContent, { seed: 5 }), 12);
    expect(() => dropOut(s, lifeContent)).toThrow();
    const older = ageTo(s, 16);
    if (!older.character.alive || !life(older).stage) return;
    const out = dropOut(older, lifeContent);
    expect(life(out).stage).toBeNull();
    expect(out.character.flags).not.toContain('inSchool');
  });
});

describe('Jobs', () => {
  it('Kinder können nicht arbeiten', () => {
    const s = ageTo(startLife(lifeContent, { seed: 2 }), 10);
    expect(jobOffers(s, lifeContent).every((o) => !o.eligible)).toBe(true);
  });

  it('eine Zusage setzt hasJob, Gehalt fließt jährlich', () => {
    let s = startLife(lifeContent, { seed: 21 });
    while (s.character.alive && !life(s).decision) s = step(s);
    s = decideAfterSchool(s, lifeContent, 'arbeiten');
    s.character.stats.smarts = 100;
    s.character.stats.looks = 100;
    s.character.stats.happiness = 100;
    let hired = false;
    for (let i = 0; i < 10 && !hired; i++) {
      const r = applyForJob(s, lifeContent, 'supermarkt');
      s = r.state;
      hired = r.success;
      if (!hired) s = step(s);
    }
    expect(hired).toBe(true);
    expect(s.character.flags).toContain('hasJob');
    const before = s.character.money;
    s = lifeAgeUp(s, catalog, lifeContent).state;
    // Gehaltsanteil fließt, Ereignisse können Geld kosten, aber nicht 6.000 auf einmal.
    expect(s.character.money).toBeGreaterThan(before);
  });

  it('Jobs mit Studium sind ohne Studium gesperrt', () => {
    let s = startLife(lifeContent, { seed: 21 });
    while (s.character.alive && !life(s).decision) s = step(s);
    s = decideAfterSchool(s, lifeContent, 'arbeiten');
    s = ageTo(s, 26);
    const doc = jobOffers(s, lifeContent).find((o) => o.job.id === 'medizin')!;
    expect(doc.eligible).toBe(false);
  });

  it('Rente ab 63 beendet den Job', () => {
    let s = startLife(lifeContent, { seed: 21 });
    life(s).job = { id: 'baeckerei', title: 'Bäcker/in', salary: 30000, performance: 60, sinceAge: 20 };
    life(s).pensionPoints = 40;
    s.character.flags.push('hasJob');
    s.character.age = 64;
    s = retire(s);
    expect(life(s).retired).toBe(true);
    expect(life(s).job).toBeNull();
    expect(life(s).pension).toBeGreaterThan(0);
    expect(life(s).career.at(-1)?.reason).toBe('rente');
  });
});

describe('Schnellaktionen', () => {
  it('jede Aktion nur einmal pro Jahr', () => {
    let s = ageTo(startLife(lifeContent, { seed: 9 }), 8);
    s = doQuickAction(s, 'lernen').state;
    const again = doQuickAction(s, 'lernen');
    expect(again.success).toBe(false);
    s = step(s);
    if (s.character.alive) expect(doQuickAction(s, 'lernen').success).toBe(true);
  });
});

describe('Ganzes Leben', () => {
  langsam('läuft für viele Seeds von Geburt bis Tod durch', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = playLife(seed);
      expect(s.character.alive).toBe(false);
      const sum = summarizeLife(s);
      expect(sum.age).toBe(s.character.age);
      expect(sum.causeOfDeath).not.toBe('unbekannt');
      expect(sum.highlights.length).toBeLessThanOrEqual(6);
    }
  }, 30_000);

  it('ist mit gleichem Seed reproduzierbar', () => {
    expect(playLife(42)).toEqual(playLife(42));
  });

  langsam('erlebt typischerweise Schule, Job und mehrere Ereignisse', () => {
    const lives = Array.from({ length: 30 }, (_, i) => playLife(100 + i)).filter((s) => s.character.age >= 40);
    expect(lives.length).toBeGreaterThan(20);
    for (const s of lives) {
      expect(life(s).completedStages.some((id) => ['gymnasium', 'realschule', 'hauptschule'].includes(id))).toBe(true);
      expect(s.seenEvents.length).toBeGreaterThan(8);
    }
    expect(lives.some((s) => life(s).career.length > 0)).toBe(true);
  }, 30_000);
});
