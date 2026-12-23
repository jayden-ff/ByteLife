import type { EventCatalog, GameState, Rng } from '../core';
import {
  answerPoliticsPrompt,
  autoScene,
  campaignAction,
  campaignActions,
  declareCandidacy,
  joinParty,
  life,
  netWorth,
  officeOptions,
  partyOptions,
  politics,
  politicsAction,
  politicsActions,
  politicsPrompt,
  polContent,
  startLife,
  type LifeContent,
} from '../life';
import { poolIndex, visibleIndex } from '../life/prompts';
import { playLife, quantile, share } from './simulate';

/*
 * Politik-Simulation: Bots, die mit 18 in eine Partei eintreten und Karriere machen wollen.
 * "ehrlich" lehnt jede Bestechung ab, "korrupt" nimmt die Hälfte der Angebote an und kauft Stimmen.
 */

export type PolBot = 'ehrlich' | 'korrupt';

export function politicsHook(content: LifeContent, variant: PolBot) {
  return (s0: GameState, bot: Rng): GameState => {
    let s = s0;
    const try_ = (fn: () => GameState) => {
      try {
        s = fn();
      } catch {
        /* gerade nicht möglich */
      }
    };
    const scene = (st: GameState) => autoScene(st, content, bot.chance(0.5) ? 'best' : 'random', (n) => bot.int(0, n - 1));
    const age = s.character.age;
    if (age < 18 || !s.character.alive) return s;

    // Offene Entscheidung: möglichst beliebt und parteitreu, Bestechung je nach Bot.
    const prompt = politicsPrompt(s);
    if (prompt) {
      let index = prompt.defaultIndex;
      if (prompt.kind.startsWith('issue:') || prompt.kind.startsWith('scandal:')) {
        const id = prompt.kind.split(':')[1];
        const list = prompt.kind.startsWith('issue:') ? polContent(content).issues : polContent(content).scandals;
        const def = list.find((i) => i.id === id);
        if (def) {
          const score = prompt.options.map((_, i) => def.options[poolIndex(prompt, i)]).map((o) => (o.approval ?? 0) + (o.partyRank ?? 0) * 0.5 - (o.resign ? 20 : 0) + bot.next() * 3);
          index = score.indexOf(Math.max(...score));
        }
      } else if (prompt.kind.startsWith('offer:')) {
        const def = polContent(content).offers.find((i) => i.id === prompt.kind.split(':')[1]);
        const shown = prompt.options.map((_, i) => def!.options[poolIndex(prompt, i)]);
        const take = shown.findIndex((o) => o.take || o.takeFunds);
        const refuse = shown.findIndex((o) => !o.take && !o.takeFunds && !o.fundsShare);
        index = variant === 'korrupt' && take >= 0 && bot.chance(0.5) ? take : Math.max(0, refuse);
      } else if (prompt.kind === 'ernennung' || prompt.kind === 'koalition' || prompt.kind === 'ermittlung') index = Math.max(0, visibleIndex(prompt, 0));
      try_(() => answerPoliticsPrompt(s, content, index).state);
      if (life(s).scene) try_(() => scene(s));
    }

    const p = politics(s);
    if (!p?.party) {
      if (!p || age - (p.joinedAge ?? 0) >= 2) {
        const opts = partyOptions(s, content).slice(0, 3);
        if (opts.length) try_(() => joinParty(s, content, bot.pick(opts).party.id).state);
      }
      return s;
    }

    for (const a of politicsActions(s, content).filter((x) => x.enabled)) {
      if (a.id === 'interview' && bot.chance(0.5)) continue;
      try_(() => politicsAction(s, content, a.id).state);
      if (life(s).scene) try_(() => scene(s));
    }

    // Kandidieren: das höchste Amt mit brauchbarer Chance.
    if (!politics(s)!.campaign) {
      const open = officeOptions(s, content).filter((o) => o.status === 'open' && (o.odds?.chance ?? 0) * (o.primary ?? 1) >= 0.15);
      const best = open.sort((a, b) => b.def.rank - a.def.rank || (b.odds?.chance ?? 0) - (a.odds?.chance ?? 0))[0];
      if (best) try_(() => declareCandidacy(s, content, best.def.id).state);
    }
    // Wahlkampf
    if (politics(s)?.campaign) {
      const acts = campaignActions(s, content).filter((a) => a.enabled);
      const budget = acts.filter((a) => a.id.startsWith('budget') && (a.cost ?? 0) <= Math.max(0, s.character.money) * 0.3 + (politics(s)?.funds ?? 0)).pop();
      if (budget) try_(() => campaignAction(s, content, budget.id).state);
      for (const a of acts.filter((x) => ['tuer', 'social', 'promi', 'debatte'].includes(x.id) || (variant === 'korrupt' && x.id === 'stimmenkauf' && bot.chance(0.4)))) {
        try_(() => campaignAction(s, content, a.id).state);
        if (life(s).scene) try_(() => scene(s));
      }
    }
    return s;
  };
}

export interface PolLifeStats {
  seed: number;
  age: number;
  offices: string[];
  topRank: number;
  firstOfficeAge: number | null;
  elections: number;
  wins: number;
  laws: number;
  netWorth: number;
  prison: boolean;
  bribes: number;
}

const RANKS: Record<string, number> = { gemeinderat: 1, buergermeister: 2, landtag: 2, parlament: 3, landeschef: 4, senat: 4, minister: 5, regierungschef: 6, praesident: 7 };

const COUNTRIES = ['DE', 'DE', 'AT', 'CH', 'US', 'GB', 'FR', 'IT', 'ES', 'NL', 'PL', 'TR'];

export function playPoliticalLife(seed: number, catalog: EventCatalog, content: LifeContent, variant: PolBot = 'ehrlich'): { state: GameState; stats: PolLifeStats } {
  const start = startLife(content, { seed, countryId: COUNTRIES[seed % COUNTRIES.length] });
  const { state } = playLife(seed, catalog, content, 'aktiv', start, politicsHook(content, variant));
  const p = politics(state);
  const recs = [...(p?.history ?? []), ...(p?.office ? [{ id: p.office.id, fromAge: p.office.sinceAge }] : [])];
  const offices = [...new Set(recs.map((r) => r.id))];
  return {
    state,
    stats: {
      seed,
      age: state.character.age,
      offices,
      topRank: Math.max(0, ...offices.map((o) => RANKS[o] ?? 0)),
      firstOfficeAge: recs.length ? Math.min(...recs.map((r) => r.fromAge)) : null,
      elections: p?.elections ?? 0,
      wins: p?.wins ?? 0,
      laws: p?.laws.length ?? 0,
      netWorth: netWorth(state),
      prison: (life(state).vars?.haftGesamt ?? 0) > 0,
      bribes: p?.bribes ?? 0,
    },
  };
}

export function runPoliticsSimulation(n: number, catalog: EventCatalog, content: LifeContent, variant: PolBot = 'ehrlich', firstSeed = 1) {
  const lives = Array.from({ length: n }, (_, i) => playPoliticalLife(firstSeed + i, catalog, content, variant).stats);
  const reached = (id: string) => share(lives.map((l) => l.offices.includes(id)));
  return {
    n,
    variant,
    anyOffice: share(lives.map((l) => l.offices.length > 0)),
    reached: Object.fromEntries(Object.keys(RANKS).map((id) => [id, Math.round(reached(id) * 1000) / 10])),
    medianFirstOfficeAge: quantile(lives.filter((l) => l.firstOfficeAge !== null).map((l) => l.firstOfficeAge!), 0.5),
    medianElections: quantile(lives.map((l) => l.elections), 0.5),
    winRate: Math.round((lives.reduce((s, l) => s + l.wins, 0) / Math.max(1, lives.reduce((s, l) => s + l.elections, 0))) * 100),
    medianLaws: quantile(lives.map((l) => l.laws), 0.5),
    medianNetWorth: Math.round(quantile(lives.map((l) => l.netWorth), 0.5)),
    p90NetWorth: Math.round(quantile(lives.map((l) => l.netWorth), 0.9)),
    prison: Math.round(share(lives.map((l) => l.prison)) * 1000) / 10,
    bribes: Math.round((lives.reduce((s, l) => s + l.bribes, 0) / n) * 10) / 10,
    medianAge: quantile(lives.map((l) => l.age), 0.5),
  };
}
