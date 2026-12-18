import { describe, expect, it } from 'vitest';
import { Rng, type GameState } from '../../core';
import { catalog, lifeContent } from '../../content';
import {
  acceptSponsor,
  answerFamePrompt,
  closeAccount,
  dealSlots,
  dealValue,
  fame,
  fameAction,
  fameActions,
  fameIncome,
  fameMomentIds,
  famePrompt,
  followerFame,
  forceFameMoment,
  hasFlag,
  hireAdvisor,
  justice,
  life,
  lifeAgeUp,
  lifeConditionHandlers,
  lifeEffectHandlers,
  openAccount,
  peekFame,
  postContent,
  postOptions,
  postsLeft,
  refreshFame,
  sponsorOffers,
  startLife,
  totalFollowers,
  yearFame,
  brandDef,
  FAME,
} from '..';
import { fameScore } from '../hooks';
import { trackAchievements } from '../../meta';
import { citiesOf } from '../../world';

const content = lifeContent;

function person(seed = 21, age = 20, money = 50_000): GameState {
  const s = startLife(content, { seed, countryId: 'DE', cityId: citiesOf('DE')[0].id });
  s.character.age = age;
  s.character.stats = { happiness: 65, smarts: 60, looks: 65, health: 80, fitness: 60 };
  s.character.money = money;
  return s;
}

/** Figur mit Account und vorgegebener Followerzahl. */
function creator(followers: number, seed = 21): GameState {
  const s = openAccount(person(seed), 'pixly').state;
  const f = fame(s);
  f.accounts.pixly.followers = followers;
  refreshFame(s, f);
  return s;
}

describe('Ruhm: Accounts und Posten', () => {
  it('Accounts gibt es ab 13, der erste bringt Familie und Freunde als Follower', () => {
    expect(openAccount(person(21, 12), 'klipp').success).toBe(false);
    const r = openAccount(person(21, 13), 'klipp');
    expect(r.success).toBe(true);
    expect(peekFame(r.state)!.accounts.klipp.followers).toBeGreaterThan(0);
    expect(hasFlag(r.state, 'creator')).toBe(true);
    expect(openAccount(r.state, 'klipp').success).toBe(false);
  });

  it('Posten bringt Follower, verbraucht das Jahreskontingent und landet im Feed', () => {
    let s = openAccount(person(), 'klipp').state;
    const budget = postsLeft(s);
    expect(budget).toBeGreaterThanOrEqual(3);
    const before = totalFollowers(peekFame(s));
    for (let i = 0; i < budget; i++) {
      const r = postContent(s, 'klipp', 'sketch');
      expect(r.success).toBe(true);
      s = r.state;
    }
    expect(postsLeft(s)).toBe(0);
    expect(totalFollowers(peekFame(s))).toBeGreaterThan(before);
    expect(peekFame(s)!.feed.length).toBe(budget);
    expect(postOptions(s, 'klipp').every((o) => !o.eligible)).toBe(true);
    expect(postContent(s, 'klipp', 'sketch').success).toBe(false);
  });

  it('zeigt Viral-Chance und Shitstorm-Risiko; eine steile These auf Plauder ist riskanter als ein Selfie auf Pixly', () => {
    const s = openAccount(openAccount(person(), 'pixly').state, 'plauder').state;
    const selfie = postOptions(s, 'pixly').find((o) => o.def.id === 'selfie')!;
    const meinung = postOptions(s, 'plauder').find((o) => o.def.id === 'meinung')!;
    expect(meinung.risk).toBeGreaterThan(selfie.risk);
    expect(meinung.risk).toBeGreaterThanOrEqual(5);
    for (const o of [...postOptions(s, 'pixly'), ...postOptions(s, 'plauder')]) {
      expect(o.viral).toBeGreaterThanOrEqual(1);
      expect(o.viral).toBeLessThanOrEqual(20);
    }
  });

  it('Post-Arten mit Bedingung sind gesperrt, bis sie passen', () => {
    const s = openAccount(person(), 'pixly').state;
    const familie = postOptions(s, 'pixly').find((o) => o.def.id === 'familie')!;
    expect(familie.locked).toBe(true);
    expect(familie.eligible).toBe(false);
  });

  it('ist mit gleichem Seed reproduzierbar', () => {
    const a = postContent(openAccount(person(5), 'klipp').state, 'klipp', 'tanz').state;
    const b = postContent(openAccount(person(5), 'klipp').state, 'klipp', 'tanz').state;
    expect(peekFame(a)).toEqual(peekFame(b));
  });

  it('Account löschen nimmt die Follower weg', () => {
    const s = creator(50_000);
    const r = closeAccount(s, 'pixly');
    expect(totalFollowers(peekFame(r.state))).toBe(0);
  });
});

describe('Ruhm: Bekanntheit', () => {
  it('wächst logarithmisch mit den Followern', () => {
    expect(followerFame(50)).toBe(0);
    expect(followerFame(1000)).toBeCloseTo(15, 0);
    expect(followerFame(1_000_000)).toBeCloseTo(60, 0);
    expect(followerFame(10_000_000)).toBeCloseTo(75, 0);
  });

  it('setzt Flags für Erfolge (promi, follower_1m, verifiziert) und hooks.fameScore liest sie', () => {
    const s = creator(1_200_000);
    expect(hasFlag(s, 'follower_1m')).toBe(true);
    expect(hasFlag(s, 'promi')).toBe(true);
    expect(hasFlag(s, 'verifiziert')).toBe(true);
    expect(fameScore(s)).toBeGreaterThanOrEqual(60);
    expect(peekFame(s)!.peakFollowers).toBe(1_200_000);
  });

  it('ein bekannter Beruf macht bekannt, auch ohne Accounts; danach verblasst es langsam', () => {
    const s = person(8, 30);
    life(s).job = { id: 'schauspiel', title: 'Filmstar', salary: 500_000, performance: 80, sinceAge: 22, level: 3 };
    const rng = new Rng(3);
    yearFame(s, content, rng, 31);
    s.character.age = 31;
    expect(fameScore(s)).toBeGreaterThanOrEqual(75);
    life(s).job = null;
    const peak = fameScore(s);
    for (let age = 32; age < 42; age++) {
      yearFame(s, content, rng, age);
      s.character.age = age;
    }
    expect(fameScore(s)).toBeLessThan(peak);
    expect(fameScore(s)).toBeGreaterThan(20);
  });

  it('ohne Accounts und Ruhm zieht der Jahreslauf keinen Zufall', () => {
    const s = person();
    const rng = new Rng(77);
    const before = rng.state;
    yearFame(s, content, rng, 21);
    expect(rng.state).toBe(before);
    expect(peekFame(s)).toBeUndefined();
  });
});

describe('Ruhm: Werbeverträge', () => {
  it('Gage wächst mit der Reichweite, unseriöse Marken zahlen mehr', () => {
    const small = creator(20_000);
    const big = creator(2_000_000);
    const water = brandDef('bergquell')!;
    expect(dealValue(big, fame(big), water)).toBeGreaterThan(dealValue(small, fame(small), water) * 20);
    expect(dealValue(big, fame(big), brandDef('vitatee')!)).toBeGreaterThan(dealValue(big, fame(big), water));
    expect(dealSlots(big)).toBeGreaterThan(dealSlots(small));
  });

  it('Vertrag annehmen, Gage als Brutto beim Jahreswechsel, ohne Posts endet er', () => {
    let s = creator(300_000);
    const f = fame(s);
    f.offers = [{ brandId: 'federleicht', pay: 12_000, years: 2 }];
    f.offersAge = s.character.age;
    expect(sponsorOffers(s)[0].eligible).toBe(true);
    s = acceptSponsor(s, 'federleicht').state;
    expect(hasFlag(s, 'sponsor')).toBe(true);
    // Ein Post im Jahr hält den Vertrag.
    s = postContent(s, 'pixly', 'selfie').state;
    const rng = new Rng(1);
    const gross = fameIncome(s, content, rng, s.character.age + 1);
    expect(gross).toBeGreaterThanOrEqual(12_000);
    expect(peekFame(s)!.deals[0].yearsLeft).toBe(1);
    // Ein Jahr ohne Posts (nach dem Jahreswechsel zählt das neue Jahr).
    fame(s).postsThisYear = 0;
    expect(fameIncome(s, content, rng, s.character.age + 2)).toBe(0);
    expect(peekFame(s)!.deals.length).toBe(0);
  });

  it('pro Branche nur ein Vertrag', () => {
    let s = creator(500_000);
    const f = fame(s);
    f.offers = [{ brandId: 'federleicht', pay: 9000, years: 2 }, { brandId: 'nahtlos', pay: 8000, years: 1 }];
    f.offersAge = s.character.age;
    s = acceptSponsor(s, 'federleicht').state;
    const other = sponsorOffers(s).find((o) => o.brand.id === 'nahtlos')!;
    expect(other.eligible).toBe(false);
  });
});

describe('Ruhm: Momente', () => {
  it('jeder Moment hat gültige Standardantwort und Texte', () => {
    for (const m of [...FAME.moments, FAME.convicted]) {
      expect(m.options[m.defaultIndex], m.id).toBeDefined();
      expect(m.options[m.defaultIndex].adv, m.id).toBeUndefined();
      expect(m.text.length, m.id).toBeGreaterThan(0);
    }
    expect(fameMomentIds()).toContain('shitstorm');
  });

  it('Shitstorm: PR-Antwort nur mit PR-Berater, jede Antwort ist ein Skandal', () => {
    const s = creator(80_000);
    s.character.money = 500_000;
    const without = forceFameMoment(s, 'shitstorm');
    expect(famePrompt(without)!.options.some((o) => o.label.includes('PR'))).toBe(false);
    const withPr = forceFameMoment(hireAdvisor(s, content, 'pr', 2).state, 'shitstorm');
    expect(famePrompt(withPr)!.options.some((o) => o.label.includes('PR'))).toBe(true);
    const image = peekFame(without)!.image;
    const r = answerFamePrompt(without, famePrompt(without)!.defaultIndex);
    expect(famePrompt(r.state)).toBeNull();
    expect(hasFlag(r.state, 'skandal')).toBe(true);
    expect(peekFame(r.state)!.image).toBeLessThan(image);
  });

  it('gekaufte Follower: Aufräumen löscht die Bots', () => {
    let s = creator(30_000);
    s = fameAction(s, 'fake').state;
    expect(peekFame(s)!.accounts.pixly.fake).toBeGreaterThan(0);
    expect(fameActions(s).find((a) => a.id === 'fake')!.enabled).toBe(false);
    s = forceFameMoment(s, 'fake_aufgeflogen');
    s = answerFamePrompt(s, 0).state;
    expect(peekFame(s)!.accounts.pixly.fake).toBe(0);
  });

  it('eine Verurteilung macht Schlagzeilen, wenn man bekannt ist', () => {
    const s = creator(400_000);
    justice(s).stats.convictions = 1;
    yearFame(s, content, new Rng(4), s.character.age + 1);
    expect(famePrompt(s)?.kind).toBe('fame:schlagzeile');
  });

  it('unbeantwortet gilt beim nächsten Altern die Standardantwort', () => {
    let s = forceFameMoment(creator(200_000), 'talkshow');
    s = lifeAgeUp(s, catalog, content).state;
    const p = famePrompt(s);
    expect(p?.kind ?? '').not.toBe('fame:talkshow-offen');
    expect(s.character.log.some((e) => e.text.includes('🎙️'))).toBe(true);
  });
});

describe('Ruhm: Ereignis-Effekte und Bedingungen', () => {
  it('fame, followersPct und image wirken über Ereignisse', () => {
    const fx = lifeEffectHandlers(content);
    const cond = lifeConditionHandlers(content);
    const rng = new Rng(2);
    const s = creator(10_000);
    const before = fameScore(s);
    fx.fame(s, 10, rng);
    expect(fameScore(s)).toBeCloseTo(before + 10, 0);
    fx.followersPct(s, 50, rng);
    expect(peekFame(s)!.accounts.pixly.followers).toBe(15_000);
    fx.image(s, -20, rng);
    expect(peekFame(s)!.image).toBe(40);
    expect(cond.fame(s, { min: 30 })).toBe(true);
    expect(cond.fame(person(), { min: 1 })).toBe(false);
  });
});

describe('Ruhm: ein ganzes Leben', () => {
  it('läuft mit Posten, Verträgen und Momenten bis zum Tod durch', () => {
    let s = person(31, 13, 2000);
    const bot = new Rng(9);
    s = openAccount(s, 'klipp').state;
    s = openAccount(s, 'pixly').state;
    for (let i = 0; i < 120 && s.character.alive; i++) {
      for (const id of ['klipp', 'pixly']) {
        const opt = postOptions(s, id).filter((o) => o.eligible).sort((a, b) => b.quality - a.quality)[0];
        if (opt) s = postContent(s, id, opt.def.id).state;
      }
      for (const o of sponsorOffers(s)) if (o.eligible) s = acceptSponsor(s, o.brand.id).state;
      const p = famePrompt(s);
      if (p) s = answerFamePrompt(s, bot.int(0, p.options.length - 1)).state;
      s = lifeAgeUp(s, catalog, content).state;
      if (s.pendingEvent) s = { ...s, pendingEvent: null };
    }
    const f = peekFame(s)!;
    expect(f.posts).toBeGreaterThan(20);
    expect(f.peakFollowers).toBeGreaterThan(1000);
  }, 30_000);
});

describe('Ruhm: Erfolge', () => {
  it('Ruhm-Erfolge werden über die eigenen Metriken freigeschaltet', () => {
    let s = person();
    for (const id of ['pixly', 'klipp', 'streamhaus', 'plauder']) s = openAccount(s, id).state;
    const first = trackAchievements(s, content);
    expect(first).toContain('auf_sendung');
    expect(first).toContain('ueberall_zuhause');
    expect(first).not.toContain('gekaufte_liebe');
    const f = fame(s);
    f.fakeBought = 20_000;
    f.viral = 10;
    f.accounts.klipp.followers = 2_000_000;
    refreshFame(s, f);
    const second = trackAchievements(s, content);
    expect(second).toEqual(expect.arrayContaining(['gekaufte_liebe', 'algorithmus_liebling', 'millionenpublikum', 'promi']));
    expect(second).not.toContain('kinderstar');
  });
});

