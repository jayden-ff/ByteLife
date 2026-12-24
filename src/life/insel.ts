/*
 * Gestrandet: Nach einem Absturz oder Untergang überlebt die Figur mit einer Gruppe auf einer Insel. Zustand life.insel,
 * Inhalte in content/de/insel.json, Vorfälle in events-insel.json (insel_v_…, gezogen nur hier). Rettung und Heimkehr: insel-heim.ts.
 *
 * - Ein Zug = eine Tat an einem Ort. Danach vergehen Tage (anfangs einer, später Wochen), alle essen, trinken und helfen mit.
 * - Wasser, Essen und Frieden (0 bis 100) halten die Gruppe am Leben. Ohne Vorräte sinkt die echte Gesundheit der Figur.
 * - Die Gruppe besteht aus echten Personen (people.ts, Herkunft "insel"), Bindung = Vertrauen. Jemand aus dem eigenen Leben ist fast immer dabei.
 * - Wege nach Hause: Signal (Schiff oder Flieger), Funkgerät, Floß und das Geheimnis der Insel, das in jedem Leben ein anderes ist.
 */
import { conditionContext, drawEvent, inRange, kill, pickChoices, pickPool, type EventCatalog, type GameState, type Range, type Rng } from '../core';
import raw from '../content/de/insel.json';
import { localize, tr } from '../i18n';
import { book, classSubject, registerInselSubject, registerTextWords } from './hooks';
import { addPerson, living, partnerOf, people, personAge, personById, personDies, playerGender, type Person } from './people';
import { tripBlocker } from './reisen';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, withRng } from './util';
import { adultOk } from './volljaehrig';
import { world } from './world';

export type InselOrt = 'feuer' | 'wrack' | 'strand' | 'wald' | 'quelle' | 'gipfel' | 'bucht' | 'geheim' | 'nebel';
type Kann = 'wasser' | 'essen' | 'lager' | 'floss' | 'signal' | 'funk' | 'heilen' | 'frieden' | 'nichts';

/** Wirkung auf die Insel, auch als Effekt „insel“ in Ereignissen. */
export interface InselFx {
  wasser?: number; essen?: number; frieden?: number; lager?: number; floss?: number; signal?: number; funk?: number; gold?: number;
  health?: number; happiness?: number; fitness?: number;
  /** Vertrauen der ganzen Gruppe. */
  alle?: number;
  ding?: string; weg?: string;
  /** „ich“, „person“ (die beteiligte) oder „keiner“. */
  chef?: string;
  /** 2: Die Gruppe zerfällt in zwei Lager, 1: wieder vereint. */
  feuer?: number;
  /** Stelle in der Namensliste der Insel. */
  name?: number;
  ende?: string;
  start?: 'flug' | 'schiff';
}
export interface InselTyp { id: string; beruf: string; kann: Kann; gut: string; reden: string[] }
interface SichtOption { label: string; p: number; s?: number; braucht?: string; ok: string; nein: string; fx?: InselFx; bleib?: boolean }
interface Sicht { id: string; emoji: string; title: string; text: string; options: SichtOption[] }
export interface InselGeheimnis {
  id: string; emoji: string; ort: string;
  tat: { label: string; hint: string; fx: InselFx; texte: string[] };
  weg: { label: string; hint: string; p: number; stat?: 'smarts' | 'fitness' | 'looks'; nein: string[]; fx?: InselFx };
}
export interface InselEnde { id: string; emoji: string; title: string; text: string }

const DATA = localize(raw) as unknown as { namen: { id: string; name: string }[]; dinge: { id: string; emoji: string; name: string }[]; typen: InselTyp[]; taten: { id: string; gut: string[]; schlecht?: string[] }[]; sicht: Sicht[]; geheimnisse: InselGeheimnis[]; enden: InselEnde[] };
export const INSEL_TYPEN = DATA.typen;
export const INSEL_GEHEIMNISSE = DATA.geheimnisse;
export const INSEL_ENDEN = DATA.enden;
export const INSEL_SICHT = DATA.sicht;

export interface InselMensch {
  id: string;
  /** Art der Zufallsbekanntschaft, fehlt bei Menschen aus dem eigenen Leben. */
  typ?: string;
  /** Sitzt nach einem Bruch am anderen Feuer. */
  drueben?: boolean;
}
export interface InselData {
  art: 'flug' | 'schiff';
  tag: number;
  zug: number;
  wasser: number;
  essen: number;
  frieden: number;
  /** 0 bis 4: nichts, Plane, Dach, Hütte, Palast. */
  lager: number;
  floss: number;
  signal: number;
  /** Teile des Funkgeräts, 0 bis 3. */
  funk: number;
  /** Wie oft das Wrack schon durchsucht wurde. */
  wrack: number;
  gold: number;
  orte: InselOrt[];
  geheim: string;
  leute: InselMensch[];
  dinge: string[];
  /** „ich“ oder eine Person-Id. */
  chef?: string;
  name?: number;
  /** Je Abschnitt ein Ring ums Eiland: wie gut es der Gruppe ging, 0 bis 100. */
  ringe: number[];
  gesehen: string[];
  sicht?: { id: string; wahl: number[] };
  letzt?: { text: string; gut?: boolean };
  ende?: string;
  /** Was sich zu Hause getan hat (insel-heim.ts). Steht es da, ist die Figur zurück. */
  heim?: { emoji: string; text: string }[];
}

/** So viele Tage vergehen je Zug: Am Anfang zählt jeder Tag, später verschwimmen die Wochen. */
const TAGE = [1, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26];
/** Spätestens dann kommt ein Frachter vorbei. */
export const INSEL_ZUEGE = TAGE.length;
export const FLOSS_AB = 50;
const LAGER_MAX = 4;

export const inselOf = (state: GameState): InselData | undefined => (state.extra.life as LifeData | undefined)?.insel ?? undefined;
const typOf = (id: string | undefined) => INSEL_TYPEN.find((t) => t.id === id);
export const inselTyp = (d: InselData, personId: string): InselTyp | undefined => typOf(d.leute.find((m) => m.id === personId)?.typ);
const geheimOf = (d: InselData) => INSEL_GEHEIMNISSE.find((g) => g.id === d.geheim) ?? INSEL_GEHEIMNISSE[0];
export const inselName = (d: InselData): string => (d.name !== undefined ? DATA.namen[d.name]?.name : undefined) ?? tr`die Insel`;
export const inselDing = (id: string) => DATA.dinge.find((x) => x.id === id);

const alive = (state: GameState, d: InselData) => d.leute.map((m) => ({ m, p: personById(state, m.id) })).filter((x): x is { m: InselMensch; p: Person } => !!x.p?.alive);
/** Wer mit am eigenen Feuer sitzt. */
export const amFeuer = (state: GameState, d: InselData): Person[] => alive(state, d).filter((x) => !x.m.drueben).map((x) => x.p);
/** Wer nach einem Bruch am anderen Feuer sitzt. */
export const drueben = (state: GameState, d: InselData): Person[] => alive(state, d).filter((x) => x.m.drueben).map((x) => x.p);
export const inselTote = (state: GameState, d: InselData): Person[] => d.leute.map((m) => personById(state, m.id)).filter((p): p is Person => !!p && !p.alive);
const kann = (state: GameState, d: InselData, k: Kann) => amFeuer(state, d).some((p) => inselTyp(d, p.id)?.kann === k);

// ---------------------------------------------------------------------------
// Stranden

/** Jemand aus dem eigenen Leben sitzt zufällig in derselben Maschine, am liebsten jemand, bei dem es spannend wird. */
function bekannte(state: GameState, rng: Rng): Person[] {
  const ok = (p: Person | undefined): p is Person => !!p && p.alive && !p.temp && !p.spieler && personAge(state, p) >= 18 && personAge(state, p) <= 78;
  const out: Person[] = [];
  const partner = partnerOf(state);
  if (ok(partner) && rng.chance(0.45)) out.push(partner);
  const rivale = personById(state, classSubject(state, { klasse: 'rivale' }, rng));
  const pool: [Person, number][] = [
    ...living(state, 'ex', 'chef').map((p) => [p, 3] as [Person, number]),
    ...living(state, 'freund', 'geschwister', 'kollege').map((p) => [p, 1] as [Person, number]),
    ...(life(state).frueher ?? []).map((p) => [p, 0.7] as [Person, number]),
    ...(rivale ? [[rivale, 4] as [Person, number]] : []),
  ].filter(([p]) => ok(p)) as [Person, number][];
  if (pool.length && (!out.length || rng.chance(0.4))) out.push(pool[rng.weightedIndex(pool.map((x) => x[1]))][0]);
  return out;
}

/** Absturz oder Untergang: Die Figur wacht am Strand auf. */
export function strande(state: GameState, content: LifeContent, rng: Rng, art: 'flug' | 'schiff') {
  const l = life(state);
  if (l.insel || hasFlag(state, 'inHaft')) return;
  const mine = bekannte(state, rng);
  const typen = [...INSEL_TYPEN];
  const leute: InselMensch[] = mine.map((p) => ({ id: p.id }));
  while (leute.length < 5 && typen.length) {
    const [t] = typen.splice(rng.int(0, typen.length - 1), 1);
    const p = addPerson(state, content, rng, { role: 'bekannt', origin: 'insel', ageRange: [22, 66], bond: rng.int(34, 56), occupation: t.beruf });
    leute.push({ id: p.id, typ: t.id });
  }
  l.insel = {
    art, tag: 1, zug: 0, wasser: 48, essen: 42, frieden: 56, lager: 0, floss: 0, signal: 0, funk: 0, wrack: 0, gold: 0,
    orte: ['feuer', 'wrack', 'strand', 'wald'], geheim: rng.pick(INSEL_GEHEIMNISSE).id, leute, dinge: [], ringe: [], gesehen: [],
  };
  const names = leute.map((m) => personById(state, m.id)!.firstName);
  const last = names.pop()!;
  l.insel.letzt = { text: tr`Du spuckst Sand. Neben dir husten ${names.join(', ')} und ${last}. Sonst ist hier niemand.` };
}

/** Einmal im Jahr, statt einer Reise: billig und mit ehrlichem Risiko. */
export const PROPELLER_RISIKO = 0.25;
export function propellerFlug(state: GameState): { cost: number; reason?: string } {
  const cost = world.localPrice(state, 240);
  const reason = state.character.age < 18 ? tr`Ab 18` : tripBlocker(state) ?? (state.character.money < cost ? tr`Zu teuer` : undefined);
  return { cost, ...(reason ? { reason } : {}) };
}
export function fliegPropeller(state: GameState, catalog: EventCatalog): { state: GameState; text: string } {
  const o = propellerFlug(state);
  if (o.reason || state.pendingEvent) return { state, text: o.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  next.character.money -= o.cost;
  book(next, 'reisen', -o.cost);
  life(next).actionsThisYear.push('reise');
  if (withRng(next, (rng) => rng.chance(PROPELLER_RISIKO))) {
    const e = catalog.byId.get('insel_absturz')!;
    next.pendingEvent = { eventId: e.id, choiceIndexes: pickChoices(e, next, conditionContext(catalog, next)) };
    return { state: next, text: '' };
  }
  addStat(next, 'happiness', 8);
  const text = withRng(next, (rng) => rng.pick([
    tr`Die Maschine wackelt, der Pilot singt. Von oben siehst du elf Inseln und eine sehr überraschte Ziege.`,
    tr`Ihr landet auf einem Fußballfeld, mitten in der zweiten Halbzeit. Es steht danach 2:2.`,
    tr`Der Motor hustet dreimal, du betest viermal. Der Sonnenuntergang war es wert.`,
    tr`Dein Fenster lässt sich öffnen. Das sollte es nicht. Tolle Fotos!`,
  ]));
  log(next, tr`🛩️ Inselhüpfen in der Propellermaschine für ${formatMoney(o.cost, next)}. ${text}`);
  return { state: next, text };
}

// ---------------------------------------------------------------------------
// Wirkungen

const pegel = (v: number) => clamp(Math.round(v), 0, 100);

export function wirke(state: GameState, d: InselData, fx: InselFx) {
  for (const k of ['wasser', 'essen', 'frieden', 'floss', 'signal'] as const) if (fx[k]) d[k] = pegel(d[k] + fx[k]!);
  if (fx.lager) d.lager = clamp(d.lager + fx.lager, 0, LAGER_MAX);
  if (fx.funk) d.funk = clamp(d.funk + fx.funk, 0, 3);
  if (fx.gold) d.gold = Math.max(0, d.gold + fx.gold);
  for (const k of ['health', 'happiness', 'fitness'] as const) if (fx[k]) addStat(state, k, fx[k]!);
  if (fx.alle) for (const p of amFeuer(state, d)) p.bond = pegel(p.bond + fx.alle);
  if (fx.ding && !d.dinge.includes(fx.ding)) d.dinge.push(fx.ding);
  if (fx.weg) d.dinge = d.dinge.filter((x) => x !== fx.weg);
  if (fx.chef) d.chef = fx.chef === 'keiner' ? undefined : fx.chef === 'person' ? state.subjectId ?? undefined : fx.chef;
  if (fx.name !== undefined) d.name = fx.name;
  if (fx.feuer === 1) for (const m of d.leute) delete m.drueben;
  if (fx.feuer === 2) spalte(state, d);
  if (fx.ende) d.ende = fx.ende;
}

/** Die Gruppe zerbricht: Wer dir am wenigsten traut, zieht ans andere Ende des Strands (zwei Leute, wenigstens einer bleibt). */
function spalte(state: GameState, d: InselData) {
  const crew = amFeuer(state, d).sort((a, b) => a.bond - b.bond);
  const partner = partnerOf(state)?.id;
  for (const p of crew.filter((x) => x.id !== partner).slice(0, Math.min(3, crew.length - 1))) if (p.bond < 55) d.leute.find((m) => m.id === p.id)!.drueben = true;
  d.wasser = pegel(d.wasser * 0.7);
  d.essen = pegel(d.essen * 0.7);
  d.frieden = Math.max(d.frieden, 48);
  if (d.chef && d.chef !== 'ich' && drueben(state, d).some((p) => p.id === d.chef)) d.chef = undefined;
}

// ---------------------------------------------------------------------------
// Taten: was man an welchem Ort tun kann

export interface InselTat {
  id: string;
  ort: InselOrt;
  label: string;
  hint: string;
  /** 0 bis 1, fehlt bei sicheren Taten. */
  chance?: number;
  /** Warum es gerade nicht geht. */
  grund?: string;
}

const stat = (s: GameState, k: 'smarts' | 'fitness' | 'looks') => s.character.stats[k];
const flossChance = (s: GameState, d: InselData, allein: boolean) =>
  clamp(0.08 + d.floss * 0.0068 + (d.wasser >= 50 ? 0.08 : 0) + (d.essen >= 40 ? 0.05 : 0) + (kann(s, d, 'floss') ? 0.05 : 0) + (allein ? 0.05 : 0), 0.05, 0.95);
const wegChance = (s: GameState, d: InselData) => {
  const w = geheimOf(d).weg;
  return clamp(w.p + (w.stat ? (stat(s, w.stat) - 50) * 0.004 : 0), 0.05, 0.98);
};

export function inselTaten(state: GameState): InselTat[] {
  const d = inselOf(state);
  if (!d) return [];
  const hat = (o: InselOrt) => d.orte.includes(o);
  const out: InselTat[] = [];
  const add = (ort: InselOrt, id: string, label: string, hint: string, chance?: number, grund?: string) => out.push({ id, ort, label, hint, ...(chance === undefined ? {} : { chance: clamp(chance, 0.05, 0.98) }), ...(grund ? { grund } : {}) });
  const crew = amFeuer(state, d);

  add('feuer', 'abend', tr`Abend am Feuer`, tr`mehr Frieden, alle rücken zusammen`);
  add('feuer', 'ruhen', tr`Ausschlafen`, tr`Gesundheit und Laune`);
  if (drueben(state, d).length) add('feuer', 'versoehnen', tr`Zum anderen Feuer gehen`, tr`die Gruppe wieder zusammenbringen`, 0.35 + d.frieden * 0.004 + (kann(state, d, 'frieden') ? 0.15 : 0));
  for (const p of crew) add('feuer', `reden:${p.id}`, tr`Mit ${p.firstName} reden`, tr`Vertrauen`);

  add('wrack', 'bergen', tr`Gepäck durchsuchen`, d.wrack === 0 ? tr`viel Essen, vielleicht Brauchbares` : tr`noch etwas Essen, vielleicht Brauchbares`, undefined, d.wrack >= 4 ? tr`Hier ist nichts mehr.` : undefined);
  if (d.funk < 3) add('wrack', 'technik', tr`Funkgerät zusammensuchen`, tr`Teil ${d.funk + 1} von 3`, 0.36 + stat(state, 'smarts') * 0.004 + (kann(state, d, 'funk') ? 0.16 : 0));
  else add('wrack', 'funken', tr`Um Hilfe funken`, tr`ein Weg nach Hause`, 0.38 + stat(state, 'smarts') * 0.004 + (kann(state, d, 'funk') ? 0.14 : 0));

  add('strand', 'fischen', tr`Fischen`, tr`viel Essen, wenn es klappt`, 0.42 + stat(state, 'fitness') * 0.003 + (kann(state, d, 'essen') ? 0.12 : 0) + (d.dinge.includes('angel') ? 0.15 : 0));
  add('strand', 'kokos', tr`Kokosnüsse ernten`, tr`etwas Essen und Wasser, sicher`);
  if (!hat('quelle')) add('strand', 'regen', tr`Regenwasser auffangen`, tr`viel Wasser, wenn es regnet`, 0.6 + (d.dinge.includes('plane') ? 0.2 : 0));

  if (d.lager < LAGER_MAX) add('wald', 'lager', [tr`Einen Unterschlupf bauen`, tr`Ein richtiges Dach bauen`, tr`Eine Hütte bauen`, tr`Die Hütte zum Palast ausbauen`][d.lager], [tr`schützt die Gesundheit`, tr`fängt Regen auf, jeden Tag Wasser`, tr`weniger Streit`, tr`weil ihr es könnt`][d.lager]);
  add('wald', 'fruechte', tr`Früchte und Pilze sammeln`, tr`Essen, aber welche sind giftig?`, 0.7 + (kann(state, d, 'heilen') ? 0.1 : 0));

  if (hat('quelle')) {
    add('quelle', 'wasser', tr`Wasser holen`, tr`viel Wasser, sicher`);
    add('quelle', 'baden', tr`Alle in die Quelle`, tr`Laune, Frieden und endlich kein Geruch`);
  }
  if (hat('gipfel')) {
    add('gipfel', 'signal', tr`Signalfeuer aufschichten`, tr`Signal ${d.signal} %, hilft bei jedem Schiff`, undefined, d.signal >= 100 ? tr`Höher geht es nicht.` : undefined);
    add('gipfel', 'ausschau', tr`Ausschau halten`, tr`vielleicht kommt jemand vorbei`, sichtChance(d, true));
  }
  if (hat('bucht')) {
    if (d.floss < 100) add('bucht', 'floss', tr`Am Floß bauen`, tr`Floß ${d.floss} %, ablegen ab ${FLOSS_AB} %`);
    if (d.floss >= FLOSS_AB) {
      add('bucht', 'ablegen', crew.length ? tr`Mit allen ablegen` : tr`Ablegen`, tr`gefährlich, ein Weg nach Hause`, flossChance(state, d, false));
      if (crew.length) add('bucht', 'allein', tr`Nachts allein ablegen`, tr`mehr Platz, keine Freunde mehr`, flossChance(state, d, true));
    }
  }
  if (hat('geheim')) {
    const g = geheimOf(d);
    add('geheim', 'geheim', g.tat.label, g.tat.hint);
    add('geheim', 'ausweg', g.weg.label, g.weg.hint, wegChance(state, d));
  } else add('nebel', 'erkunden', tr`Ins Unbekannte gehen`, tr`neue Orte finden`);
  return out;
}

export interface InselOrtView { id: InselOrt; emoji: string; label: string }
export function inselOrte(state: GameState): InselOrtView[] {
  const d = inselOf(state);
  if (!d) return [];
  const g = geheimOf(d);
  const alle: InselOrtView[] = [
    { id: 'feuer', emoji: '🔥', label: tr`Feuer` },
    { id: 'wrack', emoji: d.art === 'flug' ? '🛩️' : '🚢', label: tr`Wrack` },
    { id: 'strand', emoji: '🐟', label: tr`Strand` },
    { id: 'wald', emoji: '🌴', label: tr`Wald` },
    { id: 'quelle', emoji: '💧', label: tr`Quelle` },
    { id: 'gipfel', emoji: '⛰️', label: tr`Gipfel` },
    { id: 'bucht', emoji: '⛵', label: tr`Bucht` },
    { id: 'geheim', emoji: g.emoji, label: g.ort },
  ];
  return [...alle.filter((o) => d.orte.includes(o.id)), ...(d.orte.includes('geheim') ? [] : [{ id: 'nebel' as const, emoji: '❓', label: tr`Unbekannt` }])];
}

/** Welcher Ort gerade am meisten hilft, als Vorauswahl. */
export function inselTipp(state: GameState): InselOrt {
  const d = inselOf(state)!;
  if (d.wasser < 34 && d.wasser <= d.essen) return d.orte.includes('quelle') ? 'quelle' : 'strand';
  if (d.essen < 34) return d.wrack < 3 ? 'wrack' : 'strand';
  if (d.frieden < 34) return 'feuer';
  if (!d.zug) return 'wrack';
  if (!d.orte.includes('quelle')) return 'nebel';
  return d.lager < 2 ? 'wald' : d.floss >= FLOSS_AB ? 'bucht' : d.funk === 3 ? 'wrack' : d.orte.includes('geheim') ? 'geheim' : 'nebel';
}

const zeile = (rng: Rng, d: InselData, id: string, gut = true): string => {
  const t = DATA.taten.find((x) => x.id === id)!;
  const list = (gut ? t.gut : t.schlecht ?? t.gut).filter((x) => x !== d.letzt?.text);
  return rng.pick(list);
};

/** Reihenfolge der Orte beim Erkunden: Wasser zuerst, das Geheimnis zuletzt. */
function entdecke(d: InselData, rng: Rng): InselOrt {
  if (!d.orte.includes('quelle')) return 'quelle';
  const rest = (['gipfel', 'bucht'] as InselOrt[]).filter((o) => !d.orte.includes(o));
  return rest.length && !(rest.length === 1 && rng.chance(0.3)) ? rng.pick(rest) : 'geheim';
}

/** Führt eine Tat aus. Rückgabe: was passiert ist. */
function tu(state: GameState, d: InselData, rng: Rng, t: InselTat): { text: string; gut?: boolean } {
  const ok = t.chance === undefined || rng.chance(t.chance);
  const fx = (f: InselFx) => wirke(state, d, f);
  const say = (id: string, gut = true) => ({ text: zeile(rng, d, id, gut), ...(t.chance === undefined ? {} : { gut }) });
  if (t.id.startsWith('reden:')) {
    const p = personById(state, t.id.slice(6))!;
    const typ = inselTyp(d, p.id);
    p.bond = pegel(p.bond + rng.int(11, 16));
    fx({ frieden: 5, happiness: 2 });
    const text = typ ? rng.pick(typ.reden.filter((x) => !d.letzt?.text.includes(x))) : zeile(rng, d, 'reden');
    return { text: `${p.firstName}: ${text}` };
  }
  switch (t.id) {
    case 'abend': fx({ frieden: 17, alle: 4, happiness: 3 }); return say('abend');
    case 'ruhen': fx({ health: 7, happiness: 4, frieden: 3 }); return say('ruhen');
    case 'versoehnen':
      if (ok) fx({ feuer: 1, frieden: 22, alle: 8 });
      else fx({ frieden: -8, happiness: -3 });
      return say('versoehnen', ok);
    case 'bergen': {
      const n = d.wrack++;
      fx({ essen: [30, 22, 14, 8][n] ?? 0, wasser: n === 0 ? 14 : 5 });
      const frei = DATA.dinge.filter((x) => !d.dinge.includes(x.id));
      const text = zeile(rng, d, 'bergen');
      if (!frei.length || !rng.chance(0.62)) return { text };
      const ding = rng.pick(frei);
      d.dinge.push(ding.id);
      return { text: tr`${text} Dazwischen: ${ding.emoji} ${ding.name}.`, gut: true };
    }
    case 'technik': if (ok) fx({ funk: 1 }); else fx({ happiness: -2 }); return say('technik', ok);
    case 'funken': if (ok) d.ende = 'funk'; else fx({ happiness: -4, frieden: -5 }); return say('funken', ok);
    case 'fischen': fx({ essen: ok ? rng.int(36, 46) : 9, ...(ok ? { happiness: 2 } : { fitness: 1 }) }); return say('fischen', ok);
    case 'kokos': fx({ essen: 17, wasser: 17, fitness: 1 }); return say('kokos');
    case 'regen': fx({ wasser: ok ? 46 : 12 }); return say('regen', ok);
    case 'lager': {
      fx({ lager: 1, frieden: 5, happiness: 3, fitness: 1 });
      return { text: DATA.taten.find((x) => x.id === 'lager')!.gut[d.lager - 1] };
    }
    case 'fruechte': if (ok) fx({ essen: 30, happiness: 2 }); else fx({ essen: 6, health: -7 }); return say('fruechte', ok);
    case 'wasser': fx({ wasser: 56 }); return say('wasser');
    case 'baden': fx({ frieden: 11, happiness: 7, health: 3, alle: 3, wasser: 12 }); return say('baden');
    case 'signal': fx({ signal: rng.int(24, 32) + (kann(state, d, 'signal') ? 8 : 0) + (d.dinge.includes('spiegel') ? 5 : 0) }); return say('signal');
    case 'floss': fx({ floss: rng.int(18, 24) + (kann(state, d, 'floss') ? 9 : 0) + (stat(state, 'fitness') >= 60 ? 4 : 0), fitness: 1 }); return say('floss');
    case 'ablegen':
    case 'allein': return ablegen(state, d, rng, t, ok);
    case 'geheim': { const g = geheimOf(d); fx(g.tat.fx); return { text: rng.pick(g.tat.texte.filter((x) => x !== d.letzt?.text)) }; }
    case 'ausweg': {
      const g = geheimOf(d);
      if (ok) { d.ende = g.id; return { text: '', gut: true }; }
      fx(g.weg.fx ?? { happiness: -3 });
      return { text: rng.pick(g.weg.nein), gut: false };
    }
    case 'erkunden': {
      const ort = entdecke(d, rng);
      d.orte.push(ort);
      if (ort !== 'geheim' && rng.chance(0.14)) fx({ health: -5 });
      return say(`find_${ort}`);
    }
    default: return say(t.id);
  }
}

function ablegen(state: GameState, d: InselData, rng: Rng, t: InselTat, ok: boolean): { text: string; gut?: boolean } {
  const allein = t.id === 'allein';
  if (ok) {
    d.ende = allein ? 'allein' : 'floss';
    return { text: '', gut: true };
  }
  const floss = d.floss;
  wirke(state, d, { floss: -45, wasser: -16, essen: -10, health: -14, frieden: allein ? -25 : -6, alle: allein ? -22 : 0 });
  const chance = floss < 80 ? 0.16 : 0.06;
  if (rng.chance(chance)) kill(state.character, tr`mit einem selbst gebauten Floß untergegangen`);
  else if (!allein && rng.chance(chance * 1.6)) {
    const p = opfer(state, d, rng);
    if (p) personDies(state, p, state.character.age, tr`auf dem Floß ertrunken`);
  }
  return { text: zeile(rng, d, allein ? 'allein' : 'ablegen', false), gut: false };
}

/** Wen es trifft: eher Fremde als Menschen aus dem eigenen Leben. */
function opfer(state: GameState, d: InselData, rng: Rng): Person | undefined {
  const crew = amFeuer(state, d);
  return crew.length ? crew[rng.weightedIndex(crew.map((p) => (inselTyp(d, p.id) ? 3 : 1)))] : undefined;
}

// ---------------------------------------------------------------------------
// Zeit vergeht

/** Chance, dass in diesem Abschnitt jemand vorbeikommt. */
function sichtChance(d: InselData, ausschau: boolean): number {
  if (ausschau) return clamp(0.32 + d.zug * 0.02 + d.signal * 0.002, 0, 0.85);
  return d.zug < 3 ? 0 : 0.04 + d.zug * 0.01;
}

/** Was die Gruppe in einem Abschnitt schafft und verbraucht. */
function versorge(state: GameState, d: InselData, rng: Rng) {
  const crew = amFeuer(state, d);
  const n = crew.length + 1;
  const fleiss = clamp(d.frieden / 65, 0.45, 1.2) * (d.chef === 'ich' ? 1.2 : d.chef ? 1.1 : 1);
  let wasser = -(10 + 2.4 * n) + (d.lager >= 2 ? 8 : 0);
  let essen = -(7 + 2 * n);
  // Hunger, Durst und Zeit machen Streit.
  let frieden = -6 - d.zug * 0.2 - (d.wasser < 25 ? 4 : 0) - (d.essen < 25 ? 4 : 0) + (d.lager >= 3 ? 2 : 0) - (d.chef === 'ich' ? 1 : 0);
  for (const p of crew) {
    const k = inselTyp(d, p.id)?.kann;
    wasser += (k === 'wasser' ? 7 : 1.8) * fleiss;
    essen += (k === 'essen' ? 7 : 1.7) * fleiss;
    if (k === 'floss' && d.orte.includes('bucht')) d.floss = pegel(d.floss + 3 * fleiss);
    if (k === 'signal' && d.orte.includes('gipfel')) d.signal = pegel(d.signal + 3 * fleiss);
    if (k === 'lager' && d.lager < 3 && rng.chance(0.14 * fleiss)) d.lager += 1;
    if (k === 'heilen') addStat(state, 'health', 1);
    if (k === 'frieden') frieden += 3;
  }
  wirke(state, d, { wasser, essen, frieden });
  if (d.wasser <= 0) addStat(state, 'health', -14);
  if (d.essen <= 0) addStat(state, 'health', -9);
  if (!d.lager) addStat(state, 'health', -2);
  else if (d.wasser > 40 && d.essen > 40) addStat(state, 'health', 1);
  d.ringe.push(Math.round((d.wasser + d.essen + d.frieden) / 3));
}

function not(state: GameState, d: InselData, rng: Rng) {
  const p = (d.wasser <= 0 ? 0.3 : 0) + (d.essen <= 0 ? 0.2 : 0);
  if (d.zug < 4 || !p || !rng.chance(p * (kann(state, d, 'heilen') || d.dinge.includes('verband') ? 0.5 : 1))) return;
  const who = opfer(state, d, rng);
  if (!who) return;
  personDies(state, who, state.character.age, d.wasser <= 0 ? tr`auf der Insel verdurstet` : tr`auf der Insel verhungert`);
  wirke(state, d, { frieden: -8 });
  d.letzt = { text: tr`${d.letzt?.text ?? ''} Am Morgen wacht ${who.firstName} nicht mehr auf. Ihr begrabt euren Kummer unter der größten Palme.`.trim(), gut: false };
}

const VORFALL = 'insel_v_';
const nurInsel = new WeakMap<EventCatalog, EventCatalog>();
function inselCatalog(catalog: EventCatalog): EventCatalog {
  let c = nurInsel.get(catalog);
  if (!c) nurInsel.set(catalog, (c = { ...catalog, list: catalog.list.filter((e) => e.id.startsWith(VORFALL)) }));
  return c;
}

function oeffne(state: GameState, catalog: EventCatalog, id: string, subjectId?: string | null) {
  const e = catalog.byId.get(id);
  if (!e?.choices) return;
  state.subjectId = subjectId ?? null;
  state.eventCounts = { ...state.eventCounts, [id]: (state.eventCounts?.[id] ?? 0) + 1 };
  state.pendingEvent = { eventId: id, choiceIndexes: pickChoices(e, state, conditionContext(catalog, state)), ...(subjectId ? { subjectId } : {}) };
}

function vorfall(state: GameState, catalog: EventCatalog, d: InselData, rng: Rng) {
  // Vorfälle kommen je Aufenthalt höchstens einmal, auch wenn das Leben zweimal strandet.
  const counts = state.eventCounts;
  state.eventCounts = Object.fromEntries(d.gesehen.map((id) => [id, 9]));
  const e = drawEvent(inselCatalog(catalog), state.character, [], rng, state);
  state.eventCounts = counts;
  if (!e) return;
  d.gesehen.push(e.id);
  oeffne(state, catalog, e.id, state.subjectId);
}

/** Verdurstet, verhungert oder ertrunken: Das Leben endet auf der Insel. Festgehalten wird es in inselAbschluss, denn eine Sonderregel kann den Tod noch abwenden. */
function pruefeTod(state: GameState, d: InselData, protokoll = true): boolean {
  const ch = state.character;
  if (ch.alive && ch.stats.health > 0) return false;
  if (ch.alive) kill(ch, d.wasser <= 0 ? tr`auf einer einsamen Insel verdurstet` : d.essen <= 0 ? tr`auf einer einsamen Insel verhungert` : tr`auf einer einsamen Insel gestorben`);
  if (protokoll) log(state, tr`Du bist gestorben (${ch.causeOfDeath ?? ''}).`);
  // Wer vom Chaos-Modus gerettet wird, findet angespültes Wasser und Essen.
  d.wasser = Math.max(25, d.wasser);
  d.essen = Math.max(25, d.essen);
  return true;
}

/** Am Ende jedes Schritts (finishYear): Wer auf der Insel gestorben ist, bekommt den Eintrag dazu. */
export function inselAbschluss(state: GameState) {
  const d = inselOf(state);
  if (!d || state.character.alive) return;
  d.ende = 'tot';
  verbuche(state, d);
  life(state).insel = undefined;
}

/** Aufenthalt fürs Lebensende, Album und Erfolge festhalten. */
export function verbuche(state: GameState, d: InselData) {
  (life(state).inseln ??= []).push({
    age: state.character.age, tage: d.tag, ende: d.ende ?? 'schiff', leute: d.leute.length, tote: inselTote(state, d).length,
    ...(d.name !== undefined ? { name: d.name } : {}), ...(d.orte.includes('geheim') ? { geheim: d.geheim } : {}), ...(d.chef === 'ich' ? { chef: true } : {}),
  });
}
export interface InselRecord { age: number; tage: number; ende: string; leute: number; tote: number; name?: number; geheim?: string; chef?: boolean }

/** Eine Tat ausführen, dann vergehen Tage und oft passiert etwas. */
export function inselHandeln(state: GameState, catalog: EventCatalog, tatId: string): GameState {
  const t = inselTaten(state).find((x) => x.id === tatId);
  const now = inselOf(state);
  if (!t || t.grund || !now || now.ende || now.sicht || state.pendingEvent) return state;
  const next = clone(state);
  const d = inselOf(next)!;
  withRng(next, (rng) => {
    if (pruefeTod(next, d)) return;
    d.letzt = tu(next, d, rng, t);
    if (!next.character.alive) return void pruefeTod(next, d);
    if (d.ende) return;
    d.tag += TAGE[Math.min(d.zug, TAGE.length - 1)];
    d.zug += 1;
    versorge(next, d, rng);
    not(next, d, rng);
    if (pruefeTod(next, d)) return;
    if (t.id === 'erkunden' && d.orte[d.orte.length - 1] === 'geheim') return oeffne(next, catalog, `insel_g_${d.geheim}`);
    if (d.zug >= INSEL_ZUEGE) { d.ende = 'spaet'; return; }
    if (rng.chance(sichtChance(d, t.id === 'ausschau'))) {
      const s = rng.pick(INSEL_SICHT);
      d.sicht = { id: s.id, wahl: pickPool(next, `insel:${s.id}`, s.options.map((o, i) => ({ i, o })).filter(({ o }) => !o.braucht || d.dinge.includes(o.braucht)).map(({ i, o }) => ({ i, ...(o.braucht ? { besonders: true } : {}), ...(o.s ? { zweig: 'feuer' } : {}) }))) };
      return;
    }
    if (rng.chance(0.82)) vorfall(next, catalog, d, rng);
  });
  return next;
}

export interface SichtView { emoji: string; title: string; text: string; options: { label: string; chance: number; hint?: string }[] }
const optionChance = (d: InselData, o: SichtOption) => clamp(o.p + (o.s ?? 0) * (d.signal / 100), 0.04, 0.97);
export function inselSicht(state: GameState): SichtView | null {
  const d = inselOf(state);
  const s = d?.sicht && INSEL_SICHT.find((x) => x.id === d.sicht!.id);
  if (!d || !s) return null;
  return {
    emoji: s.emoji, title: s.title, text: s.text,
    options: d.sicht!.wahl.map((i) => s.options[i]).map((o) => ({ label: o.label, chance: o.bleib ? 1 : optionChance(d, o), ...(o.braucht ? { hint: inselDing(o.braucht)?.name } : {}) })),
  };
}

export function inselSichtAntwort(state: GameState, index: number): GameState {
  const now = inselOf(state);
  const s = now?.sicht && INSEL_SICHT.find((x) => x.id === now.sicht!.id);
  const o = s?.options[now!.sicht!.wahl[index]];
  if (!o) return state;
  const next = clone(state);
  const d = inselOf(next)!;
  delete d.sicht;
  if (o.braucht) wirke(next, d, { weg: o.braucht });
  withRng(next, (rng) => {
    const ok = !o.bleib && rng.chance(optionChance(d, o));
    d.letzt = { text: ok ? o.ok : o.nein, gut: ok };
    if (ok) d.ende = 'schiff';
    else wirke(next, d, o.fx ?? { happiness: -5, frieden: -4 });
    pruefeTod(next, d);
  });
  return next;
}

// ---------------------------------------------------------------------------
// Ereignisse

registerInselSubject((state, spec, rng) => {
  const d = inselOf(state);
  if (!d) return undefined;
  const want = String(spec.insel);
  let list = (want === 'drueben' ? drueben(state, d) : amFeuer(state, d)).filter((p) => (spec.minBond === undefined || p.bond >= spec.minBond) && (spec.maxBond === undefined || p.bond <= spec.maxBond));
  const fremd = (p: Person) => !!inselTyp(d, p.id);
  if (want === 'flirt') {
    const g = people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f');
    list = list.filter((p) => fremd(p) && p.gender === g && Math.abs(p.ageOffset) <= 16 && personAge(state, p) >= 18 && adultOk(state, p));
  } else if (want === 'leben') list = list.filter((p) => !fremd(p));
  else if (want === 'partner') list = list.filter((p) => p.role === 'partner' || p.role === 'ehepartner');
  else if (want === 'ex' || want === 'chef') list = list.filter((p) => p.role === want);
  else if (want === 'feind') return [...list].sort((a, b) => a.bond - b.bond)[0]?.id;
  else if (want === 'freund') return [...list].sort((a, b) => b.bond - a.bond)[0]?.id;
  else if (typOf(want)) list = list.filter((p) => inselTyp(d, p.id)?.id === want);
  return list.length ? rng.pick(list).id : undefined;
});

type Wann = Partial<Record<'zug' | 'wasser' | 'essen' | 'frieden' | 'lager' | 'floss' | 'signal' | 'funk' | 'gold' | 'leute' | 'tote' | 'drueben', Range>> & { ort?: string; hat?: string; art?: string; chef?: string; geheim?: string; name?: boolean; kann?: Kann };
/** Nur während eines Aufenthalts wahr: { wasser: {max: 20}, ort: "quelle", hat: "schnaps", chef: "ich"|"person"|"keiner" … }. */
registerLifeCondition('insel', (s, v) => {
  const d = inselOf(s);
  if (!d) return false;
  const w = v as Wann;
  const zahl = { zug: d.zug, wasser: d.wasser, essen: d.essen, frieden: d.frieden, lager: d.lager, floss: d.floss, signal: d.signal, funk: d.funk, gold: d.gold };
  for (const [k, x] of Object.entries(zahl)) if (w[k as keyof typeof zahl] && !inRange(x, w[k as keyof typeof zahl]!)) return false;
  if (w.leute && !inRange(amFeuer(s, d).length, w.leute)) return false;
  if (w.tote && !inRange(inselTote(s, d).length, w.tote)) return false;
  if (w.drueben && !inRange(drueben(s, d).length, w.drueben)) return false;
  if (w.ort && !d.orte.includes(w.ort as InselOrt)) return false;
  if (w.hat && !d.dinge.includes(w.hat)) return false;
  if (w.art && d.art !== w.art) return false;
  if (w.geheim && !(d.geheim === w.geheim && d.orte.includes('geheim'))) return false;
  if (w.name !== undefined && (d.name !== undefined) !== w.name) return false;
  if (w.kann && !kann(s, d, w.kann)) return false;
  if (w.chef && (d.chef === undefined ? 'keiner' : d.chef === 'ich' ? 'ich' : 'person') !== w.chef) return false;
  return true;
});

registerLifeEffect('insel', (content) => (s, v, rng) => {
  if (!s.extra.life) return;
  const { start, ...fx } = v as InselFx;
  if (start) strande(s, content, rng, start);
  const d = inselOf(s);
  if (!d) return;
  if (!start) delete d.letzt;
  wirke(s, d, fx);
  // Den Aufprall überlebt jede Figur, danach zählt es. Den Satz im Lebenslauf schreibt choose().
  if (start) s.character.stats.health = Math.max(s.character.stats.health, 24);
  else pruefeTod(s, d, false);
});

registerTextWords((s): Record<string, string> => {
  const d = inselOf(s);
  const n = d?.name ?? life(s).inseln?.[life(s).inseln!.length - 1]?.name;
  const chef = d?.chef && d.chef !== 'ich' ? personById(s, d.chef)?.firstName : undefined;
  return { insel: (n !== undefined ? DATA.namen[n]?.name : undefined) ?? tr`die Insel`, tag: String(d?.tag ?? 0), anfuehrer: chef ?? tr`Niemand` };
});

export const inselNameOf = (n: number | undefined): string => (n !== undefined ? DATA.namen[n]?.name : undefined) ?? tr`einer einsamen Insel`;
