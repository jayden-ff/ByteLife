import { Rng, type GameState } from '../core';
import { businessDef, businessLog, currentBusiness, localFactors, staffWage, type Business, type KeyPerson, type RoleDef, type RoleId } from './business';
import type { LifeContent } from './types';
import { clamp, clone, formatMoney, life } from './util';

/*
 * Personal: Angestellte (als Zahl) und Schlüsselpersonen (mit Namen, Können, Gehalt und Loyalität).
 * - Einstellen kostet 15 % eines Jahresgehalts (Suche, Einarbeitung), Kündigen 30 % (Abfindung) und Stimmung.
 * - Schlüsselpersonen wirken je Rolle (siehe teamBonus in business.ts). Ihr Gehalt steigt mit dem Können.
 * - Loyalität sinkt bei schlechter Stimmung und zu wenig Gehalt. Unter 35 kann die Person gehen.
 *   Anteile (Mitarbeiterbeteiligung) binden stark.
 * - Kandidaten sind pro Jahr und Rolle fest (am Seed), damit die Liste beim Öffnen gleich bleibt.
 */

export const DEFAULT_ROLES: RoleDef[] = [
  { id: 'technik', name: 'Technik und Produkt', emoji: '🛠️', effect: 'Qualität steigt schneller.', pay: 1.6 },
  { id: 'vertrieb', name: 'Vertrieb', emoji: '🤝', effect: 'Mehr Nachfrage.', pay: 1.5 },
  { id: 'marketing', name: 'Marketing', emoji: '📣', effect: 'Werbung wirkt stärker.', pay: 1.4 },
  { id: 'finanzen', name: 'Finanzen', emoji: '📊', effect: 'Weniger Kosten, bessere Kredite.', pay: 1.6 },
  { id: 'betrieb', name: 'Betrieb und Personal', emoji: '🧩', effect: 'Bessere Stimmung.', pay: 1.4 },
  { id: 'ceo', name: 'Geschäftsführung', emoji: '🎩', effect: 'Führt die Firma für dich.', pay: 2.4 },
];

export function roles(content: LifeContent): RoleDef[] {
  return content.business?.roles ?? DEFAULT_ROLES;
}

export function roleDef(content: LifeContent, id: RoleId): RoleDef {
  return roles(content).find((r) => r.id === id) ?? DEFAULT_ROLES.find((r) => r.id === id)!;
}

function need(state: GameState, content: LifeContent) {
  const b = currentBusiness(state);
  if (!b) throw new Error('Du hast keine Firma.');
  const def = businessDef(content, b.id);
  if (!def) throw new Error('Unbekannte Firma.');
  return { b, def };
}

// ---------------------------------------------------------------------------
// Angestellte

export interface StaffQuote {
  /** Kosten für n Einstellungen (positiv) oder Kündigungen (negativ). */
  cost: number;
  /** Jahresgehalt einer Kraft. */
  wage: number;
  enabled: boolean;
  reason?: string;
}

export function staffQuote(state: GameState, content: LifeContent, delta: number): StaffQuote {
  const { b, def } = need(state, content);
  const { kw } = localFactors(state);
  const wage = Math.round(staffWage(def, b, kw));
  const cost = Math.round(Math.abs(delta) * wage * (delta > 0 ? 0.15 : 0.3));
  if (delta < 0 && b.staff + delta < 0) return { cost, wage, enabled: false, reason: 'So viele Leute hast du nicht.' };
  if (cost > b.cash) return { cost, wage, enabled: false, reason: `Die Firmenkasse reicht nicht (${formatMoney(cost, state)}).` };
  return { cost, wage, enabled: delta !== 0 };
}

/** Leute einstellen (delta > 0) oder kündigen (delta < 0). Schaltet "Personal automatisch" ab. */
export function changeStaff(state: GameState, content: LifeContent, delta: number) {
  const q = staffQuote(state, content, delta);
  if (!q.enabled) return { state, success: false, text: q.reason ?? 'Nicht möglich.' };
  const next = clone(state);
  const b = currentBusiness(next)!;
  b.cash -= q.cost;
  b.staff += delta;
  b.plan.autoStaff = false;
  let text: string;
  if (delta > 0) text = `🧑‍💼 ${delta === 1 ? 'Eine neue Kraft' : `${delta} neue Leute`} bei ${b.name}. Einarbeitung: ${formatMoney(q.cost, next)}.`;
  else {
    const share = -delta / Math.max(1, b.staff - delta);
    b.morale = clamp(b.morale - Math.round(4 + share * 30), 0, 100);
    text = `📦 ${-delta === 1 ? 'Eine Kündigung' : `${-delta} Kündigungen`} bei ${b.name}. Abfindungen: ${formatMoney(q.cost, next)}. Die Stimmung leidet.`;
  }
  businessLog(next, b, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Schlüsselpersonen

export interface Candidate {
  role: RoleId;
  name: string;
  skill: number;
  salary: number;
  /** Was sie mitbringt, in einem Satz. */
  note: string;
}

const NOTES: Record<RoleId, string[]> = {
  technik: ['Hat schon zwei Produkte gebaut.', 'Kommt aus einem Konzern und will etwas bewegen.', 'Tüftelt nachts an eigenen Projekten.', 'Frisch von der Uni, sehr schnell.'],
  vertrieb: ['Kennt die halbe Branche persönlich.', 'Hat jede Verkaufsprämie abgeräumt.', 'Ruhig, aber hartnäckig.', 'Spricht vier Sprachen.'],
  marketing: ['Hat eine Kampagne viral gemacht.', 'Denkt in Bildern und Zahlen.', 'Kommt aus einer großen Agentur.', 'Lebt im Netz.'],
  finanzen: ['War vorher bei einer Bank.', 'Liebt Tabellen mehr als Urlaub.', 'Hat zwei Firmen durch Krisen gebracht.', 'Spricht fließend Investor.'],
  betrieb: ['Bringt Ruhe in jedes Chaos.', 'Kennt jedes Problem, bevor es passiert.', 'Alle Teams mochten sie bisher.', 'Organisiert alles mit Listen.'],
  ceo: ['Hat schon eine Firma an die Börse gebracht.', 'Sanierer mit eisernen Nerven.', 'War Geschäftsführer im Mittelstand.', 'Kommt von einem großen Konkurrenten.'],
};

function pickName(content: LifeContent, rng: Rng): string {
  const female = rng.chance(0.5);
  const first = rng.pick(female ? content.names.firstNames.female : content.names.firstNames.male);
  return `${first} ${rng.pick(content.names.lastNames)}`;
}

/** Drei Kandidaten je Rolle, fest für dieses Lebensjahr. */
export function candidates(state: GameState, content: LifeContent, role: RoleId): Candidate[] {
  const { b, def } = need(state, content);
  const { kw } = localFactors(state);
  let seed = (state.seed ^ (state.character.age * 2654435761)) >>> 0;
  for (const ch of role + b.id) seed = (seed * 33 + ch.charCodeAt(0)) >>> 0;
  const rng = new Rng(seed);
  const r = roleDef(content, role);
  // Größere und bekanntere Firmen ziehen bessere Leute an.
  const pull = Math.min(25, Math.log10(Math.max(1, b.staff + 1)) * 8 + b.brand / 8);
  return [0, 1, 2].map((i) => {
    const skill = clamp(Math.round(30 + pull + rng.int(0, 35) + i * 6), 20, 98);
    const salary = Math.round((def.wage * kw * r.pay * (0.7 + skill / 100)) / 500) * 500;
    return { role, name: pickName(content, rng), skill, salary, note: rng.pick(NOTES[role]) };
  });
}

export function hireKeyPerson(state: GameState, content: LifeContent, role: RoleId, index: number) {
  const { b } = need(state, content);
  if (b.team.some((p) => p.role === role)) return { state, success: false, text: 'Die Rolle ist schon besetzt.' };
  if (life(state).actionsThisYear.includes(`team:${role}`)) return { state, success: false, text: 'Dieses Jahr schon gesucht.' };
  const c = candidates(state, content, role)[index];
  if (!c) throw new Error('Diesen Kandidaten gibt es nicht.');
  const fee = Math.round(c.salary * 0.2);
  if (b.cash < fee) return { state, success: false, text: `Die Firmenkasse reicht nicht für die Suche (${formatMoney(fee, state)}).` };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  life(next).actionsThisYear.push(`team:${role}`);
  nb.cash -= fee;
  nb.nextId = (nb.nextId ?? 0) + 1;
  const person: KeyPerson = { id: `k${nb.nextId}`, role, name: c.name, skill: c.skill, salary: c.salary, loyalty: 65, sinceAge: next.character.age };
  nb.team.push(person);
  const r = roleDef(content, role);
  const text = `${r.emoji} ${c.name} übernimmt ${r.name} bei ${nb.name}. Gehalt ${formatMoney(c.salary, next)} im Jahr.`;
  businessLog(next, nb, text);
  return { state: next, success: true, text };
}

export function fireKeyPerson(state: GameState, content: LifeContent, id: string) {
  const { b } = need(state, content);
  const p = b.team.find((x) => x.id === id);
  if (!p) throw new Error('Diese Person gibt es nicht.');
  const next = clone(state);
  const nb = currentBusiness(next)!;
  const severance = Math.round(p.salary * 0.5);
  nb.cash -= severance;
  nb.team = nb.team.filter((x) => x.id !== id);
  nb.morale = clamp(nb.morale - 5, 0, 100);
  const text = `🚪 Du trennst dich von ${p.name}. Abfindung ${formatMoney(severance, next)}.`;
  businessLog(next, nb, text);
  return { state: next, success: true, text };
}

/** 1 % deines Anteils an eine Schlüsselperson abgeben: Loyalität steigt stark. */
export function giveEquity(state: GameState, content: LifeContent, id: string, share = 0.01) {
  const { b } = need(state, content);
  const p = b.team.find((x) => x.id === id);
  if (!p) throw new Error('Diese Person gibt es nicht.');
  if (b.ownership <= share + 0.05) return { state, success: false, text: 'Du hast kaum noch Anteile.' };
  const next = clone(state);
  const nb = currentBusiness(next)!;
  const np = nb.team.find((x) => x.id === id)!;
  applyEquity(nb, np, share);
  const text = `📜 ${np.name} bekommt ${Math.round(share * 100)} % der Firma. „Jetzt ist es auch meine Firma.“`;
  businessLog(next, nb, text);
  return { state: next, success: true, text };
}

export function applyEquity(b: Business, p: KeyPerson, share: number) {
  const s = Math.min(share, Math.max(0, b.ownership - 0.05));
  b.ownership -= s;
  b.invested = Math.round(b.invested * (1 - s / Math.max(0.01, b.ownership + s)));
  p.equity = (p.equity ?? 0) + s;
  p.loyalty = clamp(p.loyalty + 30, 0, 100);
}

/** Jahreslauf des Teams: Gehälter steigen, Loyalität bewegt sich, wer unzufrieden ist, geht vielleicht. */
export function yearTeam(state: GameState, content: LifeContent, b: Business, rng: Rng, age: number) {
  for (const p of [...b.team]) {
    p.salary = Math.round(p.salary * 1.02);
    p.loyalty = clamp(p.loyalty + (b.morale - 50) / 8 + (p.equity ? 4 : 0) + (b.lastProfit > 0 ? 1 : -3) + rng.int(-6, 4), 0, 100);
    p.skill = clamp(p.skill + rng.int(-1, 2), 0, 100);
    if (p.loyalty < 35 && rng.chance(0.35)) {
      b.team = b.team.filter((x) => x.id !== p.id);
      const r = roleDef(content, p.role);
      businessLog(state, b, `👋 ${p.name} (${r.name}) kündigt und geht zur Konkurrenz.`, age);
      // Anteile kauft die Firma zum Buchwert zurück; sie gehen anteilig an dich.
      if (p.equity) b.ownership = Math.min(1, b.ownership + p.equity);
    }
  }
}

/** Eine zufällige Schlüsselperson verlässt die Firma (Ereignisfolge). */
export function keyLeaves(b: Business, id?: string): string | null {
  const p = id ? b.team.find((x) => x.id === id) : b.team[0];
  if (!p) return null;
  b.team = b.team.filter((x) => x.id !== p.id);
  if (p.equity) b.ownership = Math.min(1, b.ownership + p.equity);
  return p.name;
}
