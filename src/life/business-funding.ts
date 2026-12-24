import type { GameState, Rng } from '../core';
import { businessDef, currentBusiness, GAIN_TAX, localFactors, valuationOf, type Business, type RoundDef } from './business';
import { applyRound, firmPitchBonus, pctText, rounds } from './business-finance';
import { applyEffects } from './business-events';
import { FUNDS, hasClause, modsOf, type ClauseId, type Fund } from './business-data';
import { firmMove, runMove, timesDone, type FirmMove } from './business-moves';
import { living } from './people';
import { percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, formatMoney, life, niceMoney, setFlag } from './util';
import { tr } from '../i18n';

/*
 * Investoren: Term Sheets verhandeln, andere Geldquellen, Beirat und Börse.
 *
 * - Ein guter Pitch (Szene) bringt noch kein Geld, sondern ein bis vier Term Sheets (`talks`). Jeder Fonds (firma.json) hat
 *   eigene Bewertung, Klauseln, Geduld und eine Hilfe. Verhandeln geht beliebig oft, aber jedes Nein kostet Geduld, und
 *   ohne Geduld steht der Fonds auf. Bis zum Jahreswechsel muss eines unterschrieben sein.
 * - Klauseln wirken wirklich: beim Verkauf (saleShare), bei großen Schritten (vetoBlock), in neuen Runden (applyRound),
 *   beim Gehalt (ownerSalary) und im Beirat (yearBoard).
 * - Beirat: Vertrauen 0 bis 100. Investoren erwarten Wachstum (growthGoal), in der Bauphase geschaffte Etappen.
 *   Unter 25 ohne eigene Mehrheit kommt es zur Abstimmung über dich (Ereignis beirat_misstrauen).
 */

export interface TermSheet {
  id: string;
  fund: string;
  /** Bewertung vor dem Geld, Betrag und Anteil der Investoren danach. */
  pre: number;
  amount: number;
  clauses: ClauseId[];
  patience: number;
  /** Schon mehr Geld verlangt. */
  more?: boolean;
  last?: string;
}
export interface FundingTalks {
  round: string;
  perf: number;
  age: number;
  sheets: TermSheet[];
}

export const fundOf = (id: string): Fund => FUNDS.find((f) => f.id === id) ?? FUNDS[0];
export const sheetShare = (s: TermSheet): number => s.amount / (s.pre + s.amount);

/** Nach einem gelungenen Pitch: Fonds legen Angebote auf den Tisch. Verändert b. Der erste Fonds saß im Raum. */
export function openTalks(b: Business, round: RoundDef, perf: number, extra: number, lead: string | undefined, age: number, rng: Rng): FundingTalks {
  const pool = FUNDS.filter((f) => f.runden.includes(round.id));
  const first = pool.find((f) => f.id === lead);
  const rest = pool.filter((f) => f !== first).map((f) => ({ f, r: rng.next() })).sort((x, y) => x.r - y.r).map((x) => x.f);
  const heat = perf * 0.6 + firmPitchBonus(b) + (b.week?.geld ?? 1) * 0.05;
  let n = 1;
  for (const p of [heat + 0.35, heat + 0.1, heat - 0.15]) if (rng.chance(clamp(p, 0.05, 0.9))) n++;
  const base = Math.max(1, b.valuation) * clamp(0.75 + 0.6 * perf + extra, 0.6, 1.6);
  const sheets = [...(first ? [first] : []), ...rest].slice(0, n).map((f, i): TermSheet => {
    const pre = niceMoney(base * f.wert * (0.92 + rng.next() * 0.16));
    const share = clamp(round.share * f.anteil, 0.03, 0.4);
    return { id: `${f.id}${i}`, fund: f.id, pre, amount: niceMoney((pre * share) / (1 - share)), clauses: [...f.klauseln], patience: f.geduld };
  });
  b.talks = { round: round.id, perf, age, sheets };
  return b.talks;
}

/** Züge am Verhandlungstisch für ein Term Sheet. */
export function sheetMoves(state: GameState, content: LifeContent, s: TermSheet): FirmMove[] {
  const b = currentBusiness(state)!;
  const others = (b.talks?.sheets.length ?? 1) - 1;
  const perf = b.talks?.perf ?? 0.5;
  const odds = (d = 0) => percent(clamp(0.34 + perf * 0.28 + state.character.stats.smarts / 400 + others * 0.07 + d, 0.08, 0.9));
  const mk = (x: Parameters<typeof firmMove>[2]) => firmMove(state, b, { target: s.id, load: 3, ...x });
  const list = [
    mk({ id: 'mehrwert', emoji: '📈', label: tr`Mehr Bewertung`, hint: tr`Gleiches Geld, kleinerer Anteil für sie`, chance: odds() }),
    ...s.clauses.map((c) => mk({ id: `streich_${c}`, emoji: '✂️', label: tr`Klausel streichen`, hint: c, chance: odds(-0.02) })),
    ...(others > 0 ? [mk({ id: 'ausspielen', emoji: '🎭', label: tr`Gegeneinander ausspielen`, hint: tr`Klappt es, bieten beide Seiten mehr. Sonst geht der Fonds sofort.`, chance: odds(0.05) })] : []),
    ...(s.more ? [] : [mk({ id: 'mehrgeld', emoji: '💶', label: tr`Mehr Geld nehmen`, hint: tr`40 % mehr Geld für entsprechend mehr Anteile` })]),
  ];
  void content;
  return list;
}

export function negotiate(state: GameState, content: LifeContent, sheetId: string, moveId: string) {
  const b0 = currentBusiness(state);
  const s0 = b0?.talks?.sheets.find((x) => x.id === sheetId);
  if (!b0 || !s0) return { state, success: false, text: tr`Dieses Angebot liegt nicht mehr auf dem Tisch.` };
  const m = sheetMoves(state, content, s0).find((x) => x.id === moveId);
  if (!m) return { state, success: false, text: tr`Gerade nicht möglich.` };
  return runMove(state, content, m, ({ b, win }) => {
    const talks = b.talks!;
    const s = talks.sheets.find((x) => x.id === sheetId)!;
    const f = fundOf(s.fund);
    const leave = () => { talks.sheets = talks.sheets.filter((x) => x !== s); if (!talks.sheets.length) delete b.talks; };
    if (moveId === 'mehrgeld') {
      s.amount = niceMoney(s.amount * 1.4);
      s.more = true;
      return tr`${f.emoji} ${f.name} legt ohne Zögern mehr auf den Tisch. Verdächtig.`;
    }
    if (win) {
      if (moveId === 'mehrwert') {
        s.pre = niceMoney(s.pre * 1.15);
        return tr`${f.emoji} ${f.name} seufzt und schreibt eine höhere Zahl auf.`;
      }
      if (moveId === 'ausspielen') {
        for (const x of talks.sheets) x.pre = Math.round(x.pre * 1.08);
        return tr`🎭 Du lässt ein fremdes Angebot „aus Versehen“ offen liegen. Plötzlich bieten alle mehr.`;
      }
      s.clauses = s.clauses.filter((c) => `streich_${c}` !== moveId);
      return tr`${f.emoji} ${f.name} streicht die Klausel. Mit einem sehr dünnen Stift.`;
    }
    s.patience -= moveId === 'ausspielen' ? 9 : 1;
    if (s.patience <= 0) {
      leave();
      return tr`${f.emoji} ${f.name} klappt die Mappe zu und geht.`;
    }
    return tr`${f.emoji} ${f.name} schüttelt den Kopf. Die Geduld sinkt.`;
  });
}

/** Unterschreiben: Das Geld kommt, die Klauseln auch. */
export function signSheet(state: GameState, content: LifeContent, sheetId: string) {
  const b0 = currentBusiness(state);
  const s = b0?.talks?.sheets.find((x) => x.id === sheetId);
  if (!b0 || !s) return { state, success: false, text: tr`Dieses Angebot liegt nicht mehr auf dem Tisch.` };
  const m = firmMove(state, b0, { id: 'unterschreiben', emoji: '✍️', label: tr`Unterschreiben`, hint: '' });
  return runMove(state, content, m, ({ next, b, rng }) => {
    const round = rounds(content).find((r) => r.id === b.talks!.round)!;
    const f = fundOf(s.fund);
    delete b.talks;
    // Krypto-Kevin: Manchmal kommt nur die Hälfte an, der Anteil bleibt trotzdem.
    const half = f.macke === 'halb' && rng.chance(0.4);
    applyRound(next, content, b, round, f.name, 1, { pre: s.pre, amount: s.amount, paid: half ? Math.round(s.amount / 2) : s.amount, clauses: s.clauses, fund: f.id });
    applyEffects(next, content, b, f.fx, 0, '');
    if (round.id !== 'angel') b.board = { trust: clamp((b.board?.trust ?? 58) + 6 + (f.fx.trust ?? 0), 0, 100), missed: 0 };
    return half
      ? tr`${f.emoji} Unterschrieben mit ${f.name}. Auf dem Konto landet nur die Hälfte. Der Rest ist „gerade in Bewegung“.`
      : tr`${f.emoji} Unterschrieben! ${f.name} überweist ${formatMoney(s.amount, next)}. Dir gehören jetzt ${pctText(b.ownership)}.`;
  });
}

/** Bestes Angebot für Bots: hohe Bewertung, wenig Klauseln. */
export function bestSheet(b: Business): TermSheet | undefined {
  return [...(b.talks?.sheets ?? [])].sort((x, y) => y.pre * (1 - y.clauses.length * 0.1) - x.pre * (1 - x.clauses.length * 0.1))[0];
}

/** Zum Jahreswechsel verfallen offene Angebote. Gibt an, ob welche da waren. */
export function expireTalks(b: Business): boolean {
  const had = !!b.talks;
  delete b.talks;
  return had;
}

// ---------------------------------------------------------------------------
// Andere Wege an Geld

const usedUp = (b: Business, id: string) => !!b.used?.includes(id);
const ageOf = (state: GameState, b: Business) => state.character.age - b.foundedAge;
const nice = (v: number) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1); return Math.round(v / m) * m; };

/** Beträge der Geldquellen in Landeswährung. */
function sourceAmount(state: GameState, content: LifeContent, id: string): number {
  const b = currentBusiness(state)!;
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  switch (id) {
    case 'freunde': return nice(clamp(def.startCost * 0.4, 4000, 40000) * k);
    case 'crowd': return nice(Math.max(def.startCost * k * 0.35, b.lastRevenue * 0.12) * (0.5 + b.brand / 60));
    case 'foerderung': return nice(Math.max(Math.min(def.startCost, 4_000_000) * k * 0.3, Math.min(b.lastRevenue * 0.06, 6_000_000 * k)));
    case 'wandel': return nice(Math.max(def.startCost * k * 0.4, b.valuation * 0.08));
    case 'camp': return nice(Math.max(60_000 * k, b.valuation * 0.05));
    default: return 0;
  }
}

/** Geld ohne klassische Runde. Nur was gerade zur Firma passt. */
export function sourceMoves(state: GameState, content: LifeContent): FirmMove[] {
  const b = currentBusiness(state);
  if (!b || b.listed) return [];
  const def = businessDef(content, b.id)!;
  const fmt = (id: string) => formatMoney(sourceAmount(state, content, id), state);
  const mk = (x: Parameters<typeof firmMove>[2]) => firmMove(state, b, x);
  const close = living(state).filter((p) => p.bond >= 50).length;
  const out: FirmMove[] = [];
  if ((b.stage ?? 0) < 2 && !usedUp(b, 'freunde')) out.push(mk({ id: 'freunde', emoji: '👪', label: tr`Freunde und Familie`, hint: tr`${fmt('freunde')} geliehen, ohne Zinsen. Gehst du pleite, merken sie sich das.`, load: 4, block: close < 2 && tr`Dafür brauchst du zwei Leute, die dich wirklich mögen.` }));
  if (def.vc && !usedUp(b, 'camp') && ageOf(state, b) <= 3) out.push(mk({ id: 'camp', emoji: '🏕️', label: tr`Gründercamp`, hint: tr`${fmt('camp')} für 7 % und drei Monate ohne Schlaf. Du lernst deine Kundschaft kennen.`, load: 16, chance: percent(clamp(0.3 + b.quality / 200 + state.character.stats.smarts / 500, 0.1, 0.85)) }));
  if ((b.stage ?? 0) < 3) out.push(mk({ id: 'crowd', emoji: '📣', label: tr`Crowdfunding`, hint: tr`${fmt('crowd')} von Fans, keine Anteile. Sie wollen aber sehen, was du versprichst.`, load: 13, chance: percent(clamp(0.18 + b.brand / 130 + (b.insight ?? 0) / 500, 0.08, 0.88)), block: timesDone(state, 'crowd') > 0 && tr`Eine Kampagne im Jahr reicht der Welt.` }));
  out.push(mk({ id: 'foerderung', emoji: '📑', label: tr`Fördergeld beantragen`, hint: tr`${fmt('foerderung')} geschenkt, dafür 84 Seiten Formular`, load: 15, chance: percent(clamp((0.25 + state.character.stats.smarts / 300) * 0.5 ** timesDone(state, 'foerderung'), 0.05, 0.7)) }));
  if (def.vc) out.push(mk({ id: 'wandel', emoji: '📜', label: tr`Wandeldarlehen`, hint: tr`${fmt('wandel')} sofort. In der nächsten Runde werden daraus Anteile mit 20 % Rabatt, nach drei Jahren Schulden.`, load: 6, block: (b.notes?.length ?? 0) >= 2 && tr`Zwei offene Darlehen sind das Limit.` }));
  if (b.board && b.rounds.some((r) => r === 'serie_b' || r === 'serie_c' || r === 'beteiligung')) out.push(mk({ id: 'teilverkauf', emoji: '🏖️', label: tr`5 % privat verkaufen`, hint: tr`${formatMoney(Math.round(b.valuation * 0.05 * 0.88), state)} für dich, vor Steuer. Der Beirat runzelt die Stirn.`, load: 8, block: b.ownership < 0.12 && tr`Du hast kaum noch Anteile.` }));
  return out;
}

export function sourceMove(state: GameState, content: LifeContent, id: string) {
  const m = sourceMoves(state, content).find((x) => x.id === id);
  if (!m) return { state, success: false, text: tr`Gerade nicht möglich.` };
  const amount = sourceAmount(state, content, id);
  return runMove(state, content, m, ({ next, b, win, bump }) => {
    const fmt = (v: number) => formatMoney(v, next);
    switch (id) {
      case 'freunde':
        (b.used ??= []).push(id);
        b.cash += amount;
        b.friends = amount;
        return tr`👪 Oma, zwei Freunde und ein Cousin leihen dir ${fmt(amount)}. Der Vertrag steht auf einer Serviette.`;
      case 'camp': {
        (b.used ??= []).push(id);
        if (!win) return tr`🏕️ Das Gründercamp sagt ab. Zu wenig Feuer, steht in der Mail.`;
        b.cash += amount;
        b.ownership *= 0.93;
        for (const i of b.investors) i.share *= 0.93;
        for (const p of b.team) if (p.equity) p.equity *= 0.93;
        b.investors.push({ name: tr`Gründercamp`, round: 'camp', share: 0.07, invested: amount, age: next.character.age });
        b.insight = clamp((b.insight ?? 0) + 40, 0, 100);
        b.fit = Math.min(3, (b.fit ?? 1) + 0.12);
        bump('quality', 6);
        addStat(next, 'health', -2);
        return tr`🏕️ Drei Monate Feldbetten, Pizza und kluge Leute. ${fmt(amount)} und viele neue Ideen.`;
      }
      case 'crowd':
        if (!win) {
          bump('brand', -4);
          return tr`📣 Die Kampagne endet bei 11 %. Davon kommt die Hälfte von deiner Mutter.`;
        }
        b.cash += amount;
        bump('brand', 6);
        b.queued ??= 'crowd_versprechen';
        return tr`📣 Geschafft! ${fmt(amount)} von Fans, die jetzt alle Tassen, Shirts und Antworten wollen.`;
      case 'foerderung':
        if (!win) return tr`📑 Abgelehnt. Auf Seite 61 fehlte ein Kreuz.`;
        b.cash += amount;
        return tr`📑 Bewilligt! ${fmt(amount)} und ein Schild, das ihr gut sichtbar aufhängen müsst.`;
      case 'wandel':
        b.cash += amount;
        (b.notes ??= []).push({ amount, age: next.character.age });
        return tr`📜 ${fmt(amount)} als Wandeldarlehen. Eine Brücke bis zur nächsten Runde.`;
      default: {
        const gross = Math.round(b.valuation * 0.05 * 0.88);
        const basis = Math.round(b.invested * (0.05 / b.ownership));
        const net = gross - Math.round(Math.max(0, gross - basis) * GAIN_TAX);
        b.invested -= basis;
        b.ownership -= 0.05;
        const lead = b.investors[b.investors.length - 1];
        lead.share += 0.05;
        next.character.money += net;
        if (b.board) b.board.trust = clamp(b.board.trust - 8, 0, 100);
        return tr`🏖️ Du verkaufst 5 % an ${lead.name}. ${fmt(net)} landen auf deinem eigenen Konto.`;
      }
    }
  });
}

/** Wandeldarlehen werden in einer neuen Runde zu Anteilen (20 % Rabatt). Verändert b. */
export function convertNotes(b: Business, pre: number) {
  for (const n of b.notes ?? []) {
    const s = n.amount / (pre * 0.8 + n.amount);
    b.ownership *= 1 - s;
    for (const i of b.investors) i.share *= 1 - s;
    for (const p of b.team) if (p.equity) p.equity *= 1 - s;
    b.investors.push({ name: tr`Wandeldarlehen`, round: 'wandel', share: s, invested: n.amount, age: n.age });
  }
  delete b.notes;
}

// ---------------------------------------------------------------------------
// Beirat

const GOAL: Record<string, number> = { seed: 0.9, serie_a: 0.7, serie_b: 0.5, serie_c: 0.35, beteiligung: 0.06, partner: 0.04, ipo: 0.1 };

/** Wachstum, das der Beirat fürs nächste Jahr erwartet. Wird mit den Jahren nach der letzten Runde kleiner. */
export function growthGoal(state: GameState, b: Business): number {
  const last = [...b.investors].reverse().find((i) => GOAL[i.round] !== undefined);
  const base = GOAL[last?.round ?? 'partner'] ?? 0.1;
  const years = state.character.age - (last?.age ?? state.character.age);
  return Math.max(0.03, base * 0.8 ** Math.max(0, years - 1)) + (hasClause(b, 'tempo') ? 0.3 : 0);
}

/** Jahresurteil des Beirats. Verändert b. Gibt die Veränderung zurück. */
export function yearBoard(state: GameState, b: Business): number {
  if (!b.board) return 0;
  const works = b.report?.works ?? [];
  let d: number;
  if (b.report?.works && !b.report.products.length) d = works.some((w) => w.result === 'ok') ? 9 : works.some((w) => w.result === 'stopp') ? -9 : -6;
  else {
    const goal = growthGoal(state, b);
    const first = b.years.filter((y) => y[1] > 0).length < 2;
    d = first ? 2 : b.growth >= goal ? 7 + Math.min(7, (b.growth - goal) * 10) : b.growth >= goal * 0.5 ? -3 : -10;
    if (d < 0 && hasClause(b, 'tempo')) d *= 2;
    if (b.lastProfit > 0) d += 4;
  }
  d = Math.round(d + modsOf(b).trust);
  b.board.missed = d < 0 ? b.board.missed + 1 : 0;
  b.board.trust = clamp(b.board.trust + d, 0, 100);
  if (b.board.trust < 25 && b.ownership < 0.5 && !b.ousted) b.queued = 'beirat_misstrauen';
  return d;
}

/** Züge rund um Beirat und Börse. */
export function boardMoves(state: GameState, content: LifeContent): FirmMove[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const mk = (x: Parameters<typeof firmMove>[2]) => firmMove(state, b, x);
  const out: FirmMove[] = [];
  if (b.board) {
    out.push(
      mk({ id: 'bericht', emoji: '📰', label: tr`Ehrlich berichten`, hint: tr`Vertrauen rauf, auch wenn es wehtut`, load: 7, again: true }),
      mk({ id: 'essen', emoji: '🍽️', label: tr`Mit dem Beirat essen gehen`, hint: tr`Hängt an deinem Auftreten`, load: 6, cost: Math.max(800 * k, b.lastRevenue * 0.0005), chance: percent(clamp(0.35 + state.character.stats.looks / 220, 0.15, 0.9)), again: true }),
      mk({ id: 'schoenen', emoji: '🪄', label: tr`Zahlen aufhübschen`, hint: tr`Viel Vertrauen, solange niemand nachrechnet`, load: 9, dirty: true, chance: 68 }),
    );
  }
  if (b.listed) {
    const price = Math.round(b.valuation * 0.04);
    out.push(
      mk({ id: 'rueckkauf', emoji: '🧲', label: tr`Aktien zurückkaufen`, hint: tr`4 % vom Markt nehmen: Kurs rauf, dein Anteil auch`, load: 6, cost: price }),
      mk({ id: 'kapital', emoji: '🖨️', label: tr`Neue Aktien ausgeben`, hint: tr`${formatMoney(Math.round(b.valuation * 0.08 * 0.95), state)} für die Kasse, alle Anteile schrumpfen um 8 %`, load: 10, block: timesDone(state, 'kapital') > 0 && tr`Einmal im Jahr, mehr verträgt der Kurs nicht.` }),
      mk({ id: 'prognose', emoji: '🔮', label: tr`Große Prognose wagen`, hint: tr`Der Kurs springt. Irgendwohin.`, load: 7, chance: percent(clamp(0.4 + b.growth * 0.4 + b.brand / 400, 0.15, 0.85)), again: true }),
    );
  }
  void def;
  return out;
}

export function boardMove(state: GameState, content: LifeContent, id: string) {
  const m = boardMoves(state, content).find((x) => x.id === id);
  if (!m) return { state, success: false, text: tr`Gerade nicht möglich.` };
  return runMove(state, content, m, ({ next, b, def, win, f, bump }) => {
    const trust = (d: number) => { if (b.board) b.board.trust = clamp(b.board.trust + d, 0, 100); };
    const mood = (d: number) => {
      b.listed!.sentiment = clamp(b.listed!.sentiment + d, 0.3, 3);
      b.valuation = valuationOf(def, b, localFactors(next).k);
    };
    switch (id) {
      case 'bericht':
        trust(9 * f);
        return tr`📰 Du erzählst dem Beirat alles, auch das mit dem Drucker. Sie schätzen das.`;
      case 'essen':
        if (win) { trust(12 * f); return tr`🍽️ Vier Gänge, drei Anekdoten, ein sehr zufriedener Beirat.`; }
        trust(-3);
        return tr`🍽️ Du hast dem Wichtigsten von allen Rotwein aufs Hemd gekippt.`;
      case 'schoenen':
        if (win) {
          trust(18);
          setFlag(next, 'zahlen_geschoent', true);
          return tr`🪄 Aus „schwierig“ wird „herausfordernd“, aus Minus ein Investitionsjahr. Der Beirat klatscht.`;
        }
        trust(-30);
        bump('brand', -5);
        return tr`🪄 Jemand hat nachgerechnet. Mit einem echten Taschenrechner. Das Vertrauen ist hin.`;
      case 'rueckkauf':
        b.ownership = Math.min(1, b.ownership / 0.96);
        for (const i of b.investors) i.share /= 0.96;
        mood(0.09);
        return tr`🧲 ${b.name} kauft eigene Aktien. Der Kurs steigt, deine Laune auch.`;
      case 'kapital': {
        const cash = Math.round(b.valuation * 0.08 * 0.95);
        b.cash += cash;
        b.ownership *= 0.92;
        for (const i of b.investors) i.share *= 0.92;
        for (const p of b.team) if (p.equity) p.equity *= 0.92;
        mood(-0.07);
        return tr`🖨️ Neue Aktien bringen ${formatMoney(cash, next)}. Die alten Aktionäre schreiben Briefe.`;
      }
      default:
        mood((win ? 0.16 : -0.14) * f);
        return win ? tr`🔮 „Nächstes Jahr wird das beste aller Zeiten!“ Die Börse glaubt dir.` : tr`🔮 „Nächstes Jahr wird das beste aller Zeiten!“ Die Börse lacht. Dann verkauft sie.`;
    }
  });
}

/** Jahreswechsel bei Investoren: offene Angebote verfallen, alte Wandeldarlehen werden Schulden. Gibt Zeilen für den Lebenslauf zurück. */
export function yearFunding(state: GameState, b: Business, age: number): string[] {
  const out: string[] = [];
  if (expireTalks(b)) out.push(tr`📭 Niemand hat unterschrieben. Die Angebote für {firma} sind verfallen.`);
  const old = (b.notes ?? []).filter((n) => age - n.age >= 3);
  if (old.length) {
    const sum = old.reduce((s, n) => s + Math.round(n.amount * 1.15), 0);
    b.notes = b.notes!.filter((n) => !old.includes(n));
    if (!b.notes.length) delete b.notes;
    b.rate = b.debt > 0 ? b.rate : 0.08;
    b.debt += sum;
    out.push(tr`📜 Aus dem Wandeldarlehen werden Schulden: ${formatMoney(sum, state)} bei {firma}.`);
  }
  // Freunde bekommen ihr Geld zurück, sobald genug da ist.
  if (b.friends && b.cash > b.friends * 4 && b.lastProfit > 0) {
    b.cash -= b.friends;
    delete b.friends;
    for (const p of living(state).filter((x) => x.bond >= 45).slice(0, 4)) p.bond = clamp(p.bond + 6, 0, 100);
    out.push(tr`👪 Du zahlst Freunden und Familie alles zurück. Oma rahmt die Serviette ein.`);
  }
  void life;
  return out;
}
