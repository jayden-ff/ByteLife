import type { EventCatalog, GameState, Rng } from '../core';
import {
  acceptSponsor,
  answerFamePrompt,
  famePrompt,
  hobbyOptions,
  life,
  netWorth,
  openAccount,
  peekFame,
  postContent,
  postOptions,
  postsLeft,
  sponsorOffers,
  startHobby,
  startLife,
  totalFollowers,
  type LifeContent,
} from '../life';
import { playLife, quantile, share } from './simulate';

/*
 * Ruhm-Simulation: Bots, die neben dem normalen Leben Social Media machen.
 * "creator" postet jedes Jahr alles, was geht, auf zwei Plattformen und nimmt seriöse Werbeverträge an.
 * "gelegentlich" hat einen Account und postet ein- bis zweimal im Jahr.
 * "riskant" postet vor allem Steile Thesen und Clickbait und nimmt jeden Vertrag.
 */

export type FameBot = 'creator' | 'gelegentlich' | 'riskant';

export function fameHook(content: LifeContent, variant: FameBot) {
  return (s0: GameState, bot: Rng): GameState => {
    let s = s0;
    const try_ = (fn: () => GameState) => {
      try {
        s = fn();
      } catch {
        /* gerade nicht möglich */
      }
    };
    const age = s.character.age;
    if (age < 13 || !s.character.alive) return s;

    // Offene Entscheidung: meist die Antwort mit der besten Chance, sonst die Standardantwort.
    const p = famePrompt(s);
    if (p) {
      const scored = p.options.map((o, i) => ({ i, v: (o.chance ?? (i === p.defaultIndex ? 60 : 40)) + bot.next() * 20 }));
      const pick = variant === 'riskant' ? bot.int(0, p.options.length - 1) : scored.sort((a, b) => b.v - a.v)[0].i;
      try_(() => answerFamePrompt(s, pick).state);
    }

    const plats = variant === 'gelegentlich' ? ['pixly'] : variant === 'riskant' ? ['plauder', 'klipp'] : ['klipp', 'pixly'];
    for (const id of plats) if (!peekFame(s)?.accounts[id]) try_(() => openAccount(s, id).state);
    if (variant === 'creator' && age >= 13 && !(life(s).hobbies ?? []).some((h) => h.id === 'social_media') && bot.chance(0.5)) {
      const o = hobbyOptions(s, content).find((x) => x.hobby.id === 'social_media' && x.eligible);
      if (o) try_(() => startHobby(s, content, 'social_media').state);
    }

    let n = variant === 'gelegentlich' ? bot.int(0, 2) : postsLeft(s);
    for (let i = 0; i < n && postsLeft(s) > 0; i++) {
      const id = plats[i % plats.length];
      const opts = postOptions(s, id).filter((o) => o.eligible && (variant === 'riskant' || o.risk < 8));
      if (!opts.length) continue;
      const best = variant === 'riskant' && bot.chance(0.6)
        ? opts.sort((a, b) => b.risk - a.risk)[0]
        : opts.sort((a, b) => b.viral * 2 + b.quality - (a.viral * 2 + a.quality))[bot.chance(0.7) ? 0 : Math.min(opts.length - 1, bot.int(1, 3))];
      try_(() => postContent(s, id, best.def.id).state);
    }
    n = 0;

    for (const o of sponsorOffers(s)) {
      if (!o.eligible) continue;
      if (o.brand.dubious && variant !== 'riskant' && bot.chance(0.8)) continue;
      try_(() => acceptSponsor(s, o.brand.id).state);
    }
    return s;
  };
}

export interface FameLifeStats {
  seed: number;
  peakFollowers: number;
  peakFame: number;
  earned: number;
  viral: number;
  scandals: number;
  deals: number;
  netWorth: number;
  followersAt30: number;
}

export function playFameLife(seed: number, catalog: EventCatalog, content: LifeContent, variant: FameBot): FameLifeStats {
  let at30 = 0;
  const hook = fameHook(content, variant);
  const { state } = playLife(seed, catalog, content, 'aktiv', startLife(content, { seed }), (s, bot) => {
    const next = hook(s, bot);
    if (next.character.age === 30) at30 = totalFollowers(peekFame(next));
    return next;
  });
  const f = peekFame(state);
  return {
    seed,
    peakFollowers: f?.peakFollowers ?? 0,
    peakFame: f?.peakFame ?? 0,
    earned: f?.earned ?? 0,
    viral: f?.viral ?? 0,
    scandals: f?.scandals ?? 0,
    deals: f?.dealsTotal ?? 0,
    netWorth: netWorth(state),
    followersAt30: at30,
  };
}

export function runFameSimulation(n: number, catalog: EventCatalog, content: LifeContent, variant: FameBot, firstSeed = 1) {
  const lives = Array.from({ length: n }, (_, i) => playFameLife(firstSeed + i, catalog, content, variant));
  const pct = (v: number) => Math.round(v * 1000) / 10;
  return {
    n,
    variant,
    reached10k: pct(share(lives.map((l) => l.peakFollowers >= 10_000))),
    reached100k: pct(share(lives.map((l) => l.peakFollowers >= 100_000))),
    reached1m: pct(share(lives.map((l) => l.peakFollowers >= 1_000_000))),
    reached10m: pct(share(lives.map((l) => l.peakFollowers >= 10_000_000))),
    promi: pct(share(lives.map((l) => l.peakFame >= 60))),
    star: pct(share(lives.map((l) => l.peakFame >= 75))),
    superstar: pct(share(lives.map((l) => l.peakFame >= 88))),
    followersAt30P50: Math.round(quantile(lives.map((l) => l.followersAt30), 0.5)),
    followersAt30P90: Math.round(quantile(lives.map((l) => l.followersAt30), 0.9)),
    peakFollowersP50: Math.round(quantile(lives.map((l) => l.peakFollowers), 0.5)),
    peakFollowersP90: Math.round(quantile(lives.map((l) => l.peakFollowers), 0.9)),
    earnedP50: Math.round(quantile(lives.map((l) => l.earned), 0.5)),
    earnedP90: Math.round(quantile(lives.map((l) => l.earned), 0.9)),
    viralMean: Math.round((lives.reduce((s, l) => s + l.viral, 0) / n) * 10) / 10,
    scandalsMean: Math.round((lives.reduce((s, l) => s + l.scandals, 0) / n) * 10) / 10,
    dealsMean: Math.round((lives.reduce((s, l) => s + l.deals, 0) / n) * 10) / 10,
    netWorthP50: Math.round(quantile(lives.map((l) => l.netWorth), 0.5)),
    netWorthP90: Math.round(quantile(lives.map((l) => l.netWorth), 0.9)),
    millionaires: pct(share(lives.map((l) => l.netWorth >= 1_000_000))),
  };
}
