import { describe, expect, it } from 'vitest';
import { Rng, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  answerScene,
  applyMove,
  arrest,
  autoScene,
  chooseFaction,
  closeScene,
  commitCrime,
  crimeOdds,
  crimeOptions,
  currentScene,
  doCaseAction,
  doPrisonAction,
  hasFlag,
  hasVisibleRecord,
  jobBlocker,
  joinOrg,
  justice,
  lifeAgeUp,
  life,
  openCase,
  paroleOption,
  sendToPrison,
  sentence,
  startEscape,
  startLife,
  startParole,
  wantedLevel,
} from '..';
import { citiesOf } from '../../world';

const content = lifeContent;

function adult(seed = 7, countryId = 'DE', age = 25): GameState {
  const cityId = citiesOf(countryId)[0].id;
  const s = startLife(content, { seed, countryId, cityId });
  s.character.age = age;
  s.character.stats = { happiness: 60, smarts: 60, looks: 50, health: 80, fitness: 60 };
  s.character.money = 50_000;
  return s;
}

describe('Straftaten und Planung', () => {
  it('bietet über 30 Taten in sechs Bereichen, versteckte nicht in der Liste', () => {
    expect(content.crimes.length).toBeGreaterThanOrEqual(30);
    expect(content.crimeData?.categories).toHaveLength(6);
    const ids = crimeOptions(adult(), content).map((o) => o.crime.id);
    expect(ids).not.toContain('vorteilsnahme');
    expect(ids).toContain('phishing');
  });

  it('Vorsicht senkt Entdeckung und Beute, Risiko hebt beides', () => {
    const s = adult();
    const n = crimeOdds(s, content, 'einbruch', { approach: 'normal' });
    const v = crimeOdds(s, content, 'einbruch', { approach: 'vorsichtig' });
    const r = crimeOdds(s, content, 'einbruch', { approach: 'riskant' });
    expect(v.detection).toBeLessThan(n.detection);
    expect(r.detection).toBeGreaterThan(n.detection);
    expect(v.loot[1]).toBeLessThan(n.loot[1]);
    expect(r.loot[1]).toBeGreaterThan(n.loot[1]);
  });

  it('Auskundschaften und Ausrüstung heben die Erfolgschance und kosten Geld', () => {
    const s = adult();
    const base = crimeOdds(s, content, 'einbruch');
    const planned = crimeOdds(s, content, 'einbruch', { scout: true, gear: true });
    expect(planned.success).toBeGreaterThan(base.success);
    expect(planned.cost).toBeGreaterThan(0);
    expect(planned.flagrant).toBeLessThan(base.flagrant);
  });

  it('Ruf in der Unterwelt schaltet organisierte Taten frei', () => {
    const s = adult();
    expect(crimeOptions(s, content).find((o) => o.crime.id === 'schutzgeld')?.eligible).toBe(false);
    justice(s).rep = 50;
    expect(crimeOptions(s, content).find((o) => o.crime.id === 'schutzgeld')?.eligible).toBe(true);
  });

  it('eine Tat pro Jahr; Entdeckung führt zu Akte oder Festnahme', () => {
    let seen = { case: 0, scene: 0, clean: 0 };
    for (let seed = 1; seed < 80; seed++) {
      const s = adult(seed);
      const r = commitCrime(s, content, 'einbruch', { trial: true });
      expect(commitCrime(r.state, content, 'einbruch').text).toBe('Dieses Jahr schon.');
      const j = justice(r.state);
      if (currentScene(r.state)) seen.scene++;
      else if (j.cases.length) seen.case++;
      else seen.clean++;
    }
    expect(seen.case).toBeGreaterThan(0);
    expect(seen.scene).toBeGreaterThan(0);
    expect(seen.clean).toBeGreaterThan(0);
  });
});

describe('Ermittlung, Verhör und Gericht', () => {
  it('Festnahme startet ein Verhör, danach Freilassung oder Gericht mit Urteil', () => {
    let trials = 0;
    let released = 0;
    for (let seed = 1; seed < 40; seed++) {
      const s = adult(seed);
      const c = openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 80 });
      arrest(s, content, new Rng(seed), c);
      expect(currentScene(s)?.kind).toBe('verhoer');
      let t = autoScene(s, content, 'random', () => 0);
      if (currentScene(t)?.kind === 'court') {
        trials++;
        t = autoScene(t, content, 'first');
        expect(justice(t).record.length + justice(t).stats.acquittals).toBeGreaterThan(0);
      } else released++;
      expect(currentScene(t)).toBeUndefined();
    }
    expect(trials).toBeGreaterThan(0);
    expect(released).toBeGreaterThanOrEqual(0);
  });

  it('Geständnis im Verhör führt sicher vor Gericht', () => {
    const s = adult(3);
    const c = openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 30 });
    arrest(s, content, new Rng(3), c);
    const sc = currentScene(s)!;
    const view = lifeContent.scenes!.find((d) => d.kind === 'verhoer')!.steps.find((st) => st.id === sc.steps[0])!;
    const idx = view.choices.findIndex((ch) => ch.label === 'Alles gestehen');
    const t = closeScene(answerScene(s, content, idx), content);
    expect(currentScene(t)?.kind).toBe('court');
    expect(currentScene(t)?.ctx.confess).toBe(1);
  });

  it('Ermittlungen wachsen, führen zur Festnahme oder verjähren', () => {
    let arrested = 0;
    let closed = 0;
    for (let seed = 1; seed < 30; seed++) {
      let s = adult(seed);
      openCase(s, content, undefined, { crimeId: 'taschendiebstahl', title: 'Taschendiebstahl', severity: 2, evidence: 40 });
      for (let y = 0; y < 8 && s.character.alive; y++) {
        s = lifeAgeUp(s, catalog, content).state;
        if (s.pendingEvent) s = { ...s, pendingEvent: null };
        if (life(s).justice?.stats.caught) {
          arrested++;
          break;
        }
        if (!life(s).justice?.cases.length) {
          closed++;
          break;
        }
      }
    }
    expect(arrested).toBeGreaterThan(0);
    expect(arrested + closed).toBeGreaterThan(20);
  });

  it('Spuren beseitigen und Untertauchen wirken auf die Akte', () => {
    const s = adult(11);
    openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 50 });
    const r = doCaseAction(s, content, 'vernichten');
    expect(justice(r.state).cases[0].evidence).not.toBe(50);
    const u = doCaseAction(s, content, 'untertauchen');
    expect(justice(u.state).lowAge).toBe(s.character.age);
    expect(wantedLevel(s)).toBeGreaterThan(0);
  });

  it('Sich stellen öffnet das Gericht mit Geständnis', () => {
    const s = adult(12);
    openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 50 });
    const r = doCaseAction(s, content, 'stellen');
    expect(currentScene(r.state)?.kind).toBe('court');
    expect(justice(r.state).cases).toHaveLength(0);
  });
});

describe('Strafmaß, Bewährung, Führungszeugnis', () => {
  function avgYears(country: string): number {
    let total = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = adult(seed, country);
      justice(s).record.push({ crimeId: 'x', title: 'x', age: 20, outcome: 'haft', years: 1, severity: 3, country, clearAge: 99 });
      sentence(s, 4, new Rng(seed), 1, { crimeId: 'einbruch', title: 'Einbruch' });
      total += life(s).vars?.haftJahre ?? 0;
    }
    return total / 60;
  }

  it('Strafen sind in den USA deutlich härter als in den Niederlanden', () => {
    expect(avgYears('US')).toBeGreaterThan(avgYears('NL') * 2);
  });

  it('Geldstrafe steht im Führungszeugnis und wird getilgt (USA nie)', () => {
    const de = adult(5, 'DE');
    sentence(de, 1, new Rng(1), 1, { crimeId: 'ladendiebstahl', title: 'Ladendiebstahl' });
    expect(hasVisibleRecord(de)).toBe(true);
    expect(hasFlag(de, 'vorbestraft')).toBe(true);
    de.character.age += 4;
    expect(hasVisibleRecord(de)).toBe(false);

    const us = adult(5, 'US');
    sentence(us, 1, new Rng(1), 1, { crimeId: 'ladendiebstahl', title: 'Ladendiebstahl' });
    us.character.age += 40;
    expect(hasVisibleRecord(us)).toBe(true);
  });

  it('sichtbarer Eintrag sperrt Berufe mit sauberem Führungszeugnis', () => {
    const s = adult(5, 'DE');
    const police = content.jobs.find((j) => j.requires.cleanRecord)!;
    sentence(s, 3, new Rng(2), 1, { crimeId: 'einbruch', title: 'Einbruch' });
    expect(jobBlocker(s, content, police)).toBe('Nur mit sauberem Führungszeugnis.');
  });

  it('neue Verurteilung während der Bewährung widerruft sie', () => {
    const s = adult(5, 'DE');
    justice(s).probation = { until: s.character.age + 3, suspended: 2 };
    const text = sentence(s, 3, new Rng(4), 1, { crimeId: 'einbruch', title: 'Einbruch' });
    expect(text).toContain('Bewährung wird widerrufen');
    expect(hasFlag(s, 'inHaft')).toBe(true);
    expect(justice(s).probation).toBeNull();
  });

  it('unter der Strafmündigkeit gibt es nur Ärger mit den Eltern', () => {
    const s = adult(5, 'DE', 12);
    const text = sentence(s, 3, new Rng(4), 1, { crimeId: 'einbruch', title: 'Einbruch' });
    expect(text).toContain('Eltern');
    expect(hasVisibleRecord(s)).toBe(false);
  });
});

describe('Haft', () => {
  it('Haftalltag, Fraktion, Anhörung und Ausbruch', () => {
    const s = adult(9);
    sendToPrison(s, 6);
    expect(hasFlag(s, 'inHaft')).toBe(true);
    const a = doPrisonAction(s, 'training');
    expect(a.state.character.stats.fitness).toBeGreaterThan(s.character.stats.fitness);
    expect(doPrisonAction(a.state, 'training').text).toBe('Dieses Jahr schon.');
    const f = chooseFaction(a.state, content, 'leise');
    expect(justice(f.state).prison?.faction).toBe('leise');
    expect(paroleOption(s).eligible).toBe(false);
    s.character.age += 5;
    const p = startParole(s, content);
    expect(currentScene(p.state)?.kind).toBe('anhoerung');
    const done = autoScene(p.state, content, 'best');
    expect(currentScene(done)).toBeUndefined();
    const e = startEscape(s, content);
    expect(currentScene(e.state)?.kind).toBe('escape');
  });

  it('nach Ablauf der Strafe ist man frei', () => {
    let s = adult(9);
    sendToPrison(s, 2);
    for (let i = 0; i < 3; i++) {
      s = lifeAgeUp(s, catalog, content).state;
      if (s.pendingEvent) s = { ...s, pendingEvent: null };
    }
    expect(hasFlag(s, 'inHaft')).toBe(false);
  });
});

describe('Unterwelt', () => {
  it('Beitritt braucht Ruf, bringt Einkommen und Aufstieg', () => {
    const s = adult(21);
    expect(joinOrg(s, content, 'hafen').text).toContain('Ruf');
    justice(s).rep = 60;
    let t = joinOrg(s, content, 'hafen').state;
    expect(justice(t).org?.id).toBe('hafen');
    const before = t.character.money;
    t = lifeAgeUp(t, catalog, content).state;
    expect(t.character.money).not.toBe(before);
  });
});

describe('Alte Spielstände', () => {
  it('übernimmt Haft, Vorstrafe und Bewährung ohne Justizdaten', () => {
    const s = adult(31);
    s.character.flags.push('vorbestraft', 'inHaft');
    life(s).vars = { haftBis: s.character.age + 3, haftJahre: 4, haftGesamt: 4, vorstrafen: 1, kriminell: 2 };
    delete life(s).justice;
    let t = lifeAgeUp(s, catalog, content).state;
    expect(life(t).justice?.record.length).toBeGreaterThan(0);
    expect(life(t).justice?.prison).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      t = lifeAgeUp(t, catalog, content).state;
      if (t.pendingEvent) t = { ...t, pendingEvent: null };
    }
    expect(hasFlag(t, 'inHaft')).toBe(false);
  });

  it('Stände ohne Berührung mit der Justiz bleiben ohne Justizdaten', () => {
    let s = adult(32);
    s = lifeAgeUp(s, catalog, content).state;
    expect(life(s).justice).toBeUndefined();
  });
});

describe('Flucht ins Ausland', () => {
  it('Erfolg: neues Land, Akten im Exil, Rückkehr öffnet sie wieder; Misserfolg: Festnahme', () => {
    let fled = 0;
    let caught = 0;
    for (let seed = 1; seed < 30; seed++) {
      const s = adult(seed, 'DE');
      openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 50, loot: 1000 });
      justice(s).dirty = 1000;
      const r = doCaseAction(s, content, 'absetzen');
      const j = justice(r.state);
      if (j.exile) {
        fled++;
        expect(j.cases).toHaveLength(0);
        expect(j.exile.country).toBe('DE');
        expect(hasFlag(r.state, 'exil')).toBe(true);
        expect(life(r.state).city).not.toBe(life(s).city);
        const back = applyMove(r.state, content, citiesOf('DE')[1].id, { flight: true });
        expect(back.abroad).toBe(true);
        expect(justice(r.state).cases).toHaveLength(1);
        expect(justice(r.state).cases[0].loot).toBe(1000);
      } else {
        caught++;
        expect(currentScene(r.state)?.kind).toBe('verhoer');
      }
    }
    expect(fled).toBeGreaterThan(0);
    expect(caught).toBeGreaterThan(0);
  });

  it('rechnet Schwarzgeld und Beute in die neue Währung um', () => {
    const s = adult(4, 'DE');
    openCase(s, content, undefined, { crimeId: 'einbruch', title: 'Einbruch', severity: 3, evidence: 50, loot: 1000 });
    justice(s).dirty = 1000;
    applyMove(s, content, citiesOf('PL')[0].id, { flight: true });
    expect(justice(s).dirty).toBeGreaterThan(3000);
    expect(justice(s).cases[0].loot).toBeGreaterThan(3000);
  });
});
