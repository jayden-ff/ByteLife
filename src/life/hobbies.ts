import { clampStat, type GameState, type Rng, type StatKey } from '../core';
import hobbyDataRaw from '../content/de/hobbies.json';
import { registerContactBonus, registerCostFactor, registerHouseholdCost } from './hooks';
import { housing } from './housing';
import { languageOf } from './relocation';
import { people } from './people';
import { percent } from './random';
import { registerSceneOpen } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Hobbys: höchstens drei gleichzeitig. Jedes hat Können 0 bis 100 und daraus eine Stufe
 * (Neuling, Anfänger, Fortgeschritten, Könner, Meister). Was ein Hobby bringt, hängt an der Stufe:
 *
 * - Üben (einmal pro Jahr): Können steigt (mit abnehmendem Zuwachs), dazu die Werte des Hobbys.
 *   Ungeübt sinkt das Können um 2 pro Jahr. Begabung: Sport über Fitness, alles andere über Intelligenz.
 * - Laufende Wirkung, solange man im Vorjahr geübt hat (perks in hobbies.json): Gesundheit (Sport, Yoga, Garten),
 *   Schulnoten (Schach, Klavier, Lesen …), bessere Dates und Partys (Musik, Tanzen, Kochen …), günstiger renovieren
 *   (Heimwerken), Englisch lernen (Sprachen), Ansehen in der Partei (Ehrenamt), Kontakte in eine Branche (sector).
 * - Wettbewerb ab „Fortgeschritten“ (einmal pro Jahr, Chance angezeigt): Preisgeld, Glück, Erfolge. Sport-Talente bis 20
 *   können dabei in den Nachwuchskader kommen (öffnet den Profisport).
 * - Nebeneinkommen ab „Könner“: zählt als Bruttoeinkommen (versteuert, Lebensstil wie beim Lohn), siehe hobbyIncome().
 * - Zufallsmomente je Art (Verletzung, Auftritt, kaputtes Instrument …) mit 18 % pro geübtem Hobby und Jahr.
 * Ab Können 70 gilt man als Talent (Flag talent_<id>), was Jobs und Ereignisse öffnet.
 * Kosten pro Jahr zahlen bis 18 die Eltern; in armen Familien gehen Hobbys über 300 € im Jahr nicht.
 */

export type HobbyPerk = 'health' | 'grades' | 'dating' | 'renovierung' | 'sprache' | 'politik' | 'kochen';

export interface HobbyDef {
  id: string;
  name: string;
  emoji: string;
  minAge: number;
  cost: number;
  stats: Partial<Record<StatKey, number>>;
  flag?: string;
  category?: string;
  perks?: HobbyPerk[];
  sector?: string;
  compete?: { label: string; emoji: string; prize: number };
  income?: { label: string; base: number };
}

export interface Hobby {
  id: string;
  skill: number;
  sinceAge: number;
  practiced?: boolean;
  /** Kosten pro Jahr in Landeswährung (beim Start festgelegt). */
  cost?: number;
  /** Wettbewerb in diesem Jahr schon gemacht. */
  competed?: boolean;
  wins?: number;
  /** Nebeneinkommen gesamt (brutto, Landeswährung). */
  earned?: number;
  /** Nebeneinkommen im letzten Jahr. */
  lastIncome?: number;
}

interface HobbyMoment {
  text: string;
  stats?: Partial<Record<StatKey, number>>;
  skill?: number;
  money?: number;
  minLevel?: number;
}

const DATA = localize(hobbyDataRaw) as unknown as { levels: { min: number; name: string }[]; moments: Record<string, HobbyMoment[]> };
export const HOBBY_LEVELS = DATA.levels;

export const MAX_HOBBIES = 3;
/** Ab dieser Stufe (Index in HOBBY_LEVELS): Wettbewerb und Branchenkontakte. */
export const COMPETE_LEVEL = 2;
/** Ab dieser Stufe: Nebeneinkommen. */
export const INCOME_LEVEL = 3;

function hobbies(state: GameState): Hobby[] {
  const l = life(state);
  l.hobbies ??= [];
  return l.hobbies;
}

function peekHobbies(state: GameState): Hobby[] {
  return (state.extra.life as { hobbies?: Hobby[] } | undefined)?.hobbies ?? [];
}

/** Stufe 0 (Neuling) bis 4 (Meister). */
export function hobbyLevel(skill: number): number {
  let lvl = 0;
  HOBBY_LEVELS.forEach((l, i) => {
    if (skill >= l.min) lvl = i;
  });
  return lvl;
}

export function hobbyLevelName(skill: number): string {
  return HOBBY_LEVELS[hobbyLevel(skill)].name;
}

/** Fortschritt zur nächsten Stufe (0 bis 1), 1 bei Meister. */
export function hobbyProgress(skill: number): number {
  const lvl = hobbyLevel(skill);
  const next = HOBBY_LEVELS[lvl + 1];
  if (!next) return 1;
  const from = HOBBY_LEVELS[lvl].min;
  return clamp((skill - from) / (next.min - from), 0, 1);
}

function syncFlags(state: GameState, content: LifeContent) {
  const mine = hobbies(state);
  const active = mine.map((h) => content.hobbies.find((d) => d.id === h.id)).filter(Boolean) as HobbyDef[];
  const flags = new Set(content.hobbies.map((d) => d.flag).filter(Boolean) as string[]);
  for (const f of flags) setFlag(state, f, active.some((d) => d.flag === f));
  for (const d of content.hobbies) setFlag(state, `talent_${d.id}`, mine.some((h) => h.id === d.id && h.skill >= 70));
  if (mine.some((h) => h.skill >= HOBBY_LEVELS[4].min)) setFlag(state, 'hobby_meister', true);
}

/** Beste Stufe unter den aktiven Hobbys mit diesem Vorteil (−1 = keins). Zählt nur, wenn im Vorjahr geübt oder jung begonnen. */
export function perkLevel(state: GameState, content: LifeContent | undefined, perk: HobbyPerk): number {
  let best = -1;
  for (const h of peekHobbies(state)) {
    const def = content ? content.hobbies.find((d) => d.id === h.id) : HOBBY_DEFS.get(h.id);
    if (def?.perks?.includes(perk)) best = Math.max(best, hobbyLevel(h.skill));
  }
  return best;
}

/** Hobby-Definitionen für Hooks ohne Inhaltszugriff (beim Laden aus hobbies.json). */
const HOBBY_DEFS = new Map<string, HobbyDef>((localize(hobbyDataRaw) as unknown as { hobbies: HobbyDef[] }).hobbies.map((h) => [h.id, h]));

/** Kurzbeschreibung, was ein Hobby bringt (für die Anzeige). */
export function hobbyPerks(def: HobbyDef): string[] {
  const out: string[] = [];
  const statIcon: Record<StatKey, string> = { happiness: '😊', smarts: '🧠', looks: '✨', health: '❤️', fitness: '💪' };
  const stats = (Object.entries(def.stats) as [StatKey, number][]).filter(([, v]) => v > 0).map(([k]) => statIcon[k]).join('');
  if (stats) out.push(tr`${stats} beim Üben`);
  for (const p of def.perks ?? []) {
    if (p === 'health') out.push(tr`❤️ Gesundheit jedes Jahr`);
    if (p === 'grades') out.push(tr`📝 Bessere Noten`);
    if (p === 'dating') out.push(tr`💘 Bessere Dates und Partys`);
    if (p === 'renovierung') out.push(tr`🔨 Günstiger renovieren`);
    if (p === 'sprache') out.push(tr`🗣️ Lernt Fremdsprachen`);
    if (p === 'politik') out.push(tr`🏛️ Ansehen in der Partei`);
    if (p === 'kochen') out.push(tr`🥗 Gesünder leben`);
  }
  if (def.sector) out.push(tr`🤝 Kontakte für Bewerbungen`);
  if (def.compete) out.push(`${def.compete.emoji} ${def.compete.label}`);
  if (def.income) out.push(tr`💶 ${def.income.label}`);
  return out;
}

export function hobbyOptions(state: GameState, content: LifeContent) {
  const ch = state.character;
  const mine = hobbies(state);
  const poor = ch.age < 18 && people(state).wealth === 'arm';
  return content.hobbies.map((h) => {
    const own = mine.find((m) => m.id === h.id);
    let reason: string | undefined;
    if (own) reason = undefined;
    else if (ch.age < h.minAge) reason = tr`Ab ${h.minAge}.`;
    else if (mine.length >= MAX_HOBBIES) reason = tr`Höchstens ${MAX_HOBBIES} Hobbys.`;
    else if (poor && h.cost > 300) reason = tr`Zu teuer für deine Familie.`;
    else if (ch.age >= 18 && ch.money < world.localPrice(state, h.cost)) reason = tr`Zu teuer.`;
    else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
    return { hobby: h, own, eligible: !own && !reason, reason, cost: world.localPrice(state, h.cost), perks: hobbyPerks(h) };
  });
}

export function startHobby(state: GameState, content: LifeContent, id: string) {
  const opt = hobbyOptions(state, content).find((o) => o.hobby.id === id);
  if (!opt) throw new Error(`Unbekanntes Hobby "${id}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Schon dabei.` };
  const next = clone(state);
  hobbies(next).push({ id, skill: 5, sinceAge: next.character.age, cost: opt.cost });
  syncFlags(next, content);
  const text = tr`${opt.hobby.emoji} Neues Hobby: ${opt.hobby.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function stopHobby(state: GameState, content: LifeContent, id: string): GameState {
  const next = clone(state);
  const l = life(next);
  const def = content.hobbies.find((h) => h.id === id);
  l.hobbies = hobbies(next).filter((h) => h.id !== id);
  syncFlags(next, content);
  if (def) log(next, tr`Du hörst mit ${def.name} auf.`);
  return next;
}

export function practiceHobby(state: GameState, content: LifeContent, id: string) {
  const own = hobbies(state).find((h) => h.id === id);
  const def = content.hobbies.find((h) => h.id === id);
  if (!own || !def) throw new Error('Dieses Hobby hast du nicht.');
  if (own.practiced) return { state, success: false, text: tr`Dieses Jahr schon geübt.` };
  const next = clone(state);
  const h = hobbies(next).find((x) => x.id === id)!;
  h.practiced = true;
  const text = withRng(next, (rng) => {
    const beforeLevel = hobbyLevel(h.skill);
    const talent = def.category === 'sport' ? next.character.stats.fitness : next.character.stats.smarts;
    // Am Anfang geht es schnell, oben wird jeder Punkt hart erarbeitet.
    const gain = Math.max(1, Math.round((rng.int(4, 10) + talent / 30) * (1.15 - h.skill / 160)));
    h.skill = clampStat(h.skill + gain);
    for (const [k, v] of Object.entries(def.stats) as [StatKey, number][]) addStat(next, k, v > 0 ? rng.int(1, v) : v);
    if (def.perks?.includes('sprache')) learnLanguage(next, gain);
    const lvl = hobbyLevel(h.skill);
    if (lvl > beforeLevel) return tr`${def.emoji} ${def.name}: Neue Stufe „${HOBBY_LEVELS[lvl].name}“ (Können ${h.skill}).`;
    return tr`${def.emoji} ${def.name} geübt (Können ${h.skill}).`;
  });
  syncFlags(next, content);
  log(next, text);
  return { state: next, success: true, text };
}

/** Sprachen lernen: Englisch, als Muttersprachler Spanisch. */
function learnLanguage(state: GameState, gain: number) {
  const native = languageOf(world.countryId(state));
  const lang = native === 'en' ? 'es' : 'en';
  const hd = housing(state);
  hd.languages[lang] = clamp((hd.languages[lang] ?? 0) + Math.round(gain * 0.8), 0, 100);
}

// ---------------------------------------------------------------------------
// Wettbewerb

export function competeOption(state: GameState, content: LifeContent, id: string) {
  const h = peekHobbies(state).find((x) => x.id === id);
  const def = content.hobbies.find((d) => d.id === id);
  if (!h || !def?.compete) return null;
  let reason: string | undefined;
  if (hobbyLevel(h.skill) < COMPETE_LEVEL) reason = tr`Ab Stufe „${HOBBY_LEVELS[COMPETE_LEVEL].name}“.`;
  else if (h.competed) reason = tr`Dieses Jahr schon angetreten.`;
  else if (hasFlag(state, 'inHaft')) reason = tr`Nicht in Haft.`;
  const chance = clamp((h.skill - 35) / 70 + (state.character.stats.happiness - 50) / 500, 0.05, 0.85);
  return { def, chance, prize: world.localPrice(state, def.compete.prize), eligible: !reason, reason };
}

export function competeHobby(state: GameState, content: LifeContent, id: string) {
  const opt = competeOption(state, content, id);
  if (!opt) throw new Error(`Für "${id}" gibt es keinen Wettbewerb.`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const h = hobbies(next).find((x) => x.id === id)!;
  const def = opt.def;
  h.competed = true;
  const text = withRng(next, (rng) => {
    if (rng.chance(opt.chance)) {
      const prize = Math.round(opt.prize * (0.5 + h.skill / 200));
      next.character.money += prize;
      h.wins = (h.wins ?? 0) + 1;
      h.skill = clampStat(h.skill + 2);
      addStat(next, 'happiness', 6);
      setFlag(next, 'hobby_sieg', true);
      let extra = '';
      // Sport-Talente fallen bei Siegen auf.
      if (def.category === 'sport' && next.character.age <= 20 && h.skill >= 75 && !hasFlag(next, 'nachwuchskader')) {
        setFlag(next, 'nachwuchskader', true);
        extra = tr` Ein Scout spricht dich an: Du kommst in den Nachwuchskader.`;
      }
      return tr`${def.compete!.emoji} ${def.compete!.label}: Gewonnen! ${formatMoney(prize, next)} Preisgeld.${extra}`;
    }
    h.skill = clampStat(h.skill + 1);
    const place = rng.int(2, 12);
    addStat(next, 'happiness', place <= 3 ? 1 : -2);
    return place <= 3 ? tr`${def.compete!.emoji} ${def.compete!.label}: Platz ${place}. Knapp am Sieg vorbei.` : tr`${def.compete!.emoji} ${def.compete!.label}: Platz ${place}. Nächstes Jahr wieder.`;
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Chance in Prozent für die Anzeige. */
export function competeChance(state: GameState, content: LifeContent, id: string): number {
  const o = competeOption(state, content, id);
  return o ? percent(o.chance) : 0;
}

// ---------------------------------------------------------------------------
// Jahreslauf

/**
 * Nebeneinkommen aus Hobbys (brutto, Landeswährung) für das neue Jahr. Läuft vor der Jahresbilanz und wird dort wie
 * Lohn versteuert. Nur für Hobbys, die im Vorjahr geübt wurden.
 */
export function hobbyIncome(state: GameState, content: LifeContent, rng: Rng, age: number): number {
  if (age < 14 || hasFlag(state, 'inHaft')) return 0;
  let sum = 0;
  for (const h of peekHobbies(state)) {
    const def = content.hobbies.find((d) => d.id === h.id);
    h.lastIncome = 0;
    if (!def?.income || !h.practiced || hobbyLevel(h.skill) < INCOME_LEVEL) continue;
    const share = 0.4 + 0.6 * clamp((h.skill - 70) / 30, 0, 1);
    const amount = Math.round(world.localPrice(state, def.income.base) * share * (0.7 + rng.next() * 0.6));
    h.lastIncome = amount;
    h.earned = (h.earned ?? 0) + amount;
    sum += amount;
    if ((h.earned ?? 0) >= world.localPrice(state, 20_000)) setFlag(state, 'hobby_verdienst', true);
  }
  if (sum > 0) log(state, tr`💶 Nebeneinkommen aus Hobbys: ${formatMoney(sum, state)} (brutto).`, age);
  return sum;
}

export function yearHobbies(state: GameState, content: LifeContent, rng: Rng) {
  const age = state.character.age + 1;
  const l = life(state);
  for (const h of hobbies(state)) {
    const def = content.hobbies.find((d) => d.id === h.id);
    if (h.practiced && def) {
      const lvl = hobbyLevel(h.skill);
      // Laufende Wirkung des geübten Hobbys.
      if (def.perks?.includes('health') && lvl >= 1) addStat(state, 'health', lvl >= 4 ? 2 : 1);
      if (def.perks?.includes('kochen') && lvl >= 2) addStat(state, 'health', 1);
      if (def.perks?.includes('grades') && l.stage && lvl >= 1) l.grades = clampStat(l.grades + lvl);
      if (def.perks?.includes('politik') && lvl >= 1) {
        const p = (l as { politics?: { party: string | null; partyRank: number; approval: number; office: unknown } }).politics;
        if (p?.party) p.partyRank = clamp(p.partyRank + lvl, 0, 100);
        if (p?.office) p.approval = clamp(p.approval + 1, 0, 100);
      }
      // Zufallsmoment.
      const pool = (DATA.moments[def.category ?? ''] ?? []).filter((m) => (m.minLevel ?? 0) <= lvl);
      if (pool.length && rng.chance(0.18)) {
        const m = rng.pick(pool);
        for (const [k, v] of Object.entries(m.stats ?? {}) as [StatKey, number][]) addStat(state, k, v);
        if (m.skill) h.skill = clampStat(h.skill + m.skill);
        let text = `${def.emoji} ${m.text}`;
        if (m.money) {
          const amount = world.localPrice(state, m.money);
          state.character.money += amount;
          text += ` (${amount > 0 ? '+' : ''}${formatMoney(amount, state)})`;
        }
        log(state, text, age);
      }
    }
    if (!h.practiced) h.skill = clampStat(h.skill - 2);
    h.practiced = false;
    h.competed = false;
  }
  syncFlags(state, content);
}

registerHouseholdCost((state, age) => {
  if (age < 18) return 0;
  return peekHobbies(state).reduce((sum, h) => sum + (h.cost ?? 0), 0);
}, 'hobbys');

// Heimwerken: Arbeitslohn bei Renovierungen sparen (bis 24 % als Meister).
registerCostFactor((state, kind) => {
  if (kind !== 'renovierung') return 1;
  const lvl = perkLevel(state, undefined, 'renovierung');
  return lvl >= 1 ? 1 - 0.06 * lvl : 1;
});

// Branchenkontakte aus dem Hobby: Bewerbungen in der Branche klappen öfter.
registerContactBonus((state, sector) => {
  let f = 1;
  for (const h of peekHobbies(state)) {
    const def = HOBBY_DEFS.get(h.id);
    const lvl = hobbyLevel(h.skill);
    if (def?.sector === sector && lvl >= COMPETE_LEVEL) f = Math.max(f, 1.08 + 0.05 * (lvl - COMPETE_LEVEL));
  }
  return f;
});

// Musik, Tanzen, Kochen …: wirkt bei Dates und auf Partys.
registerSceneOpen((state, sc) => {
  if (sc.kind !== 'date' && sc.kind !== 'party') return;
  const lvl = perkLevel(state, undefined, 'dating');
  if (lvl >= 1) sc.ctx.bonus = (Number(sc.ctx.bonus) || 0) + 0.02 * lvl;
});
