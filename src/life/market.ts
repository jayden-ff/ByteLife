import type { GameState, Rng } from '../core';
import type { InvestmentDef } from './assets';
import { gauss, normCdf, percent } from './random';
import { life } from './util';
import { tr } from '../i18n';

/*
 * Finanzmarkt: Marktphasen, Jahresrenditen je Anlage, Schlagzeilen.
 *
 * Modell (bewusst einfach, aber mit echten Mustern):
 * - Die Börse ist jedes Jahr in einer Phase: Normal, Aufschwung, Abschwung, Crash oder Erholung.
 *   Die Phase wechselt nach einer festen Übergangstabelle (Markow-Kette). Crashs kommen im Schnitt etwa
 *   alle 12 bis 15 Jahre, oft nach einem Aufschwung, und danach meist eine Erholung.
 * - Jede Phase hat eine typische Marktrendite (real, nach Inflation). Über ein langes Leben ergibt das im
 *   Schnitt etwa 5 % pro Jahr wie ein weltweiter Aktienindex, mit realistischen Einbrüchen um 30 bis 50 %.
 * - Eine Anlage bewegt sich mit dem Markt: Rendite = mean + beta * (Markt - Marktschnitt) + idio * Zufall.
 *   beta > 1 heißt stärker als der Markt (Banken, Technik, Krypto), negativ heißt gegenläufig (Gold, Anleihen).
 * - Einzelaktien haben selten Sprünge (Übernahme, Skandal), die Froschmünze selten eine Verfünffachung
 *   (Erwartungswert trotzdem klar negativ, wie bei echten Meme-Coins).
 * - Immobilienpreise folgen dem Markt abgeschwächt.
 * Die Zahlen sind keine Prognose, sondern sollen sich wie echte Märkte anfühlen.
 */

export type Phase = 'normal' | 'boom' | 'abschwung' | 'crash' | 'erholung';

export interface PhaseDef {
  label: string;
  emoji: string;
  /** Marktrendite in dieser Phase (Mittel und Schwankung). */
  mean: number;
  sd: number;
  /** Übergangswahrscheinlichkeiten ins nächste Jahr (Rest: Phase bleibt). */
  next: Partial<Record<Phase, number>>;
  hint: string;
}

export const PHASES: Record<Phase, PhaseDef> = {
  normal: { label: tr`Ruhige Börse`, emoji: '🌤️', mean: 0.06, sd: 0.08, next: { boom: 0.2, abschwung: 0.14, crash: 0.04 }, hint: tr`Die Kurse steigen gemächlich.` },
  boom: { label: tr`Aufschwung`, emoji: '🐂', mean: 0.16, sd: 0.08, next: { normal: 0.3, abschwung: 0.12, crash: 0.1 }, hint: tr`Alle verdienen, alle sind euphorisch. Blasen platzen irgendwann.` },
  abschwung: { label: tr`Abschwung`, emoji: '🐻', mean: -0.08, sd: 0.08, next: { crash: 0.2, erholung: 0.35, normal: 0.1 }, hint: tr`Die Wirtschaft schwächelt, die Kurse bröckeln.` },
  crash: { label: tr`Börsencrash`, emoji: '💥', mean: -0.3, sd: 0.1, next: { erholung: 0.7, abschwung: 0.2 }, hint: tr`Panik an der Börse. Wer jetzt verkauft, macht Verluste endgültig.` },
  erholung: { label: tr`Erholung`, emoji: '🌱', mean: 0.18, sd: 0.1, next: { normal: 0.5, boom: 0.2 }, hint: tr`Nach dem Tief geht es wieder aufwärts.` },
};

export const PHASE_IDS = Object.keys(PHASES) as Phase[];

/** Übergangswahrscheinlichkeiten einer Phase inklusive "bleibt". */
export function phaseTransitions(from: Phase): Record<Phase, number> {
  const out = Object.fromEntries(PHASE_IDS.map((p) => [p, PHASES[from].next[p] ?? 0])) as Record<Phase, number>;
  out[from] = 1 - PHASE_IDS.filter((p) => p !== from).reduce((s, p) => s + out[p], 0);
  return out;
}

/** Langfristige Anteile der Phasen (stationäre Verteilung der Markow-Kette). */
export const STATIONARY: Record<Phase, number> = (() => {
  let dist = Object.fromEntries(PHASE_IDS.map((p) => [p, 1 / PHASE_IDS.length])) as Record<Phase, number>;
  for (let i = 0; i < 500; i++) {
    const next = Object.fromEntries(PHASE_IDS.map((p) => [p, 0])) as Record<Phase, number>;
    for (const from of PHASE_IDS) {
      const t = phaseTransitions(from);
      for (const to of PHASE_IDS) next[to] += dist[from] * t[to];
    }
    dist = next;
  }
  return dist;
})();

/** Langfristige mittlere Marktrendite und ihre Gesamtschwankung (inklusive Phasenwechsel). */
export const MARKET_MEAN = PHASE_IDS.reduce((s, p) => s + STATIONARY[p] * PHASES[p].mean, 0);
export const MARKET_SD = Math.sqrt(PHASE_IDS.reduce((s, p) => s + STATIONARY[p] * (PHASES[p].sd ** 2 + (PHASES[p].mean - MARKET_MEAN) ** 2), 0));

export interface MarketData {
  phase: Phase;
  /** Wie viele Jahre die Phase schon läuft. */
  phaseYears: number;
  /** Aktienindex, startet bei 100. */
  index: number;
  /** Indexstand je Lebensjahr ab 18: [Alter, Index]. */
  indexHistory: [number, number][];
  /** Rendite des letzten Jahres je Anlage-Id (Anteil, 0.1 = +10 %). */
  lastReturns: Record<string, number>;
  /** Marktrendite des letzten Jahres. */
  lastMarket: number;
  headline?: string;
  /** Sparplan: fließt jedes Jahr automatisch in eine Anlage. */
  plan?: { id: string; amount: number } | null;
  /** Steuerfreibetrag, der dieses Jahr schon genutzt ist. */
  allowanceUsed: number;
  /** Offene Entscheidung (siehe prompts.ts). */
  prompt: import('./prompts').MarketPrompt | null;
  /** Alter, in dem eine Entscheidungsart zuletzt kam. */
  promptAges?: Record<string, number>;
  /** Wie oft jede Geld-Entscheidung schon kam (Wiederholungsschutz). */
  promptCounts?: Record<string, number>;
  /** Spätere Auszahlungen, z. B. aus einer Startup-Beteiligung. */
  pending: { atAge: number; amount: number; text: string; lossText?: string }[];
}

export function market(state: GameState): MarketData {
  const l = life(state) as { market?: MarketData };
  l.market ??= { phase: 'normal', phaseYears: 0, index: 100, indexHistory: [], lastReturns: {}, lastMarket: 0, allowanceUsed: 0, prompt: null, pending: [] };
  return l.market;
}

/** Ohne Anlegen des Marktzustands lesen (für die Anzeige). */
export function peekMarket(state: GameState): MarketData | undefined {
  return (state.extra.life as { market?: MarketData } | undefined)?.market;
}

const HEADLINES: Record<Phase, string[]> = {
  normal: [tr`Börse ohne große Überraschungen.`, tr`Analysten erwarten ein solides Jahr.`, tr`Zinsen bleiben stabil, Anleger entspannt.`],
  boom: [tr`Rekordhoch an der Börse!`, tr`Technikwerte ziehen alles nach oben.`, tr`Dein Nachbar erzählt plötzlich von Aktien.`, tr`Jeder Taxifahrer hat einen Börsentipp.`],
  abschwung: [tr`Konjunktur kühlt ab, Firmen sparen.`, tr`Zinsen steigen, Kurse fallen.`, tr`Erste Firmen melden Kurzarbeit.`],
  crash: [tr`Börsencrash! Panikverkäufe weltweit.`, tr`Eine Großbank wankt, die Kurse stürzen.`, tr`Der schwärzeste Börsentag seit Jahren.`],
  erholung: [tr`Die Börse erholt sich schneller als gedacht.`, tr`Schnäppchenjäger kaufen wieder.`, tr`Die Notenbank senkt die Zinsen, Kurse springen.`],
};

/** Einmal im Jahr: Phase würfeln, Marktrendite und Rendite jeder Anlage bestimmen. Verändert state direkt. */
export function yearMarket(state: GameState, investments: InvestmentDef[], rng: Rng, age: number) {
  const m = market(state);
  m.allowanceUsed = 0;
  const t = phaseTransitions(m.phase);
  const next = PHASE_IDS[rng.weightedIndex(PHASE_IDS.map((p) => t[p]))] ?? m.phase;
  m.phaseYears = next === m.phase ? m.phaseYears + 1 : 0;
  m.phase = next;
  const def = PHASES[next];
  const r = Math.max(-0.6, def.mean + def.sd * gauss(rng));
  m.lastMarket = r;
  m.index = Math.round(m.index * (1 + r) * 10) / 10;
  if (age >= 18) {
    m.indexHistory.push([age, m.index]);
    if (m.indexHistory.length > 110) m.indexHistory.shift();
  }
  m.headline = m.phaseYears === 0 || rng.chance(0.3) ? rng.pick(HEADLINES[next]) : undefined;

  m.lastReturns = {};
  for (const inv of investments) m.lastReturns[inv.id] = assetReturn(inv, r, rng);
}

/** Rendite einer Anlage in einem Jahr mit Marktrendite r. */
export function assetReturn(inv: InvestmentDef, r: number, rng: Rng): number {
  let x = inv.mean + inv.beta * (r - MARKET_MEAN) + inv.idio * gauss(rng);
  if (inv.kind === 'stock' && rng.chance(0.04)) x += rng.chance(0.5) ? 0.5 : -0.45;
  if (inv.id === 'memecoin' && rng.chance(0.02)) x += 4;
  return Math.max(-0.95, x);
}

/** Wertentwicklung einer Immobilie im Jahr (real). */
export function homeReturn(state: GameState, rng: Rng): number {
  const r = peekMarket(state)?.lastMarket ?? MARKET_MEAN;
  return 0.008 + 0.25 * (r - MARKET_MEAN) + 0.04 * gauss(rng);
}

// ---------------------------------------------------------------------------
// Wahrscheinlichkeiten zum Anzeigen (verständlich statt nerdig)

export interface AssetOdds {
  /** Chance, nach einem Jahr im Plus zu sein (Prozent). */
  gain1: number;
  /** Chance, nach zehn Jahren im Plus zu sein (Prozent). */
  gain10: number;
  /** Ein schlechtes Jahr (etwa 1 von 10): Rendite in Prozent. */
  badYear: number;
  /** Ein gutes Jahr (etwa 1 von 10): Rendite in Prozent. */
  goodYear: number;
  /** Risiko auf einer Skala von 1 bis 5. */
  risk: 1 | 2 | 3 | 4 | 5;
}

export function assetVolatility(inv: InvestmentDef): number {
  return Math.sqrt((inv.beta * MARKET_SD) ** 2 + inv.idio ** 2);
}

/** Chancen einer Anlage. Mit Phase wird das nächste Jahr aus der aktuellen Marktlage geschätzt. */
export function assetOdds(inv: InvestmentDef, phase?: Phase): AssetOdds {
  const sd = assetVolatility(inv);
  let mean1 = inv.mean;
  let sd1 = sd;
  if (phase) {
    const t = phaseTransitions(phase);
    const mMean = PHASE_IDS.reduce((s, p) => s + t[p] * PHASES[p].mean, 0);
    const mVar = PHASE_IDS.reduce((s, p) => s + t[p] * (PHASES[p].sd ** 2 + (PHASES[p].mean - mMean) ** 2), 0);
    mean1 = inv.mean + inv.beta * (mMean - MARKET_MEAN);
    sd1 = Math.sqrt(inv.beta ** 2 * mVar + inv.idio ** 2);
  }
  // Mit Kosten: Kaufgebühr einmalig; die Steuer ignorieren wir hier.
  const fee = inv.buyFee ?? 0;
  const gain1 = sd1 < 1e-6 ? (mean1 - fee > 0 ? 1 : 0) : normCdf((mean1 - fee) / sd1);
  // Für zehn Jahre mit logarithmischer Rendite (Volatilität kostet Rendite).
  const mu = Math.log(1 + inv.mean) - sd * sd / 2;
  const gain10 = sd < 1e-6 ? (mu > 0 ? 1 : 0) : normCdf((10 * mu - fee) / (sd * Math.sqrt(10)));
  const risk = sd < 0.03 ? 1 : sd < 0.1 ? 2 : sd < 0.22 ? 3 : sd < 0.45 ? 4 : 5;
  return {
    gain1: percent(gain1),
    gain10: percent(gain10),
    badYear: Math.max(-95, Math.round((mean1 - 1.28 * sd1) * 100)),
    goodYear: Math.round((mean1 + 1.28 * sd1) * 100),
    risk,
  };
}

/** Wie es nächstes Jahr an der Börse weitergeht, als Wahrscheinlichkeiten je Phase (nur Phasen ab 5 %). */
export function phaseOutlook(phase: Phase): { phase: Phase; percent: number }[] {
  const t = phaseTransitions(phase);
  return PHASE_IDS.map((p) => ({ phase: p, percent: Math.round(t[p] * 100) }))
    .filter((x) => x.percent >= 5)
    .sort((a, b) => b.percent - a.percent);
}
