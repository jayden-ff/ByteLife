import type { GameState, Rng } from '../core';
import advisorDataRaw from '../content/de/advisors.json';
import { assets, investmentDef } from './assets';
import { book, registerCostFactor, registerHouseholdCost, registerTaxRelief } from './hooks';
import { justice, justiceRule } from './justice';
import { registerPrompt, registerPromptAdvice, type MarketPrompt, type PromptOption } from './prompts';
import { percent } from './random';
import { registerSceneExtras, registerSceneOpen, type SceneChoiceDef, type SceneKind, type SceneState } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Berater: Anwalt, Steuerberater, Finanzberater, Makler, Karriere-Coach, PR-Berater, Privatarzt.
 * Man heuert sie in einer von drei Stufen an und zahlt ein Jahreshonorar (erstes Jahr sofort, danach im Jahreslauf
 * als Haushaltskosten unter "berater"). Solange sie angestellt sind:
 * - gilt das Flag berater_<id> (für Ereignisse und Dialog-Antworten anderer Module),
 * - tauchen sie in passenden Szenen als eigene Antwort auf (Verhör, Gericht, Bewerbung, Pitch …), mit angezeigter Chance,
 * - wirken sie in Geld-Entscheidungen (Steuerprüfung, Klage, Mietärger, Rat bei Börsen-Momenten),
 * - und haben eine laufende Wirkung (Steuerersparnis, Rendite, Gesundheit, Kaufrabatt …).
 * Was ein Berater letztes Jahr gebracht hat, steht in advisorReport(), damit man sieht, ob er sich lohnt.
 * Wer im Minus ist, verliert seine Berater: Unbezahlte Rechnungen beendet jeder Vertrag.
 */

interface AdvisorLine {
  label: string;
  reply: string;
  replyFail?: string;
}

export interface AdvisorDef {
  id: string;
  emoji: string;
  name: string;
  minAge: number;
  fees: number[];
  tiers: string[];
  pitch: string;
  perks: string[];
  scenes: SceneKind[];
  lines: Partial<Record<SceneKind, AdvisorLine[]>>;
  relief?: number[];
  returnBonus?: number[];
  buyDiscount?: number[];
  rentBonus?: number[];
  health?: number[];
}

const DATA = localize(advisorDataRaw) as unknown as { advisors: AdvisorDef[]; lawsuits: { text: string; min: number; max: number }[] };
export const ADVISORS: AdvisorDef[] = DATA.advisors;
export const MAX_TIER = 3;

export interface HiredAdvisor {
  tier: number;
  /** Alter bei Vertragsbeginn. */
  since: number;
  /** Name der Person, z. B. „Frau Keller“. */
  person: string;
}

export interface AdvisorData {
  hired: Record<string, HiredAdvisor>;
  /** Was jeder Berater letztes Jahr gebracht hat (Landeswährung, grob). */
  lastGain: Record<string, number>;
  /** Summe über das Leben. */
  totalGain: Record<string, number>;
  /** Honorare über das Leben. */
  totalFees: number;
  /** Alter Anwalt aus dem Justizmodul übernommen. */
  migrated?: boolean;
}

export function advisorDef(id: string): AdvisorDef {
  const d = ADVISORS.find((a) => a.id === id);
  if (!d) throw new Error(`Unbekannter Berater "${id}".`);
  return d;
}

export function advisors(state: GameState): AdvisorData {
  const l = life(state);
  l.advisors ??= { hired: {}, lastGain: {}, totalGain: {}, totalFees: 0 };
  const a = l.advisors;
  // Alte Spielstände: Ein dauerhaft beauftragter Anwalt aus dem Justizmodul wird zum Berater.
  if (!a.migrated) {
    a.migrated = true;
    const legacy = l.justice?.lawyer ?? 0;
    if (legacy > 0 && !a.hired.anwalt) a.hired.anwalt = { tier: legacy >= 2 ? 3 : 2, since: state.character.age, person: tr`Deine Kanzlei` };
  }
  return a;
}

function peek(state: GameState): AdvisorData | undefined {
  return (state.extra.life as { advisors?: AdvisorData } | undefined)?.advisors;
}

export function hiredAdvisor(state: GameState, id: string): HiredAdvisor | undefined {
  return peek(state)?.hired[id];
}

export function tierOf(state: GameState, id: string): number {
  return hiredAdvisor(state, id)?.tier ?? 0;
}

/** Honorar pro Jahr in Landeswährung. */
export function advisorFee(state: GameState, id: string, tier: number): number {
  const d = advisorDef(id);
  const t = clamp(tier, 1, MAX_TIER);
  // Anwälte kosten je nach Land unterschiedlich viel (justice.json: lawyerCost).
  const lawFactor = id === 'anwalt' ? lawyerCostFactor(state) : 1;
  return world.localPrice(state, Math.round(d.fees[t - 1] * lawFactor));
}

function lawyerCostFactor(state: GameState): number {
  return justiceRule(state).lawyerCost ?? 1;
}

export function syncAdvisorFlags(state: GameState) {
  const a = peek(state);
  for (const d of ADVISORS) setFlag(state, `berater_${d.id}`, !!a?.hired[d.id]);
  if (a && Object.keys(a.hired).length >= 3) setFlag(state, 'beraterteam', true);
  // Das Justizmodul kennt zwei Anwaltsstufen: erfahren (1) und Spitzenkanzlei (2).
  const t = a?.hired.anwalt?.tier ?? 0;
  const j = life(state).justice;
  if (j || t > 0) justice(state).lawyer = t >= 3 ? 2 : t > 0 ? 1 : 0;
}

export interface AdvisorOption {
  def: AdvisorDef;
  hired?: HiredAdvisor;
  tiers: { tier: number; name: string; fee: number; eligible: boolean; reason?: string }[];
  /** Grund, warum gerade gar keine Stufe geht. */
  reason?: string;
}

export function advisorOptions(state: GameState): AdvisorOption[] {
  const ch = state.character;
  const inPrison = hasFlag(state, 'inHaft');
  return ADVISORS.map((def) => {
    const hired = hiredAdvisor(state, def.id);
    let reason: string | undefined;
    if (ch.age < def.minAge) reason = tr`Ab ${def.minAge}.`;
    else if (inPrison && def.id !== 'anwalt') reason = tr`Nicht in Haft.`;
    const tiers = [1, 2, 3].map((tier) => {
      const fee = advisorFee(state, def.id, tier);
      let r = reason;
      if (!r && hired?.tier === tier) r = tr`Schon unter Vertrag.`;
      else if (!r && ch.money < fee) r = tr`Zu teuer.`;
      return { tier, name: def.tiers[tier - 1], fee, eligible: !r, reason: r };
    });
    return { def, hired, tiers, reason };
  });
}

const PERSON_TITLES = [tr`Frau`, tr`Herr`, tr`Frau Dr.`, tr`Herr Dr.`];
const FALLBACK_NAMES = ['Keller', 'Brandt', 'Yilmaz', 'Novak', 'Schröder', 'Lindqvist'];

export function hireAdvisor(state: GameState, content: LifeContent | undefined, id: string, tier: number) {
  const opt = advisorOptions(state).find((o) => o.def.id === id);
  const t = opt?.tiers.find((x) => x.tier === tier);
  if (!opt || !t) throw new Error(`Unbekannter Berater "${id}" (Stufe ${tier}).`);
  if (!t.eligible) return { state, success: false, text: t.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const a = advisors(next);
  const old = a.hired[id];
  // Beim Wechsel der Stufe wird nur der Unterschied fällig (das alte Honorar ist schon bezahlt).
  const paid = old ? advisorFee(next, id, old.tier) : 0;
  const due = Math.max(0, t.fee - paid);
  next.character.money -= due;
  a.totalFees += due;
  book(next, 'berater', -due);
  // Name ohne Zufallszug, damit Anheuern den Lebenslauf nicht verschiebt (Seed-Tests, Simulation).
  const names = content?.names.lastNames ?? FALLBACK_NAMES;
  const h = hashOf(`${id}:${tier}:${next.character.age}:${next.character.firstName}`);
  const person = old?.person && old.tier === tier ? old.person : `${PERSON_TITLES[h % PERSON_TITLES.length]} ${names[Math.floor(h / 7) % names.length]}`;
  a.hired[id] = { tier, since: old?.since ?? next.character.age, person };
  syncAdvisorFlags(next);
  const text = old
    ? tr`${opt.def.emoji} ${person} (${t.name}) betreut dich jetzt.`
    : tr`${opt.def.emoji} ${person} ist ab jetzt dein ${opt.def.name} (${t.name}, ${formatMoney(t.fee, next)} im Jahr).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function fireAdvisor(state: GameState, id: string) {
  const h = hiredAdvisor(state, id);
  if (!h) return { state, success: false, text: tr`Nicht unter Vertrag.` };
  const next = clone(state);
  delete advisors(next).hired[id];
  syncAdvisorFlags(next);
  const def = advisorDef(id);
  const text = tr`${def.emoji} Du beendest die Zusammenarbeit mit ${h.person}.`;
  log(next, text);
  return { state: next, success: true, text };
}

function gain(state: GameState, id: string, amount: number) {
  const a = advisors(state);
  a.lastGain[id] = (a.lastGain[id] ?? 0) + Math.round(amount);
  a.totalGain[id] = (a.totalGain[id] ?? 0) + Math.round(amount);
}

export interface AdvisorReportRow {
  def: AdvisorDef;
  hired: HiredAdvisor;
  tierName: string;
  fee: number;
  lastGain: number;
  totalGain: number;
}

/** Laufende Berater mit Honorar und dem, was sie zuletzt gebracht haben. */
export function advisorReport(state: GameState): AdvisorReportRow[] {
  const a = peek(state);
  if (!a) return [];
  return ADVISORS.filter((d) => a.hired[d.id]).map((def) => {
    const hired = a.hired[def.id];
    return { def, hired, tierName: def.tiers[hired.tier - 1], fee: advisorFee(state, def.id, hired.tier), lastGain: a.lastGain[def.id] ?? 0, totalGain: a.totalGain[def.id] ?? 0 };
  });
}

// Für das Justizmodul (Reiter Risiko) und den Krimi-Bot.
/** Anwalt unter Vertrag nehmen (Berater, advisors.ts): hilft bei Verhör, Gericht, Anhörung und Klagen. */
export function lawyerOptions(state: GameState) {
  const current = tierOf(state, 'anwalt');
  return advisorOptions(state).find((o) => o.def.id === 'anwalt')!.tiers.map((t) => ({
    tier: t.tier,
    label: t.name,
    fee: t.fee,
    eligible: t.eligible && t.tier > current,
    reason: t.tier <= current ? tr`Schon beauftragt.` : t.reason,
  }));
}

export function hireLawyer(state: GameState, tier: number, content?: LifeContent): { state: GameState; text: string } {
  const r = hireAdvisor(state, content, 'anwalt', tier);
  return { state: r.state, text: r.text };
}

// ---------------------------------------------------------------------------
// Laufende Wirkung

registerHouseholdCost((state) => {
  const a = peek(state);
  if (!a) return 0;
  let sum = 0;
  for (const [id, h] of Object.entries(a.hired)) sum += advisorFee(state, id, h.tier);
  return sum;
}, 'berater');

registerTaxRelief((state, _gross, tax) => {
  const t = tierOf(state, 'steuer');
  if (!t || tax <= 0) return 0;
  // Gedeckelt: Auch die beste Kanzlei holt nicht beliebig viel heraus (sonst wachsen reiche Dynastien davon).
  const cap = world.localPrice(state, [0, 2500, 6000, 15000][t]);
  const relief = Math.min(cap, Math.round(tax * (advisorDef('steuer').relief?.[t - 1] ?? 0)));
  // Läuft einmal pro Jahr in der Jahresbilanz: ersetzt den Vorjahreswert.
  const a = advisors(state);
  a.lastGain.steuer = relief;
  a.totalGain.steuer = (a.totalGain.steuer ?? 0) + relief;
  return relief;
});

registerCostFactor((state, kind) => {
  if (kind === 'immobilienkauf') {
    const t = tierOf(state, 'makler');
    return t ? 1 - (advisorDef('makler').buyDiscount?.[t - 1] ?? 0) : 1;
  }
  if (kind === 'behandlung') {
    const t = tierOf(state, 'arzt');
    return t ? [1, 0.85, 0.75, 0.65][t] : 1;
  }
  return 1;
});

const RISKY = new Set(['fund', 'stock', 'crypto']);

/** Im Jahreslauf (nach Arbeit und Geld): laufende Wirkung, Zahlungsausfall. */
export function yearAdvisors(state: GameState, content: LifeContent, _rng: Rng, age: number) {
  const a = peek(state);
  if (!a) return;
  // Die Steuerersparnis wird während der Jahresbilanz gemeldet; alles andere jetzt.
  const steuer = a.lastGain.steuer;
  a.lastGain = steuer !== undefined && a.hired.steuer ? { steuer } : {};
  if (!Object.keys(a.hired).length) return;
  for (const [id, h] of Object.entries(a.hired)) a.totalFees += advisorFee(state, id, h.tier);

  if (state.character.money < 0) {
    const names = Object.keys(a.hired).map((id) => advisorDef(id).name).join(', ');
    a.hired = {};
    syncAdvisorFlags(state);
    log(state, tr`📭 Deine Rechnungen sind offen. Deine Berater kündigen (${names}).`, age);
    return;
  }

  const fin = a.hired.finanz;
  if (fin) {
    const bonus = advisorDef('finanz').returnBonus?.[fin.tier - 1] ?? 0;
    let sum = 0;
    // Mehrrendite gedeckelt je Stufe (Gebühren fressen bei großen Depots den Vorsprung).
    let room = world.localPrice(state, [0, 2000, 6000, 15000][fin.tier]);
    for (const h of assets(state).investments) {
      if (!RISKY.has(investmentDef(content, h.id)?.kind ?? 'fund') || h.value <= 0 || room <= 0) continue;
      const add = Math.min(room, Math.round(h.value * bonus));
      h.value += add;
      room -= add;
      sum += add;
    }
    if (sum > 0) gain(state, 'finanz', sum);
  }

  const makler = a.hired.makler;
  if (makler) {
    const bonus = advisorDef('makler').rentBonus?.[makler.tier - 1] ?? 0;
    const extra = Math.round(assets(state).homes.reduce((s, h) => s + Math.max(0, h.rentIncome) * bonus, 0));
    if (extra > 0) {
      state.character.money += extra;
      book(state, 'mieteinnahmen', extra);
      gain(state, 'makler', extra);
    }
  }

  const arzt = a.hired.arzt;
  if (arzt) {
    const before = state.character.stats.health;
    if (before < 80) addStat(state, 'health', advisorDef('arzt').health?.[arzt.tier - 1] ?? 1);
  }

  const coach = a.hired.coach;
  const job = life(state).job;
  if (coach && job) job.performance = clamp(job.performance + coach.tier, 0, 100);
}

// ---------------------------------------------------------------------------
// Szenen: eigene Antwort des Beraters und Bonus beim Start

const usesPerScene = (tier: number) => (tier >= 3 ? 2 : 1);

function hashOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

registerSceneExtras((state, sc: SceneState, stepId) => {
  const a = peek(state);
  if (!a) return [];
  const out: SceneChoiceDef[] = [];
  for (const def of ADVISORS) {
    const h = a.hired[def.id];
    const lines = def.lines[sc.kind];
    if (!h || !def.scenes.includes(sc.kind) || !lines?.length) continue;
    const key = `adv_${def.id}`;
    const line = lines[hashOf(`${stepId}:${sc.index}:${def.id}`) % lines.length];
    const fill = (t: string) => t.replace(/\{berater\}/g, h.person);
    out.push({
      label: `${def.emoji} ${fill(line.label)}`,
      chance: Math.round((0.5 + 0.13 * h.tier) * 100) / 100,
      pass: 3 + h.tier,
      fail: 0,
      reply: fill(line.reply),
      replyFail: fill(line.replyFail ?? line.reply),
      ctx: { [key]: 1 },
      ctxFail: { [key]: 1 },
      when: { ctx: { [key]: { max: usesPerScene(h.tier) - 1 } } },
    });
  }
  return out;
});

registerSceneOpen((state, sc) => {
  const add = (v: number) => {
    sc.ctx.bonus = (Number(sc.ctx.bonus) || 0) + v;
  };
  const coach = tierOf(state, 'coach');
  if (coach && (sc.kind === 'interview' || sc.kind === 'raise')) add(0.025 * coach);
  if (sc.kind === 'pitch') add(0.015 * (tierOf(state, 'finanz') + tierOf(state, 'pr')));
});

// ---------------------------------------------------------------------------
// Geld-Entscheidungen: schwere Situationen, in denen Berater helfen

const roundNice = (v: number) => {
  if (v <= 0) return 0;
  const mag = Math.pow(10, Math.max(1, Math.floor(Math.log10(v)) - 1));
  return Math.round(v / mag) * mag;
};

function hasBusiness(state: GameState): boolean {
  return !!life(state).business;
}

registerPrompt({
  kind: 'steuerpruefung',
  cooldown: 12,
  weight: (s) => (s.character.age >= 25 && (life(s).lastYear?.income ?? 0) >= world.localPrice(s, 25_000) ? (hasBusiness(s) ? 0.9 : 0.45) : 0),
  make: (s, _c, rng) => {
    const income = life(s).lastYear?.income ?? world.localPrice(s, 30_000);
    const due = roundNice((income * rng.int(hasBusiness(s) ? 6 : 3, hasBusiness(s) ? 16 : 10)) / 100);
    const h = hiredAdvisor(s, 'steuer');
    const fee = world.localPrice(s, 1500);
    const self = clamp(s.character.stats.smarts / 130, 0.15, 0.7);
    const options: PromptOption[] = [];
    if (h) options.push({ label: tr`🧾 ${h.person} regelt das`, chance: Math.round((0.55 + 0.12 * h.tier) * 100), hint: tr`Chance, dass nichts nachzuzahlen ist. Sonst die Hälfte.` });
    else options.push({ label: tr`🧾 Steuerberater für den Fall (${formatMoney(fee, s)})`, chance: 60, hint: tr`Chance auf nur ein Viertel. Sonst alles.` });
    options.push({ label: tr`🗂️ Selbst Belege sortieren`, chance: percent(self), hint: tr`Chance auf 40 %. Sonst Säumniszuschlag.` });
    options.push({ label: tr`💸 Einfach zahlen (${formatMoney(due, s)})` });
    return {
      kind: 'steuerpruefung',
      emoji: '🧾',
      title: tr`Steuerprüfung`,
      text: hasBusiness(s)
        ? tr`Das Finanzamt prüft deine Firma und dich. Es will ${formatMoney(due, s)} nachgezahlt haben.`
        : rng.pick([
            tr`Das Finanzamt hat Fragen zu deiner Steuererklärung und will ${formatMoney(due, s)} nachgezahlt haben.`,
            tr`Ein dicker Umschlag vom Finanzamt: Dein Arbeitszimmer sei „nicht nachvollziehbar“. Nachforderung: ${formatMoney(due, s)}.`,
            tr`Das Finanzamt zweifelt an deinen Fahrtkosten der letzten drei Jahre und verlangt ${formatMoney(due, s)}.`,
          ]),
      options,
      defaultIndex: options.length - 1,
      data: { due, fee: h ? 0 : fee, tier: h?.tier ?? 0, self, ...(h ? { rat: 0 } : {}) },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const due = Number(p.data.due);
    const tier = Number(p.data.tier);
    const pay = (share: number) => {
      const amount = Math.round(due * share);
      s.character.money -= amount;
      book(s, 'steuern', -amount);
      return amount;
    };
    if (i === 0) {
      if (tier > 0) {
        if (rng.chance(0.55 + 0.12 * tier)) {
          gain(s, 'steuer', due);
          addStat(s, 'happiness', 3);
          return tr`🧾 Alles belegt, alles korrekt. Das Finanzamt zieht die Forderung zurück.`;
        }
        const paid = pay(0.5);
        gain(s, 'steuer', due - paid);
        return tr`🧾 Ein Kompromiss: Du zahlst ${formatMoney(paid, s)} statt ${formatMoney(due, s)}.`;
      }
      s.character.money -= Number(p.data.fee);
      book(s, 'berater', -Number(p.data.fee));
      if (rng.chance(0.6)) return tr`🧾 Der Steuerberater findet Fehler im Bescheid. Du zahlst nur ${formatMoney(pay(0.25), s)}.`;
      return tr`🧾 Nichts zu machen. Du zahlst ${formatMoney(pay(1), s)} plus Honorar.`;
    }
    if (i === 1) {
      if (rng.chance(Number(p.data.self))) {
        addStat(s, 'smarts', 1);
        return tr`🗂️ Drei Abende mit Ordnern, aber es lohnt sich: nur ${formatMoney(pay(0.4), s)}.`;
      }
      addStat(s, 'happiness', -3);
      return tr`🗂️ Die Belege reichen nicht. Mit Säumniszuschlag: ${formatMoney(pay(1.2), s)}.`;
    }
    return tr`💸 Du zahlst ${formatMoney(pay(1), s)} und hakst es ab.`;
  },
});

registerPrompt({
  kind: 'klage',
  cooldown: 7,
  weight: (s) => (s.character.age >= 20 ? 0.35 + (hasBusiness(s) ? 0.3 : 0) + (assets(s).homes.length ? 0.15 : 0) : 0),
  make: (s, _c, rng) => {
    const suit = rng.pick(DATA.lawsuits);
    const claim = roundNice(world.localPrice(s, rng.int(suit.min, suit.max)));
    const h = hiredAdvisor(s, 'anwalt');
    const fee = roundNice(world.localPrice(s, 2500 * lawyerCostFactor(s)));
    const options: PromptOption[] = [];
    if (h) options.push({ label: tr`⚖️ ${h.person} übernimmt`, chance: Math.round((0.6 + 0.1 * h.tier) * 100), hint: tr`Im Honorar enthalten. Chance, dass die Klage abgewiesen wird.` });
    else options.push({ label: tr`⚖️ Anwalt nehmen (${formatMoney(fee, s)})`, chance: 55, hint: tr`Chance, dass die Klage abgewiesen wird` });
    options.push({ label: tr`🤝 Vergleich anbieten (${formatMoney(Math.round(claim / 2), s)})`, hint: tr`Sicher, aber du zahlst die Hälfte` });
    options.push({ label: tr`🙈 Ignorieren`, chance: 20, hint: tr`Chance, dass sie aufgeben. Sonst Versäumnisurteil mit Kosten.` });
    return {
      kind: 'klage',
      emoji: '📨',
      title: tr`Du wirst verklagt`,
      text: tr`${suit.text} Gefordert: ${formatMoney(claim, s)}.`,
      options,
      defaultIndex: 2,
      data: { claim, fee: h ? 0 : fee, tier: h?.tier ?? 0, ...(h ? { rat: 0 } : {}) },
    };
  },
  resolve: (s, _c, rng, p, i) => {
    const claim = Number(p.data.claim);
    const tier = Number(p.data.tier);
    const pay = (amount: number) => {
      s.character.money -= Math.round(amount);
      book(s, 'rechtsstreit', -Math.round(amount));
      return Math.round(amount);
    };
    if (i === 0) {
      const fee = Number(p.data.fee);
      if (fee) {
        s.character.money -= fee;
        book(s, 'berater', -fee);
      }
      if (rng.chance(tier > 0 ? 0.6 + 0.1 * tier : 0.55)) {
        if (tier > 0) gain(s, 'anwalt', claim);
        addStat(s, 'happiness', 4);
        return tr`⚖️ Klage abgewiesen. Die Gegenseite trägt die Kosten.`;
      }
      return tr`⚖️ Verloren. Du zahlst ${formatMoney(pay(claim), s)}.`;
    }
    if (i === 1) return tr`🤝 Man einigt sich. Du zahlst ${formatMoney(pay(claim / 2), s)}.`;
    if (rng.chance(0.2)) return tr`🙈 Du hörst nie wieder davon. Glück gehabt.`;
    addStat(s, 'happiness', -4);
    return tr`🙈 Versäumnisurteil. Mit Gerichtskosten zahlst du ${formatMoney(pay(claim * 1.3), s)}.`;
  },
});

// Finanzberater und Makler geben bei Geld-Entscheidungen eine Empfehlung (nur Anzeige).
registerPromptAdvice((state, _content, p: MarketPrompt) => {
  const fin = hiredAdvisor(state, 'finanz');
  const makler = hiredAdvisor(state, 'makler');
  let index = -1;
  let who: HiredAdvisor | undefined;
  if (fin) {
    who = fin;
    if (p.kind === 'crash') index = p.options.length > 2 && fin.tier >= 2 ? 2 : 1;
    else if (p.kind === 'hype') index = (p.options[0]?.chance ?? 0) >= 60 ? 1 : 2;
    else if (p.kind === 'tipp') index = 2;
    else if (p.kind === 'startup_freund') index = 1;
    else if (p.kind === 'berater') index = 1;
  }
  if (index < 0 && makler && p.kind === 'kaufangebot_haus') {
    who = makler;
    const home = assets(state).homes.find((h) => h.uid === p.data.uid);
    index = home && Number(p.data.price) >= home.value * 1.15 ? 0 : 1;
  }
  if (index < 0 || !who || !p.options[index]) return;
  // Die empfohlene Antwort bleibt sichtbar, auch wenn der Pool wechselt (fenster.ts).
  p.data.rat = index;
  const o = p.options[index];
  o.hint = o.hint ? tr`📊 Rat von ${who.person} · ${o.hint}` : tr`📊 Rat von ${who.person}`;
});
