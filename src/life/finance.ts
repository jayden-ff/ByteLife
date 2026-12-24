import type { GameState } from '../core';
import { book, commitments, householdCostLines, taxRelief } from './hooks';
import { baselineRent, currentHome } from './housing';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag } from './util';
import type { LifeData } from './types';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Jahresbilanz: Netto aus Arbeit und Rente minus Lebenshaltung, plus Zinsen.
 *
 * Annahmen:
 * - Lebenshaltung eines Erwachsenen = Grundbedarf am Wohnort (Welt-Modul, Rückfall 14.000 €) + 82 % von allem,
 *   was darüber hinaus netto reinkommt (wer mehr verdient, lebt teurer). Sparquote damit etwa 4 % bei
 *   30.000 € brutto, 10 % bei 60.000 € und 14 % bei 120.000 €; die deutsche Sparquote liegt bei rund 11 %.
 * - Wer mehr verdient, gibt anteilig mehr aus: bis zu 90 % des Überschusses bei sehr hohen Einkommen.
 * - Im Ruhestand werden 90 % der Rente über dem Grundbedarf ausgegeben, dazu bis 25 % des Grundbedarfs aus dem Ersparten.
 *   Ab 78 mit schlechter Gesundheit kommt Pflege dazu (CARE_COST). So schmilzt Erspartes im Alter wie im echten Leben.
 * - Bis 18 zahlen die Eltern. In Schule, Ausbildung, Studium oder Freiwilligenjahr bucht das Bildungsmodul
 *   die Lebenshaltung (Vergütung, Gebühren); hier wird dann nichts zusätzlich abgezogen.
 * - Ohne Einkommen gibt es Grundsicherung in Höhe des Grundbedarfs, solange weniger als 15.000 € auf dem Konto sind.
 * - Guthaben bringt 1,5 % Zinsen (real). Schulden kosten 9 %, aber nicht, solange man von Grundsicherung lebt
 *   (Pfändungsschutz). Wer über 10 Jahre im Minus ist, bekommt nach der Privatinsolvenz die Restschuld erlassen.
 * - Kinder, Partner und Besitz melden ihre Kosten über householdCosts().
 * - Kreditraten für Immobilien (commitments()) schmälern den Lebensstil: Wer abbezahlt, spart 80 % der Rate an anderer Stelle ein.
 * - Der Lebensstil ist wählbar (LIFESTYLES): sparsam, normal, gehoben, Luxus. Er bestimmt, welcher Anteil des Geldes
 *   über dem Grundbedarf ausgegeben wird, und wirkt jedes Jahr auf das Glück.
 * - Jede Zahl landet als Zeile in der Jahresbilanz (l.ledger → l.lastYear.lines), damit Spieler sehen, wohin das Geld geht.
 */

export type LifestyleId = 'sparsam' | 'normal' | 'gehoben' | 'luxus';
export interface LifestyleDef {
  id: LifestyleId;
  emoji: string;
  /** Anteil des Geldes über dem Grundbedarf, der ausgegeben wird (im Berufsleben). */
  share: number;
  /** Dasselbe im Ruhestand. */
  retiredShare: number;
  /** Zuschlag ab hohem Einkommen (Prozentpunkte bei 4× Grundbedarf). */
  richBonus: number;
  /** Zusätzliche Ausgaben als Anteil des Grundbedarfs (teure Wohnung, Personal ...). */
  extra: number;
  happiness: number;
  looks: number;
  /** Gesundheit alle zwei Jahre (besseres Essen, Sport, Ärzte). */
  health: number;
  /** Bindung zu Partner oder Partnerin pro Jahr (Geiz nervt, schöne Abende verbinden). */
  bond: number;
}
export const LIFESTYLES: LifestyleDef[] = [
  { id: 'sparsam', emoji: '🪙', share: 0.7, retiredShare: 0.8, richBonus: 0.06, extra: 0, happiness: -6, looks: -1, health: -1, bond: -2 },
  { id: 'normal', emoji: '🙂', share: 0.84, retiredShare: 0.9, richBonus: 0.1, extra: 0, happiness: 0, looks: 0, health: 0, bond: 0 },
  { id: 'gehoben', emoji: '✨', share: 0.88, retiredShare: 0.93, richBonus: 0.06, extra: 0.05, happiness: 2, looks: 1, health: 1, bond: 1 },
  { id: 'luxus', emoji: '💎', share: 0.95, retiredShare: 0.98, richBonus: 0.03, extra: 0.12, happiness: 4, looks: 2, health: 1, bond: 2 },
];
export function lifestyleOf(state: GameState): LifestyleDef {
  const id = life(state).lifestyle ?? 'normal';
  return LIFESTYLES.find((x) => x.id === id) ?? LIFESTYLES[1];
}
export function setLifestyle(state: GameState, id: LifestyleId): GameState {
  const next = clone(state);
  life(next).lifestyle = id;
  return next;
}

/** Zählt die abgeschlossene Jahresbilanz zur Bilanz des ganzen Lebens (Lebensende: summary.ts). Jedes Jahr nur einmal. */
export function foldLedger(l: LifeData) {
  if (!l.lastYear?.lines || l.lastYear.folded) return;
  l.lifeLedger ??= {};
  for (const [k, v] of Object.entries(l.lastYear.lines)) l.lifeLedger[k] = (l.lifeLedger[k] ?? 0) + v;
  l.lastYear.folded = true;
}

/** Zu Jahresbeginn: neue Jahresbilanz anfangen. */
export function openLedger(state: GameState) {
  const l = life(state);
  foldLedger(l);
  if (l.lifeLedger) l.lifeLedgerFrom ??= state.character.age;
  l.ledger = {};
  l.ledgerStart = state.character.money;
}

/** Zeilen, die nur informieren und kein Geld bewegen. */
export const INFO_LINES = ['mieteGespart'];

/**
 * Nach dem Jahr (finishYear, auch nach einer Ereignis-Entscheidung): Zeilen der Bilanz übernehmen.
 * Was keiner Zeile zugeordnet ist (Ereignisse, Strafen, Geschenke ...), wird zu "sonstiges".
 */
export function closeLedger(state: GameState) {
  const l = life(state);
  if (!l.ledger || l.ledgerStart === undefined || !l.lastYear) return;
  const lines: Record<string, number> = {};
  for (const [k, v] of Object.entries(l.ledger)) if (Math.round(v) !== 0) lines[k] = Math.round(v);
  const booked = Object.entries(lines).reduce((s, [k, v]) => (INFO_LINES.includes(k) ? s : s + v), 0);
  const rest = state.character.money - l.ledgerStart - booked;
  if (Math.abs(rest) >= 1) lines.sonstiges = (lines.sonstiges ?? 0) + rest;
  l.lastYear.lines = lines;
  l.lastYear.change = state.character.money - l.ledgerStart;
}

export const SAVINGS_INTEREST = 0.015;
export const DEBT_INTEREST = 0.09;
export const WELFARE_LIMIT = 15_000;
/** Lebensstil normal (siehe LIFESTYLES). */
export const LIFESTYLE_SHARE = 0.84;
/** Im Ruhestand wird die Rente ganz ausgegeben, dazu Reisen, Hilfe im Haushalt usw. */
export const RETIREMENT_EXTRA = 0.25;
/** Eigenanteil für Pflege pro Jahr (deutsche Euro, Pflegeheim etwa 2.500 € im Monat). */
export const CARE_COST = 30_000;

const EDUCATION_FLAGS = ['inSchool', 'inAusbildung', 'inStudium', 'inGapYear'];

export function inEducation(state: GameState): boolean {
  return !!life(state).stage || EDUCATION_FLAGS.some((f) => state.character.flags.includes(f));
}

/** businessGross: Gewinn der eigenen Firma (positiv), wird mit dem Lohn zusammen versteuert. */
export function yearFinance(state: GameState, age: number, workGross: number, businessGross = 0) {
  const l = life(state);
  const ch = state.character;
  const gross = workGross + businessGross;
  const net = gross > 0 ? world.netIncome(state, gross) : 0;
  const social = gross > 0 ? world.social(state, gross) : 0;
  const incomeTax = gross > 0 ? gross - net - social : 0;
  // Steuerersparnis (z. B. Steuerberatung), nie mehr als die Steuer selbst. Kommt als Erstattung aufs Konto,
  // nicht ins Netto, aus dem der Lebensstil rechnet (sonst wäre sie gleich wieder ausgegeben).
  const relief = gross > 0 ? Math.max(0, Math.min(incomeTax, Math.round(taxRelief(state, gross, incomeTax)))) : 0;
  const pensionGross = l.retired && l.pension > 0 ? l.pension : 0;
  const pensionNet = pensionGross > 0 ? world.netIncome(state, pensionGross) : 0;
  let income = net + pensionNet;
  let expenses = 0;
  let welfare = false;
  const lines: Record<string, number> = {};
  const add = (k: string, v: number) => {
    if (Math.round(v) !== 0) lines[k] = (lines[k] ?? 0) + Math.round(v);
  };
  if (workGross) add('lohn', workGross);
  if (businessGross) add('firma', businessGross);
  if (pensionGross) add('rente', pensionGross);
  add('steuer', -(incomeTax + (pensionGross - pensionNet)));
  add('sozial', -social);
  add('steuerberater', relief);

  const hh = householdCostLines(state, age);
  const style = lifestyleOf(state);
  let baseApplied = false;
  if (age >= 18 && !hasFlag(state, 'inHaft')) {
    const base = world.livingCost(state);
    if (inEducation(state) && income < base) {
      // Lebenshaltung in Schule, Ausbildung und Studium bucht das Bildungsmodul (Vergütung, Gebühren, Lücke).
      expenses = 0;
    } else {
      baseApplied = true;
      // Kreditraten (Immobilien) gehen vom frei verfügbaren Geld ab, nicht vom Grundbedarf.
      const excess = Math.max(0, income - base - 0.8 * commitments(state));
      // Wer viel verdient, gibt auch anteilig mehr aus (Zuschlag ab dem Vierfachen des Grundbedarfs).
      const share = Math.min(1, l.retired ? style.retiredShare : style.share + style.richBonus * Math.min(1, excess / (4 * Math.max(base, 1000))));
      // Im Ruhestand gönnt man sich etwas vom Ersparten (höchstens 5 % des Kontos im Jahr).
      const retireExtra = l.retired ? Math.min(RETIREMENT_EXTRA * base, 0.05 * Math.max(0, ch.money)) : 0;
      // Gehobener Lebensstil und Luxus kosten zusätzlich (teure Wohnung, Personal, Clubs), höchstens so viel, wie übrig ist.
      const styleExtra = style.extra * Math.min(base, excess);
      const lifestyle = retireExtra + share * excess + styleExtra;
      expenses = base + lifestyle;
      const rentPart = Math.min(base, baselineRent(state));
      add('wohnen', -rentPart);
      add('alltag', -(base - rentPart));
      add('lebensstil', -lifestyle);
      // Pflege im hohen Alter bei schlechter Gesundheit.
      if (age >= 78 && ch.stats.health < 35) {
        if (!hasFlag(state, 'pflege')) log(state, tr`🧑‍⚕️ Du brauchst jetzt Pflege. Das kostet jeden Monat einen großen Eigenanteil.`, age);
        setFlag(state, 'pflege', true);
        // Was man nicht selbst zahlen kann, übernimmt das Sozialamt.
        const care = Math.min(world.localPrice(state, CARE_COST), Math.max(0, ch.money + income - expenses));
        expenses += care;
        add('pflege', -care);
      }
      if (income < base && ch.money < WELFARE_LIMIT) {
        add('grundsicherung', base - income);
        income = base;
        welfare = true;
      }
      // Der Lebensstil wirkt aufs Glück (nicht in Haft, nicht in der Ausbildung).
      if (style.happiness) addStat(state, 'happiness', style.happiness);
      if (style.looks && age < 60 && age % 2 === 0) addStat(state, 'looks', style.looks);
      if (style.health && age % 2 === 0) addStat(state, 'health', style.health);
      if (style.bond) for (const p of l.people?.list ?? []) if (p.alive && (p.role === 'partner' || p.role === 'ehepartner')) p.bond = Math.max(0, Math.min(100, p.bond + style.bond));
    }
  }
  for (const [k, v] of Object.entries(hh)) {
    expenses += v;
    add(k, -v);
  }
  // Wer kein Geld mehr hat, gibt es auch nicht für Ausgehen und Reisen aus: Der Lebensstil schrumpft,
  // bevor er das Konto ins Minus zieht. Feste Kosten (Wohnen, Kinder, Kredite) bleiben.
  const spentOnStyle = -(lines.lebensstil ?? 0);
  const projected = ch.money + income - expenses + relief;
  if (projected < 0 && spentOnStyle > 0) {
    const cut = Math.min(spentOnStyle, -projected);
    expenses -= cut;
    add('lebensstil', cut);
  }
  if (baseApplied && currentHome(state)) add('mieteGespart', baselineRent(state));

  ch.money += Math.round(income - expenses) + relief;
  if (ch.money > 0) {
    const interest = Math.round(ch.money * SAVINGS_INTEREST);
    ch.money += interest;
    add('zinsen', interest);
  } else if (ch.money < 0 && !welfare) {
    const interest = Math.round(ch.money * DEBT_INTEREST);
    ch.money += interest;
    add('schuldzinsen', interest);
  }
  for (const [k, v] of Object.entries(lines)) book(state, k, v);

  l.vars ??= {};
  l.vars.schuldenJahre = ch.money < 0 ? (l.vars.schuldenJahre ?? 0) + 1 : 0;
  if (l.vars.schuldenJahre >= 10) {
    log(state, tr`Privatinsolvenz: Nach Jahren im Minus werden dir ${formatMoney(-ch.money, state)} Schulden erlassen.`, age);
    book(state, 'insolvenz', -ch.money);
    ch.money = 0;
    l.vars.schuldenJahre = 0;
    setFlag(state, 'insolvenz', true);
  }

  l.lastYear = { income: Math.round(income), expenses: Math.round(expenses), gross: Math.round(gross + pensionGross), net: Math.round(net + pensionNet) };
  l.lifetimeEarnings = (l.lifetimeEarnings ?? 0) + workGross;
}

/**
 * Was jeder Lebensstil bei den Einnahmen des letzten Jahres im Jahr kostet (nur der Lebensstil-Anteil
 * über dem Grundbedarf), für die Auswahl in der Anzeige.
 */
export function lifestylePreview(state: GameState): { def: LifestyleDef; spend: number }[] {
  const l = life(state);
  const income = l.lastYear?.net ?? 0;
  const base = world.livingCost(state);
  const excess = Math.max(0, income - base - 0.8 * commitments(state));
  return LIFESTYLES.map((def) => {
    const share = Math.min(1, l.retired ? def.retiredShare : def.share + def.richBonus * Math.min(1, excess / (4 * Math.max(base, 1000))));
    return { def, spend: Math.round(share * excess + def.extra * Math.min(base, excess)) };
  });
}
