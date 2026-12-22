import { deathChance, inRange, Rng, type GameState, type Range, type StatKey } from '../core';
import raw from '../content/de/krone.json';
import { localize, tr } from '../i18n';
import { registerCheck, registerMetric } from '../meta/registry';
import { applyFameFx, fame } from './fame-state';
import { book, registerFameSource, registerHeirHook, registerMoveHook, registerTextWords, registerYearHook } from './hooks';
import { addPerson, freeFirstNames, living, localNames, people, personById, playerGender, type Gender, type Person } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, useYearlySlot, withRng } from './util';
import { world } from './world';

/*
 * Königshaus: je Land ein erfundenes Reich. Man wird hineingeboren (royalBirth) oder heiratet ein (Effekt krone.adel).
 * Pflichten, Ansehen bei Volk und Hof, Thronfolge, Regieren mit Erlassen, Umsturz und Exil. Zustand life.krone.
 * Der Rang wird nie gespeichert, sondern aus Ehe, Monarch und Thronfolge abgeleitet (kroneRank).
 * Inhalte in content/de/krone.json, Ereignisse in events-krone.json (Bedingung und Effekt krone).
 */

type Pair = [f: string, m: string];
interface CrownType { id: string; herrscher: Pair; erbe: Pair; spross: Pair; gemahl: Pair }
interface Realm { id: string; typ: string; name: string; reich: string; info: string }
interface DutyDef {
  id: string; emoji: string; label: string; minAge: number; maxAge?: number; raenge?: KroneRank[]; stat: StatKey; min: number;
  volk: number; hof: number; happiness?: number; fame?: number; good: string[]; bad: string[];
}
interface DecreeDef { id: string; emoji: string; label: string; text: string; volk: number; hof: number; money?: number; happiness?: number; once?: boolean; setzt?: 'verfassung' | 'polizei' }

const DATA = localize(raw) as unknown as { typen: CrownType[]; reiche: Realm[]; pflichten: DutyDef[]; erlasse: DecreeDef[] };
export const REALMS = DATA.reiche;

export type KroneRank = 'herrscher' | 'kindkoenig' | 'regent' | 'erbe' | 'prinz' | 'gemahl' | 'angeheiratet' | 'verlobt' | 'exil' | 'buergerlich' | 'ex';
type Rel = 'elternteil' | 'grosselternteil' | 'geschwister' | 'onkel' | 'cousin' | 'neffe' | 'schwieger' | 'schwager' | 'ehe' | 'kind' | 'enkel' | 'verwandt';

/** Jemand aus dem Königshaus. Mit personId steht er auch unter Menschen und lebt dort. Alter = Alter der Figur + off. */
interface Royal { id: string; personId?: string; firstName: string; gender: Gender; off: number; alive: boolean; out?: boolean; rel: Rel }
interface Reign { from: number; to?: number; end?: 'abgedankt' | 'gestuerzt' | 'uebergeben'; regent?: boolean }

export interface KroneData {
  realm: string;
  via: 'geburt' | 'heirat';
  status: 'aktiv' | 'verzicht' | 'gestuerzt' | 'ex';
  spouseId?: string;
  married?: boolean;
  /** War schon einmal an der Seite eines regierenden Partners. */
  consort?: boolean;
  /** Ansehen 0 bis 100 beim Volk und am Hof. */
  volk: number;
  hof: number;
  /** Wer regiert: „ich“, jemand aus der Familie oder (kurz nach einem Todesfall ohne Erben) niemand. */
  monarch: Royal | 'ich' | null;
  /** Alle, die in der Thronfolge vor der Figur stehen, beim Einheiraten bis einschließlich Partner. */
  line: Royal[];
  /** Ausgewähltes Kind (Person-Id) für die Thronfolge. */
  heirId?: string;
  /** Personen, die verzichtet haben. */
  out?: string[];
  reigns: Reign[];
  decrees: string[];
  verfassung?: boolean;
  polizei?: boolean;
  /** Pflichten in diesem Jahr. */
  done: number;
  duties: number;
  nextId: number;
}

type Res = { state: GameState; success: boolean; text: string };
const no = (state: GameState, text: string): Res => ({ state, success: false, text });

const peek = (state: GameState) => (state.extra.life as LifeData | undefined)?.krone;
const realmOf = (k: KroneData) => REALMS.find((r) => r.id === k.realm) ?? REALMS[0];
const typeOf = (k: KroneData) => DATA.typen.find((t) => t.id === realmOf(k).typ)!;
const word = (p: Pair, g: Gender) => p[g === 'f' ? 0 : 1];
const reignOf = (k: KroneData) => { const r = k.reigns.at(-1); return r && r.to === undefined ? r : undefined; };

const REL: Record<Rel, () => Pair> = {
  elternteil: () => [tr`deine Mutter`, tr`dein Vater`],
  grosselternteil: () => [tr`deine Großmutter`, tr`dein Großvater`],
  geschwister: () => [tr`deine Schwester`, tr`dein Bruder`],
  onkel: () => [tr`deine Tante`, tr`dein Onkel`],
  cousin: () => [tr`deine Cousine`, tr`dein Cousin`],
  neffe: () => [tr`deine Nichte`, tr`dein Neffe`],
  schwieger: () => [tr`deine Schwiegermutter`, tr`dein Schwiegervater`],
  schwager: () => [tr`deine Schwägerin`, tr`dein Schwager`],
  ehe: () => [tr`deine Frau`, tr`dein Mann`],
  kind: () => [tr`deine Tochter`, tr`dein Sohn`],
  enkel: () => [tr`deine Enkelin`, tr`dein Enkel`],
  verwandt: () => [tr`entfernte Verwandte`, tr`entfernter Verwandter`],
};

const relOf = (p: Person | undefined): Rel => (p?.role === 'kind' || p?.role === 'enkel' || p?.role === 'geschwister' ? p.role : 'verwandt');

const isAlive = (state: GameState, r: Royal) => (r.personId ? (personById(state, r.personId)?.alive ?? r.alive) : r.alive);

// ---------------------------------------------------------------------------
// Thronfolge und Rang

export interface Claim { key: string; firstName: string; gender: Gender; age: number; label: string; me?: boolean; royal?: Royal; person?: Person }

/** Reihenfolge nach dem jetzigen Monarchen. age: Lebensjahr der Figur (im Jahreslauf schon das neue). */
export function succession(state: GameState, age = state.character.age): Claim[] {
  const k = peek(state);
  if (!k) return [];
  const ruler = k.monarch && k.monarch !== 'ich' ? k.monarch : undefined;
  const isRuler = (r: { id?: string; personId?: string }) => !!ruler && (ruler.id === r.id || (!!r.personId && ruler.personId === r.personId));
  const out: Claim[] = k.line
    .filter((r) => !r.out && isAlive(state, r) && age + r.off >= 0 && !isRuler(r))
    .map((r) => ({ key: r.id, firstName: r.firstName, gender: r.gender, age: age + r.off, label: word(REL[r.rel](), r.gender), royal: r, person: personById(state, r.personId) }));
  const blood = k.via === 'geburt';
  if (blood && k.monarch !== 'ich' && k.status === 'aktiv') out.push({ key: 'ich', firstName: state.character.firstName, gender: playerGender(state), age, label: tr`du`, me: true });
  const add = (p: Person) => {
    if (!p.alive || age + p.ageOffset < 0 || k.out?.includes(p.id) || isRuler({ personId: p.id }) || k.line.some((r) => r.personId === p.id)) return;
    out.push({ key: p.id, firstName: p.firstName, gender: p.gender, age: age + p.ageOffset, label: word(REL[relOf(p)](), p.gender), person: p });
  };
  const eldest = (a: Person, b: Person) => b.ageOffset - a.ageOffset;
  const all = people(state).list.filter((p) => !p.temp);
  // Jedes Kind, danach gleich dessen Kinder. Sie rücken auch nach, wenn ihr Elternteil gestorben ist.
  const kids = all.filter((p) => p.role === 'kind' && (blood || !p.otherParentId || p.otherParentId === k.spouseId));
  for (const kid of kids.sort((a, b) => Number(b.id === k.heirId) - Number(a.id === k.heirId) || eldest(a, b))) {
    add(kid);
    all.filter((p) => p.role === 'enkel' && p.parentId === kid.id).sort(eldest).forEach(add);
  }
  if (blood) all.filter((p) => p.role === 'geschwister').sort(eldest).forEach(add);
  return out;
}

export function kroneRank(state: GameState, age = state.character.age): KroneRank | null {
  const k = peek(state);
  if (!k) return null;
  if (k.status === 'gestuerzt') return 'exil';
  if (k.status === 'verzicht') return 'buergerlich';
  if (k.status === 'ex') return 'ex';
  if (k.via === 'heirat') {
    const p = personById(state, k.spouseId);
    if (!p) return k.married ? 'ex' : null;
    if (p.role === 'ex') return k.married ? 'ex' : null;
    if (p.role !== 'ehepartner') return p.role === 'partner' && p.alive ? 'verlobt' : null;
  }
  if (k.monarch === 'ich') return age < 18 ? 'kindkoenig' : 'herrscher';
  if (reignOf(k)?.regent) return 'regent';
  if (k.via === 'heirat') return k.consort || (k.monarch && k.monarch.personId === k.spouseId) ? 'gemahl' : 'angeheiratet';
  return succession(state, age)[0]?.me ? 'erbe' : 'prinz';
}

/** Gehört gerade zum Königshaus (auch im Exil oder kurz vor der Hochzeit). */
const isRoyal = (state: GameState) => { const r = kroneRank(state); return !!r && r !== 'buergerlich' && r !== 'ex'; };
const rules = (r: KroneRank | null) => r === 'herrscher' || r === 'regent';
const serves = (r: KroneRank | null) => !!r && !['verlobt', 'exil', 'buergerlich', 'ex'].includes(r);

/** Titel der Figur ohne Namen, z. B. „Kronprinzessin“. */
export function kroneTitle(state: GameState): string {
  const k = peek(state);
  const rank = kroneRank(state);
  if (!k || !rank) return '';
  const t = typeOf(k);
  const g = playerGender(state);
  switch (rank) {
    case 'herrscher': case 'kindkoenig': return word(t.herrscher, g);
    case 'regent': return g === 'f' ? tr`Regentin` : tr`Regent`;
    case 'erbe': return word(t.erbe, g);
    case 'gemahl': return word(t.gemahl, g);
    case 'prinz': case 'angeheiratet': return word(t.spross, g);
    case 'exil': return tr`${word(k.reigns.length ? t.herrscher : t.spross, g)} im Exil`;
    case 'buergerlich': return k.reigns.length ? tr`${word(t.herrscher, g)} a. D.` : tr`Ohne Titel, freiwillig`;
    case 'ex': return tr`Früher Teil des Königshauses`;
    case 'verlobt': return tr`Mit dem Königshaus liiert`;
  }
}

function monarchName(state: GameState): string {
  const k = peek(state);
  if (!k?.monarch) return tr`niemand`;
  const t = typeOf(k);
  if (k.monarch === 'ich') return `${word(t.herrscher, playerGender(state))} ${state.character.firstName}`;
  return `${word(t.herrscher, k.monarch.gender)} ${k.monarch.firstName}`;
}

registerTextWords((state): Record<string, string> => {
  const k = peek(state);
  if (!k) return {};
  const r = realmOf(k);
  return { reich: r.reich, land: r.name, krontitel: kroneTitle(state), monarch: monarchName(state) };
});

/** Titel als Beruf bei allen Verwandten im Königshaus anzeigen. */
function relabel(state: GameState, age = state.character.age) {
  const k = peek(state);
  if (!k || k.status !== 'aktiv' || kroneRank(state, age) === 'verlobt') return;
  const t = typeOf(k);
  const set = (p: Person | undefined, title: Pair) => { if (p) { p.occupation = word(title, p.gender); delete p.sector; } };
  for (const r of k.line) set(personById(state, r.personId), t.spross);
  if (k.via === 'geburt') for (const p of living(state, 'geschwister')) set(p, t.spross);
  const first = succession(state, age)[0];
  if (first?.person && first.person.role !== 'kind' && first.person.role !== 'enkel') set(first.person, t.erbe);
  if (k.monarch === 'ich') set(living(state, 'ehepartner')[0], t.gemahl);
  else if (k.monarch) set(personById(state, k.monarch.personId), t.herrscher);
}

// ---------------------------------------------------------------------------
// Ins Königshaus kommen

const freshKrone = (state: GameState, via: KroneData['via']): KroneData => ({
  realm: REALMS.find((r) => r.id === world.countryId(state).toLowerCase())?.id ?? REALMS[0].id,
  via, status: 'aktiv', volk: 55, hof: 55, monarch: null, line: [], reigns: [], decrees: [], done: 0, duties: 0, nextId: 1,
});

const fromPerson = (k: KroneData, p: Person, rel: Rel): Royal => ({ id: `k${k.nextId++}`, personId: p.id, firstName: p.firstName, gender: p.gender, off: p.ageOffset, alive: true, rel });

/** Verwandte, die nur im Königshaus vorkommen und nicht unter Menschen stehen. */
function newRoyal(state: GameState, content: LifeContent, rng: Rng, k: KroneData, rel: Rel, age: number, nowAge = state.character.age): Royal {
  const gender: Gender = rng.chance(0.5) ? 'f' : 'm';
  const local = localNames(state);
  const pool = gender === 'f' ? local?.female ?? content.names.firstNames.female : local?.male ?? content.names.firstNames.male;
  const used = [...k.line, ...(k.monarch && k.monarch !== 'ich' ? [k.monarch] : [])].map((r) => r.firstName);
  const free = freeFirstNames(state, pool).filter((n) => !used.includes(n));
  return { id: `k${k.nextId++}`, firstName: rng.pick(free.length ? free : pool), gender, off: age - nowAge, alive: true, rel };
}

/** So selten wird man zufällig adelig geboren. */
const ROYAL_BIRTH = 0.015;

/** Adelige Geburt: gewählt in der Charaktererstellung oder selten von selbst. Läuft direkt nach initFamily. */
export function royalBirth(state: GameState, content: LifeContent, wanted?: boolean) {
  // Eigener Zufall, damit andere Leben mit demselben Seed gleich bleiben.
  const rng = new Rng((state.seed ^ 0x4b524f4e) >>> 0);
  if (!(wanted ?? rng.chance(ROYAL_BIRTH))) return;
  const parents = living(state, 'mutter', 'vater');
  if (!parents.length) return;
  const k = freshKrone(state, 'geburt');
  const parent = rng.pick(parents);
  people(state).wealth = 'reich';
  if (rng.chance(0.35)) k.monarch = fromPerson(k, parent, 'elternteil');
  else {
    const old = addPerson(state, content, rng, { role: 'grosseltern', age: parent.ageOffset + rng.int(22, 34), origin: 'familie', lastName: state.character.lastName, bond: rng.int(45, 80) });
    k.monarch = fromPerson(k, old, 'grosselternteil');
    if (rng.chance(0.35)) k.line.push(newRoyal(state, content, rng, k, 'onkel', parent.ageOffset + rng.int(2, 7)));
    k.line.push(fromPerson(k, parent, 'elternteil'));
  }
  for (const p of living(state, 'geschwister').filter((x) => x.ageOffset > 0).sort((a, b) => b.ageOffset - a.ageOffset)) k.line.push(fromPerson(k, p, 'geschwister'));
  life(state).krone = k;
  setFlag(state, 'kr_adel', true);
  const other = parents.find((p) => p !== parent);
  if (other) { other.occupation = word(typeOf(k).spross, other.gender); delete other.sector; }
  relabel(state);
  // Die Zeile zum Wohlstand der Familie passt nicht mehr.
  state.character.log.pop();
  const place = succession(state).findIndex((c) => c.me) + 1;
  log(state, tr`👑 21 Salutschüsse, ein Baby: Du bist ${word(typeOf(k).spross, playerGender(state))} im ${realmOf(k).reich} und Platz ${place} der Thronfolge.`, 0);
}

/** Der Partner stammt aus dem Königshaus. Titel gibt es erst mit der Hochzeit. */
function royalPartner(state: GameState, content: LifeContent, rng: Rng) {
  if (isRoyal(state)) return;
  const p = personById(state, state.subjectId) ?? living(state, 'ehepartner', 'partner')[0];
  if (!p || (p.role !== 'partner' && p.role !== 'ehepartner')) return;
  const age = state.character.age;
  const pAge = age + p.ageOffset;
  const k = freshKrone(state, 'heirat');
  k.spouseId = p.id;
  k.hof = 35;
  k.monarch = newRoyal(state, content, rng, k, 'schwieger', pAge + rng.int(24, 36));
  const older = rng.weightedIndex([50, 35, 15]);
  for (let i = older; i > 0; i--) k.line.push(newRoyal(state, content, rng, k, 'schwager', pAge + i * rng.int(2, 3)));
  k.line.push(fromPerson(k, p, 'ehe'));
  life(state).krone = k;
  p.occupation = word(older ? typeOf(k).spross : typeOf(k).erbe, p.gender);
  delete p.sector;
}

// ---------------------------------------------------------------------------
// Thronwechsel

function startReign(state: GameState, k: KroneData, age: number, regent = false) {
  if (!reignOf(k)) k.reigns.push({ from: age, ...(regent ? { regent: true } : {}) });
  setFlag(state, 'kr_regiert', true);
  setFlag(state, regent ? 'kr_regent' : 'kr_gekroent', true);
}
function endReign(k: KroneData, age: number, end: Reign['end']) {
  const r = reignOf(k);
  if (r) { r.to = age; r.end = end; }
}

/** Der Thron ist frei: Der Nächste rückt nach. */
function succeed(state: GameState, content: LifeContent, rng: Rng, k: KroneData, age: number) {
  if (k.monarch === 'ich') k.monarch = null;
  const next = succession(state, age).find((c) => !(c.me && k.status !== 'aktiv'));
  const t = typeOf(k);
  if (!next) {
    k.monarch = null;
    if (k.via === 'heirat' && k.consort && k.status === 'aktiv') return setFlag(state, 'kr_kronrat', true);
    k.monarch = newRoyal(state, content, rng, k, 'verwandt', rng.int(30, 60), age);
    log(state, tr`👑 Der Kronrat findet einen Erben: ${monarchName(state)} arbeitete bis gestern in einer Zahnarztpraxis.`, age);
    return;
  }
  if (next.me) {
    k.monarch = 'ich';
    if (age >= 18) { setFlag(state, 'kr_kroenung', true); startReign(state, k, age); } else log(state, tr`👑 Der Thron gehört dir, aber deine Füße reichen nicht bis zum Boden. Bis du 18 bist, regiert ein Kronrat für dich.`, age);
    return;
  }
  const r: Royal = next.royal ?? { id: `k${k.nextId++}`, personId: next.key, firstName: next.firstName, gender: next.gender, off: next.age - age, alive: true, rel: relOf(next.person) };
  k.monarch = r;
  if (r.personId && r.personId === k.spouseId) k.consort = true;
  // Das eigene Kind erbt die Krone, ist aber noch minderjährig: Die Figur regiert.
  if (r.rel === 'kind' && next.age < 18 && k.status === 'aktiv' && age >= 18) {
    startReign(state, k, age, true);
    log(state, tr`👑 ${next.firstName} trägt jetzt die Krone, sie rutscht noch. Bis zum 18. Geburtstag regierst du.`, age);
    return;
  }
  log(state, tr`👑 Lang lebe ${word(t.herrscher, r.gender)} ${r.firstName} (${next.label})!`, age);
  if (r.personId === k.spouseId && k.married) log(state, tr`Du sitzt ab jetzt auf dem Thron daneben. Er ist etwas kleiner und viel bequemer.`, age);
}

/** Abdanken oder auf alle Titel verzichten. */
function stepDown(state: GameState, content: LifeContent, rng: Rng, k: KroneData) {
  const age = state.character.age;
  const ruled = k.monarch === 'ich' || !!reignOf(k);
  const regent = !!reignOf(k)?.regent;
  endReign(k, age, 'abgedankt');
  k.status = 'verzicht';
  setFlag(state, 'kr_verzicht', true);
  for (const f of ['kr_kroenung', 'kr_umsturz', 'kr_uebergabe', 'kr_kronrat']) setFlag(state, f, false);
  if (ruled && !regent) succeed(state, content, rng, k, age);
}

/** Umsturz: Republik, Exil, kein Geld mehr vom Hof. */
function overthrow(state: GameState, k: KroneData) {
  endReign(k, state.character.age, 'gestuerzt');
  k.status = 'gestuerzt';
  k.monarch = null;
  k.volk = clamp(k.volk + 15, 0, 100);
  setFlag(state, 'kr_gestuerzt', true);
  for (const f of ['kr_kroenung', 'kr_umsturz', 'kr_uebergabe', 'kr_kronrat']) setFlag(state, f, false);
}

function takeThrone(state: GameState, k: KroneData) {
  const age = state.character.age;
  endReign(k, age, 'uebergeben');
  k.status = 'aktiv';
  // Ab jetzt eigene Linie: Kinder folgen nach, die alte Reihenfolge ist Geschichte.
  k.via = 'geburt';
  k.line = [];
  k.monarch = 'ich';
  startReign(state, k, age);
  relabel(state);
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Zahlung des Hofs im Jahr in deutschen Euro, steuerfrei. */
const APANAGE: Partial<Record<KroneRank, number>> = { prinz: 45_000, erbe: 95_000, herrscher: 280_000, regent: 200_000, gemahl: 110_000, angeheiratet: 36_000 };

export function apanage(state: GameState, age = state.character.age): number {
  const k = peek(state);
  const rank = kroneRank(state, age);
  if (!k || !rank || age < 18) return 0;
  if (rank === 'buergerlich') return k.reigns.length ? world.localPrice(state, 50_000) : 0;
  return Math.round(world.localPrice(state, APANAGE[rank] ?? 0) * (0.6 + k.volk / 125));
}

/** Jährliche Gefahr eines Umsturzes. Eine Verfassung schützt am besten. */
export function coupRisk(state: GameState): number {
  const k = peek(state);
  if (!k || !rules(kroneRank(state))) return 0;
  const risk = Math.max(0, 40 - k.volk) / 130 + Math.max(0, 30 - k.hof) / 150;
  return clamp(risk * (k.verfassung ? 0.25 : 1) * (k.polizei ? 0.6 : 1), 0, 0.5);
}

registerYearHook((state, content, rng, age) => {
  const l = life(state);
  const k = l.krone;
  if (!k) return;
  if (k.via === 'heirat' && k.status === 'aktiv') {
    const p = personById(state, k.spouseId);
    const rank = kroneRank(state, age);
    if (rank === null) { delete l.krone; return; }
    if (rank === 'ex') {
      endReign(k, age, 'abgedankt');
      k.status = 'ex';
      log(state, tr`👑 Mit der Ehe endet dein Titel. Der Hof bittet um Rückgabe des Diadems und der Bademäntel.`, age);
      return;
    }
    if (p?.role === 'ehepartner' && !k.married) {
      k.married = true;
      setFlag(state, 'kr_adel', true);
      setFlag(state, 'kr_hochzeit', true);
      k.volk = clamp(k.volk + 10, 0, 100);
    }
  }
  const pay = apanage(state, age) * (k.done || !serves(kroneRank(state, age)) || kroneRank(state, age) === 'angeheiratet' ? 1 : 0.6);
  if (pay > 0) {
    state.character.money += Math.round(pay);
    book(state, 'krone', Math.round(pay));
  }
  if (k.status !== 'aktiv') return;

  // Todesfälle im Königshaus. Wer unter Menschen steht, stirbt in people.ts.
  const ruler = k.monarch === 'ich' ? undefined : k.monarch ?? undefined;
  for (const r of new Set([...(ruler ? [ruler] : []), ...k.line])) if (!r.personId && r.alive && rng.chance(deathChance(age + r.off, 60))) {
    r.alive = false;
    if (r !== ruler) log(state, tr`🕯️ Trauer im Palast: ${r.firstName} (${word(REL[r.rel](), r.gender)}) ist gestorben.`, age);
  }
  if (ruler) {
    const rAge = age + ruler.off;
    if (!isAlive(state, ruler)) {
      log(state, tr`🔔 Alle Glocken läuten: ${monarchName(state)} ist tot. Die Fahnen hängen auf halbmast.`, age);
      succeed(state, content, rng, k, age);
    } else if (rAge >= 78 && rng.chance(0.08)) {
      ruler.out = true;
      if (ruler.personId) (k.out ??= []).push(ruler.personId);
      log(state, tr`👑 ${monarchName(state)} dankt mit ${rAge} ab und züchtet jetzt Rosen.`, age);
      k.monarch = null;
      succeed(state, content, rng, k, age);
    } else if (reignOf(k)?.regent && rAge >= 18) setFlag(state, 'kr_uebergabe', true);
  }
  if (k.monarch === 'ich' && age === 18) { setFlag(state, 'kr_kroenung', true); startReign(state, k, age); }

  // Geschwister vor der Figur bekommen Kinder, die sich vordrängeln.
  for (const r of k.line.filter((x) => (x.rel === 'geschwister' || x.rel === 'schwager') && !x.out && isAlive(state, x))) {
    const rAge = age + r.off;
    if (rAge < 25 || rAge > 41 || k.line.filter((x) => x.rel === 'neffe').length >= 3 || !rng.chance(0.07)) continue;
    const baby = newRoyal(state, content, rng, k, 'neffe', 0, age);
    k.line.splice(k.line.indexOf(r) + 1, 0, baby);
    log(state, k.via === 'geburt'
      ? tr`🍼 ${r.firstName} hat Nachwuchs: ${baby.firstName}. Süß, und genau einen Platz vor dir in der Thronfolge.`
      : tr`🍼 ${r.firstName} hat Nachwuchs: ${baby.firstName}. Der Thron rückt für euch ein Stück weg.`, age);
  }

  const rank = kroneRank(state, age);
  if (serves(rank) && age >= 18 && !hasFlag(state, 'inHaft')) {
    // Wer sich nicht zeigt, verliert Ansehen. Ansonsten pendelt es sich langsam ein.
    k.volk = clamp(k.volk + Math.sign(50 - k.volk) * rng.int(0, 2) - (k.done ? 0 : 5), 0, 100);
    k.hof = clamp(k.hof + Math.sign(50 - k.hof) * rng.int(0, 2) - (k.done ? 0 : 3), 0, 100);
  }
  if (hasFlag(state, 'inHaft')) k.volk = clamp(k.volk - 6, 0, 100);
  if (rules(rank) && !hasFlag(state, 'kr_kroenung') && rng.chance(coupRisk(state))) setFlag(state, 'kr_umsturz', true);
  k.done = 0;
  relabel(state, age);
});

registerFameSource((state) => {
  const rank = kroneRank(state);
  return ({ herrscher: 78, kindkoenig: 70, regent: 72, erbe: 60, gemahl: 62, prinz: 42, angeheiratet: 40, verlobt: 15, exil: 45, ex: 30, buergerlich: 35 } as Partial<Record<KroneRank | 'x', number>>)[rank ?? 'x'] ?? 0;
});

registerMoveHook((state, move) => {
  const k = peek(state);
  if (!k || move.fromCountry === move.toCountry || !serves(kroneRank(state))) return;
  k.volk = clamp(k.volk - (rules(kroneRank(state)) ? 25 : 10), 0, 100);
  log(state, tr`👑 Das ${realmOf(k).reich} schreibt: „Bitte komm zum Staatsfeiertag wieder.“ Dein Umzug kostet Ansehen.`);
});

// ---------------------------------------------------------------------------
// Aktionen

export const MAX_DUTIES = 3;
export interface DutyView extends DutyDef { chance: number; used: boolean }

export function dutyViews(state: GameState): DutyView[] {
  const k = peek(state);
  const rank = kroneRank(state);
  const age = state.character.age;
  if (!k || !serves(rank) || hasFlag(state, 'inHaft')) return [];
  return DATA.pflichten
    .filter((d) => age >= d.minAge && age <= (d.maxAge ?? 200) && (!d.raenge || d.raenge.includes(rank!)))
    .map((d) => ({ ...d, chance: clamp(0.62 + (state.character.stats[d.stat] - d.min) / 100, 0.2, 0.95), used: life(state).actionsThisYear.includes(`krone:${d.id}`) }));
}

export const dutiesLeft = (state: GameState) => Math.max(0, MAX_DUTIES - (peek(state)?.done ?? 0));

export function doDuty(state: GameState, id: string): Res {
  const d = dutyViews(state).find((x) => x.id === id);
  if (!d || d.used || !dutiesLeft(state)) return no(state, tr`Dieses Jahr stehen keine weiteren Termine an.`);
  const next = clone(state);
  const k = life(next).krone!;
  useYearlySlot(next, `krone:${id}`);
  k.done += 1;
  k.duties += 1;
  const res = withRng(next, (rng) => {
    const success = rng.chance(d.chance);
    if (success) {
      k.volk = clamp(k.volk + d.volk, 0, 100);
      k.hof = clamp(k.hof + d.hof, 0, 100);
      if (d.happiness) addStat(next, 'happiness', d.happiness);
      if (d.fame) applyFameFx(next, fame(next), { fame: d.fame });
    } else {
      k.volk = clamp(k.volk - Math.ceil(Math.abs(d.volk) / 2), 0, 100);
      k.hof = clamp(k.hof - Math.ceil(Math.abs(d.hof) / 2) - 1, 0, 100);
    }
    return { success, text: `${d.emoji} ${rng.pick(success ? d.good : d.bad)}` };
  });
  log(next, res.text);
  return { state: next, ...res };
}

export interface DecreeView extends DecreeDef { locked?: string }
export function decreeViews(state: GameState): DecreeView[] {
  const k = peek(state);
  if (!k || !rules(kroneRank(state))) return [];
  return DATA.erlasse.filter((d) => !(d.once && k.decrees.includes(d.id))).map((d) => {
    const cost = d.money && d.money < 0 ? world.localPrice(state, -d.money) : 0;
    return { ...d, ...(state.character.money < cost ? { locked: tr`Kostet ${formatMoney(cost, state)} aus deiner Kasse` } : {}) };
  });
}
export const decreeUsed = (state: GameState) => life(state).actionsThisYear.includes('krone:erlass');

export function doDecree(state: GameState, id: string): Res {
  const d = decreeViews(state).find((x) => x.id === id);
  if (!d || d.locked || decreeUsed(state)) return no(state, d?.locked ?? tr`Ein Erlass im Jahr genügt, sagt der Hof.`);
  const next = clone(state);
  const k = life(next).krone!;
  useYearlySlot(next, 'krone:erlass');
  k.decrees.push(id);
  k.volk = clamp(k.volk + d.volk, 0, 100);
  k.hof = clamp(k.hof + d.hof, 0, 100);
  if (d.setzt) k[d.setzt] = true;
  if (d.happiness) addStat(next, 'happiness', d.happiness);
  if (d.money) {
    const m = world.localPrice(next, Math.abs(d.money)) * Math.sign(d.money);
    next.character.money += m;
    book(next, 'krone', m);
  }
  const text = `${d.emoji} ${d.text}`;
  log(next, text);
  return { state: next, success: true, text };
}

/** Wen die Figur mit einem Gerücht aus der Thronfolge drängen könnte: der Erwachsene direkt vor ihr. */
export function rivalOf(state: GameState): (Claim & { chance: number }) | null {
  const rank = kroneRank(state);
  const list = succession(state);
  if (rank !== 'prinz' && rank !== 'angeheiratet') return null;
  const me = list.findIndex((c) => (rank === 'prinz' ? c.me : c.key === peek(state)!.line.at(-1)?.id));
  const rival = list[me - 1];
  if (state.character.age < 18 || !rival || rival.age < 18) return null;
  return { ...rival, chance: clamp(0.15 + state.character.stats.smarts / 250 + (peek(state)!.hof - 50) / 300, 0.08, 0.6) };
}

export function spreadRumour(state: GameState): Res {
  const rival = rivalOf(state);
  if (!rival || life(state).actionsThisYear.includes('krone:intrige')) return no(state, tr`Für dieses Jahr ist genug getuschelt.`);
  const next = clone(state);
  const k = life(next).krone!;
  useYearlySlot(next, 'krone:intrige');
  const res = withRng(next, (rng) => {
    const p = personById(next, rival.key) ?? personById(next, rival.royal?.personId);
    if (rng.chance(rival.chance)) {
      const r = k.line.find((x) => x.id === rival.key);
      if (r) r.out = true;
      if (p) { p.bond = clamp(p.bond - 25, 0, 100); (k.out ??= []).push(p.id); }
      setFlag(next, 'kr_intrige', true);
      return { success: true, text: tr`🤫 Drei Wochen Schlagzeilen, dann verzichtet ${rival.firstName} auf den Thron und eröffnet eine Surfschule. Du rückst auf.` };
    }
    k.hof = clamp(k.hof - 14, 0, 100);
    k.volk = clamp(k.volk - 6, 0, 100);
    if (p) p.bond = clamp(p.bond - 35, 0, 100);
    return { success: false, text: tr`🤫 Der Hof findet heraus, wer geplaudert hat. Beim Abendessen sitzt du jetzt neben der Heizung.` };
  });
  log(next, res.text);
  return { state: next, ...res };
}

/** Eigene Kinder, unter denen man die Thronfolge wählen kann. */
export const heirChoices = (state: GameState): Claim[] => (rules(kroneRank(state)) && peek(state)?.monarch === 'ich' ? succession(state).filter((c) => c.person?.role === 'kind') : []);

export function chooseHeir(state: GameState, personId: string): Res {
  const pick = heirChoices(state).find((c) => c.key === personId);
  if (!pick || succession(state)[0]?.key === personId) return no(state, tr`Das ist schon geregelt.`);
  const next = clone(state);
  const k = life(next).krone!;
  k.heirId = personId;
  k.hof = clamp(k.hof - 8, 0, 100);
  for (const p of living(next, 'kind')) p.bond = clamp(p.bond + (p.id === personId ? 12 : -12), 0, 100);
  relabel(next);
  const text = tr`👑 Neuer Hausbeschluss: ${pick.firstName} folgt dir auf den Thron. Beim Frühstück spricht niemand.`;
  log(next, text);
  return { state: next, success: true, text };
}

export const canStepDown = (state: GameState) => state.character.age >= 18 && serves(kroneRank(state)) && peek(state)?.via === 'geburt';

/** Abdanken oder Titel ablegen. */
export function renounce(state: GameState, content: LifeContent): Res {
  if (!canStepDown(state)) return no(state, tr`Das geht gerade nicht.`);
  const ruled = rules(kroneRank(state));
  const next = clone(state);
  const k = life(next).krone!;
  const text = ruled ? tr`👑 Du legst die Krone auf den Tisch, nimmst deine Jacke und gehst. Draußen riecht es nach Freiheit und Bratwurst.` : tr`👑 Du verzichtest auf Titel, Thron und Termine. Dein erster Einkauf im Supermarkt dauert zwei Stunden, so schön ist es.`;
  log(next, text);
  addStat(next, 'happiness', 8);
  withRng(next, (rng) => stepDown(next, content, rng, k));
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Bedingung, Effekt und Kennzahlen

const asArr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [String(v)]);

/** krone: true/false (gehört dazu), Rang oder Liste von Rängen, oder { rang, volk, hof, jahre, via }. */
registerLifeCondition('krone', (s, v) => {
  const rank = kroneRank(s);
  if (typeof v === 'boolean') return isRoyal(s) === v;
  if (!rank) return false;
  if (typeof v === 'string' || Array.isArray(v)) return asArr(v).includes(rank);
  const o = v as { rang?: string | string[]; volk?: Range; hof?: Range; jahre?: Range; via?: string };
  const k = peek(s)!;
  const r = reignOf(k);
  return (!o.rang || asArr(o.rang).includes(rank)) && (!o.volk || inRange(k.volk, o.volk)) && (!o.hof || inRange(k.hof, o.hof))
    && (!o.jahre || (!!r && inRange(s.character.age - r.from, o.jahre))) && (!o.via || k.via === o.via);
});

interface KroneFx { volk?: number; hof?: number; adel?: boolean; abdanken?: boolean; sturz?: boolean; thron?: boolean; uebergabe?: boolean; nachfolger?: boolean; raeumen?: boolean; verfassung?: boolean }
/** volk, hof (Ansehen), adel (Partner ist adelig), abdanken, sturz, thron (Krone nehmen oder zurückholen), uebergabe (Regentschaft beenden), nachfolger (Kronrat sucht), raeumen (Monarch dankt ab), verfassung. */
registerLifeEffect('krone', (content) => (s, v, rng) => {
  if (!s.extra.life) return;
  const o = v as KroneFx;
  if (o.adel) royalPartner(s, content, rng);
  const k = peek(s);
  if (!k) return;
  k.volk = clamp(k.volk + (o.volk ?? 0), 0, 100);
  k.hof = clamp(k.hof + (o.hof ?? 0), 0, 100);
  if (o.verfassung) k.verfassung = true;
  if (o.uebergabe) { endReign(k, s.character.age, 'uebergeben'); k.consort = true; }
  if (o.raeumen && k.monarch && k.monarch !== 'ich') {
    k.monarch.out = true;
    if (k.monarch.personId) (k.out ??= []).push(k.monarch.personId);
    k.monarch = null;
    succeed(s, content, rng, k, s.character.age);
  }
  if (o.thron) takeThrone(s, k);
  if (o.nachfolger) k.monarch = newRoyal(s, content, rng, k, 'verwandt', rng.int(28, 60));
  if (o.abdanken) stepDown(s, content, rng, k);
  if (o.sturz) overthrow(s, k);
});

registerMetric('kroneJahre', (c) => (peek(c.state)?.reigns ?? []).reduce((sum, r) => sum + (r.to ?? c.state.character.age) - r.from, 0), 'years');
registerCheck('kroneVia', (c, via) => { const k = peek(c.state); return !!k && k.via === via && (via !== 'heirat' || !!k.married); });
registerMetric('kronePflichten', (c) => peek(c.state)?.duties ?? 0);
registerMetric('kroneVolk', (c) => (rules(kroneRank(c.state)) ? peek(c.state)!.volk : 0), 'stat');

// ---------------------------------------------------------------------------
// Dynastie: Das Kind erbt seinen Platz im Königshaus

const REL_NEXT: Partial<Record<Rel, Rel>> = { elternteil: 'grosselternteil', geschwister: 'onkel', neffe: 'cousin', schwieger: 'grosselternteil', schwager: 'onkel', ehe: 'elternteil', kind: 'geschwister', enkel: 'neffe' };

registerHeirHook((old, state, kidId) => {
  const k = peek(old);
  const rank = kroneRank(old);
  if (!k || !rank || rank === 'buergerlich' || rank === 'verlobt') return;
  const kid = personById(old, kidId)!;
  const next: KroneData = { ...freshKrone(state, 'geburt'), realm: k.realm, volk: Math.round(50 + (k.volk - 50) / 2), hof: Math.round(50 + (k.hof - 50) / 2), nextId: k.nextId, ...(k.verfassung ? { verfassung: true } : {}), ...(k.polizei ? { polizei: true } : {}) };
  const title = word(typeOf(next).spross, kid.gender);
  if (rank === 'exil') {
    life(state).krone = { ...next, status: 'gestuerzt' };
    setFlag(state, 'kr_adel', true);
    log(state, tr`👑 Zum Erbe gehört auch ein Anspruch auf einen Thron, den es nicht mehr gibt.`);
    return;
  }
  const convert = (r: { firstName: string; gender: Gender; off: number; rel: Rel; personId?: string }): Royal => {
    const rel = REL_NEXT[r.rel] ?? 'verwandt';
    const roles = rel === 'elternteil' ? ['mutter', 'vater'] : rel === 'geschwister' ? ['geschwister'] : rel === 'grosselternteil' ? ['grosseltern'] : [];
    const p = r.personId ? people(state).list.find((x) => roles.includes(x.role) && x.firstName === r.firstName) : undefined;
    return { id: `k${next.nextId++}`, ...(p ? { personId: p.id } : {}), firstName: r.firstName, gender: r.gender, off: r.off - kid.ageOffset, alive: true, rel };
  };
  // Reihenfolge nach dem Tod der alten Figur, beginnend mit dem, der jetzt regiert.
  const order: { id?: string; royal: Royal }[] = [];
  if (k.monarch && k.monarch !== 'ich' && isAlive(old, k.monarch)) order.push({ id: k.monarch.personId, royal: convert(k.monarch) });
  for (const c of succession(old)) {
    if (c.me) continue;
    const rel: Rel = c.royal?.rel ?? relOf(c.person);
    const id = c.person?.id ?? c.royal?.personId;
    order.push({ id, royal: convert({ firstName: c.firstName, gender: c.gender, off: c.age - old.character.age, rel, personId: id }) });
  }
  const at = order.findIndex((x) => x.id === kidId);
  if (at < 0) return;
  life(state).krone = next;
  setFlag(state, 'kr_adel', true);
  people(state).wealth = 'reich';
  if (at === 0) {
    next.monarch = 'ich';
    const age = state.character.age;
    if (age >= 18) {
      startReign(state, next, age);
      setFlag(state, 'kr_kroenung', true);
    }
    log(state, tr`👑 Die Krone von ${realmOf(next).name} gehört jetzt dir.`);
  } else {
    next.monarch = order[0].royal;
    next.line = order.slice(1, at).map((x) => x.royal);
    log(state, tr`👑 Du bist ${title} im ${realmOf(next).reich}, Platz ${at} der Thronfolge.`);
  }
  relabel(state);
});

// ---------------------------------------------------------------------------
// Ansicht

export interface KroneView {
  rank: KroneRank;
  title: string;
  realm: Realm;
  volk: number;
  hof: number;
  monarch: string;
  /** Beziehung zum Monarchen, falls es nicht die Figur selbst ist. */
  monarchLabel: string;
  line: Claim[];
  /** Eigener Platz in der Thronfolge oder 0. */
  place: number;
  risk: number;
  apanage: number;
  reignYears: number;
  active: boolean;
  rules: boolean;
  verfassung: boolean;
}

export function kroneView(state: GameState): KroneView | null {
  const k = peek(state);
  const rank = kroneRank(state);
  if (!k || !rank) return null;
  const line = succession(state);
  const m = k.monarch && k.monarch !== 'ich' ? k.monarch : undefined;
  const r = reignOf(k);
  return {
    rank, title: kroneTitle(state), realm: realmOf(k), volk: k.volk, hof: k.hof, monarch: monarchName(state), monarchLabel: m ? word(REL[m.rel](), m.gender) : '',
    line, place: line.findIndex((c) => c.me) + 1, risk: coupRisk(state), apanage: apanage(state), reignYears: r ? state.character.age - r.from : 0,
    active: serves(rank), rules: rules(rank), verfassung: !!k.verfassung,
  };
}

/** Regierungszeiten für Lebenslauf und Grabrede. */
export function kroneReigns(state: GameState): { title: string; place: string; from: number; to: number; end?: Reign['end'] }[] {
  const k = peek(state);
  if (!k) return [];
  const g = playerGender(state);
  return k.reigns.map((r) => ({ title: r.regent ? (g === 'f' ? tr`Regentin` : tr`Regent`) : word(typeOf(k).herrscher, g), place: realmOf(k).reich, from: r.from, to: r.to ?? state.character.age, end: r.end }));
}
