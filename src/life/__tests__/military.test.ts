import { describe, expect, it } from 'vitest';
import { choose, pendingChoices, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  answerMarketPrompt,
  applyMilitary,
  askForPromotion,
  autoScene,
  awardQualification,
  closeScene,
  forcePrompt,
  hasFlag,
  hire,
  jobDef,
  life,
  lifeAgeUp,
  marketPrompt,
  migrateMilitary,
  militaryActions,
  militaryCountry,
  militaryData,
  militaryEntries,
  volunteerMission,
  wehrpflicht,
  startLife,
  type Track,
} from '..';
import { ownCareer } from '../hooks';
import { setFlag } from '../util';

const content = lifeContent;

function adult(countryId = 'DE', age = 19, seed = 5, gender: 'male' | 'female' = 'male'): GameState {
  const s = startLife(content, { seed, countryId, appearance: { gender } });
  s.character.age = age;
  life(s).stage = null;
  s.character.stats = { happiness: 70, smarts: 80, looks: 50, health: 90, fitness: 90 };
  return s;
}

function ageUp(s: GameState): GameState {
  let next = lifeAgeUp(s, catalog, content).state;
  if (life(next).scene) next = closeScene(autoScene(next, content, 'first'));
  const open = pendingChoices(next, catalog);
  if (open) next = choose(next, catalog, open.choices[0].index).state;
  return next;
}

/** Bewerbung mit Auswahlverfahren, bis jemand genommen wird. */
function soldier(track: Track, branch = 'heer', withDegree = false): GameState {
  for (let seed = 1; seed < 40; seed++) {
    let s = adult('DE', 19, seed);
    awardQualification(s, 'hochschulreife');
    if (withDegree) awardQualification(s, 'bachelor', { field: 'informatik' });
    s = applyMilitary(s, content, track, branch).state;
    s = closeScene(autoScene(s, content, 'best'));
    if (militaryData(s)?.status === 'aktiv') return s;
  }
  throw new Error('Niemand wurde genommen.');
}

describe('Wehrpflicht je Land', () => {
  it('Deutschland: Fragebogen, Freiwilliger Wehrdienst, danach ist der alte Job wieder da', () => {
    let s = adult('DE', 19);
    hire(s, content, jobDef(content, 'supermarkt')!, 0);
    expect(life(s).job?.id).toBe('supermarkt');
    s = forcePrompt(s, content, 'musterung');
    expect(marketPrompt(s)?.options.length).toBe(3);
    s = answerMarketPrompt(s, content, 0).state;
    const ml = militaryData(s)!;
    expect(ml.service).toBe('wehrdienst');
    expect(life(s).job?.id).toBe('militaer');
    expect(wehrpflicht(s)?.status).toBe('gedient');
    for (let i = 0; i < 2 && militaryData(s)!.status === 'aktiv'; i++) s = ageUp(s);
    expect(militaryData(s)!.status).toBe('ende');
    expect(hasFlag(s, 'gedient')).toBe(true);
    expect(life(s).job?.id).toBe('supermarkt');
  });

  it('Deutschland: Frauen bekommen keinen Fragebogen', () => {
    let s = adult('DE', 18, 6, 'female');
    for (let i = 0; i < 2; i++) s = ageUp(s);
    expect(marketPrompt(s)?.kind).not.toBe('musterung');
    expect(wehrpflicht(s)).toBeFalsy();
  });

  it('Österreich: Pflicht mit Zivildienst als Alternative', () => {
    let s = adult('AT', 18);
    s = forcePrompt(s, content, 'musterung');
    const p = marketPrompt(s)!;
    const civil = p.options.findIndex((o) => o.label.includes('Zivildienst'));
    expect(civil).toBeGreaterThan(0);
    s = answerMarketPrompt(s, content, civil).state;
    expect(life(s).job?.id).toBe('zivildienst');
    expect(ownCareer('zivildienst')).toBeTruthy();
    for (let i = 0; i < 2 && militaryData(s)?.status === 'aktiv'; i++) s = ageUp(s);
    expect(life(s).job?.id).not.toBe('zivildienst');
    expect(hasFlag(s, 'zivildienst')).toBe(true);
  });

  it('jedes Land hat Streitkräfte und eine gültige Regel', () => {
    for (const c of ['DE', 'AT', 'CH', 'US', 'GB', 'FR', 'IT', 'ES', 'NL', 'PL', 'TR', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AE', 'ZA', 'NG', 'AU']) {
      const s = adult(c, 20);
      const mc = militaryCountry(s);
      expect(mc.force.length).toBeGreaterThan(0);
      expect(['pflicht', 'fragebogen', 'freiwillig', 'registrierung', 'los']).toContain(mc.mode);
    }
  });
});

describe('Laufbahnen', () => {
  it('Offiziere ohne Studium studieren an der Uni der Streitkräfte und werden danach Leutnant', () => {
    let s = soldier('offizier');
    const ml = militaryData(s)!;
    expect(ml.study).toBeTruthy();
    expect(ml.rank).toBe(0);
    for (let i = 0; i < 7 && militaryData(s)!.study; i++) s = ageUp(s);
    expect(militaryData(s)!.study).toBeFalsy();
    expect(hasFlag(s, 'militaer_studium')).toBe(true);
    expect(hasFlag(s, 'qual:bachelor') || hasFlag(s, 'qual:staatsexamen')).toBe(true);
    expect(militaryData(s)!.rank).toBeGreaterThanOrEqual(1);
  });

  it('mit Abschluss geht es direkt als Leutnant los', () => {
    const s = soldier('offizier', 'luftwaffe', true);
    expect(militaryData(s)!.study).toBeFalsy();
    expect(militaryData(s)!.rank).toBe(1);
    expect(life(s).job!.salary).toBeGreaterThan(0);
  });

  it('Bewerbung nur einmal im Jahr und nicht mit Vorstrafe', () => {
    const s = adult('DE', 19);
    awardQualification(s, 'hochschulreife');
    const after = applyMilitary(s, content, 'mannschaft', 'heer').state;
    expect(militaryEntries(after).every((e) => !e.eligible)).toBe(true);
    setFlag(s, 'vorbestraft', true);
    expect(militaryEntries(s).every((e) => !e.eligible)).toBe(true);
  });

  it('Beförderung über den Karriere-Reiter geht nicht, das regelt die Truppe', () => {
    const s = soldier('mannschaft');
    const r = askForPromotion(s, content);
    expect(r.success).toBe(false);
    expect(militaryData(r.state)!.rank).toBe(militaryData(s)!.rank);
  });

  it('Beförderungen brauchen Zeit: niemand wird in zwölf Jahren vom Leutnant zum General', () => {
    let s = soldier('offizier', 'heer', true);
    const ml = militaryData(s)!;
    ml.merit = 100;
    s.character.stats = { happiness: 100, smarts: 100, looks: 50, health: 100, fitness: 100 };
    for (let i = 0; i < 12 && militaryData(s)?.status === 'aktiv'; i++) s = ageUp(s);
    // Oberst ist Rang 7, Brigadegeneral 8.
    expect(militaryData(s)!.rank).toBeLessThan(8);
  });

  it('freiwilliger Einsatz wird mit Erfolg, Zulage oder Verwundung abgeschlossen', () => {
    const s0 = soldier('unteroffizier');
    expect(militaryActions(s0).some((a) => a.id === 'einsatz')).toBe(true);
    let s = volunteerMission(s0, content).state;
    expect(life(s).scene).toBeTruthy();
    s = closeScene(autoScene(s, content, 'best'));
    const ml = militaryData(s)!;
    expect(ml.missions.length).toBe(1);
    expect(['ok', 'gefecht', 'verwundet', 'held']).toContain(ml.missions[0].outcome);
    expect(volunteerMission(s, content).success).toBe(false);
  });

  it('Berufssoldaten gehen mit der Altersgrenze in Pension', () => {
    let s = soldier('unteroffizier');
    const ml = militaryData(s)!;
    ml.service = 'beruf';
    ml.years = 36;
    ml.until = 99;
    s.character.age = 54;
    const salary = life(s).job!.salary;
    s = ageUp(s);
    expect(militaryData(s)!.status).toBe('ende');
    expect(life(s).retired).toBe(true);
    expect(life(s).pension!).toBeGreaterThan(salary * 0.55);
    expect(hasFlag(s, 'veteran')).toBe(true);
  });

  it('nach dem Dienstende kommt die Frage nach der Verlängerung nur direkt danach', () => {
    let s = soldier('mannschaft');
    const ml = militaryData(s)!;
    ml.until = s.character.age + 1;
    s = ageUp(s);
    expect(militaryData(s)!.status).toBe('ende');
    expect(militaryData(s)!.extend).toBe(true);
    // Zehn Jahre später ohne Job (z. B. nach der Rente): keine Verlängerung mehr.
    const later = structuredClone(s);
    later.character.age += 10;
    life(later).job = null;
    const next = ageUp(later);
    expect(marketPrompt(next)?.kind).not.toBe('dienstzeitende');
  });

  it('alte Spielstände mit Bundeswehr-Job werden umgestellt', () => {
    const s = adult('DE', 30);
    life(s).job = { id: 'bundeswehr', title: 'Soldat/in', salary: 35_000, performance: 60, sinceAge: 22, level: 1 };
    const m = migrateMilitary(s);
    expect(life(m).job?.id).toBe('militaer');
    expect(militaryData(m)?.status).toBe('aktiv');
    expect(militaryData(s)).toBeFalsy();
  });
});
