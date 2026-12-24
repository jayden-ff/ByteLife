import { clampStat, deathChance, type GameState, type Rng } from '../core';
import { canWork, jobDef, makeJobOffer, type JobOfferData } from './career';
import { openScene } from './scenes';
import { advisorTier, book, classSubject, inselSubject, registerContactBonus, registerHouseholdCost, schoolFriend, textWords, travelBlock } from './hooks';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { bestUniName, bestUniPrestige, currentStudy, TARGET_PRESTIGE, world } from './world';
import { heirTax } from './inheritance';
import { getLocale, oneDot, tr } from '../i18n';
import { genderTitle } from './gender';
import { WORLD } from '../world';

/*
 * Beziehungen: Familie ab Geburt, Freunde aus Schule, Job und Hobby, Partner, Ehe, Kinder.
 * Jede Person hat eine Bindung (0 bis 100), die ohne Pflege langsam sinkt.
 *
 * Annahmen:
 * - Familienwohlstand bei Geburt: arm 20 %, mittel 55 %, wohlhabend 20 %, reich 5 %. Er bestimmt Startgeld mit 18,
 *   Taschengeld, Studienhilfe (elternhilfe.ts), Bitten um Geld und das Erbe.
 * - Bindung sinkt jährlich um 1 bis 3 (Familie 0 bis 2). Unter 15 droht bei Partnern die Trennung (40 %).
 * - Neue Bekanntschaften: Schulzeit 35 % pro Jahr, im Job 25 %, mit Hobby 20 %. Höchstens 10 Freunde.
 * - Ein Kind kostet bis 18 jährlich 4.200 € (abzüglich Kindergeld, regional umgerechnet).
 * - Kinderwunsch: Chance 45 % bis 35, danach sinkend, ab 45 (Frau) sehr gering.
 */

export type Role =
  | 'mutter' | 'vater' | 'geschwister' | 'partner' | 'ehepartner' | 'ex' | 'kind'
  | 'freund' | 'kollege' | 'chef' | 'bekannt' | 'grosseltern' | 'enkel';
export type Gender = 'f' | 'm';
export type FamilyWealth = 'arm' | 'mittel' | 'wohlhabend' | 'reich';

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  role: Role;
  /** Alter der Person = Alter der Figur + ageOffset. */
  ageOffset: number;
  bond: number;
  alive: boolean;
  /** Woher man sich kennt: familie, schule, job:<jobId>, hobby:<id>, dating, nachbarschaft. */
  origin: string;
  /** Branche, in der die Person arbeitet (für Kontakte bei Bewerbungen). */
  sector?: string;
  /** Berufsbezeichnung für die Anzeige. */
  occupation?: string;
  sinceAge: number;
  /** Nur für ein Ereignis angelegt; verschwindet zum Jahreswechsel, wenn daraus nichts wird. */
  temp?: boolean;
  diedAge?: number;
  /** Alter der Figur bei Hochzeit und Trennung (fehlt bei alten Spielständen). */
  marriedAge?: number;
  splitAge?: number;
  /** Nur Kinder: der andere Elternteil (Person-Id), für die Dynastie. */
  otherParentId?: string;
  /** Kinder und Enkel: Züge, Werte und eigener Weg (kinder.ts). Fehlt bei alten Ständen und neuen Babys, dann gilt kidOf(). */
  kid?: import('./kinder').KidData;
  /** Nur Kinder: Person-Id des Zwillings. */
  twinId?: string;
  /** Nur Enkel: das eigene Kind, von dem es stammt. */
  parentId?: string;
  /** Wie die Hochzeit lief (hochzeit.ts). */
  wedding?: import('./hochzeit').WeddingRecord;
  /** Nur minderjährige Kinder nach einer Trennung: bei wem sie leben (familie.ts). */
  custody?: import('./familie').Custody;
  /** Eigenes Vermögen, das beim Tod vererbt wird (z. B. Erbteil des verwitweten Elternteils). Ersetzt die Schätzung nach Familienwohlstand. */
  estate?: number;
  /** Aus der eigenen Schulklasse (klasse.ts): Typ, Platz in der Geschichte, weggezogen. */
  schule?: import('./klasse').SchoolTie;
  /** Freunde, Ex und Bekannte: wie es ihnen ergeht und was zwischen euch offen ist (schicksal.ts). */
  fate?: import('./schicksal').FateData;
  /** Duell zu zweit (duell.ts): Diese Person ist der andere Mensch am Handy. Nur duell.ts ändert sie, kein Zufall. */
  spieler?: true;
  /** Duell zu zweit: gemeinsames Kind (oder dessen Kind), in beiden Leben unter demselben Schlüssel. */
  duell?: string;
}

export interface PeopleData {
  list: Person[];
  nextId: number;
  wealth: FamilyWealth;
  /** Bevorzugtes Geschlecht von Partnern; Standard ist das jeweils andere. */
  partnerGender?: Gender;
  playerGender?: Gender;
}

export const ROLE_LABEL: Record<Role, string> = {
  mutter: tr`Mutter`, vater: tr`Vater`, geschwister: tr`Geschwister`, partner: tr`Beziehung`, ehepartner: tr`Ehe`,
  ex: 'Ex', kind: tr`Kind`, freund: tr`Freundschaft`, kollege: tr`Kollegium`, chef: tr`Vorgesetzte`, bekannt: tr`Bekanntschaft`, grosseltern: tr`Großeltern`, enkel: tr`Enkelkind`,
};

const FAMILY: Role[] = ['mutter', 'vater', 'geschwister', 'kind', 'grosseltern', 'enkel'];
const MAX_FRIENDS = 10;
/** Ab dieser Bindung gehört jemand von früher wieder dazu. */
export const BACK_BOND = 25;

export function people(state: GameState): PeopleData {
  const l = life(state);
  l.people ??= { list: [], nextId: 1, wealth: 'mittel' };
  return l.people;
}

export function personAge(state: GameState, p: Person): number {
  return state.character.age + p.ageOffset;
}

export function personById(state: GameState, id: string | null | undefined): Person | undefined {
  if (!id) return undefined;
  const l = life(state);
  return people(state).list.find((p) => p.id === id) ?? l.klasse?.list.find((p) => p.id === id) ?? l.frueher?.find((p) => p.id === id);
}

/** Kein Kontakt mehr: Die Person lebt außerhalb des Bekanntenkreises weiter und kann Jahre später wieder auftauchen (schicksal.ts). */
export const isLost = (state: GameState, p: Person): boolean => !!life(state).frueher?.some((x) => x.id === p.id);

/** Merkt sich, was zwischen euch offen ist: Hilfe, Groll, geliehenes Geld in Euro. */
export function remember(state: GameState, p: Person, d: { gut?: number; boese?: number; schuld?: number }) {
  const f = (p.fate ??= {});
  if (d.gut) f.gut = Math.max(0, (f.gut ?? 0) + d.gut);
  if (d.boese) f.boese = Math.max(0, (f.boese ?? 0) + d.boese);
  if (d.schuld) {
    f.schuld = Math.max(0, (f.schuld ?? 0) + d.schuld);
    f.schuldSeit ??= state.character.age;
  }
}

/** Der Kontakt reißt ab, durch Streit ("bruch") oder einfach so ("verloren"). Nur für vorläufige Personen ist es das Ende. */
export function loseTouch(state: GameState, p: Person, weg: 'verloren' | 'bruch') {
  if (p.spieler) return;
  const pd = people(state);
  const l = life(state);
  const known = pd.list.includes(p) && !p.temp && p.alive && !FAMILY.includes(p.role);
  pd.list = pd.list.filter((x) => x.id !== p.id);
  if (l.klasse) l.klasse.list = l.klasse.list.filter((x) => x.id !== p.id);
  if (!known) return;
  if (p.role === 'kollege' || p.role === 'chef') p.role = 'bekannt';
  p.fate = { ...p.fate, weg, gesehen: state.character.age };
  (l.frueher ??= []).push(p);
}

/** Wer nur aus der Klasse bekannt ist, wandert in den eigenen Bekanntenkreis (Freundschaft, Beziehung). */
export function joinCircle(state: GameState, p: Person) {
  const l = life(state);
  if (l.frueher?.includes(p)) {
    l.frueher = l.frueher.filter((x) => x !== p);
    if (p.fate) delete p.fate.weg;
    people(state).list.push(p);
    return;
  }
  const k = l.klasse;
  if (!k?.list.includes(p)) return;
  k.list = k.list.filter((x) => x !== p);
  people(state).list.push(p);
}

export function living(state: GameState, ...roles: Role[]): Person[] {
  return people(state).list.filter((p) => p.alive && !p.temp && (roles.length === 0 || roles.includes(p.role)));
}

export function partnerOf(state: GameState): Person | undefined {
  return living(state, 'ehepartner', 'partner')[0];
}

export function playerGender(state: GameState): Gender {
  return people(state).playerGender ?? 'f';
}

interface NewPerson {
  role: Role;
  gender?: Gender;
  age?: number;
  ageRange?: [number, number];
  origin?: string;
  lastName?: string;
  bond?: number;
  sector?: string;
  occupation?: string;
  temp?: boolean;
  /** Ab 18 einen zufälligen Beruf geben, der zum Alter passt. */
  work?: boolean;
}

/**
 * Vornamen, die im Leben schon vergeben sind: die Figur selbst und alle bekannten Personen,
 * auch verstorbene (eine neue Nachbarin soll nicht wie die tote Mutter heißen).
 */
export function takenFirstNames(state: GameState): Set<string> {
  const taken = new Set<string>([state.character.firstName]);
  for (const p of people(state).list) taken.add(p.firstName);
  for (const p of life(state).klasse?.list ?? []) taken.add(p.firstName);
  for (const p of life(state).frueher ?? []) taken.add(p.firstName);
  return taken;
}

/** Vornamen und Nachnamen des Landes, in dem die Figur lebt (Weltdaten), sonst null. */
export function localNames(state: GameState): { female: string[]; male: string[]; last: string[] } | null {
  if (!state.extra.world) return null;
  const id = world.countryId(state);
  return WORLD.names[id] ?? null;
}

/** Namensliste ohne vergebene Vornamen. Ist alles vergeben, bleibt die volle Liste. */
export function freeFirstNames(state: GameState, pool: readonly string[]): readonly string[] {
  const taken = takenFirstNames(state);
  const free = pool.filter((n) => !taken.has(n));
  return free.length > 0 ? free : pool;
}

export function addPerson(state: GameState, content: LifeContent, rng: Rng, opts: NewPerson): Person {
  const pd = people(state);
  const gender = opts.gender ?? (rng.chance(0.5) ? 'f' : 'm');
  const local = localNames(state);
  const pool = freeFirstNames(state, gender === 'f' ? local?.female ?? content.names.firstNames.female : local?.male ?? content.names.firstNames.male);
  const age = opts.age ?? (opts.ageRange ? rng.int(opts.ageRange[0], opts.ageRange[1]) : state.character.age);
  if (opts.work && !opts.occupation && age >= 18) opts = { ...opts, ...randomOccupation(content, rng, age) };
  const p: Person = {
    id: `p${pd.nextId++}`,
    firstName: rng.pick(pool),
    lastName: opts.lastName ?? (local && gender === 'f' && world.countryId(state) === 'PL' ? rng.pick(local.last).replace(/(sk|ck|dzk)i$/, '$1a') : rng.pick(local?.last ?? content.names.lastNames)),
    gender,
    role: opts.role,
    ageOffset: age - state.character.age,
    bond: opts.bond ?? rng.int(40, 70),
    alive: true,
    origin: opts.origin ?? 'nachbarschaft',
    sinceAge: state.character.age,
    ...(opts.sector ? { sector: opts.sector } : {}),
    ...(opts.occupation ? { occupation: genderTitle(opts.occupation, gender) } : {}),
    ...(opts.temp ? { temp: true } : {}),
  };
  pd.list.push(p);
  return p;
}

/** Zufälliger Beruf. Wer jung ist, steht noch auf den unteren Stufen (keine Kinoleitung mit 18). */
export function randomOccupation(content: LifeContent, rng: Rng, age: number): { sector: string; occupation: string } {
  const job = rng.pick(content.jobs.filter((j) => !j.talent));
  const top = age < 22 ? 0 : age < 27 ? 1 : 2;
  return { sector: job.sector, occupation: job.levels[Math.min(job.levels.length - 1, rng.int(0, top))].title };
}

/** Alter neuer Flirts und Dates: unter 18 nur Gleichaltrige unter 18, ab 18 nur Erwachsene. */
export function datingAges(age: number, spread: number): [number, number] {
  return age < 18 ? [Math.min(16, age), 17] : [Math.max(18, age - spread), age + spread];
}

/** Eltern und Geschwister bei Geburt. */
export function initFamily(state: GameState, content: LifeContent, rng: Rng, gender: Gender, wealth?: FamilyWealth) {
  const pd = people(state);
  pd.playerGender = gender;
  pd.wealth = (['arm', 'mittel', 'wohlhabend', 'reich'] as const)[rng.weightedIndex([20, 55, 20, 5])];
  if (wealth) pd.wealth = wealth;
  const last = state.character.lastName;
  const motherAge = rng.int(21, 40);
  addPerson(state, content, rng, { role: 'mutter', gender: 'f', age: motherAge, origin: 'familie', lastName: last, bond: rng.int(70, 95), work: true });
  if (rng.chance(0.9)) {
    addPerson(state, content, rng, { role: 'vater', gender: 'm', age: motherAge + rng.int(-3, 6), origin: 'familie', lastName: last, bond: rng.int(60, 95), work: true });
  }
  const siblings = rng.weightedIndex([30, 40, 20, 10]);
  for (let i = 0; i < siblings; i++) {
    const age = rng.chance(0.6) ? rng.int(1, Math.min(14, motherAge - 19)) : -rng.int(1, 8);
    addPerson(state, content, rng, { role: 'geschwister', age: Math.max(-12, age), origin: 'familie', lastName: last, bond: rng.int(50, 85) });
  }
  // Geschwister mit negativem Alter kommen erst später zur Welt; sie zählen ab Alter 0.
  log(state, {
    arm: tr`Deine Familie hat wenig Geld, aber sie macht daraus kein Geheimnis und keine Tragödie.`,
    mittel: tr`Deine Familie kommt gut über die Runden, solange die Waschmaschine hält.`,
    wohlhabend: tr`Glück gehabt: Deine Familie ist wohlhabend. Gestritten wird höchstens ums Reiseziel.`,
    reich: tr`Hauptgewinn: Deine Familie ist reich. Dein Kinderzimmer hat ein eigenes Bad.`,
  }[pd.wealth], 0);
}

const WEALTH_START: Record<FamilyWealth, number> = { arm: 0, mittel: 2500, wohlhabend: 12000, reich: 60000 };
const WEALTH_ESTATE: Record<FamilyWealth, [number, number]> = { arm: [0, 5000], mittel: [20000, 90000], wohlhabend: [200000, 600000], reich: [1500000, 6000000] };

/** Jährliche Pflege: Bindung, Alter, Tod, neue Bekanntschaften, Trennungen. */
export function yearPeople(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const pd = people(state);
  const l = life(state);
  pd.list = pd.list.filter((p) => !p.temp);

  if (age === 18 && WEALTH_START[pd.wealth] > 0 && living(state, 'mutter', 'vater').length > 0) {
    const gift = world.localPrice(state, WEALTH_START[pd.wealth]);
    state.character.money += gift;
    book(state, 'geschenke', gift);
    log(state, tr`Zum 18. Geburtstag schenken dir deine Eltern ${formatMoney(gift, state)} als Starthilfe.`, age);
  }

  for (const p of pd.list) {
    if (!p.alive || p.spieler) continue;
    const pAge = age + p.ageOffset;
    if (pAge < 0) continue;
    if (pAge === 0 && p.role === 'geschwister') log(state, tr`Du hast ein Geschwisterchen bekommen: ${p.firstName}.`, age);
    p.bond = clampStat(p.bond - (FAMILY.includes(p.role) ? rng.int(0, 2) : rng.int(1, 3)));
    if (p.role === 'chef' || p.role === 'kollege') p.bond = clampStat(p.bond + 1);
    if (pAge > 0 && rng.chance(deathChance(pAge, 65))) personDies(state, p, age, tr`Altersgründe`, rng);
  }

  const partner = partnerOf(state);
  if (partner && !partner.spieler && partner.bond < 15 && rng.chance(0.4)) {
    breakUp(state, partner, tr`${partner.firstName} hat sich von dir getrennt.`);
  }

  // Kinder werden erwachsen und ziehen aus.
  for (const k of living(state, 'kind')) if (age + k.ageOffset === 18) log(state, tr`${k.firstName} wird volljährig und zieht aus.`, age);

  // Kollegen, die nicht mehr zum aktuellen Job passen, werden zu losen Bekanntschaften.
  for (const p of living(state, 'kollege', 'chef')) {
    if (!l.job || p.origin !== `job:${l.job.id}`) p.role = p.bond >= 60 ? 'freund' : 'bekannt';
  }

  // Enge Freunde machen glücklich, Einsamkeit drückt. Gute Kontakte vermitteln Jobs.
  if (age >= 10) {
    const close = living(state, 'freund').filter((p) => p.bond >= 70).length;
    if (close > 0) addStat(state, 'happiness', Math.min(3, close));
    else if (age >= 14 && !partnerOf(state) && !living(state, 'freund').some((p) => p.bond >= 40)) addStat(state, 'happiness', -2);
  }
  if (age >= 17 && !l.retired && !canWork(state)) yearOffers(state, content, rng, age);

  const friends = living(state, 'freund').length;
  if (friends < MAX_FRIENDS) {
    const inSchool = hasFlag(state, 'inSchool') || hasFlag(state, 'inStudium') || hasFlag(state, 'inAusbildung');
    // Im Studium: Kommilitonen landen später in der Branche des Fachs. An Target-Unis knüpft man mehr und engere Kontakte.
    const study = hasFlag(state, 'inStudium') ? currentStudy(state) : null;
    const target = !!study && study.prestige >= TARGET_PRESTIGE;
    const sector = study?.field ? fieldSector(content, study.field) : undefined;
    if (inSchool && age >= 6 && rng.chance(target ? 0.6 : 0.35)) {
      const f = (study ? undefined : schoolFriend(state, rng)) ?? addPerson(state, content, rng, {
        role: 'freund',
        ageRange: [age - 1, age + 1],
        origin: study ? 'studium' : 'schule',
        bond: target ? rng.int(60, 80) : rng.int(45, 70),
        ...(sector ? { sector } : {}),
      });
      log(state, tr`Du hast dich mit ${f.firstName} angefreundet.`, age);
    } else if (l.job && rng.chance(0.25)) {
      const job = jobDef(content, l.job.id);
      const role: Role = rng.chance(0.2) && living(state, 'chef').length === 0 ? 'chef' : 'kollege';
      const p = addPerson(state, content, rng, { role, ageRange: [Math.max(18, age - 10), age + (role === 'chef' ? 15 : 10)], origin: `job:${l.job.id}`, sector: job?.sector, occupation: job?.levels[Math.min(job.levels.length - 1, (l.job.level ?? 0) + (role === 'chef' ? 1 : 0))].title, bond: rng.int(35, 60) });
      log(state, role === 'chef' ? tr`Neue Führungskraft im Job: ${p.firstName} ${p.lastName}.` : tr`Neu im Team: ${p.firstName}.`, age);
    } else if (age >= 12 && state.character.flags.some((f) => f.startsWith('hobby_')) && rng.chance(0.2)) {
      const hobby = rng.pick(state.character.flags.filter((f) => f.startsWith('hobby_')));
      const f = addPerson(state, content, rng, { role: 'freund', ageRange: [Math.max(10, age - 8), age + 8], origin: `hobby:${hobby.slice(6)}`, bond: rng.int(40, 65), work: true });
      log(state, tr`Beim Hobby lernst du ${f.firstName} kennen.`, age);
    }
  }
}

/** Typische Branche eines Studienfachs: die Branche, in der die meisten Jobs dieses Fach verlangen. */
function fieldSector(content: LifeContent, field: string): string | undefined {
  const count = new Map<string, number>();
  for (const j of content.jobs) if (j.requires.fields?.includes(field)) count.set(j.sector, (count.get(j.sector) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Jobangebote im Jahreslauf (höchstens eins pro Jahr):
 * - Kontakte (Bindung ab 65, mit Branche). Ohne Job 14 %, mit Job nur bei guter Leistung (ab 55): 1,5 bis 6,5 %.
 * - Alumni-Netzwerk einer Target-Uni: ohne Job 20 %, mit Job 3 bis 8 %, je besser die Uni, desto öfter (bis doppelt).
 * Headhunter kommen aus branch.ts (yearHeadhunter).
 * Wer schon einen Job hat, bekommt nur Angebote über dem aktuellen Gehalt (4 bis 12 %, siehe poachTarget).
 */
function yearOffers(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const l = life(state);
  const job = l.job;
  const perf = job?.performance ?? 0;
  if (job && perf < 55) return;
  const pf = job ? clamp((perf - 55) / 45, 0, 1) : 0;
  const sector = job ? jobDef(content, job.id)?.sector : undefined;
  const say = (offer: JobOfferData | null, text: (o: JobOfferData) => string) => {
    if (!offer) return false;
    const plus = job ? tr` Das wären ${Math.round((offer.salary / job.salary - 1) * 100)} % mehr.` : '';
    log(state, tr`${text(offer)}${plus} Das Angebot liegt unter Arbeit bei „Job“.`, age);
    return true;
  };
  const where = (o: JobOfferData) => (o.employer ? tr`${o.title} bei ${o.employer} für ${formatMoney(o.salary, state)}` : tr`${o.title} für ${formatMoney(o.salary, state)}`);

  const contacts = living(state, 'freund', 'bekannt', 'geschwister', 'mutter', 'vater', 'kollege', 'ex').filter((p) => p.sector && p.bond >= 65 && age + p.ageOffset >= 18);
  const chance = job ? 0.015 + 0.05 * pf : 0.14;
  const helper = contacts.find(() => rng.chance(chance));
  if (helper) {
    const from = `${helper.firstName} ${helper.lastName}`;
    const offer = makeJobOffer(state, content, rng, { sector: helper.sector, from, beat: !!job });
    if (say(offer, (o) => (job ? tr`${helper.firstName} will dich abwerben: ${where(o)}.` : tr`${helper.firstName} erzählt dir von einer freien Stelle: ${where(o)}.`))) return;
  }

  const prestige = bestUniPrestige(state);
  if (prestige >= TARGET_PRESTIGE && age >= 21) {
    const p = (job ? 0.03 + 0.05 * pf : 0.2) * (1 + (prestige - TARGET_PRESTIGE));
    if (rng.chance(p)) {
      const uni = bestUniName(state) ?? tr`deiner Uni`;
      const offer = makeJobOffer(state, content, rng, { sector, beat: !!job, from: tr`Alumni ${uni}` });
      say(offer, (o) => tr`Über das Alumni-Netzwerk der ${uni} meldet sich jemand: ${where(o)}.`);
    }
  }
}

export function personDies(state: GameState, p: Person, age: number, cause: string, rng?: Rng) {
  if (!p.alive) return;
  if (isLost(state, p)) joinCircle(state, p);
  p.alive = false;
  p.diedAge = age;
  const pd = people(state);
  const hit = Math.round(p.bond / 6) + (['mutter', 'vater', 'ehepartner', 'kind'].includes(p.role) ? 8 : 0);
  addStat(state, 'happiness', -hit);
  log(state, tr`${p.firstName} (${ROLE_LABEL[p.role]}) ist gestorben (${cause}).`, age);
  if (p.role === 'ehepartner' || p.role === 'partner') {
    setFlag(state, 'verwitwet', true);
    setFlag(state, 'verheiratet', false);
    setFlag(state, 'inBeziehung', false);
  }
  if ((p.role === 'mutter' || p.role === 'vater') && living(state, 'mutter', 'vater').length === 0) {
    const [min, max] = WEALTH_ESTATE[pd.wealth];
    const heirs = 1 + living(state, 'geschwister').filter((s) => age + s.ageOffset >= 0).length;
    // Wer zuletzt stirbt, vererbt auch das Vermögen des anderen Elternteils, falls es bekannt ist (Dynastie).
    const known = pd.list.filter((x) => (x.role === 'mutter' || x.role === 'vater') && x.estate !== undefined);
    const total = known.length ? known.reduce((s, x) => s + Math.max(0, x.estate ?? 0), 0) : world.localPrice(state, rng ? rng.int(min, max) : (min + max) / 2);
    for (const x of known) x.estate = 0;
    const estate = Math.round(total / heirs);
    if (estate > 0) {
      // Bekanntes Familienvermögen (Dynastie) wird wie beim Erbe des Elternteils besteuert.
      const tax = known.length ? heirTax(world.countryId(state), estate) : 0;
      state.character.money += estate - tax;
      book(state, 'erbe', estate - tax);
      setFlag(state, 'geerbt', true);
      log(state, tax > 0 ? tr`Du erbst ${formatMoney(estate - tax, state)} (nach ${formatMoney(tax, state)} Erbschaftssteuer).` : tr`Du erbst ${formatMoney(estate, state)}.`, age);
    }
  }
}

export function breakUp(state: GameState, p: Person, text: string) {
  const wasMarried = p.role === 'ehepartner';
  p.role = 'ex';
  p.splitAge = state.character.age;
  p.bond = Math.min(p.bond, 20);
  addStat(state, 'happiness', wasMarried ? -15 : -8);
  setFlag(state, 'verheiratet', false);
  setFlag(state, 'inBeziehung', false);
  if (wasMarried && !p.spieler) {
    // Zugewinnausgleich und Anwalt: grob ein Drittel des Guthabens.
    // Ein eigener Anwalt unter Vertrag (advisors.ts) verhandelt besser und kostet nichts extra.
    const lawyer = advisorTier(state, 'anwalt');
    const loss = state.character.money > 0 ? Math.round((state.character.money / 3) * (1 - 0.12 * lawyer)) : 0;
    const fee = lawyer > 0 ? 0 : world.localPrice(state, 3000);
    state.character.money -= loss + fee;
    setFlag(state, 'geschieden', true);
    log(state, lawyer > 0 ? tr`${text} Dein Anwalt verhandelt hart. Die Scheidung kostet dich ${formatMoney(loss, state)}.` : tr`${text} Die Scheidung kostet dich ${formatMoney(loss + fee, state)}.`);
  } else {
    log(state, text);
    if (wasMarried) setFlag(state, 'geschieden', true);
  }
  // Im Duell teilen sich beide Spieler Vermögen und Kinder in duell.ts.
  if (p.spieler) return;
  // Minderjährige gemeinsame Kinder: Im nächsten Jahr geht es ums Sorgerecht (familie.ts, events-familie.json).
  const kids = living(state, 'kind').filter((k) => k.otherParentId === p.id && personAge(state, k) >= 0 && personAge(state, k) < 17);
  if (kids.length) (state.scheduled ??= []).push({ eventId: 'sorge_start', atAge: state.character.age + 1, subjectId: p.id });
}

// ---------------------------------------------------------------------------
// Ereignis-Personen und Platzhalter

export interface SubjectSpec {
  role?: Role;
  roles?: Role[];
  /** Neue Person anlegen (vorläufig), z. B. { "new": "bekannt", "origin": "job" }. */
  new?: Role;
  origin?: string;
  minBond?: number;
  maxBond?: number;
  minAge?: number;
  maxAge?: number;
  ageRange?: [number, number];
  gender?: Gender | 'partner';
  /** Jemand aus der eigenen Schulklasse (klasse.ts): "rivale", "schwarm", "lehrer", "schueler" oder ein Typ. Mit "new" als Ersatz. */
  klasse?: string | string[];
  /** Jemand aus der Gruppe auf der Insel (insel.ts): true, "feind", "freund", "flirt", "leben", "partner", "ex", "chef", "drueben" oder ein Typ. */
  insel?: string | boolean;
  /** Nur Kinder und Enkel: Zug, Weg, Zwilling … (KidSpec in kinder.ts). */
  kid?: unknown;
}

/** Prüfung für SubjectSpec.kid, angemeldet von kinder.ts. */
let kidMatcher: (state: GameState, p: Person, spec: unknown) => boolean = () => true;
export function registerKidMatcher(fn: typeof kidMatcher) {
  kidMatcher = fn;
}

/** Wählt die Person eines Ereignisses. Spezifikation als Rolle ("partner") oder Objekt (SubjectSpec). */
export function makeSubjectResolver(content: LifeContent) {
  return (state: GameState, raw: unknown, rng: Rng): string | null => {
    const spec: SubjectSpec = typeof raw === 'string' ? { role: raw as Role } : (raw as SubjectSpec);
    const age = state.character.age;
    if (spec.insel) return inselSubject(state, spec, rng) ?? null;
    if (spec.klasse) {
      const found = classSubject(state, spec, rng);
      if (found || !spec.new) return found ?? null;
    }
    if (spec.new) {
      const l = life(state);
      const origin = spec.origin === 'job' && l.job ? `job:${l.job.id}` : spec.origin;
      const job = l.job ? jobDef(content, l.job.id) : undefined;
      const range = spec.ageRange ? ([age + spec.ageRange[0], age + spec.ageRange[1]] as [number, number]) : ([Math.max(0, age - 5), age + 5] as [number, number]);
      const gender = spec.gender === 'partner' ? people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f') : spec.gender;
      const p = addPerson(state, content, rng, {
        role: spec.new,
        // minAge gilt auch für neue Personen (18+ Ereignisse).
        ageRange: [Math.max(spec.minAge ?? 0, range[0]), Math.max(spec.minAge ?? 0, range[1])],
        origin,
        gender,
        temp: true,
        ...(spec.origin === 'job' && job ? { sector: job.sector, occupation: job.levels[0].title } : { work: true }),
      });
      return p.id;
    }
    const roles = spec.roles ?? (spec.role ? [spec.role === ('partner' as Role) ? 'partner' : spec.role] : []);
    const wantPartner = roles.includes('partner');
    const list = living(state).filter((p) => {
      const pAge = age + p.ageOffset;
      if (pAge < 0 || p.spieler) return false;
      const roleOk = roles.length === 0 || roles.includes(p.role) || (wantPartner && p.role === 'ehepartner');
      return roleOk && (spec.minBond === undefined || p.bond >= spec.minBond) && (spec.maxBond === undefined || p.bond <= spec.maxBond) &&
        (spec.minAge === undefined || pAge >= spec.minAge) && (spec.maxAge === undefined || pAge <= spec.maxAge) && (spec.kid === undefined || kidMatcher(state, p, spec.kid));
    });
    return list.length ? rng.pick(list).id : null;
  };
}

const ROLE_WORD_DE: Record<Role, [f: string, m: string]> = {
  mutter: ['deine Mutter', 'deine Mutter'], vater: ['dein Vater', 'dein Vater'], geschwister: ['deine Schwester', 'dein Bruder'],
  partner: ['deine Freundin', 'dein Freund'], ehepartner: ['deine Frau', 'dein Mann'], ex: ['deine Ex', 'dein Ex'],
  kind: ['deine Tochter', 'dein Sohn'], freund: ['deine Freundin', 'dein Freund'], kollege: ['deine Kollegin', 'dein Kollege'],
  chef: ['deine Chefin', 'dein Chef'], bekannt: ['eine Bekannte', 'ein Bekannter'], grosseltern: ['deine Oma', 'dein Opa'], enkel: ['deine Enkelin', 'dein Enkel'],
};
// Eigene Tabelle statt Wörterbuch: "deine Freundin" heißt je nach Rolle "your girlfriend" oder "your friend".
const ROLE_WORD_EN: Record<Role, [f: string, m: string]> = {
  mutter: ['your mother', 'your mother'], vater: ['your father', 'your father'], geschwister: ['your sister', 'your brother'],
  partner: ['your girlfriend', 'your boyfriend'], ehepartner: ['your wife', 'your husband'], ex: ['your ex', 'your ex'],
  kind: ['your daughter', 'your son'], freund: ['your friend', 'your friend'], kollege: ['your colleague', 'your colleague'],
  chef: ['your boss', 'your boss'], bekannt: ['an acquaintance', 'an acquaintance'], grosseltern: ['your grandma', 'your grandpa'], enkel: ['your granddaughter', 'your grandson'],
};
const ROLE_WORD = getLocale() === 'en' ? ROLE_WORD_EN : ROLE_WORD_DE;

const SCHOOL_WORD: Record<string, [f: string, m: string]> = getLocale() === 'en'
  ? { rivale: ['your rival', 'your rival'], schwarm: ['your crush', 'your crush'], lehrer: ['your teacher', 'your teacher'], schueler: ['your classmate', 'your classmate'] }
  : { rivale: ['deine Rivalin', 'dein Rivale'], schwarm: ['dein Schwarm', 'dein Schwarm'], lehrer: ['deine Lehrerin', 'dein Lehrer'], schueler: ['deine Mitschülerin', 'dein Mitschüler'] };

/** Rolle als Wort für die Personenliste, z. B. "Ehefrau" oder "Kollege". */
export function roleLabel(p: Pick<Person, 'role' | 'gender'>): string {
  if (p.role === 'mutter' || p.role === 'vater' || p.role === 'ex') return ROLE_LABEL[p.role];
  if (p.role === 'bekannt') return p.gender === 'm' ? tr`Bekannter` : tr`Bekannte`;
  if (p.role === 'partner') return p.gender === 'm' ? tr`Partner` : tr`Partnerin`;
  if (p.role === 'ehepartner') return p.gender === 'm' ? tr`Ehemann` : tr`Ehefrau`;
  const word = ROLE_WORD[p.role][p.gender === 'm' ? 1 : 0];
  return word.charAt(word.indexOf(' ') + 1).toUpperCase() + word.slice(word.indexOf(' ') + 2);
}

/**
 * Platzhalter in Ereignistexten:
 * {name} Vorname der Person, {voll} Vor- und Nachname, {rolle} z. B. "deine Kollegin", {Rolle} großgeschrieben,
 * {sie} sie/er, {Sie} Sie/Er, {ihr} ihr/ihm, {ihre} ihre/seine, {partner} Name des Partners, {job} Jobtitel,
 * {firma} Arbeitgeber, {stadt} Wohnort, {beruf} Beruf der Person.
 * {g:weiblich|männlich} wählt nach dem Geschlecht der Spielfigur, {s:weiblich|männlich} nach dem der Person.
 * Dynastie: {elternteil} "deine Mutter"/"dein Vater" (verstorbener Elternteil), {ahn} dessen Vorname,
 * {familie} Familienname der Dynastie, {erbstueck} z. B. "die alte Taschenuhr".
 * {€5000} ist ein Betrag in deutschen Euro, umgerechnet und formatiert in der Währung vor Ort.
 */
export function formatLifeText(state: GameState, text: string): string {
  if (!text.includes('{')) return oneDot(text);
  const p = personById(state, state.subjectId);
  const l = life(state);
  const f = p?.gender !== 'm';
  const en = getLocale() === 'en';
  const role = p ? (p.schule && p.role === 'bekannt' ? SCHOOL_WORD[p.schule.platz ?? 'schueler'] : ROLE_WORD[p.role])[f ? 0 : 1] : en ? 'someone' : 'jemand';
  const map: Record<string, string> = {
    name: p?.firstName ?? tr`Jemand`,
    voll: p ? `${p.firstName} ${p.lastName}` : tr`Jemand`,
    rolle: role,
    Rolle: role.charAt(0).toUpperCase() + role.slice(1),
    sie: en ? (f ? 'she' : 'he') : f ? 'sie' : 'er',
    Sie: en ? (f ? 'She' : 'He') : f ? 'Sie' : 'Er',
    ihr: en ? (f ? 'her' : 'him') : f ? 'ihr' : 'ihm',
    ihre: en ? (f ? 'her' : 'his') : f ? 'ihre' : 'seine',
    beruf: p?.occupation ?? tr`ohne Job`,
    partner: partnerOf(state)?.firstName ?? tr`dein Schatz`,
    job: l.job?.title ?? tr`Job`,
    firma: l.job?.employer ?? tr`deiner Firma`,
    stadt: l.city,
    tier: l.pets?.find((x) => x.alive)?.name ?? tr`dein Tier`,
    ...dynastyWords(state),
    ...textWords(state),
  };
  const pg = playerGender(state) === 'f';
  return oneDot(text
    .replace(/\{g:([^|}]*)\|([^}]*)\}/g, (_m, a: string, b: string) => (pg ? a : b))
    .replace(/\{s:([^|}]*)\|([^}]*)\}/g, (_m, a: string, b: string) => (f ? a : b))
    .replace(/\{€(\d+)\}/g, (_m, eur: string) => formatMoney(world.localPrice(state, Number(eur)), state))
    .replace(/\{(\w+)\}/g, (m, key: string) => map[key] ?? m));
}

// ---------------------------------------------------------------------------
// Interaktionen (je Person einmal pro Jahr)

export interface Interaction {
  id: string;
  label: string;
  emoji: string;
  cost?: number;
  /** Fiese Aktion: steht in der Ansicht hinter dem Knopf „Hinterhältig“. */
  dark?: boolean;
  /** Erziehen oder Einmischen: steht hinter einem eigenen Knopf (kinder.ts). */
  raise?: boolean;
  /** Erfolgschance 0 bis 1, falls sie angezeigt werden soll. */
  chance?: number;
}

/** Weitere Aktionen mit Personen aus eigenen Modulen (untat.ts, nacht.ts). run verändert den Zustand direkt. */
export interface InteractionSource {
  options: (state: GameState, p: Person) => Interaction[];
  run: (state: GameState, content: LifeContent, p: Person, action: Interaction, rng: Rng) => { success: boolean; text: string };
  /** Für diese Personen gelten nur die Aktionen dieser Quelle (z. B. Schulklasse). */
  only?: (state: GameState, p: Person) => boolean;
}
const interactionSources: InteractionSource[] = [];
export function registerInteractions(source: InteractionSource) {
  interactionSources.push(source);
}

export function interactionsFor(state: GameState, p: Person): Interaction[] {
  const age = state.character.age;
  const pAge = personAge(state, p);
  // Ohne Kontakt weiß die Figur nicht, dass jemand gestorben ist.
  if ((!p.alive && !isLost(state, p)) || pAge < 0) return [];
  const only = interactionSources.find((x) => x.only?.(state, p));
  if (only) return only.options(state, p);
  const list: Interaction[] = [{ id: 'zeit', label: tr`Zeit verbringen`, emoji: '☕' }];
  const l = life(state);
  const romantic = p.role === 'partner' || p.role === 'ehepartner';
  const family = FAMILY.includes(p.role);
  if (age >= 4 && pAge >= 4) list.push({ id: 'reden', label: tr`Gespräch`, emoji: '💬' });
  if (age >= 10) list.push({ id: 'geschenk', label: tr`Geschenk`, emoji: '🎁', cost: world.localPrice(state, age >= 18 ? 80 : 15) });
  if (age >= 16 && pAge >= 16 && p.role !== 'kind' && p.role !== 'enkel' && p.role !== 'chef') list.push({ id: 'ausgehen', label: romantic ? tr`Date-Abend` : tr`Feiern gehen`, emoji: romantic ? '🕯️' : '🍻', cost: world.localPrice(state, 60) });
  if (age >= 18 && pAge >= 4 && (romantic || p.role === 'freund' || family) && !travelBlock(state)) list.push({ id: 'urlaub', label: tr`Gemeinsamer Urlaub`, emoji: '🏝️', cost: world.localPrice(state, 1500) });
  if (age >= 6 && pAge >= 6 && pAge < 70) list.push({ id: 'sport', label: tr`Zusammen Sport`, emoji: '🏃' });
  if (l.stage && (p.role === 'freund' || p.role === 'geschwister') && Math.abs(pAge - age) <= 3) list.push({ id: 'lernen', label: tr`Zusammen lernen`, emoji: '📖' });
  if (age >= 8 && pAge >= age + 8) list.push({ id: 'rat', label: tr`Um Rat fragen`, emoji: '🦉' });
  if (age >= 16 && pAge >= 18 && p.sector && !l.retired && !canWork(state)) list.push({ id: 'jobtipp', label: tr`Nach Job fragen`, emoji: '💼' });
  if ((p.role === 'kind' || p.role === 'enkel') && pAge < 14) list.push({ id: 'spielen', label: pAge < 6 ? tr`Vorlesen` : tr`Spielen`, emoji: pAge < 6 ? '📚' : '🧩' });
  if (age >= 6 && pAge >= 4) list.push({ id: 'kompliment', label: tr`Kompliment`, emoji: '🌷' });
  if (age >= 6 && pAge >= 6 && p.role !== 'chef') list.push({ id: 'streich', label: tr`Streich spielen`, emoji: '🃏' });
  if (age >= 18 && pAge >= 16 && p.role !== 'kind') list.push({ id: 'helfen', label: tr`Mit Geld helfen`, emoji: '🤝', cost: world.localPrice(state, 500) });
  if (age >= 16 && pAge >= 18 && (p.role === 'freund' || p.role === 'geschwister')) list.push({ id: 'leihen', label: tr`Geld leihen`, emoji: '🪙' });
  if (age >= 16 && pAge >= 16 && p.role === 'freund' && !partnerOf(state) && !l.actionsThisYear.includes('dating')) list.push({ id: 'verkuppeln', label: tr`Verkuppeln lassen`, emoji: '💘' });
  if ((p.role === 'mutter' || p.role === 'vater') && age >= 8) list.push({ id: 'geld', label: tr`Um Geld bitten`, emoji: '💶' });
  if (p.role === 'partner' && age >= 18) list.push({ id: 'antrag', label: tr`Heiratsantrag`, emoji: '💍', cost: world.localPrice(state, 1500) });
  if ((p.role === 'partner' || p.role === 'ehepartner') && age >= 18 && age <= 55 && childChance(state, p) > 0) list.push({ id: 'kind', label: tr`Kinderwunsch`, emoji: '👶' });
  if (p.role === 'partner' || p.role === 'ehepartner') list.push({ id: 'trennen', label: p.role === 'ehepartner' ? tr`Scheidung` : tr`Trennen`, emoji: '💔' });
  for (const src of interactionSources) list.push(...src.options(state, p));
  if (age >= 6) list.push({ id: 'streit', label: tr`Streit anfangen`, emoji: '😤' });
  if (!FAMILY.includes(p.role) && p.role !== 'ehepartner') list.push({ id: 'abbrechen', label: tr`Kontakt abbrechen`, emoji: '🚫' });
  return list;
}

/** Chance auf ein Kind je Versuch. 0 bei zwei Männern: Für sie gibt es Adoption und Leihmutter (adoption.ts). */
export function childChance(state: GameState, p: Person): number {
  const gender = playerGender(state);
  const femaleAge = gender === 'f' ? state.character.age : p.gender === 'f' ? personAge(state, p) : null;
  if (femaleAge === null) return 0;
  if (femaleAge > 47) return 0.01;
  if (femaleAge > 40) return 0.15;
  if (femaleAge > 35) return 0.3;
  return 0.45;
}

/**
 * Ein eigenes Kind kommt zur Welt, in 4 % der Fälle Zwillinge. Verändert state direkt und gibt den Satz dazu zurück.
 */
export function haveChild(state: GameState, content: LifeContent, rng: Rng, other?: Person, twinChance = 0.04): string {
  const age = state.character.age;
  const baby = (gender?: Gender) => {
    const kid = addPerson(state, content, rng, { role: 'kind', gender, age, origin: 'familie', lastName: state.character.lastName, bond: rng.int(80, 100) });
    kid.ageOffset = -age; // geboren in diesem Jahr: Alter 0
    if (other) kid.otherParentId = other.id;
    return kid;
  };
  const a = baby();
  addStat(state, 'happiness', 15);
  if (other) other.bond = clampStat(other.bond + 8);
  setFlag(state, 'elternteil', true);
  // Im Chaos-Modus „Alles kommt doppelt“ sind es immer Zwillinge.
  if (!rng.chance(twinChance) && life(state).chaos?.id !== 'doppelt') return tr`Ihr bekommt ein Baby: ${a.firstName}!`;
  const b = baby(rng.chance(0.4) ? a.gender : undefined);
  a.twinId = b.id;
  b.twinId = a.id;
  setFlag(state, 'zwillinge', true);
  return tr`Es sind zwei! Ihr bekommt Zwillinge: ${a.firstName} und ${b.firstName}. Der Kinderwagen passt durch keine Tür.`;
}

export function interact(state: GameState, content: LifeContent, personId: string, actionId: string): { state: GameState; success: boolean; text: string } {
  const p0 = personById(state, personId);
  if (!p0) throw new Error('Unbekannte Person.');
  const action = interactionsFor(state, p0).find((a) => a.id === actionId);
  if (!action) throw new Error('Das geht mit dieser Person gerade nicht.');
  const l0 = life(state);
  const slot = `p:${personId}`;
  if (l0.actionsThisYear.includes(slot)) return { state, success: false, text: tr`Mit ${p0.firstName} hast du dieses Jahr schon etwas unternommen.` };
  if (action.cost && state.character.money < action.cost) return { state, success: false, text: tr`Dafür reicht dein Geld nicht.` };

  const next = clone(state);
  const p = personById(next, personId)!;
  life(next).actionsThisYear.push(slot);
  if (action.cost) next.character.money -= action.cost;
  const n = p.firstName;

  const result = withRng(next, (rng): { success: boolean; text: string } => {
    switch (actionId) {
      case 'zeit': {
        p.bond = clampStat(p.bond + rng.int(4, 10));
        addStat(next, 'happiness', rng.int(1, 4));
        return { success: true, text: tr`Schöne Zeit mit ${n}.` };
      }
      case 'reden': {
        p.bond = clampStat(p.bond + rng.int(1, 6));
        return { success: true, text: tr`Ein langes Gespräch mit ${n}.` };
      }
      case 'geschenk': {
        p.bond = clampStat(p.bond + rng.int(5, 12));
        return { success: true, text: tr`${n} freut sich über dein Geschenk.` };
      }
      case 'geld': {
        const wealth = people(next).wealth;
        const base = { arm: 20, mittel: 150, wohlhabend: 800, reich: 5000 }[wealth];
        const ask = next.character.age < 18 ? base / 5 : base;
        if (rng.chance(clamp(p.bond / 120 - (wealth === 'arm' ? 0.3 : 0), 0.05, 0.85))) {
          const amount = world.localPrice(next, Math.round(ask * rng.int(5, 15) / 10));
          next.character.money += amount;
          p.bond = clampStat(p.bond - 3);
          return { success: true, text: tr`${n} gibt dir ${formatMoney(amount, next)}.` };
        }
        p.bond = clampStat(p.bond - 6);
        return { success: false, text: tr`${n} sagt nein.` };
      }
      case 'antrag': {
        if (rng.chance(clamp((p.bond - 30) / 60, 0.05, 0.92))) {
          p.role = 'ehepartner';
          p.marriedAge = next.character.age;
          p.bond = clampStat(p.bond + 10);
          setFlag(next, 'verheiratet', true);
          setFlag(next, 'warVerheiratet', true);
          setFlag(next, 'inBeziehung', true);
          addStat(next, 'happiness', 12);
          openScene(next, content, rng, 'hochzeit', { personId: p.id });
          return { success: true, text: tr`${n} hat Ja gesagt! Jetzt wird geplant.` };
        }
        p.bond = clampStat(p.bond - 15);
        addStat(next, 'happiness', -8);
        return { success: false, text: tr`${n} ist noch nicht so weit und sagt Nein.` };
      }
      case 'kind': {
        if (p.bond < 40) {
          p.bond = clampStat(p.bond - 5);
          return { success: false, text: tr`${n} will mit dir gerade kein Kind.` };
        }
        if (rng.chance(childChance(next, p))) {
          return { success: true, text: haveChild(next, content, rng, p) };
        }
        return { success: false, text: tr`Diesmal hat es nicht geklappt.` };
      }
      case 'ausgehen': {
        p.bond = clampStat(p.bond + rng.int(6, 12));
        addStat(next, 'happiness', rng.int(3, 6));
        const romantic = p.role === 'partner' || p.role === 'ehepartner';
        const lines = romantic
          ? [tr`Kerzenlicht, gutes Essen, ${n} und du. Wie am Anfang.`, tr`Ihr habt bis Mitternacht geredet, ${n} und du.`, tr`Der Kellner hält euch für frisch verliebt. Ihr widersprecht nicht.`]
          : [tr`Ein legendärer Abend mit ${n}. Die Fotos bleiben besser privat.`, tr`${n} und du habt die halbe Stadt unsicher gemacht.`, tr`Ihr landet um 4 Uhr beim Dönerladen. Tradition.`, tr`${n} hat auf dem Tisch getanzt. Du hast gefilmt.`];
        if (rng.chance(0.12)) {
          addStat(next, 'health', -2);
          return { success: true, text: tr`${rng.pick(lines)} Der Kater am nächsten Tag ist brutal.` };
        }
        return { success: true, text: rng.pick(lines) };
      }
      case 'urlaub': {
        p.bond = clampStat(p.bond + rng.int(10, 18));
        addStat(next, 'happiness', rng.int(6, 10));
        addStat(next, 'health', rng.int(1, 3));
        const place = rng.pick([tr`Mallorca`, tr`an der Ostsee`, tr`in Rom`, tr`in den Alpen`, tr`in Lissabon`, tr`auf Kreta`, tr`in Kopenhagen`, tr`am Gardasee`]);
        if (rng.chance(0.15)) {
          p.bond = clampStat(p.bond - 8);
          return { success: true, text: tr`Urlaub mit ${n} ${place}. Leider Dauerregen und zwei Tage Streit ums Programm.` };
        }
        return { success: true, text: tr`Traumurlaub mit ${n} ${place}. Ihr kommt erholt und braun zurück.` };
      }
      case 'sport': {
        p.bond = clampStat(p.bond + rng.int(3, 7));
        addStat(next, 'fitness', rng.int(2, 4));
        return { success: true, text: rng.pick([tr`Joggen mit ${n}. ${n} war schneller.`, tr`Ihr habt zusammen Tennis gespielt. Unentschieden, sagt ihr beide.`, tr`Fitnessstudio mit ${n}. Ihr motiviert euch gegenseitig.`]) };
      }
      case 'lernen': {
        const l = life(next);
        l.grades = clampStat(l.grades + rng.int(3, 6));
        addStat(next, 'smarts', rng.int(1, 2));
        p.bond = clampStat(p.bond + rng.int(2, 5));
        return { success: true, text: tr`${n} und du habt zusammen gelernt. Es hat sich gelohnt.` };
      }
      case 'rat': {
        p.bond = clampStat(p.bond + rng.int(2, 5));
        if (rng.chance(0.5)) {
          addStat(next, 'smarts', rng.int(1, 3));
          return { success: true, text: tr`${n} rät dir: „${rng.pick([tr`Spar zuerst, dann gib aus.`, tr`Lies jeden Vertrag zweimal.`, tr`Sei freundlich zu allen, du weißt nie, wer später dein Chef ist.`, tr`Lern etwas, das dir keiner nehmen kann.`])}“ Klingt klug.` };
        }
        addStat(next, 'happiness', rng.int(2, 4));
        return { success: true, text: tr`${n} hört dir zu und sagt: „${rng.pick([tr`Das wird schon.`, tr`Mach dir nicht so viele Gedanken.`, tr`Ich war in deinem Alter genauso.`, tr`Iss erst mal was.`])}“ Das tut gut.` };
      }
      case 'jobtipp': {
        if (rng.chance(clamp((p.bond - 20) / 90, 0.1, 0.75))) {
          const offer = makeJobOffer(next, content, rng, { sector: p.sector, from: `${p.firstName} ${p.lastName}`, beat: !!life(next).job });
          if (offer) {
            p.bond = clampStat(p.bond + 2);
            return { success: true, text: tr`${n} legt ein gutes Wort für dich ein: Angebot als ${offer.title}${offer.employer ? ` bei ${offer.employer}` : ''}. Es liegt unter Arbeit bei „Job“.` };
          }
        }
        return { success: false, text: tr`${n} hört sich um, aber gerade ist nichts frei.` };
      }
      case 'spielen': {
        p.bond = clampStat(p.bond + rng.int(6, 12));
        addStat(next, 'happiness', rng.int(2, 5));
        return { success: true, text: rng.pick([tr`${n} will die Geschichte noch fünfmal hören.`, tr`Ihr habt eine Burg aus Sofakissen gebaut.`, tr`${n} hat dich bei Memory haushoch geschlagen.`, tr`Ihr habt zusammen Pfannkuchen gemacht. Die Küche sieht aus wie nach einem Sturm.`]) };
      }
      case 'kompliment': {
        if (!FAMILY.includes(p.role) && p.role !== 'partner' && p.role !== 'ehepartner' && rng.chance(0.15)) {
          p.bond = clampStat(p.bond + 2);
          return { success: true, text: tr`${n} wird rot und hält das für einen Flirt. Etwas peinlich.` };
        }
        p.bond = clampStat(p.bond + rng.int(3, 7));
        return { success: true, text: tr`${n} freut sich sichtlich über das Kompliment.` };
      }
      case 'streich': {
        if (rng.chance(0.6)) {
          p.bond = clampStat(p.bond + rng.int(2, 5));
          addStat(next, 'happiness', rng.int(2, 5));
          return { success: true, text: rng.pick([tr`Frischhaltefolie über der Klobrille. ${n} lacht Tränen.`, tr`Du hast ${n}s Handy auf Klingonisch umgestellt. ${n} findet es lustig. Irgendwann.`, tr`Salz statt Zucker im Kaffee. ${n} schwört Rache.`]) };
        }
        p.bond = clampStat(p.bond - rng.int(6, 12));
        return { success: false, text: rng.pick([tr`${n} findet den Streich gar nicht lustig.`, tr`Der Streich geht schief. ${n} redet eine Woche nicht mit dir.`]) };
      }
      case 'helfen': {
        p.bond = clampStat(p.bond + rng.int(10, 15));
        addStat(next, 'happiness', 2);
        remember(next, p, { gut: 1 });
        const l = life(next);
        l.vars = { ...(l.vars ?? {}), karma: (l.vars?.karma ?? 0) + 1 };
        return { success: true, text: tr`Du hilfst ${n} mit Geld aus. ${n} ist dir sehr dankbar.` };
      }
      case 'leihen': {
        if (rng.chance(clamp((p.bond - 30) / 80, 0.05, 0.8))) {
          const euro = rng.int(3, 20) * 100;
          const amount = world.localPrice(next, euro);
          next.character.money += amount;
          remember(next, p, { schuld: euro });
          p.bond = clampStat(p.bond - 4);
          return { success: true, text: tr`${n} leiht dir ${formatMoney(amount, next)}. „Aber ich will es wiederhaben!“` };
        }
        p.bond = clampStat(p.bond - 3);
        return { success: false, text: tr`${n} ist selbst knapp bei Kasse.` };
      }
      case 'verkuppeln': {
        life(next).actionsThisYear.push('dating');
        if (rng.chance(clamp(p.bond / 110, 0.2, 0.85))) {
          const age = next.character.age;
          const gender = people(next).partnerGender ?? (playerGender(next) === 'f' ? 'm' : 'f');
          const date = addPerson(next, content, rng, { role: 'bekannt', gender, ageRange: datingAges(age, 5), origin: 'verkuppelt', temp: true, work: true });
          openScene(next, content, rng, 'date', { personId: date.id, bonus: 0.05 });
          return { success: true, text: tr`${n} kennt da jemanden: ${date.firstName}. Ein Date ist ausgemacht!` };
        }
        return { success: false, text: tr`${n} kennt leider niemanden, der passt.` };
      }
      case 'trennen': {
        breakUp(next, p, tr`Du hast dich von ${n} getrennt.`);
        remember(next, p, { boese: 1 });
        return { success: true, text: tr`Du gehst getrennte Wege mit ${n}.` };
      }
      case 'streit': {
        p.bond = clampStat(p.bond - rng.int(8, 20));
        addStat(next, 'happiness', rng.int(-3, 2));
        remember(next, p, { boese: 0.5 });
        return { success: true, text: tr`Ihr habt euch heftig gestritten, ${n} und du.` };
      }
      case 'abbrechen': {
        p.bond = 0;
        remember(next, p, { boese: 1 });
        loseTouch(next, p, 'bruch');
        return { success: true, text: tr`Du hast den Kontakt zu ${n} abgebrochen.` };
      }
      default: {
        const src = interactionSources.find((x) => x.only?.(state, p0)) ?? interactionSources.find((x) => x.options(state, p0).some((a) => a.id === actionId));
        if (!src) throw new Error(`Unbekannte Aktion "${actionId}".`);
        return src.run(next, content, p, action, rng);
      }
    }
  });
  if (result.text) log(next, result.text);
  return { state: next, ...result };
}

// ---------------------------------------------------------------------------
// Beiträge zu anderen Modulen

registerHouseholdCost((state, age) => {
  const l = state.extra.life as { people?: PeopleData } | undefined;
  if (!l?.people) return 0;
  const kids = l.people.list.filter((p) => p.role === 'kind' && p.alive && age + p.ageOffset >= 0 && age + p.ageOffset < 18);
  // Leben die Kinder beim anderen Elternteil, ist es Unterhalt; abwechselnd teilt man sich die Kosten.
  return kids.reduce((sum, k) => sum + world.localPrice(state, k.duell ? 2600 : k.custody === 'ex' ? 3800 : k.custody === 'beide' ? 3000 : 4200), 0);
}, 'kinder');

registerContactBonus((state, sector) => {
  const l = state.extra.life as { people?: PeopleData } | undefined;
  const contact = l?.people?.list.some((p) => p.alive && !p.temp && p.sector === sector && p.bond >= 50 && p.role !== 'ex');
  return contact ? 1.3 : 1;
});

/** Platzhalter der Dynastie (siehe formatLifeText). Liest state.extra.dynasty direkt, ohne Import von dynasty.ts. */
function dynastyWords(state: GameState): Record<string, string> {
  const d = state.extra.dynasty as { name?: string; ancestor?: { firstName: string; gender: Gender; heirloom: string } | null } | undefined;
  const a = d?.ancestor;
  const parent = a ? (a.gender === 'm' ? tr`dein Vater` : tr`deine Mutter`) : tr`deine Familie`;
  return {
    elternteil: parent,
    Elternteil: parent.charAt(0).toUpperCase() + parent.slice(1),
    ahn: a?.firstName ?? tr`deine Eltern`,
    familie: d?.name ?? state.character.lastName,
    erbstueck: a?.heirloom ?? tr`das alte Familienfoto`,
    Erbstueck: (a?.heirloom ?? tr`das alte Familienfoto`).replace(/^./, (c) => c.toUpperCase()),
  };
}
