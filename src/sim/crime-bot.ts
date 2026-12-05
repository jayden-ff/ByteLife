import type { Rng, GameState } from '../core';
import {
  caseActions,
  chooseFaction,
  commitCrime,
  crimeOdds,
  crimeOptions,
  currentScene,
  doCaseAction,
  doPrisonAction,
  hasFlag,
  hireLawyer,
  joinOrg,
  lawyerOptions,
  life,
  orgOptions,
  paroleOption,
  prisonActions,
  startEscape,
  startParole,
  type LifeContent,
} from '../life';

/*
 * Spielweise "kriminell" für die Balance-Simulation: ab 14 jedes Jahr eine Tat, meist die mit der besten
 * erwarteten Beute, mit Planung, wenn bezahlbar. Tritt Organisationen bei, taucht bei hoher Beweislage unter,
 * nimmt sich einen Anwalt und nutzt in Haft alle Möglichkeiten.
 */
export function crimeYear(s: GameState, content: LifeContent, bot: Rng, scene: (st: GameState) => GameState): GameState {
  const run = (fn: () => GameState) => {
    try {
      s = fn();
      for (let i = 0; i < 3 && currentScene(s); i++) s = scene(s);
    } catch {
      /* gerade nicht möglich */
    }
  };
  const age = s.character.age;

  if (hasFlag(s, 'inHaft')) {
    for (const a of prisonActions(s).filter((x) => x.eligible && x.action.id !== 'vorbereiten')) if (bot.chance(0.7)) run(() => doPrisonAction(s, a.action.id).state);
    if (!life(s).justice?.prison?.faction && bot.chance(0.5)) run(() => chooseFaction(s, content, bot.pick(['hof', 'basar', 'leise'])).state);
    if (paroleOption(s).eligible) run(() => startParole(s, content).state);
    else if (hasFlag(s, 'inHaft') && bot.chance(0.15)) {
      const prep = life(s).justice?.prison?.prep ?? 0;
      if (prep >= 2 && bot.chance(0.5)) run(() => startEscape(s, content).state);
      else run(() => doPrisonAction(s, 'vorbereiten').state);
    }
    return s;
  }

  // Ermittlungen: Anwalt, Spuren, Untertauchen.
  const j = life(s).justice;
  const maxEv = Math.max(0, ...(j?.cases ?? []).map((c) => c.evidence));
  if (maxEv > 0) {
    const law = lawyerOptions(s).find((o) => o.eligible && o.fee * 3 < s.character.money);
    if (law) run(() => hireLawyer(s, law.tier).state);
    if (maxEv >= 40 && s.character.stats.smarts >= 50) run(() => doCaseAction(s, content, 'vernichten').state);
    if (maxEv >= 70 && bot.chance(0.25) && caseActions(s).find((a) => a.id === 'absetzen')?.eligible) run(() => doCaseAction(s, content, 'absetzen').state);
    else if (maxEv >= 50 && caseActions(s).find((a) => a.id === 'untertauchen')?.eligible) run(() => doCaseAction(s, content, 'untertauchen').state);
  }

  if (age >= 18 && !life(s).justice?.org && bot.chance(0.4)) {
    const org = orgOptions(s, content).find((o) => o.eligible);
    if (org) run(() => joinOrg(s, content, org.org.id).state);
  }

  if (age < 14 || bot.chance(0.15)) return s;
  const opts = crimeOptions(s, content).filter((o) => o.eligible);
  if (!opts.length) return s;
  const scored = opts.map((o) => {
    const odds = crimeOdds(s, content, o.crime.id);
    return { o, ev: odds.success * (odds.loot[0] + odds.loot[1]) / 2 };
  });
  scored.sort((a, b) => b.ev - a.ev);
  const pick = bot.chance(0.6) ? scored[0].o : bot.pick(opts);
  const plan = {
    approach: bot.pick(['vorsichtig', 'normal', 'normal', 'riskant'] as const),
    scout: true,
    gear: bot.chance(0.5),
    crew: bot.chance(0.5),
  };
  const cost = crimeOdds(s, content, pick.crime.id, plan).cost;
  if (cost > s.character.money * 0.3) {
    plan.scout = false;
    plan.gear = false;
  }
  run(() => commitCrime(s, content, pick.crime.id, { trial: true, plan }).state);
  return s;
}
