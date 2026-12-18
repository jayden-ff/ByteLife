import type { EventCatalog, GameState, Rng } from '../core';
import {
  acceptSportOffer,
  applyMilitary,
  autoScene,
  hasFlag,
  life,
  MILITARY_BRANCHES,
  militaryAction,
  militaryActions,
  militaryData,
  militaryEntries,
  netWorth,
  sportAction,
  sportActions,
  sportData,
  sportOptions,
  startLife,
  startTryout,
  type LifeContent,
} from '../life';
import { playLife, quantile, share } from './simulate';

/*
 * Bots für Sport- und Militärkarriere: Sie versuchen es gezielt (Probetraining ab 6, Bewerbung ab 17)
 * und spielen danach wie ein durchschnittlicher Spieler. So lässt sich prüfen, ob diese Wege zu
 * realistischen Ergebnissen führen und die Geld-Balance nicht sprengen.
 */

function runner(s0: GameState, content: LifeContent, bot: Rng) {
  let s = s0;
  const try_ = (fn: () => GameState) => {
    try {
      s = fn();
    } catch {
      /* gerade nicht möglich */
    }
  };
  const scene = () => {
    for (let i = 0; i < 3 && life(s).scene; i++) try_(() => autoScene(s, content, bot.chance(0.5) ? 'best' : 'random', (n) => bot.int(0, n - 1)));
  };
  return { get: () => s, try_, scene };
}

export function sportHook(content: LifeContent) {
  return (s0: GameState, bot: Rng): GameState => {
    const r = runner(s0, content, bot);
    const s = r.get();
    if (!s.character.alive) return s;
    const sp = sportData(s);
    if (!sp || (sp.stage === 'amateur' && !sp.everPro)) {
      const opts = sportOptions(s).filter((o) => o.eligible).sort((a, b) => b.chance - a.chance);
      if (opts.length && (!sp || bot.chance(0.5))) {
        r.try_(() => startTryout(r.get(), content, opts[0].def.id).state);
        r.scene();
      }
    }
    const now = sportData(r.get());
    if (now && now.stage !== 'ende') {
      const best = [...now.offers].sort((a, b) => b.salary - a.salary)[0];
      if (best) r.try_(() => acceptSportOffer(r.get(), content, best.id).state);
      const acts = sportActions(r.get()).filter((a) => a.enabled && ['extra', 'physio', 'mental', 'internat'].includes(a.id));
      for (const a of acts) if (bot.chance(0.6)) r.try_(() => sportAction(r.get(), content, a.id).state);
    }
    return r.get();
  };
}

export function militaryHook(content: LifeContent) {
  return (s0: GameState, bot: Rng): GameState => {
    const r = runner(s0, content, bot);
    const s = r.get();
    if (!s.character.alive || s.character.age < 17) return s;
    const ml = militaryData(s);
    if (!ml || (ml.status === 'ende' && s.character.age < 26 && !life(s).job)) {
      const entries = militaryEntries(s).filter((e) => e.eligible);
      const pick = entries.find((e) => e.track.id === 'offizier') ?? entries.find((e) => e.track.id === 'unteroffizier') ?? entries[0];
      if (pick) {
        const branches = MILITARY_BRANCHES.filter((b) => !b.hidden);
        r.try_(() => applyMilitary(r.get(), content, pick.track.id, bot.pick(branches).id).state);
        r.scene();
      }
      return r.get();
    }
    if (ml.status !== 'aktiv') return s;
    for (const a of militaryActions(s).filter((x) => x.enabled)) {
      if (a.id === 'entlassung') continue;
      if (a.id === 'einsatz' && !bot.chance(0.4)) continue;
      if (a.id === 'spezial' && !bot.chance(0.2)) continue;
      if (a.id.startsWith('lehrgang:') && !bot.chance(0.7)) continue;
      r.try_(() => militaryAction(r.get(), content, a.id).state);
      r.scene();
    }
    return r.get();
  };
}

export interface CareerLife {
  seed: number;
  age: number;
  netWorth: number;
  cause: string;
  everPro: boolean;
  peakTier: number;
  titles: number;
  national: boolean;
  served: boolean;
  officer: boolean;
  general: boolean;
  missions: number;
  medals: number;
  kia: boolean;
}

export function playCareer(seed: number, catalog: EventCatalog, content: LifeContent, kind: 'sport' | 'militaer', countryId = 'DE'): CareerLife {
  const start = startLife(content, { seed, countryId, appearance: { gender: seed % 2 ? 'male' : 'female' } });
  const hook = kind === 'sport' ? sportHook(content) : militaryHook(content);
  const { state } = playLife(seed, catalog, content, 'aktiv', start, hook);
  const sp = sportData(state);
  const ml = militaryData(state);
  return {
    seed,
    age: state.character.age,
    netWorth: netWorth(state),
    cause: state.character.causeOfDeath ?? '?',
    everPro: !!sp?.everPro,
    peakTier: sp?.peakTier ?? 0,
    titles: sp?.titles.length ?? 0,
    national: hasFlag(state, 'sport_nationalteam'),
    served: !!ml,
    officer: hasFlag(state, 'offizier'),
    general: hasFlag(state, 'general'),
    missions: ml?.missions.length ?? 0,
    medals: ml?.medals.length ?? 0,
    kia: (state.character.causeOfDeath ?? '').includes('Einsatz'),
  };
}

export function careerReport(lives: CareerLife[]) {
  return {
    n: lives.length,
    medianAge: quantile(lives.map((l) => l.age), 0.5),
    medianNetWorth: Math.round(quantile(lives.map((l) => l.netWorth), 0.5)),
    millionaires: share(lives.map((l) => l.netWorth >= 1_000_000)),
    everPro: share(lives.map((l) => l.everPro)),
    topLeague: share(lives.map((l) => l.peakTier >= 3)),
    national: share(lives.map((l) => l.national)),
    titles: quantile(lives.filter((l) => l.everPro).map((l) => l.titles), 0.5),
    served: share(lives.map((l) => l.served)),
    officers: share(lives.map((l) => l.officer)),
    generals: share(lives.map((l) => l.general)),
    missions: quantile(lives.filter((l) => l.served).map((l) => l.missions), 0.5),
    medals: quantile(lives.filter((l) => l.served).map((l) => l.medals), 0.5),
    killedInAction: share(lives.map((l) => l.kia)),
  };
}
