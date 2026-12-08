import { describe, expect, it } from 'vitest';
import { type GameState } from '../../core';
import { lifeContent } from '../../content';
import {
  advisorFee,
  advisorOptions,
  advisorReport,
  answerMarketPrompt,
  answerScene,
  competeHobby,
  competeOption,
  fireAdvisor,
  forcePrompt,
  hasFlag,
  hireAdvisor,
  hobbyLevel,
  hobbyLevelName,
  hobbyOptions,
  justice,
  life,
  marketPrompt,
  openTrialScene,
  practiceHobby,
  propertyOffers,
  sceneView,
  startHobby,
  startLife,
  yearFinance,
  yearHobbies,
  hobbyIncome,
  yearAdvisors,
} from '..';
import { Rng } from '../../core';
import { costFactor } from '../hooks';
import { citiesOf } from '../../world';

const content = lifeContent;

function adult(seed = 11, money = 200_000, age = 35): GameState {
  const cityId = citiesOf('DE')[0].id;
  const s = startLife(content, { seed, countryId: 'DE', cityId });
  s.character.age = age;
  s.character.stats = { happiness: 60, smarts: 60, looks: 50, health: 70, fitness: 60 };
  s.character.money = money;
  return s;
}

describe('Berater', () => {
  it('kosten das erste Jahreshonorar sofort und setzen ein Flag', () => {
    const s = adult();
    const fee = advisorFee(s, 'steuer', 2);
    const r = hireAdvisor(s, content, 'steuer', 2);
    expect(r.success).toBe(true);
    expect(r.state.character.money).toBe(200_000 - fee);
    expect(hasFlag(r.state, 'berater_steuer')).toBe(true);
    const fired = fireAdvisor(r.state, 'steuer').state;
    expect(hasFlag(fired, 'berater_steuer')).toBe(false);
  });

  it('beim Wechsel der Stufe wird nur der Unterschied fällig', () => {
    const s = hireAdvisor(adult(), content, 'anwalt', 1).state;
    const before = s.character.money;
    const up = hireAdvisor(s, content, 'anwalt', 3).state;
    expect(before - up.character.money).toBe(advisorFee(s, 'anwalt', 3) - advisorFee(s, 'anwalt', 1));
    expect(justice(up).lawyer).toBe(2);
  });

  it('sind zu teuer, wenn das Geld nicht reicht, und erst ab dem Mindestalter', () => {
    const poor = adult(3, 100);
    expect(advisorOptions(poor).find((o) => o.def.id === 'pr')!.tiers.every((t) => !t.eligible)).toBe(true);
    const teen = adult(3, 100_000, 15);
    expect(advisorOptions(teen).find((o) => o.def.id === 'anwalt')!.reason).toBeTruthy();
  });

  it('Steuerberater senkt die Steuer und zeigt die Ersparnis', () => {
    const base = adult();
    const withAdv = hireAdvisor(base, content, 'steuer', 3).state;
    const a = structuredClone(base);
    const b = structuredClone(withAdv);
    const ma = a.character.money;
    const mb = b.character.money;
    yearFinance(a, 36, 120_000);
    yearFinance(b, 36, 120_000);
    const gain = advisorReport(b).find((r) => r.def.id === 'steuer')!.lastGain;
    expect(gain).toBeGreaterThan(1000);
    // Netto-Unterschied entspricht der Ersparnis abzüglich Honorar (über den Lebensstil teilweise ausgegeben).
    expect(b.character.money - mb).toBeGreaterThan(a.character.money - ma - advisorFee(b, 'steuer', 3));
  });

  it('taucht im Gericht als eigene Antwort mit Chance auf, höchstens zweimal bei drei Sternen', () => {
    let s = hireAdvisor(adult(), content, 'anwalt', 3).state;
    openTrialScene(s, content, new Rng(5), { severity: 3, crime: 'Einbruch', evidence: 60 });
    let used = 0;
    for (let i = 0; i < 8; i++) {
      const v = sceneView(s, content);
      if (!v || v.result) break;
      const idx = v.choices.findIndex((c) => c.label.startsWith('⚖️'));
      if (idx >= 0) {
        expect(v.choices[idx].odds).toBeGreaterThan(0.8);
        used++;
        s = answerScene(s, content, v.choices[idx].index);
      } else s = answerScene(s, content, 0);
    }
    expect(used).toBe(2);
  });

  it('Steuerprüfung und Klage bieten den angestellten Berater als Option', () => {
    const s = hireAdvisor(hireAdvisor(adult(), content, 'steuer', 2).state, content, 'anwalt', 2).state;
    life(s).lastYear = { income: 80_000, expenses: 60_000 };
    const audit = forcePrompt(s, content, 'steuerpruefung');
    const p = marketPrompt(audit)!;
    expect(p.options[0].label).toContain(life(s).advisors!.hired.steuer.person);
    expect(p.options[0].chance).toBe(79);
    const after = answerMarketPrompt(audit, content, 2).state;
    expect(after.character.money).toBe(s.character.money - Number(p.data.due));

    const suit = marketPrompt(forcePrompt(s, content, 'klage'))!;
    expect(suit.options[0].hint).toContain('Honorar');
    expect(suit.options).toHaveLength(3);
  });

  it('Finanzberater gibt bei Geld-Entscheidungen einen Rat', () => {
    const s = hireAdvisor(adult(), content, 'finanz', 1).state;
    const p = marketPrompt(forcePrompt(s, content, 'tipp'))!;
    expect(p.options[2].hint).toContain('📊');
  });

  it('Makler senkt Kaufpreise, der Marktwert bleibt', () => {
    const s = adult();
    const m = hireAdvisor(s, content, 'makler', 3).state;
    const a = propertyOffers(s, content)[0];
    const b = propertyOffers(m, content)[0];
    expect(b.price).toBeLessThan(a.price);
    expect(b.price / a.price).toBeCloseTo(0.92, 1);
  });

  it('Berater kündigen, wenn das Konto im Minus ist', () => {
    const s = hireAdvisor(adult(), content, 'coach', 1).state;
    s.character.money = -5000;
    const next = structuredClone(s);
    yearAdvisors(next, content, new Rng(1), 36);
    expect(hasFlag(next, 'berater_coach')).toBe(false);
  });
});

describe('Hobbys', () => {
  it('haben Stufen von Neuling bis Meister', () => {
    expect(hobbyLevelName(5)).toBe('Neuling');
    expect(hobbyLevel(50)).toBe(2);
    expect(hobbyLevelName(95)).toBe('Meister');
  });

  it('zeigen, was sie bringen', () => {
    const opts = hobbyOptions(adult(), content);
    expect(opts.length).toBeGreaterThanOrEqual(22);
    for (const o of opts) expect(o.perks.length).toBeGreaterThan(0);
  });

  it('Wettbewerb ab Fortgeschritten, mit Preisgeld beim Sieg', () => {
    let s = startHobby(adult(), content, 'schach').state;
    expect(competeOption(s, content, 'schach')!.eligible).toBe(false);
    life(s).hobbies![0].skill = 95;
    const opt = competeOption(s, content, 'schach')!;
    expect(opt.eligible).toBe(true);
    expect(opt.chance).toBeGreaterThan(0.8);
    let won = false;
    for (let seed = 1; seed < 10 && !won; seed++) {
      const t = structuredClone(s);
      t.rngState = seed;
      const r = competeHobby(t, content, 'schach');
      if (hasFlag(r.state, 'hobby_sieg')) {
        won = true;
        expect(r.state.character.money).toBeGreaterThan(t.character.money);
      }
    }
    expect(won).toBe(true);
    s = competeHobby(s, content, 'schach').state;
    expect(competeOption(s, content, 'schach')!.eligible).toBe(false);
  });

  it('bringen ab Könner Nebeneinkommen, aber nur wenn geübt', () => {
    let s = startHobby(adult(), content, 'programmieren').state;
    life(s).hobbies![0].skill = 90;
    expect(hobbyIncome(structuredClone(s), content, new Rng(1), 36)).toBe(0);
    s = practiceHobby(s, content, 'programmieren').state;
    const income = hobbyIncome(s, content, new Rng(1), 36);
    expect(income).toBeGreaterThan(3000);
  });

  it('Heimwerken macht Renovierungen günstiger', () => {
    const s = adult();
    expect(costFactor(s, 'renovierung')).toBe(1);
    const h = startHobby(s, content, 'heimwerken').state;
    life(h).hobbies![0].skill = 92;
    expect(costFactor(h, 'renovierung')).toBeCloseTo(0.76);
  });

  it('Sport hält gesund, Ungeübtes verlernt man', () => {
    const s = startHobby(adult(), content, 'laufen').state;
    life(s).hobbies![0].skill = 50;
    const practiced = practiceHobby(s, content, 'laufen').state;
    const h0 = practiced.character.stats.health;
    yearHobbies(practiced, content, new Rng(2));
    expect(practiced.character.stats.health).toBeGreaterThanOrEqual(h0 + 1);
    const lazy = structuredClone(s);
    yearHobbies(lazy, content, new Rng(2));
    expect(life(lazy).hobbies![0].skill).toBe(48);
  });
});
