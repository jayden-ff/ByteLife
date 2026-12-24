/*
 * Kinder und Enkel mit Charakter: zwei Züge, fünf eigene Werte, ein eigener Weg mit vier Stufen, Liebe und eigene Kinder.
 * Züge, Wege und Sätze stehen in content/de/kinder.json. Ohne gespeicherte Daten (Babys, alte Stände) liefert kidOf()
 * feste Werte aus Seed und Name. Mit 18 wählt das Kind seinen Weg nach Zügen, Werten und Erziehung.
 * Die Werte zählen auch für die Dynastie: Wer als Kind weiterspielt, übernimmt sie.
 */
import { clampStat, inRange, Rng, STAT_KEYS, type GameState, type Range, type StatKey, type Stats } from '../core';
import raw from '../content/de/kinder.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { genderTitle } from './gender';
import { registerYearHook } from './hooks';
import { addPerson, formatLifeText, freeFirstNames, localNames, people, personAge, personById, registerInteractions, registerKidMatcher, type Gender, type Interaction, type Person } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, hash, log, setFlag } from './util';
import { world } from './world';

export interface KidTrait { id: string; emoji: string; name: string; boost: Partial<Stats>; paths: Record<string, number>; /** Sätze für 1 bis 5, 6 bis 12 und 13 bis 17 Jahre. */ lines: string[] }
export interface KidPath { id: string; emoji: string; name: string; sector?: string; stat: StatKey; titles: string[]; ups: string[]; down: string }
const DATA = localize(raw) as unknown as { traits: KidTrait[]; paths: KidPath[]; scenes: unknown[] };
export const KID_TRAITS = DATA.traits;
export const KID_PATHS = DATA.paths;
export const ADOPTION_SCENES = DATA.scenes;

export interface KidPartner { firstName: string; gender: Gender; since: number; married?: boolean }
export interface KidData {
  traits: string[];
  stats: Stats;
  /** Was die Erziehung angestoßen hat: Weg-Id und Gewicht. */
  nudge?: Record<string, number>;
  path?: string;
  /** Stufe auf dem Weg, 0 bis 3. */
  level?: number;
  partner?: KidPartner;
  /** So viele eigene Kinder will es höchstens. */
  wants?: number;
  /** Schon erzählte Sätze (Zug und Altersstufe). */
  told?: string[];
  /** Gemeinsames Kind im Duell: letztes erlebtes Lebensjahr und die Sätze dazu, für den anderen Elternteil. */
  bis?: number;
  zeilen?: { a: number; text: string }[];
}

const traitOf = (id: string) => KID_TRAITS.find((t) => t.id === id);
export const kidPathOf = (id: string | undefined) => KID_PATHS.find((p) => p.id === id);
const isKid = (p: Person) => p.role === 'kind' || p.role === 'enkel';

/** Züge und Werte, gespeichert oder fest aus Seed, Id und Name. Zwei Drittel eigener Wurf, ein Drittel von der Figur (nicht bei Adoption). */
export function kidOf(state: GameState, p: Person): KidData {
  if (p.kid) return p.kid;
  const rng = new Rng(hash(`${state.seed}:${p.id}:${p.firstName}`));
  const a = rng.pick(KID_TRAITS);
  const b = rng.pick(KID_TRAITS.filter((t) => t.id !== a.id));
  const own = p.origin !== 'adoption' && p.role === 'kind';
  const stats = Object.fromEntries(STAT_KEYS.map((k) => {
    const roll = rng.int(30, 85);
    const base = own ? roll * 0.67 + state.character.stats[k] * 0.33 : roll;
    return [k, clampStat(Math.round(base + (a.boost[k] ?? 0) + (b.boost[k] ?? 0)))];
  })) as Stats;
  return { traits: [a.id, b.id], stats };
}

/** Wie kidOf, legt die Daten aber fest ab, damit man sie ändern kann. */
export const ensureKid = (state: GameState, p: Person): KidData => (p.kid ??= structuredClone(kidOf(state, p)));
export const kidTraits = (state: GameState, p: Person): KidTrait[] => kidOf(state, p).traits.map(traitOf).filter((t): t is KidTrait => !!t);

const say = (state: GameState, p: Person, text: string) => formatLifeText({ ...state, subjectId: p.id }, text);

/** Wohin es das Kind zieht: Züge, passender Wert, Erziehung, Bindung. */
function pathWeights(state: GameState, p: Person): number[] {
  const k = kidOf(state, p);
  return KID_PATHS.map((path) => {
    let w = 0.35 + (k.nudge?.[path.id] ?? 0);
    for (const t of kidTraits(state, p)) w += t.paths[path.id] ?? 0;
    w *= 0.4 + k.stats[path.stat] / 60;
    if (path.id === 'krumm') w *= p.bond < 40 ? 1.6 : p.bond > 70 ? 0.4 : 0.9;
    if (path.id === 'keller') w *= k.stats.smarts > 60 ? 0.5 : 1;
    return Math.max(0.05, w);
  });
}

function setPath(p: Person, k: KidData, path: KidPath, level = 0) {
  k.path = path.id;
  setLevel(p, k, level);
}

function setLevel(p: Person, k: KidData, level: number) {
  const path = kidPathOf(k.path);
  if (!path) return;
  k.level = clamp(level, 0, 3);
  p.occupation = genderTitle(path.titles[k.level], p.gender);
  p.sector = path.sector;
}

const kidsOf = (state: GameState, p: Person) => people(state).list.filter((x) => x.role === 'enkel' && x.parentId === p.id);

function grandchild(state: GameState, content: LifeContent, rng: Rng, parent: Person, age: number) {
  const first = !people(state).list.some((x) => x.role === 'enkel');
  const baby = addPerson(state, content, rng, { role: 'enkel', age, origin: 'familie', lastName: parent.lastName, bond: clampStat(Math.round(parent.bond * 0.6) + rng.int(10, 30)) });
  baby.ageOffset = -age;
  baby.sinceAge = age;
  baby.parentId = parent.id;
  setFlag(state, 'grosseltern', true);
  log(state, tr`🍼 ${parent.firstName} bekommt ein Baby: ${baby.firstName}.`, age);
  if (first) (state.scheduled ??= []).push({ eventId: 'enkelkind', atAge: age, subjectId: parent.id });
}

function marry(state: GameState, p: Person, k: KidData, age: number) {
  if (!k.partner) return;
  k.partner.married = true;
  log(state, tr`💒 ${p.firstName} und ${k.partner.firstName} wollen heiraten.`, age);
  if (p.role === 'kind') (state.scheduled ??= []).push({ eventId: 'kind_hochzeit', atAge: age, subjectId: p.id });
}

/** Liebe und eigene Kinder. Enkel bekommen Partner, aber keine Urenkel als Personen, sonst wird die Liste zu lang. */
function yearLove(state: GameState, content: LifeContent, rng: Rng, p: Person, k: KidData, age: number) {
  const a = age + p.ageOffset;
  if (!k.partner) {
    if (a < 20 || a > 55 || !rng.chance(a < 40 ? 0.14 : 0.05)) return;
    const gender: Gender = rng.chance(0.1) ? p.gender : p.gender === 'f' ? 'm' : 'f';
    const names = localNames(state);
    const pool = gender === 'f' ? names?.female ?? content.names.firstNames.female : names?.male ?? content.names.firstNames.male;
    k.partner = { firstName: rng.pick(freeFirstNames(state, pool)), gender, since: a };
    if (p.role === 'kind') log(state, tr`💞 ${p.firstName} stellt dir ${k.partner.firstName} vor. Du nickst freundlich und musterst die Schuhe.`, age);
    return;
  }
  if (rng.chance(k.partner.married ? 0.008 : 0.06)) {
    if (p.role === 'kind') log(state, tr`💔 ${p.firstName} und ${k.partner.firstName} trennen sich.`, age);
    delete k.partner;
    return;
  }
  if (!k.partner.married && a - k.partner.since >= 2 && rng.chance(0.2)) return marry(state, p, k, age);
  if (p.role !== 'kind') return;
  k.wants ??= rng.weightedIndex([22, 28, 35, 15]);
  if (a >= 23 && a <= 42 && kidsOf(state, p).length < k.wants && rng.chance(0.2)) grandchild(state, content, rng, p, age);
}

function yearPath(state: GameState, rng: Rng, p: Person, k: KidData, age: number) {
  const a = age + p.ageOffset;
  if (!k.path) {
    const path = KID_PATHS[rng.weightedIndex(pathWeights(state, p))];
    // Alte Spielstände: Ältere Kinder steigen passend zum Alter ein.
    setPath(p, k, path, a > 35 ? rng.int(1, 2) : a > 25 ? rng.int(0, 2) : 0);
    if (a <= 19) log(state, tr`${path.emoji} ${p.firstName} geht jetzt eigene Wege: ${path.name}.`, age);
    return;
  }
  if (a > 62 || a < 20) return;
  const path = kidPathOf(k.path)!;
  const level = k.level ?? 0;
  const skill = k.stats[path.stat] / 100;
  const up = level >= 3 ? 0 : (0.07 + skill * 0.13) * (level === 2 ? 0.35 : 1);
  if (rng.chance(up)) {
    setLevel(p, k, level + 1);
    if (p.role === 'kind') {
      log(state, `${path.emoji} ${say(state, p, path.ups[level])}`, age);
      if (level + 1 === 3) setFlag(state, 'kind_ganz_oben', true);
    }
  } else if (level > 0 && rng.chance(0.035)) {
    setLevel(p, k, level - 1);
    if (p.role === 'kind') log(state, `${path.emoji} ${say(state, p, path.down)}`, age);
  }
}

/** Ein Jahr im Leben eines Kindes oder Enkels. */
function kidYear(state: GameState, content: LifeContent, rng: Rng, p: Person, k: KidData, age: number) {
  const a = age + p.ageOffset;
  if (a >= 18) {
    yearPath(state, rng, p, k, age);
    yearLove(state, content, rng, p, k, age);
    return;
  }
  for (const key of ['smarts', 'fitness', 'looks'] as const) k.stats[key] = clampStat(k.stats[key] + rng.int(-1, 2));
  k.stats.happiness = clampStat(k.stats.happiness + rng.int(-3, 3) + (p.bond >= 70 ? 1 : p.bond < 35 ? -3 : 0));
  // Ab und zu ein Satz, der zum Charakter passt.
  const stage = a < 1 ? -1 : a < 6 ? 0 : a < 13 ? 1 : 2;
  const open = stage < 0 ? [] : kidTraits(state, p).filter((t) => !k.told?.includes(`${t.id}${stage}`));
  if (open.length && rng.chance(p.role === 'kind' ? 0.3 : 0.12)) {
    const t = rng.pick(open);
    (k.told ??= []).push(`${t.id}${stage}`);
    log(state, `${t.emoji} ${say(state, p, t.lines[stage])}`, age);
  }
}

registerYearHook((state, content, rng, age) => {
  for (const p of people(state).list.filter((x) => isKid(x) && x.alive && !x.temp && age + x.ageOffset >= 0)) {
    const a = age + p.ageOffset;
    const k = ensureKid(state, p);
    // Gemeinsames Kind im Duell: Wer zuerst dran ist, erlebt das Jahr, der andere Elternteil bekommt dieselben Sätze.
    if (p.duell && (k.bis ?? -1) >= a) {
      for (const z of k.zeilen ?? []) if (z.a === a) log(state, z.text, age);
      continue;
    }
    const from = state.character.log.length;
    kidYear(state, content, rng, p, k, age);
    if (!p.duell) continue;
    k.bis = a;
    k.zeilen = [...(k.zeilen ?? []), ...state.character.log.slice(from).map((e) => ({ a, text: e.text }))].slice(-12);
  }
});

// ---------------------------------------------------------------------------
// Bedingung, Personenwahl und Effekt für Ereignisse

export interface KidSpec {
  trait?: string | string[];
  path?: string | string[];
  level?: Range;
  stats?: Partial<Record<StatKey, Range>>;
  adopted?: boolean;
  twin?: boolean;
  partner?: boolean;
  /** Anzahl eigener Kinder. */
  kids?: Range;
}
const arr = (v: string | string[]) => (Array.isArray(v) ? v : [v]);

function matches(state: GameState, p: Person, raw: unknown): boolean {
  if (!isKid(p)) return false;
  const s = raw as KidSpec;
  const k = kidOf(state, p);
  return (!s.trait || arr(s.trait).some((t) => k.traits.includes(t))) &&
    (!s.path || arr(s.path).includes(k.path ?? '')) &&
    (!s.level || inRange(k.level ?? 0, s.level)) &&
    (!s.stats || Object.entries(s.stats).every(([key, r]) => inRange(k.stats[key as StatKey], r as Range))) &&
    (s.adopted === undefined || (p.origin === 'adoption') === s.adopted) &&
    (s.twin === undefined || !!personById(state, p.twinId)?.alive === s.twin) &&
    (s.partner === undefined || !!k.partner === s.partner) &&
    (!s.kids || inRange(kidsOf(state, p).filter((x) => x.alive).length, s.kids));
}
registerKidMatcher(matches);
/** Nur für Antworten und Folgeereignisse: Das beteiligte Kind passt. Für die Auswahl des Kindes steht kid in subject. */
registerLifeCondition('kid', (s, v) => {
  const p = personById(s, s.subjectId);
  return !!p && matches(s, p, v);
});

/** Wirkt auf das beteiligte Kind: { stats, nudge: { sport: 2 }, path, level: +1, partner: "weg" }. */
registerLifeEffect('kidFx', () => (s, v) => {
  const p = personById(s, s.subjectId);
  if (!p || !isKid(p)) return;
  const fx = v as { stats?: Partial<Stats>; nudge?: Record<string, number>; path?: string; level?: number; partner?: 'weg' };
  const k = ensureKid(s, p);
  for (const [key, d] of Object.entries(fx.stats ?? {}) as [StatKey, number][]) k.stats[key] = clampStat(k.stats[key] + d);
  for (const [id, d] of Object.entries(fx.nudge ?? {})) (k.nudge ??= {})[id] = (k.nudge?.[id] ?? 0) + d;
  const path = kidPathOf(fx.path);
  if (path) setPath(p, k, path);
  if (fx.level && k.path) setLevel(p, k, (k.level ?? 0) + fx.level);
  if (fx.partner === 'weg') delete k.partner;
});

// ---------------------------------------------------------------------------
// Erziehen und Einmischen

const has = (state: GameState, p: Person, ...ids: string[]) => kidOf(state, p).traits.some((t) => ids.includes(t));

registerInteractions({
  options: (state, p) => {
    const age = state.character.age;
    const a = personAge(state, p);
    if (age < 16) return [];
    const out: Interaction[] = [];
    const add = (id: string, emoji: string, label: string, eur = 0) => out.push({ id, emoji, label, raise: p.role === 'kind', ...(eur ? { cost: world.localPrice(state, eur) } : {}) });
    if (p.role === 'enkel') {
      if (a < 18) add('e_verwoehnen', '🍦', tr`Verwöhnen`, 60);
      if (a >= 4) add('e_frueher', '📻', tr`Von früher erzählen`);
      return out;
    }
    if (p.role !== 'kind') return [];
    if (a < 18) {
      if (a >= 4) add('k_lernen', '📐', tr`Lernen fördern`, 200);
      if (a >= 4) add('k_sport', '⚽', tr`Sportverein`, 150);
      if (a >= 4) add('k_kreativ', '🎨', tr`Kreativ fördern`, 150);
      if (a >= 2) add('k_grenzen', '🛑', tr`Grenzen setzen`);
      if (a >= 13) add('k_zukunft', '🧭', tr`Über die Zukunft reden`);
      return out;
    }
    const k = kidOf(state, p);
    add('k_geld', '🤝', tr`Mit Geld helfen`, 3000);
    if ((k.level ?? 0) < 3) add('k_draengen', '📈', tr`Zu mehr drängen`);
    if (k.path === 'krumm' || k.path === 'keller') add('k_umkehr', '🧭', tr`Zum Neuanfang überreden`);
    if (a >= 25 && a <= 40 && !kidsOf(state, p).length) add('k_enkel', '🍼', tr`Nach Enkeln fragen`);
    return out;
  },
  run: (state, _content, p, action, rng) => {
    const n = p.firstName;
    const k = ensureKid(state, p);
    const bond = (d: number) => { p.bond = clampStat(p.bond + d); };
    const up = (key: StatKey, d: number) => { k.stats[key] = clampStat(k.stats[key] + d); };
    const nudge = (...ids: string[]) => { for (const id of ids) (k.nudge ??= {})[id] = (k.nudge?.[id] ?? 0) + 0.8; };
    const ok = (text: string) => ({ success: true, text });
    const no = (text: string) => ({ success: false, text });
    switch (action.id) {
      case 'k_lernen':
        up('smarts', rng.int(3, 6));
        nudge('wissen', 'medizin');
        if (has(state, p, 'wildfang', 'zappelig', 'vertraeumt')) { bond(-3); return ok(tr`${n} lernt mit. Widerwillig, zappelnd und unter dem Tisch, aber es bleibt etwas hängen.`); }
        bond(4);
        return ok(tr`${n} saugt alles auf. Am Ende erklärt dir ${n} die Bruchrechnung.`);
      case 'k_sport':
        up('fitness', rng.int(4, 7));
        up('health', 2);
        nudge('sport');
        if (has(state, p, 'schuechtern', 'vertraeumt')) { bond(-2); return ok(tr`${n} pflückt beim Fußball Gänseblümchen. Die frische Luft zählt trotzdem.`); }
        bond(5);
        return ok(tr`${n} liebt den Verein. Du liebst ihn auch, nur nicht sonntags um sieben.`);
      case 'k_kreativ':
        up('happiness', 5);
        up('looks', 2);
        nudge('kunst', 'netz');
        bond(5);
        return ok(rng.pick([tr`${n} malt ein Bild von dir. Du hast darauf sieben Finger und ein sehr freundliches Gesicht.`, tr`${n} führt ein Theaterstück auf. Es dauert drei Stunden. Du spielst den Busch.`]));
      case 'k_grenzen':
        up('health', 2);
        k.nudge = { ...k.nudge, krumm: (k.nudge?.krumm ?? 0) - 1.2, keller: (k.nudge?.keller ?? 0) - 0.6 };
        if (has(state, p, 'stur', 'frech', 'wildfang')) { bond(-8); return no(tr`${n} erklärt eure Regeln für ungültig. Es wird laut. Hängen bleibt trotzdem etwas.`); }
        bond(-2);
        return ok(tr`${n} mault, hält sich aber daran. Meistens. Wenn du hinsiehst.`);
      case 'k_zukunft': {
        bond(3);
        const w = pathWeights(state, p);
        const path = KID_PATHS[w.indexOf(Math.max(...w))];
        nudge(path.id);
        return ok(tr`${path.emoji} Gerade zieht es ${n} am ehesten hierhin: ${path.name}. Du nickst und meinst es fast immer ernst.`);
      }
      case 'k_geld':
        bond(rng.int(6, 11));
        if ((k.level ?? 0) === 0 && rng.chance(0.3)) { setLevel(p, k, 1); return ok(tr`Dein Geld gibt ${n} den nötigen Schubs. Neuer Stand: ${p.occupation ?? ''}.`); }
        return ok(tr`${n} nimmt das Geld, umarmt dich und kauft davon ein Sofa.`);
      case 'k_draengen':
        if (rng.chance(has(state, p, 'ehrgeizig', 'geschaeftig') ? 0.4 : 0.18)) { setLevel(p, k, (k.level ?? 0) + 1); bond(-2); return ok(tr`${n} hat sich einen Ruck gegeben. Neuer Stand: ${p.occupation ?? ''}.`); }
        bond(-9);
        return no(tr`${n} fragt, ob du auch einmal anrufst, ohne etwas zu wollen.`);
      case 'k_umkehr': {
        if (!rng.chance(clamp((p.bond - 20) / 110, 0.05, 0.7))) { bond(-6); return no(tr`${n} hört dir lange zu und sagt dann: „Nein.“`); }
        const w = pathWeights(state, p).map((x, i) => (['krumm', 'keller'].includes(KID_PATHS[i].id) ? 0 : x));
        const path = KID_PATHS[rng.weightedIndex(w)];
        setPath(p, k, path);
        bond(8);
        return ok(tr`${path.emoji} ${n} fängt neu an: ${path.name}.`);
      }
      case 'k_enkel':
        bond(-5);
        k.wants = Math.min(3, (k.wants ?? 1) + (rng.chance(0.3) ? 1 : 0));
        return no(tr`${n} schenkt dir eine Zimmerpflanze. „Üb erst mal damit.“`);
      case 'e_verwoehnen': {
        bond(rng.int(8, 14));
        addStat(state, 'happiness', 3);
        const parent = personById(state, p.parentId);
        if (parent) parent.bond = clampStat(parent.bond - 1);
        return ok(tr`Eis vor dem Mittagessen, danach Kuchen. ${n} schwört, zu Hause nichts zu sagen, und sagt alles.`);
      }
      default:
        bond(rng.int(3, 8));
        up('smarts', 1);
        addStat(state, 'happiness', 3);
        return ok(rng.pick([tr`Du erzählst ${n} von früher. In dieser Fassung hast du gegen einen Bären gewonnen.`, tr`${n} fragt, ob es früher schon Farben gab. Du musst kurz überlegen.`]));
    }
  },
});

// ---------------------------------------------------------------------------
// Anzeige

export interface KidView { traits: KidTrait[]; stats: Stats; path?: KidPath; level: number; family?: string }
export function kidView(state: GameState, p: Person): KidView | null {
  if (!isKid(p)) return null;
  const k = kidOf(state, p);
  const n = kidsOf(state, p).filter((x) => x.alive).length;
  const parent = personById(state, p.parentId);
  const twin = personById(state, p.twinId);
  const parts = [
    p.origin === 'adoption' ? tr`adoptiert` : '',
    twin ? tr`Zwilling von ${twin.firstName}` : '',
    parent ? tr`Kind von ${parent.firstName}` : '',
    k.partner ? (k.partner.married ? tr`verheiratet mit ${k.partner.firstName}` : tr`zusammen mit ${k.partner.firstName}`) : '',
    n ? (n === 1 ? tr`1 Kind` : tr`${n} Kinder`) : '',
  ].filter(Boolean);
  return { traits: kidTraits(state, p), stats: k.stats, path: kidPathOf(k.path), level: k.level ?? 0, ...(parts.length ? { family: parts.join(' · ') } : {}) };
}

registerMetric('grandchildren', (c) => people(c.state).list.filter((p) => p.role === 'enkel').length);
registerMetric('adopted', (c) => people(c.state).list.filter((p) => p.role === 'kind' && p.origin === 'adoption').length);
