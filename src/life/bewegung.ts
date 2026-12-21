import type { GameState, Rng } from '../core';
import { WORLD } from '../world';
import movementRaw from '../content/de/projects-movement.json';
import { fameScore, registerFameSource, registerYearHook } from './hooks';
import { openCase } from './justice';
import { niceAmount, payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, numberLocale, tr } from '../i18n';

/*
 * Eigene Bewegung (Reiter ✨ Projekte → 🕯️ Bewegung). Daten: content/de/projects-movement.json.
 *
 * Modell (gerundet, bitte prüfen):
 * - Ausrichtung (kinds) mit Anziehung, Grund-Hingabe, Verdachtsfaktor, Spendenfaktor, Kostenfaktor, Ruhmfaktor.
 * - Neue Mitglieder = (Grundzahl + Mitglieder × Rate der Werbung) × Anziehung × Platz.
 *   Anziehung = Ausrichtung × (0,5 + Ansehen/100) × Regeln × Ausstrahlung (Vorträge: 0,6 + (Aussehen+Intelligenz)/250)
 *   × Bekanntheit (Online: 0,8 + Ruhm/50) × Rückenwind aus Momenten × Zufall (±15 %).
 *   Über der Kapazität des Treffpunkts sinkt das Wachstum im Verhältnis Kapazität/Mitglieder.
 * - Austritte = Mitglieder × (22 % − Hingabe/400 + Spendenstufe + Regeln), 3 bis 60 %.
 * - Spenden = Mitglieder × Betrag der Spendenstufe × Spendenfaktor × (0,4 + Hingabe/125) × (1 + Stufen-Regel).
 *   Kosten = Treffpunkt + Werbung (fix + je Neuem) + Regeln je Mitglied + Verwaltung (25 € je Mitglied über 50).
 * - Überschuss geht in die Kasse der Bewegung. Dein Gehalt ist ein Anteil davon (Gehaltsstufe) und läuft wie ein
 *   Projektgewinn (25 % Steuer). Die Kasse gehört der Bewegung, nicht dir: Sie zählt nicht zum Vermögen und geht bei
 *   Auflösung an gemeinnützige Zwecke. Fehlt Geld in der Kasse, zahlst du drauf.
 * - Hingabe und Ansehen bewegen sich jedes Jahr um 30 % auf ihr Ziel zu. Verdacht wächst um Ausrichtung ×
 *   (Spenden + Gehalt + Regeln + log10(Mitglieder)) und fällt um 10 % pro Jahr; Gleichgewicht etwa beim Neunfachen.
 *   Ab 70 kann jedes Jahr ermittelt werden. Wer sich mit „Alles für dich“ bereichert hat, bekommt dann ein Verfahren
 *   wegen Spendenbetrugs.
 */

const MOV = localize(movementRaw);
export type MovementKind = (typeof MOV.kinds)[number] & { minSmarts?: number };
export type MovementPlace = (typeof MOV.places)[number];
export type MovementRecruit = (typeof MOV.recruit)[number] & { charisma?: boolean; fame?: boolean };
export type MovementDues = (typeof MOV.dues)[number];
export type MovementSalary = (typeof MOV.salary)[number] & { fraud?: boolean };
export type MovementRule = (typeof MOV.rules)[number] & { minPlace?: number; dues?: number; fame?: number };
export const MOVEMENT_DATA = MOV;
export const MOVEMENT_MIN_AGE = 18;
const ADMIN_PER_MEMBER = 25;

export interface MovementData {
  name: string;
  kind: string;
  since: number;
  members: number;
  devotion: number;
  image: number;
  suspicion: number;
  place: number;
  recruit: string;
  dues: string;
  salary: string;
  rules: string[];
  /** Kasse der Bewegung (Landeswährung). */
  treasury: number;
  /** Wachstums-Rückenwind fürs nächste Jahr (Momente). */
  growthNext: number;
  /** Zusätzliche Bekanntheit aus Momenten, verblasst. */
  fameBonus: number;
  /** [Alter, Mitglieder, Spenden, dein Gehalt] */
  years: [number, number, number, number][];
  peak: number;
  /** Jahre, in denen du dir fast alles genommen hast. */
  fraudYears: number;
  investigations: number;
}

export function peekMovement(state: GameState): MovementData | null {
  return ((state.extra.life as { bewegung?: MovementData | null } | undefined)?.bewegung ?? null) as MovementData | null;
}
function setMovement(state: GameState, m: MovementData | null) {
  (life(state) as { bewegung?: MovementData | null }).bewegung = m;
}

const byId = <T extends { id: string }>(list: readonly T[], id: string): T => list.find((x) => x.id === id) ?? list[0];
export const movementKind = (m: Pick<MovementData, 'kind'>) => byId(MOV.kinds as MovementKind[], m.kind);
export const movementPlace = (m: Pick<MovementData, 'place'>) => MOV.places[clamp(m.place, 0, MOV.places.length - 1)];
const recruitDef = (m: MovementData) => byId(MOV.recruit as MovementRecruit[], m.recruit);
const duesDef = (m: MovementData) => byId(MOV.dues, m.dues);
const salaryDef = (m: MovementData) => byId(MOV.salary as MovementSalary[], m.salary);
export const ruleDef = (id: string) => MOV.rules.find((r) => r.id === id) as MovementRule | undefined;
const rulesOf = (m: MovementData) => m.rules.map(ruleDef).filter((r): r is MovementRule => !!r);
const sum = (rules: MovementRule[], key: 'devotion' | 'churn' | 'suspicion' | 'image' | 'appeal' | 'cost' | 'dues' | 'fame') => rules.reduce((s, r) => s + (Number(r[key]) || 0), 0);
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

/** Ausstrahlung als Redner (0 bis 100). */
export function charisma(state: GameState): number {
  const s = state.character.stats;
  return (s.looks + s.smarts) / 2;
}

export interface MovementForecast {
  recruits: number;
  leave: number;
  churnRate: number;
  income: number;
  costs: number;
  surplus: number;
  salary: number;
  toTreasury: number;
  devotionTarget: number;
  imageTarget: number;
  suspicionDelta: number;
  overCap: boolean;
}

export function movementForecast(state: GameState, m: MovementData, noise = 1): MovementForecast {
  const k = movementKind(m);
  const p = movementPlace(m);
  const r = recruitDef(m);
  const d = duesDef(m);
  const s = salaryDef(m);
  const rules = rulesOf(m);
  let appeal = k.appeal * (0.5 + m.image / 100) * Math.max(0.3, 1 + sum(rules, 'appeal')) * (1 + m.growthNext) * noise;
  if (r.charisma) appeal *= 0.6 + charisma(state) / 125;
  if (r.fame) appeal *= 0.8 + fameScore(state) / 50;
  const crowd = m.members <= p.cap ? 1 : p.cap / m.members;
  const recruits = Math.max(0, Math.round((r.base + m.members * r.rate) * appeal * crowd));
  const churnRate = clamp(0.22 - m.devotion / 400 + d.churn + sum(rules, 'churn'), 0.03, 0.6);
  const leave = Math.round(m.members * churnRate);
  const income = Math.round(m.members * price(state, d.amount) * k.dues * (0.4 + m.devotion / 125) * (1 + sum(rules, 'dues')));
  const costs = Math.round(
    price(state, p.upkeep) * k.upkeep +
      price(state, r.cost) +
      recruits * price(state, r.perNew) +
      m.members * price(state, sum(rules, 'cost')) +
      Math.max(0, m.members - 50) * price(state, ADMIN_PER_MEMBER) * k.upkeep,
  );
  const surplus = income - costs;
  let salary = Math.max(0, surplus) * s.share;
  if (s.cap > 0) salary = Math.min(salary, price(state, s.cap));
  salary = Math.round(salary);
  const newShare = m.members + recruits > 0 ? recruits / (m.members + recruits) : 0;
  const devotionTarget = clamp(k.devotion + sum(rules, 'devotion') + s.devotion + r.devotionNew * newShare + (m.place >= 2 ? 4 : 0), 0, 100);
  const imageTarget = clamp(50 + sum(rules, 'image') + d.image + r.image * 2 + s.image - m.suspicion / 4, 0, 100);
  const suspicionDelta = k.suspicion * (d.suspicion + s.suspicion + sum(rules, 'suspicion') + Math.log10(Math.max(1, m.members)));
  return { recruits, leave, churnRate, income, costs, surplus, salary, toTreasury: surplus - salary, devotionTarget, imageTarget, suspicionDelta, overCap: m.members > p.cap };
}

// ---------------------------------------------------------------------------
// Gründen und führen

export function movementKindOptions(state: GameState) {
  return (MOV.kinds as MovementKind[]).map((k) => {
    let reason: string | undefined;
    if (state.character.age < MOVEMENT_MIN_AGE) reason = tr`ab ${MOVEMENT_MIN_AGE}`;
    else if (k.minSmarts && state.character.stats.smarts < k.minSmarts) reason = tr`Intelligenz ${k.minSmarts}`;
    else if (peekMovement(state)) reason = tr`läuft schon`;
    return { kind: k, eligible: !reason, reason };
  });
}

export function movementNameOptions(kindId: string): string[] {
  return byId(MOV.kinds as MovementKind[], kindId).names;
}

export function foundMovement(state: GameState, kindId: string, name: string) {
  const opt = movementKindOptions(state).find((o) => o.kind.id === kindId);
  if (!opt) throw new Error('Unbekannte Ausrichtung.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const k = opt.kind;
  const m: MovementData = {
    name: name || k.names[0],
    kind: k.id,
    since: next.character.age,
    members: 5,
    devotion: k.devotion,
    image: 50,
    suspicion: 0,
    place: 0,
    recruit: 'mund',
    dues: 'frei',
    salary: 'ehrenamt',
    rules: [],
    treasury: 0,
    growthNext: 0,
    fameBonus: 0,
    years: [],
    peak: 5,
    fraudYears: 0,
    investigations: 0,
  };
  setMovement(next, m);
  setFlag(next, 'bewegung_gruender', true);
  addStat(next, 'happiness', 3);
  const text = tr`${k.emoji} Du gründest ${m.name}. Die ersten Treffen finden in deinem Wohnzimmer statt, mit vier Freunden.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function setMovementSetting(state: GameState, key: 'recruit' | 'dues' | 'salary', id: string) {
  const next = clone(state);
  const m = peekMovement(next);
  if (!m) throw new Error('Keine Bewegung.');
  const list = key === 'recruit' ? MOV.recruit : key === 'dues' ? MOV.dues : MOV.salary;
  const def = list.find((x) => x.id === id);
  if (!def) throw new Error('Unbekannte Einstellung.');
  m[key] = id;
  return { state: next, success: true, text: `${def.emoji} ${def.name}.` };
}

export function movementRuleOptions(state: GameState) {
  const m = peekMovement(state);
  if (!m) return [];
  const slots = movementPlace(m).slots;
  return (MOV.rules as MovementRule[]).map((r) => {
    const on = m.rules.includes(r.id);
    let reason: string | undefined;
    if (!on && (r.minPlace ?? 0) > m.place) reason = tr`erst ab ${MOV.places[r.minPlace!].name}`;
    else if (!on && m.rules.length >= slots) reason = tr`alle ${slots} Plätze belegt`;
    return { rule: r, on, eligible: on || !reason, reason };
  });
}

export function toggleMovementRule(state: GameState, id: string) {
  const opt = movementRuleOptions(state).find((o) => o.rule.id === id);
  if (!opt) throw new Error('Unbekannte Regel.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const m = peekMovement(next)!;
  m.rules = opt.on ? m.rules.filter((x) => x !== id) : [...m.rules, id];
  const text = opt.on ? tr`${opt.rule.emoji} ${opt.rule.name} gilt nicht mehr.` : tr`${opt.rule.emoji} Neu in ${m.name}: ${opt.rule.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Nächster Treffpunkt: bezahlt zuerst aus der Kasse, den Rest aus deinem Ersparten. */
export function movementPlaceOptions(state: GameState) {
  const m = peekMovement(state);
  if (!m) return [];
  return MOV.places.map((p, index) => {
    const cost = price(state, p.cost);
    const fromTreasury = Math.min(Math.max(0, m.treasury), cost);
    const own = cost - fromTreasury;
    let reason: string | undefined;
    if (index <= m.place) reason = tr`erreicht`;
    else if (index > m.place + 1) reason = tr`erst ${MOV.places[index - 1].name}`;
    else if (state.character.money < own) reason = tr`zu teuer`;
    return { place: p, index, price: cost, fromTreasury, own, eligible: !reason, reason };
  });
}

export function upgradeMovementPlace(state: GameState) {
  const m0 = peekMovement(state);
  if (!m0) throw new Error('Keine Bewegung.');
  const opt = movementPlaceOptions(state).find((o) => o.index === m0.place + 1);
  if (!opt) return { state, success: false, text: tr`Größer geht es nicht.` };
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const m = peekMovement(next)!;
  m.treasury -= opt.fromTreasury;
  if (opt.own > 0) spend(next, 'bewegung', opt.own);
  m.place = opt.index;
  if (m.place >= 3) setFlag(next, 'bewegung_zentrum', true);
  const text = tr`${opt.place.emoji} ${m.name} zieht um: ${opt.place.name} für ${formatMoney(opt.price, next)}${opt.own > 0 && opt.fromTreasury > 0 ? tr` (${formatMoney(opt.own, next)} von dir)` : ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Gemeinsames Fest, einmal im Jahr: bindet und wirkt nach außen. Bezahlt aus der Kasse, sonst von dir. */
export function movementGatheringCost(state: GameState, m: MovementData): number {
  return niceAmount(price(state, 800 + m.members * 12));
}
export function holdGathering(state: GameState) {
  const m0 = peekMovement(state);
  if (!m0) throw new Error('Keine Bewegung.');
  const l = life(state) as { bewegungFest?: number };
  if (l.bewegungFest === state.character.age) return { state, success: false, text: tr`Dieses Jahr habt ihr schon gefeiert.` };
  const cost = movementGatheringCost(state, m0);
  const fromTreasury = Math.min(Math.max(0, m0.treasury), cost);
  if (state.character.money < cost - fromTreasury) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  const m = peekMovement(next)!;
  m.treasury -= fromTreasury;
  if (cost > fromTreasury) spend(next, 'bewegung', cost - fromTreasury);
  m.devotion = clamp(m.devotion + 5, 0, 100);
  m.image = clamp(m.image + 2, 0, 100);
  (life(next) as { bewegungFest?: number }).bewegungFest = next.character.age;
  addStat(next, 'happiness', 2);
  const text = tr`🎉 Großes Treffen von ${m.name}: ${fmt(m.members)} Menschen, Musik, deine Rede. Kosten ${formatMoney(cost, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Leitung abgeben: Die Bewegung lebt ohne dich weiter. */
export function handOverMovement(state: GameState) {
  const m = peekMovement(state);
  if (!m) throw new Error('Keine Bewegung.');
  const next = clone(state);
  setMovement(next, null);
  setFlag(next, 'bewegung_uebergeben', true);
  const text = tr`🕊️ Du übergibst ${m.name} an die nächste Generation. ${fmt(m.members)} Mitglieder verabschieden dich mit stehendem Applaus.`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Auflösen: Die Kasse geht an gemeinnützige Zwecke. */
export function dissolveMovement(state: GameState) {
  const m = peekMovement(state);
  if (!m) throw new Error('Keine Bewegung.');
  const next = clone(state);
  setMovement(next, null);
  setFlag(next, 'bewegung_aufgeloest', true);
  addStat(next, 'happiness', -4);
  const rest = Math.max(0, Math.round(m.treasury));
  const text = rest > 0 ? tr`🕯️ ${m.name} löst sich auf. Die Kasse, ${formatMoney(rest, next)}, geht an gemeinnützige Vereine.` : tr`🕯️ ${m.name} löst sich auf.`;
  log(next, text);
  return { state: next, success: true, text };
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString(numberLocale());
}

// ---------------------------------------------------------------------------
// Jahreslauf

function isFraud(m: MovementData): boolean {
  return !!salaryDef(m).fraud || m.fraudYears > 0;
}

function fraudCase(state: GameState, content: LifeContent, rng: Rng, m: MovementData, evidence: number): string {
  m.investigations += 1;
  setFlag(state, 'bewegung_skandal', true);
  if (!isFraud(m)) {
    m.suspicion = clamp(m.suspicion - 15, 0, 100);
    return tr`Die Ermittler finden nichts Strafbares. Das Verfahren wird eingestellt.`;
  }
  openCase(state, content, rng, { crimeId: 'spendenbetrug', title: tr`Spendenbetrug`, emoji: '🕯️', severity: 3, evidence: clamp(evidence + m.fraudYears * 4, 10, 95) });
  m.fraudYears = 0;
  m.image = clamp(m.image - 15, 0, 100);
  m.members = Math.round(m.members * 0.7);
  return tr`Gegen dich wird wegen Spendenbetrugs ermittelt. Viele Mitglieder wenden sich ab.`;
}

export function yearMovement(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const m = peekMovement(state);
  if (!m || !state.character.alive) return;
  if (hasFlag(state, 'inHaft')) {
    // Ohne dich bröckelt es.
    m.members = Math.round(m.members * 0.85);
    m.devotion = clamp(m.devotion - 5, 0, 100);
  }
  const f = movementForecast(state, m, Math.exp(0.15 * gauss(rng)));
  const k = movementKind(m);
  m.members = Math.max(1, m.members + f.recruits - f.leave);
  m.peak = Math.max(m.peak, m.members);
  m.treasury += f.toTreasury;
  if (f.salary > 0) payProject(state, 'bewegung', f.salary);
  if (m.treasury < 0) {
    // Die Kasse ist leer: Du gleichst aus.
    spend(state, 'bewegung', -m.treasury, true);
    m.treasury = 0;
  }
  m.devotion = clamp(Math.round(m.devotion + (f.devotionTarget - m.devotion) * 0.3), 0, 100);
  m.image = clamp(Math.round(m.image + (f.imageTarget - m.image) * 0.3), 0, 100);
  m.suspicion = clamp(Math.round((m.suspicion + f.suspicionDelta) * 0.9), 0, 100);
  if (salaryDef(m).fraud) m.fraudYears += 1;
  m.growthNext = 0;
  m.fameBonus = Math.round(m.fameBonus * 0.8);
  m.years.push([age, m.members, f.income, f.salary]);
  if (m.years.length > 80) m.years.shift();
  if (m.members >= 1000) setFlag(state, 'bewegung_1000', true);
  if (m.members >= 100_000) setFlag(state, 'bewegung_100k', true);
  if (m.members >= 500 && m.devotion >= 85) setFlag(state, 'guru', true);
  if (m.image >= 85 && m.members >= 200) setFlag(state, 'bewegung_vorbild', true);
  addStat(state, 'happiness', m.devotion >= 50 ? 1 : 0);
  if (m.image < 25) addStat(state, 'happiness', -2);
  log(state, tr`${k.emoji} ${m.name}: ${fmt(m.members)} Mitglieder (${f.recruits >= f.leave ? '+' : '−'}${fmt(Math.abs(f.recruits - f.leave))}), Spenden ${formatMoney(f.income, state)}${f.salary > 0 ? tr`, dein Gehalt ${formatMoney(f.salary, state)}` : ''}.`, age);
  // Ermittlungen ohne Vorwarnung, wenn der Verdacht sehr hoch ist.
  if (m.suspicion >= 70 && rng.chance((m.suspicion - 60) / 120)) {
    const note = fraudCase(state, content, rng, m, 25 + m.suspicion / 3);
    log(state, tr`🚔 Die Behörden durchsuchen die Räume von ${m.name}. ${note}`, age);
  }
  if (m.members < 3) {
    setMovement(state, null);
    log(state, tr`🕯️ ${m.name} ist am Ende: Niemand kommt mehr zu den Treffen.`, age);
  }
}

// ---------------------------------------------------------------------------
// Anmeldung

function femaleName(state: GameState, rng: Rng): string {
  const local = state.extra.world ? WORLD.names[world.countryId(state)] : null;
  return rng.pick(local?.female ?? ['Miriam', 'Jana', 'Lea', 'Sabine', 'Katrin', 'Nora']);
}

registerProjectKind({
  id: 'bewegung',
  emoji: '🕯️',
  name: tr`Bewegung`,
  pitch: tr`Eine Idee, Anhänger, eine Gemeinschaft.`,
  minAge: MOVEMENT_MIN_AGE,
  order: 70,
  status: (s) => {
    const m = peekMovement(s);
    return m ? tr`${m.name} · ${fmt(m.members)} Mitglieder` : null;
  },
  active: (s) => !!peekMovement(s),
  amount: (s) => {
    const m = peekMovement(s);
    if (!m) return 0;
    const last = m.years[m.years.length - 1];
    return Math.max(price(s, 5_000), (last?.[2] ?? movementForecast(s, m).income) * 0.5);
  },
  when: (s, key, v) => {
    const m = peekMovement(s);
    if (!m) return false;
    switch (key) {
      case 'minMembers': return m.members >= Number(v);
      case 'minDevotion': return m.devotion >= Number(v);
      case 'maxDevotion': return m.devotion <= Number(v);
      case 'minSuspicion': return m.suspicion >= Number(v);
      case 'minPlace': return m.place >= Number(v);
      case 'minDues': return MOV.dues.findIndex((d) => d.id === m.dues) >= Number(v) || (salaryDef(m).share >= 0.5 && !salaryDef(m).cap);
      case 'rule': return m.rules.includes(String(v));
      case 'noFraud': return !isFraud(m) === !!v;
      default: return undefined;
    }
  },
  context: (s, _def, rng) => ({ mitglied: femaleName(s, rng) }),
  fill: (s, text, data) => text.replace(/\{projekt\}/g, peekMovement(s)?.name ?? tr`deiner Bewegung`).replace(/\{mitglied\}/g, String(data.mitglied ?? 'Miriam')),
  fx: (s, key, v, rng, amount, _data, content) => {
    const m = peekMovement(s);
    if (!m) return;
    const n = Number(v);
    switch (key) {
      case 'members': m.members = Math.max(1, Math.round(m.members * (1 + n))); return;
      case 'devotion': m.devotion = clamp(m.devotion + n, 0, 100); return;
      case 'image': m.image = clamp(m.image + n, 0, 100); return;
      case 'suspicion': m.suspicion = clamp(m.suspicion + n, 0, 100); return;
      case 'growthNext': m.growthNext = clamp(m.growthNext + n, -0.5, 1); return;
      case 'fame': m.fameBonus = clamp(m.fameBonus + n, 0, 40); return;
      case 'treasury': {
        const t = Math.round(n * amount);
        m.treasury += t;
        if (m.treasury < 0) {
          spend(s, 'bewegung', -m.treasury, true);
          m.treasury = 0;
        }
        return;
      }
      // Ob es zur Anklage kommt, entscheidet, ob du dich bereichert hast; n ist die Beweislage.
      case 'fraudCase': return `🚔 ${fraudCase(s, content, rng, m, n)}`;
      default:
    }
  },
  moments: MOV.moments as unknown as ProjectMomentDef[],
});

registerYearHook(yearMovement);

registerFameSource((s) => {
  const m = peekMovement(s);
  if (!m) return 0;
  const k = movementKind(m);
  const own = rulesOf(m).reduce((t, r) => t + (r.fame ?? 0), 0);
  return clamp(Math.round((Math.log10(Math.max(1, m.members)) * 12 - 10) * k.fame + own + m.fameBonus), 0, 95);
});
registerLifeCondition('bewegung', (s, v) => {
  const m = peekMovement(s);
  if (typeof v === 'boolean') return !!m === v;
  const w = v as { minMembers?: number; kind?: string };
  if (!m) return false;
  if (w.minMembers !== undefined && m.members < w.minMembers) return false;
  if (w.kind !== undefined && m.kind !== w.kind) return false;
  return true;
});

export function movementYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearMovement(next, content, rng, next.character.age));
  return next;
}
