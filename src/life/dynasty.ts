import type { KidPartner } from './kinder';
import { clampStat, Rng, STAT_KEYS, type GameState, type StatKey } from '../core';
import { getCountry, highestQualification, qualificationName, world as worldState, type Appearance } from '../world';
import { assets, netWorth, type Assets, type Holding, type OwnedHome } from './assets';
import { applyForJob, jobOffers } from './career';
import { createCharacter } from './character';
import { applyToUniversity, educationOptions, educationYear, fieldOptions, skipEducation, startEducation, universityOptions, vocationOptions } from './education';
import { recordHistory } from './history';
import { addPerson, people, personAge, playerGender, type FamilyWealth, type Gender, type PeopleData, type Person } from './people';
import { businessEstate, inheritBusiness } from './business-year';
import type { LifeContent, LifeData } from './types';
import { formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { inheritanceRule, taxOn } from './inheritance';
import { extraWealth, runHeirHooks } from './hooks';
import { openLawCase } from './law';
import { tr } from '../i18n';

export { inheritanceRule, taxOn, heirTax, type TaxRule } from './inheritance';

/*
 * Dynastie: Nach dem Tod als eines der eigenen Kinder weiterspielen.
 *
 * Ablauf (continueAsHeir):
 * 1. Der Nachlass wird bewertet: Konto, Depot, Immobilien (Wert minus Kredit), Autos (verkauft), Firma (businessValue).
 * 2. Die Firma geht als Ganzes an das gewählte Kind (Unternehmensnachfolge), der Rest wird nach Testament geteilt:
 *    - "gerecht": Ehepartner die Hälfte, Kinder teilen den Rest gleich (vereinfachte gesetzliche Erbfolge).
 *    - "alleinerbe": Ehepartner und Geschwister bekommen nur den Pflichtteil (halber gesetzlicher Anteil),
 *      der Rest geht an das gewählte Kind. Geschwister sind danach gekränkt (Bindung −25, Erbstreit möglich).
 *    Immobilien behält das Kind, solange sie in seinen Anteil passen; was nicht passt, wird verkauft.
 * 3. Erbschaftssteuer nach dem Land des Elternteils (content/world/inheritance.json): je Kind mit Freibetrag
 *    (Deutschland, Frankreich, Niederlande, ...) oder auf den ganzen Nachlass (USA, Großbritannien).
 *    Eine weitergeführte Firma ist teilweise steuerfrei (businessRelief).
 * 4. Minderjährige Kinder bekommen ihr Erbe mit 18. Bis dahin liegt alles verkauft in einer Treuhand.
 * 5. Das Kind wird als neue Figur aufgebaut: gleicher Wohnort, Werte zu etwa einem Drittel von den Eltern
 *    geerbt, Aussehen teils vom Elternteil. Kindheit und Bildung bis zum heutigen Alter laufen im Zeitraffer
 *    mit den echten Bildungsregeln (ohne Zufallsereignisse), Erwachsene bewerben sich danach auf ein paar Jobs.
 * 6. Familie bleibt: verstorbener Elternteil, anderer Elternteil, Geschwister und lebende Großeltern.
 *
 * Annahmen: Ersparnisse erwachsener Kinder aus eigener Arbeit 2.000 € je Jahr ab 22 (deutsches Niveau).
 * Werte des Kindes: 65 % eigener Wurf, 35 % Wert des Elternteils mit 30 (Regression zur Mitte).
 */

/** pflicht: Das Testament bedenkt ein anderes Kind, dieses hier bekommt nur den Pflichtteil. */
export type Will = 'gerecht' | 'alleinerbe' | 'pflicht';

// ---------------------------------------------------------------------------
// Zustand

export interface DynastyMember {
  gen: number;
  firstName: string;
  lastName: string;
  gender: Gender;
  age: number;
  cause: string;
  countryId: string;
  /** Vermögen am Lebensende in Euro (für Vergleiche über Länder hinweg). */
  worthEur: number;
  peakEur: number;
  job?: string;
  business?: string;
  education?: string;
  isced: number;
  partner?: string;
  prison?: boolean;
  wealth: FamilyWealth;
  achievements: number;
  children: { name: string; gender: Gender; alive: boolean; heir?: boolean }[];
  /** Was dieses Mitglied selbst geerbt hat (Euro, nach Steuer). */
  inheritedEur: number;
  taxEur: number;
}

export interface DynastyAchievementRecord {
  id: string;
  gen: number;
}

export interface DynastyData {
  name: string;
  generation: number;
  members: DynastyMember[];
  achievements: DynastyAchievementRecord[];
  totalTaxEur: number;
  /** Erbe eines minderjährigen Kindes, ausgezahlt mit 18. */
  trust?: { amount: number; atAge: number } | null;
  /** Firma in Familienbesitz seit Generation. */
  firm?: { id: string; name: string; since: number } | null;
  /** Für Ereignistexte: der Elternteil, dessen Leben man fortsetzt. */
  ancestor?: { firstName: string; gender: Gender; heirloom: string } | null;
  /** Was die laufende Figur geerbt und an Steuer gezahlt hat (Euro), wandert beim nächsten Tod in ihr Mitglied. */
  lastInheritedEur?: number;
  lastTaxEur?: number;
}

export function peekDynasty(state: GameState): DynastyData | undefined {
  return state.extra.dynasty as DynastyData | undefined;
}

/** Dynastie des Spielstands. Ohne Eintrag (erstes Leben, alte Stände) eine leere erste Generation. */
export function dynastyOf(state: GameState): DynastyData {
  return peekDynasty(state) ?? { name: state.character.lastName, generation: 1, members: [], achievements: [], totalTaxEur: 0 };
}

const eurRate = (countryId: string) => {
  try {
    return getCountry(countryId).eurRate;
  } catch {
    return 1;
  }
};

/** Euro → Landeswährung der Figur. */
export function eurToLocal(state: GameState, eur: number): number {
  return Math.round(eur * eurRate(world.countryId(state)));
}

function toEur(state: GameState, local: number): number {
  return Math.round(local / eurRate(world.countryId(state)));
}

// ---------------------------------------------------------------------------
// Erben

export interface HeirOption {
  person: Person;
  age: number;
  minor: boolean;
}

/** Kinder, als die man nach dem Tod weiterspielen kann (lebend und schon geboren). */
export function heirOptions(state: GameState): HeirOption[] {
  if (state.character.alive || !state.extra.life) return [];
  return people(state)
    .list.filter((p) => p.role === 'kind' && p.alive && !p.temp && personAge(state, p) >= 0)
    .map((p) => ({ person: p, age: personAge(state, p), minor: personAge(state, p) < 18 }))
    .sort((a, b) => b.age - a.age);
}

function livingKids(state: GameState): Person[] {
  return people(state).list.filter((p) => p.role === 'kind' && p.alive && !p.temp && personAge(state, p) >= 0);
}

function spouseOf(state: GameState): Person | undefined {
  return people(state).list.find((p) => p.role === 'ehepartner' && p.alive && !p.temp);
}

export interface EstatePlan {
  heirId: string;
  will: Will;
  minor: boolean;
  countryId: string;
  /** Alles zusammen (Landeswährung). */
  gross: number;
  /** Firmenwert, der an das Kind geht. */
  business: number;
  /** Nachlass ohne Firma (Konto, Depot, Immobilien, Autos). */
  rest: number;
  spouseShare: number;
  siblings: number;
  siblingShare: number;
  /** Anteil des Kindes am Nachlass ohne Firma. */
  heirShare: number;
  /** Immobilien (uid), die das Kind behält. */
  homesKept: string[];
  homesSold: number;
  taxable: number;
  tax: number;
  /** Was beim Kind ankommt, nach Steuer (inklusive Firma). */
  net: number;
  /** Erbe ausgeschlagen, weil die Schulden überwiegen. */
  declined: boolean;
  /** Zeilen für die Anzeige. */
  lines: { label: string; value: number }[];
}

function estateParts(state: GameState) {
  const a = (state.extra.life as { assets?: Assets } | undefined)?.assets ?? { cars: [], homes: [], investments: [], nextId: 1 };
  const total = netWorth(state);
  const homes = a.homes.reduce((s, h) => s + h.value - h.debt, 0);
  const investments = a.investments.reduce((s, i) => s + i.value, 0);
  const cars = a.cars.reduce((s, c) => s + c.value - c.loan, 0);
  // Projekte (Zoo, Casino, Beteiligungen, Luxus …) gehen als Gegenwert in den Nachlass, wie Bargeld.
  const cash = state.character.money + extraWealth(state);
  const business = Math.max(0, total - cash - homes - investments - cars);
  return { a, cash, homes, investments, cars, business, rest: cash + homes + investments + cars };
}

/** Wie der Nachlass verteilt würde. Verändert nichts, auch für die Vorschau in der Oberfläche. */
export function estatePlan(state: GameState, heirId: string, will: Will = 'gerecht'): EstatePlan {
  const heir = heirOptions(state).find((h) => h.person.id === heirId);
  if (!heir) throw new Error('Dieses Kind kann das Erbe nicht antreten.');
  const countryId = world.countryId(state);
  const rule = inheritanceRule(countryId);
  const parts = estateParts(state);
  const kids = livingKids(state).length;
  const spouse = spouseOf(state);
  let { rest, business } = parts;
  const gross = rest + business;
  const declined = gross <= 0;
  if (declined) rest = business = 0;
  // Schulden ohne Firma trägt das Kind, das die Firma übernimmt.
  const positive = Math.max(0, rest);
  const spouseLegal = spouse ? positive * 0.5 : 0;
  const kidLegal = (positive - spouseLegal) / kids;
  let spouseShare = spouseLegal;
  let siblingShare = kidLegal;
  if (will === 'alleinerbe') {
    spouseShare = spouseLegal / 2;
    siblingShare = kidLegal / 2;
  }
  const siblings = kids - 1;
  let heirShare = rest < 0 ? rest : positive - spouseShare - siblingShare * siblings;
  let others = 0;
  if (will === 'pflicht') {
    // Die Firma und alles Übrige gehen an das bedachte Kind, der Pflichtteil zählt den Firmenwert mit.
    spouseShare = spouseLegal / 2;
    heirShare = Math.min(positive, (positive + business - spouseLegal) / kids / 2);
    others = positive + business - spouseShare - heirShare;
    business = siblingShare = 0;
  }

  // Immobilien behalten, solange sie in den Anteil passen (Minderjährige: alles verkauft).
  const homesKept: string[] = [];
  let homesSold = 0;
  let kept = 0;
  for (const h of [...parts.a.homes].sort((x, y) => y.value - y.debt - (x.value - x.debt))) {
    const eq = h.value - h.debt;
    if (!heir.minor && !declined && kept + eq <= heirShare + 1) {
      homesKept.push(h.uid);
      kept += eq;
    } else homesSold++;
  }

  // Steuer
  const relief = heir.minor ? 0 : rule.businessRelief;
  const taxedBusiness = business * (1 - relief);
  let taxable = 0;
  let tax = 0;
  if (!declined && !rule.childExempt) {
    if (rule.basis === 'heir') {
      taxable = Math.max(0, Math.max(0, heirShare) + taxedBusiness - (rule.childAllowance ?? 0));
      tax = taxOn(rule, taxable);
    } else {
      const homeBonus = parts.a.homes.length ? (rule.homeAllowance ?? 0) : 0;
      const spouseFree = rule.spouseExempt ? spouseShare : 0;
      const estateTaxable = Math.max(0, positive - spouseFree + taxedBusiness - (rule.childAllowance ?? 0) - homeBonus);
      const estateTax = taxOn(rule, estateTaxable);
      const kidsTotal = positive - spouseFree + business;
      const mine = Math.max(0, heirShare) + business;
      taxable = kidsTotal > 0 ? Math.round((estateTaxable * mine) / kidsTotal) : 0;
      tax = kidsTotal > 0 ? Math.round((estateTax * mine) / kidsTotal) : 0;
    }
  }
  const net = Math.round(heirShare + business - tax);
  const lines = [
    { label: tr`Nachlass gesamt`, value: Math.round(gross) },
    ...(business > 0 ? [{ label: tr`davon Firma (geht an dein Kind)`, value: Math.round(business) }] : []),
    ...(spouseShare > 0 ? [{ label: `an ${spouse?.firstName ?? tr`Ehepartner`}`, value: -Math.round(spouseShare) }] : []),
    ...(siblings > 0 && siblingShare > 0 ? [{ label: tr`an ${siblings} Geschwister${siblings > 1 ? ' je' : ''}`, value: -Math.round(siblingShare) }] : []),
    ...(others > 0 ? [{ label: tr`an die anderen Kinder`, value: -Math.round(others) }] : []),
    ...(tax > 0 ? [{ label: tr`Erbschaftssteuer`, value: -tax }] : []),
    { label: heir.minor ? tr`Erbe (Treuhand bis 18)` : tr`Erbe nach Steuer`, value: net },
  ];
  return {
    heirId, will, minor: heir.minor, countryId, gross: Math.round(gross), business: Math.round(business), rest: Math.round(rest),
    spouseShare: Math.round(spouseShare), siblings, siblingShare: Math.round(siblingShare), heirShare: Math.round(heirShare),
    homesKept, homesSold, taxable: Math.round(taxable), tax, net, declined, lines,
  };
}

// ---------------------------------------------------------------------------
// Neue Figur aus dem Kind

/** Wert des Elternteils mit etwa 30 (aus dem Verlauf), sonst der letzte bekannte Wert. */
function primeStats(state: GameState): Record<StatKey, number> {
  const h = (state.extra.life as LifeData).history ?? [];
  const entry = h.find((e) => e[0] >= 30) ?? h[h.length - 1];
  if (!entry) return { ...state.character.stats };
  return Object.fromEntries(STAT_KEYS.map((k, i) => [k, entry[3 + i]])) as Record<StatKey, number>;
}

const HEIRLOOMS = [tr`die alte Taschenuhr`, tr`der Siegelring`, tr`das Ölgemälde vom Dachboden`, tr`die Briefmarkensammlung`, tr`die Perlenkette`, tr`das Klavier`, tr`die Lederjacke`, tr`die Schallplattensammlung`];

function wealthClass(state: GameState, worth: number): FamilyWealth {
  if (worth >= world.localPrice(state, 2_500_000)) return 'reich';
  if (worth >= world.localPrice(state, 250_000)) return 'wohlhabend';
  if (worth >= world.localPrice(state, 25_000)) return 'mittel';
  return 'arm';
}

/**
 * Eigene Familie eines erwachsenen Kindes, das schon länger lebt: Ehe und Kinder.
 * Annahme: Mit 30 ist gut ein Drittel verheiratet, ab 33 höchstens 65 %; Kinder kommen zwischen 24 und 40.
 */
interface FamilyPlan {
  marriedAt: number | null;
  births: number[];
  /** Schon gelebtes Leben des Kindes (kinder.ts): Partner und Enkel der alten Figur. */
  partner?: KidPartner;
  kids?: Person[];
}

/** Familie des Kindes aus dem alten Spielstand, damit Partner und Enkel beim Weiterspielen erhalten bleiben. */
function knownFamily(state: GameState, kid: Person): FamilyPlan | null {
  if (!kid.kid?.path) return null;
  const kids = people(state).list.filter((p) => p.role === 'enkel' && p.parentId === kid.id && p.alive).map((p) => ({ ...p, ageOffset: p.ageOffset - kid.ageOffset }));
  const partner = kid.kid.partner;
  return { marriedAt: partner?.since ?? null, births: kids.map((k) => -k.ageOffset), kids, ...(partner ? { partner } : {}) };
}

function planOwnFamily(rng: Rng, age: number): FamilyPlan {
  if (age < 24 || !rng.chance(Math.min(0.65, (age - 22) * 0.06))) return { marriedAt: null, births: [] };
  const marriedAt = rng.int(23, Math.min(age, 36));
  const count = rng.weightedIndex([20, 30, 35, 15]);
  const births = Array.from({ length: count }, () => rng.int(Math.max(24, marriedAt), Math.max(Math.max(24, marriedAt), Math.min(age, 40))))
    .filter((a) => a <= age)
    .sort((a, b) => a - b);
  return { marriedAt, births };
}

/** Kindheit und Bildung im Zeitraffer bis zum Alter `target` (ohne Zufallsereignisse). */
function catchUp(s: GameState, content: LifeContent, target: number, plan: FamilyPlan): GameState {
  let spouseId: string | undefined;
  for (let age = 1; age <= target; age++) {
    s.character.age = age;
    life(s).actionsThisYear = [];
    if (plan.marriedAt === age) {
      const sp = withRng(s, (rng) => addPerson(s, content, rng, { role: plan.partner && !plan.partner.married ? 'partner' : 'ehepartner', gender: plan.partner?.gender ?? (playerGender(s) === 'f' ? 'm' : 'f'), ageRange: age < 18 ? [age - 3, age + 4] : [Math.max(18, age - 3), age + 4], origin: 'dating', bond: rng.int(55, 85) }));
      if (plan.partner) sp.firstName = plan.partner.firstName;
      spouseId = sp.id;
      setFlag(s, 'inBeziehung', true);
      if (sp.role === 'ehepartner') {
        sp.marriedAge = age;
        setFlag(s, 'verheiratet', true);
        setFlag(s, 'warVerheiratet', true);
        log(s, tr`Du hast ${sp.firstName} geheiratet.`, age);
      }
    }
    const known = plan.kids?.filter((k) => -k.ageOffset === age) ?? [];
    for (const [i] of plan.births.filter((b) => b === age).entries()) {
      const kid = withRng(s, (rng) => addPerson(s, content, rng, { role: 'kind', age, origin: 'familie', lastName: s.character.lastName, bond: rng.int(70, 95) }));
      kid.ageOffset = -age;
      if (known[i]) Object.assign(kid, { firstName: known[i].firstName, gender: known[i].gender, bond: Math.max(60, known[i].bond), ...(known[i].kid ? { kid: known[i].kid } : {}), ...(known[i].occupation ? { occupation: known[i].occupation } : {}) });
      if (spouseId) kid.otherParentId = spouseId;
      setFlag(s, 'elternteil', true);
      log(s, tr`Ihr bekommt ein Baby: ${kid.firstName}!`, age);
    }
    withRng(s, (rng) => {
      const st = s.character.stats;
      if (age <= 18) st.smarts = clampStat(st.smarts + rng.int(0, 2));
      if (age <= 25) st.health = clampStat(st.health + rng.int(0, 2));
      if (age > 30) st.fitness = clampStat(st.fitness - rng.int(0, 2));
      st.happiness = clampStat(st.happiness + rng.int(-2, 2));
      educationYear(s, rng, age);
    });
    if (life(s).decision === 'nachDerSchule' && age < target) s = autoAfterSchool(s);
  }
  return s;
}

/** Bildungsweg nach der Schule wie ein durchschnittlicher Spieler: Studium bei guten Noten, sonst Ausbildung. */
export function autoAfterSchool(s: GameState): GameState {
  const options = educationOptions(s).filter((o) => o.eligible);
  const smart = s.character.stats.smarts >= 55;
  const study = smart ? options.find((o) => o.stage.pick === 'university') : undefined;
  if (study) {
    const fields = fieldOptions(s, study.stage.id).filter((f) => f.eligible);
    const pick = withRng(s, (rng) => (fields.length ? rng.int(0, fields.length - 1) : 0));
    for (const f of [...fields.slice(pick), ...fields.slice(0, pick)]) {
      const uni = universityOptions(s, study.stage.id, f.field.id).filter((u) => u.eligible).sort((a, b) => b.chance - a.chance)[0];
      if (!uni) continue;
      const r = applyToUniversity(s, study.stage.id, uni.university.id, f.field.id);
      s = r.state;
      if (r.success) return s;
    }
  }
  const voc = options.find((o) => o.stage.pick === 'vocation');
  const jobs = voc ? vocationOptions(s).filter((v) => v.eligible) : [];
  if (voc && jobs.length) {
    const v = withRng(s, (rng) => rng.pick(jobs));
    const r = startEducation(s, voc.stage.id, v.vocation.id);
    if (r.success) return r.state;
  }
  return life(s).decision === 'nachDerSchule' ? skipEducation(s) : s;
}

function copyPerson(p: Person, id: string, over: Partial<Person>): Person {
  const { otherParentId: _o, estate: _e, temp: _t, kid: _k, twinId: _w, parentId: _p, ...rest } = p;
  return { ...rest, id, ...over };
}

/** Holding anteilig übernehmen. */
function scaleHolding(h: Holding, f: number, delta: number): Holding {
  return { ...h, value: Math.round(h.value * f), ...(h.invested !== undefined ? { invested: Math.round(h.invested * f) } : {}), ...(h.sinceAge !== undefined ? { sinceAge: h.sinceAge + delta } : {}) };
}

/**
 * Nach dem Tod als Kind weiterspielen. Gibt einen neuen Spielstand für das Kind zurück.
 * Der alte Stand wird nicht verändert.
 */
export function continueAsHeir(state: GameState, content: LifeContent, heirId: string, will: Will = 'gerecht'): GameState {
  if (state.character.alive) throw new Error('Weiterspielen geht erst nach dem Tod.');
  if (state.pendingEvent) state = { ...state, pendingEvent: null };
  const plan = estatePlan(state, heirId, will);
  const kid = people(state).list.find((p) => p.id === heirId)!;
  const parent = state.character;
  const kidAge = personAge(state, kid);
  const delta = kidAge - parent.age; // Alter des Kindes minus Alter des Elternteils (negativ)
  const parentWorld = worldState(state);
  const dyn = structuredClone(dynastyOf(state));
  const pGender = figureGender(state);
  const parentLife = life(state);

  // 1. Mitglied festhalten
  const kids = people(state).list.filter((p) => p.role === 'kind' && !p.temp && personAge(state, p) >= 0);
  const other = findOtherParent(state, kid);
  const best = highestQualification(state);
  const member: DynastyMember = {
    gen: dyn.generation,
    firstName: parent.firstName,
    lastName: parent.lastName,
    gender: pGender,
    age: parent.age,
    cause: parent.causeOfDeath ?? 'unbekannt',
    countryId: parentWorld.countryId,
    worthEur: toEur(state, netWorth(state)),
    peakEur: toEur(state, parentLife.peakMoney),
    job: [...parentLife.career].sort((a, b) => b.lastSalary - a.lastSalary)[0]?.title,
    business: parentLife.business?.name,
    education: best ? qualificationName(best.def.id, best.record.countryId) : undefined,
    isced: world.iscedLevel(state),
    partner: other ? `${other.firstName} ${other.lastName}` : undefined,
    prison: (parentLife.vars?.haftGesamt ?? 0) > 0,
    wealth: people(state).wealth,
    // Erfolge zählt das Meta-Modul (src/meta) in state.extra.achievements.
    achievements: Object.keys((state.extra.achievements as { unlocked?: Record<string, number> } | undefined)?.unlocked ?? {}).length,
    children: kids.map((k) => ({ name: k.firstName, gender: k.gender, alive: k.alive, ...(k.id === heirId ? { heir: true } : {}) })),
    inheritedEur: dyn.lastInheritedEur ?? 0,
    taxEur: dyn.lastTaxEur ?? 0,
  };
  dyn.members.push(member);

  // 2. Kind anlegen
  const seed = (state.rngState ^ Math.imul(Number(kid.id.replace(/\D/g, '')) + 1, 2654435761)) >>> 0;
  const parentApp = parentWorld.appearance;
  const bot = new Rng(seed ^ 0x51ed27);
  // Gleiche Zahl wie beim Gesicht des Kindes in der Menschen-Liste (variantOf in ui/symbols/look.ts), damit es wiederzuerkennen ist.
  const gesicht = [...(kid.id + kid.firstName)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  const appearance: Partial<Appearance> = {
    stil: { n: gesicht },
    gender: kid.gender === 'f' ? 'female' : 'male',
    ...(bot.chance(0.5) && parentApp.skinTone ? { skinTone: parentApp.skinTone } : {}),
    ...(bot.chance(0.5) ? { hair: parentApp.hair === 'grau' ? 'braun' : parentApp.hair } : {}),
    ...(bot.chance(0.5) ? { eyes: parentApp.eyes } : {}),
  };
  let s = createCharacter({ seed, firstName: kid.firstName, lastName: kid.lastName, countryId: parentWorld.countryId, cityId: parentWorld.cityId, appearance });
  const prime = primeStats(state);
  for (const k of ['smarts', 'looks', 'health', 'fitness'] as const) {
    // Hat das Kind eigene Werte (kinder.ts), zählen vor allem die: Erziehung zahlt sich aus.
    s.character.stats[k] = clampStat(Math.round(kid.kid ? kid.kid.stats[k] * 0.75 + s.character.stats[k] * 0.25 : s.character.stats[k] * 0.65 + prime[k] * 0.35));
  }
  life(s).grades = s.character.stats.smarts;

  // 3. Familie
  const rel = (p: Person) => p.ageOffset - kid.ageOffset;
  const died = (p: Person) => (p.diedAge !== undefined ? p.diedAge + kid.ageOffset : undefined);
  const list: Person[] = [];
  let n = 1;
  const nid = () => `p${n++}`;
  list.push({
    id: nid(), firstName: parent.firstName, lastName: parent.lastName, gender: pGender, role: pGender === 'f' ? 'mutter' : 'vater',
    ageOffset: -delta, bond: clampStat(kid.bond), alive: false, diedAge: kidAge, origin: 'familie', sinceAge: 0,
    ...(parentLife.job ? { occupation: parentLife.job.title } : {}),
  });
  const spouse = spouseOf(state);
  if (other && !(other.diedAge !== undefined && (died(other) ?? 0) < 0)) {
    list.push(copyPerson(other, nid(), {
      role: other.gender === 'f' ? 'mutter' : 'vater', ageOffset: rel(other), bond: bot.int(60, 95), origin: 'familie', sinceAge: 0,
      ...(died(other) !== undefined ? { diedAge: died(other) } : {}),
      // Eigenes Vermögen des anderen Elternteils: Erbteil als Witwe/Witwer, sonst ein bescheidener Betrag.
      estate: spouse && spouse.id === other.id ? plan.spouseShare : world.localPrice(state, bot.int(0, 90_000)),
    }));
  } else {
    const g: Gender = pGender === 'f' ? 'm' : 'f';
    const taken = new Set([...list.map((x) => x.firstName), kid.firstName]);
    const full = g === 'f' ? content.names.firstNames.female : content.names.firstNames.male;
    const pool = full.filter((n) => !taken.has(n)).length ? full.filter((n) => !taken.has(n)) : full;
    list.push({ id: nid(), firstName: bot.pick(pool), lastName: bot.pick(content.names.lastNames), gender: g, role: g === 'f' ? 'mutter' : 'vater', ageOffset: -delta + bot.int(-4, 4), bond: bot.int(30, 70), alive: bot.chance(0.85), origin: 'familie', sinceAge: 0, estate: world.localPrice(state, bot.int(0, 90_000)) });
    if (!list[list.length - 1].alive) list[list.length - 1].diedAge = bot.int(0, kidAge);
  }
  const disinherited = will === 'alleinerbe';
  for (const k of kids) {
    if (k.id === heirId) continue;
    const sAge = personAge(state, k) - kidAge;
    list.push(copyPerson(k, nid(), {
      role: 'geschwister', ageOffset: sAge, bond: clampStat(bot.int(50, 85) - (disinherited && k.alive ? 25 : 0)), origin: 'familie', sinceAge: 0,
      ...(died(k) !== undefined ? { diedAge: died(k) } : {}),
    }));
  }
  for (const g of people(state).list.filter((p) => (p.role === 'mutter' || p.role === 'vater') && p.alive)) {
    list.push(copyPerson(g, nid(), { role: 'grosseltern', ageOffset: rel(g), bond: bot.int(55, 85), origin: 'familie', sinceAge: 0 }));
  }
  const pd: PeopleData = { list, nextId: n, wealth: wealthClass(state, netWorth(state)), playerGender: kid.gender };
  life(s).people = pd;
  const parentLine = list.filter((p) => p.role === 'mutter' || p.role === 'vater').map((p) => `${p.firstName} ${p.lastName}`).join(tr` und `);
  log(s, tr`Deine Eltern: ${parentLine}.`, 0);

  // 4. Kindheit und Bildung im Zeitraffer
  s = catchUp(s, content, kidAge, knownFamily(state, kid) ?? planOwnFamily(bot, kidAge));
  const l = life(s);
  // Alte Rechnungen aus dem Zeitraffer (Studium) haben die Eltern bezahlt; Ersparnisse aus eigener Arbeit.
  s.character.money = Math.max(0, s.character.money) + Math.max(0, kidAge - 22) * world.localPrice(s, 2000);
  if (kidAge >= 18 && !worldState(s).enrollment && !l.decision && !l.job) {
    const offers = jobOffers(s, content).filter((o) => o.eligible).sort((a, b) => b.salary * b.chance - a.salary * a.chance).slice(0, 4);
    for (const o of offers) {
      const r = applyForJob(s, content, o.job.id);
      s = r.state;
      if (r.success) break;
    }
  }
  life(s).actionsThisYear = [];

  // 5. Erbe

  const heirName = `${kid.firstName}`;
  log(s, tr`🕯️ ${parent.firstName} ${parent.lastName} ist mit ${parent.age} gestorben (${member.cause}). Du führst die Familie ${dyn.name} weiter.`);
  let receivedLocal = 0;
  if (plan.declined) {
    log(s, tr`Der Nachlass war überschuldet. Die Familie hat das Erbe ausgeschlagen, die Schulden verfallen.`);
  } else if (plan.minor) {
    receivedLocal = Math.max(0, plan.net);
    if (receivedLocal > 0) {
      dyn.trust = { amount: receivedLocal, atAge: 18 };
      log(s, tr`Dein Erbe von ${formatMoney(receivedLocal, s)} liegt bis zu deinem 18. Geburtstag in einer Treuhand.`);
    }
    if (plan.business > 0) log(s, tr`Die Firma ${parentLife.business?.name ?? ''} wurde verkauft, weil du noch minderjährig bist.`.replace('  ', ' '));
    dyn.firm = null;
  } else {
    const a = assets(s);
    const parentAssets = parentLife.assets ?? { cars: [], homes: [], investments: [], nextId: 1 };
    let keptEq = 0;
    for (const h of parentAssets.homes.filter((x) => plan.homesKept.includes(x.uid))) {
      a.homes.push({ ...h, uid: `h${a.nextId++}`, boughtAge: h.boughtAge + delta } as OwnedHome);
      keptEq += h.value - h.debt;
    }
    const inv = parentAssets.investments.reduce((x, i) => x + i.value, 0);
    const invPart = Math.max(0, Math.min(inv, plan.heirShare - keptEq));
    const f = inv > 0 ? invPart / inv : 0;
    if (f > 0) for (const h of parentAssets.investments) if (h.value > 0) a.investments.push(scaleHolding(h, f, delta));
    const cash = plan.heirShare - keptEq - invPart;
    s.character.money += Math.round(cash - plan.tax);
    // Steuer, die das Konto nicht deckt, wird aus dem Depot bezahlt.
    if (s.character.money < 0) {
      for (const h of a.investments) {
        const take = Math.min(h.value, -s.character.money);
        h.value -= take;
        s.character.money += take;
        if (s.character.money >= 0) break;
      }
      a.investments = a.investments.filter((h) => h.value > 0);
    }
    if (parentLife.business && will !== 'pflicht') {
      // Übergabe über das Firmenmodul: verschiebt alle Altersangaben, Führungswechsel wirkt auf Team und Stimmung.
      s = inheritBusiness(s, content, businessEstate(state)!, 'fuehren').state;
      setFlag(s, 'familienfirma', true);
      setFlag(s, 'gruender', false);
      const since = dyn.firm && dyn.firm.id === parentLife.business.id ? dyn.firm.since : dyn.generation;
      dyn.firm = { id: parentLife.business.id, name: parentLife.business.name, since };
      log(s, tr`${parentLife.business.emoji} Du übernimmst die Familienfirma ${parentLife.business.name}.`);
    } else dyn.firm = null;
    if (parentLife.market) {
      // Die Börse läuft weiter wie gehabt, nur ohne Sparplan und offene Entscheidung.
      life(s).market = { ...structuredClone(parentLife.market), plan: null, prompt: null, pending: [], allowanceUsed: 0, indexHistory: [], promptAges: {} };
    }
    receivedLocal = Math.max(0, plan.net);
    const parts = [tr`Du erbst ${formatMoney(plan.net, s)}`];
    if (plan.tax > 0) parts.push(tr`nach ${formatMoney(plan.tax, s)} Erbschaftssteuer`);
    if (plan.homesKept.length) parts.push(`${plan.homesKept.length === 1 ? tr`eine Immobilie` : tr`${plan.homesKept.length} Immobilien`} inklusive`);
    log(s, `${parts.join(', ')}.`);
    if (plan.homesSold > 0) log(s, plan.homesSold === 1 ? tr`Eine Immobilie der Familie wurde für die Erbteilung verkauft.` : tr`${plan.homesSold} Immobilien der Familie wurden für die Erbteilung verkauft.`);
    if (plan.net > 0) setFlag(s, 'geerbt', true);
  }
  if (plan.siblings > 0 && plan.siblingShare > 0) log(s, tr`Deine Geschwister bekommen ${plan.siblings > 1 ? 'je ' : ''}${formatMoney(plan.siblingShare, s)}.`);
  if (disinherited && plan.siblings > 0 && kids.some((k) => k.id !== heirId && k.alive)) {
    setFlag(s, 'erbstreit', true);
    log(s, tr`Das Testament macht dich zum Alleinerben. Deine Geschwister sind gekränkt.`);
  }

  if (will === 'pflicht') {
    log(s, tr`Im Testament steht nicht dein Name. Dir bleibt der Pflichtteil.`);
    if (kidAge >= 18 && !plan.declined) {
      const heir = people(state).list.find((p) => p.id === parentLife.testament?.heirId);
      s.subjectId = list.find((p) => p.role === 'geschwister' && p.firstName === heir?.firstName)?.id ?? null;
      withRng(s, (rng) => openLawCase(s, rng, { kind: 'pflichtteil' }));
      s.subjectId = null;
    }
  }
  // Die Tiere der Familie ziehen mit um.
  const pets = (parentLife.pets ?? []).filter((p) => p.alive);
  if (pets.length) {
    life(s).pets = pets.map((p) => ({ ...p, ageOffset: p.ageOffset - delta }));
    log(s, tr`🐾 Aus dem Elternhaus zieht mit ein: ${pets.map((p) => p.name).join(', ')}.`);
  }

  runHeirHooks(state, s, heirId);

  // 6. Dynastie fortschreiben
  dyn.totalTaxEur += toEur(state, plan.tax);
  dyn.lastInheritedEur = toEur(state, receivedLocal);
  dyn.lastTaxEur = toEur(state, plan.tax);
  dyn.generation += 1;
  dyn.ancestor = { firstName: parent.firstName, gender: pGender, heirloom: bot.pick(HEIRLOOMS) };
  const unlocked = checkDynastyAchievements(dyn, { firmPassed: !!life(s).business && !plan.minor });
  for (const id of unlocked) dyn.achievements.push({ id, gen: dyn.generation });
  s.extra.dynasty = dyn;
  setFlag(s, 'dynastie', true);
  setFlag(s, 'dynastie3', dyn.generation >= 3);
  setFlag(s, 'erbstueck', true);
  setFlag(s, 'reicheFamilie', pd.wealth === 'reich' || pd.wealth === 'wohlhabend');
  for (const id of unlocked) {
    const a = DYNASTY_ACHIEVEMENTS.find((x) => x.id === id)!;
    log(s, tr`🏆 Dynastie-Erfolg: ${a.title}.`);
  }
  log(s, tr`🌳 Du spielst jetzt als ${heirName} weiter, ${dyn.generation}. Generation der Familie ${dyn.name}.`);

  life(s).peakMoney = Math.max(life(s).peakMoney, netWorth(s));
  life(s).history = [];
  recordHistory(s);
  return s;
}

/** Geschlecht der Figur: aus dem Aussehen, sonst aus den Beziehungen (ältere Stände). */
function figureGender(state: GameState): Gender {
  const g = (state.extra.world as { appearance?: { gender?: string } } | undefined)?.appearance?.gender;
  return g === 'female' ? 'f' : g === 'male' ? 'm' : playerGender(state);
}

/** Anderer Elternteil eines Kindes: gemerkt seit der Dynastie, sonst die Beziehung zur Zeit der Geburt. */
export function findOtherParent(state: GameState, kid: Person): Person | undefined {
  const list = people(state).list;
  if (kid.otherParentId) {
    const p = list.find((x) => x.id === kid.otherParentId);
    if (p) return p;
  }
  const birthAge = -kid.ageOffset;
  return list
    .filter((p) => ['ehepartner', 'partner', 'ex'].includes(p.role) && p.sinceAge <= birthAge && !p.temp)
    .sort((a, b) => Number(b.role === 'ehepartner') - Number(a.role === 'ehepartner') || b.sinceAge - a.sinceAge)[0];
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Treuhand mit 18 auszahlen. Verändert state direkt. */
export function yearDynasty(state: GameState, age: number) {
  const dyn = peekDynasty(state);
  if (!dyn?.trust || age < dyn.trust.atAge) return;
  state.character.money += dyn.trust.amount;
  log(state, tr`💼 Die Treuhand zahlt dir dein Erbe aus: ${formatMoney(dyn.trust.amount, state)}.`, age);
  dyn.trust = null;
}

// ---------------------------------------------------------------------------
// Dynastie-Erfolge

export interface DynastyAchievement {
  id: string;
  title: string;
  emoji: string;
  description: string;
  check: (d: DynastyData, ctx: { firmPassed: boolean }) => boolean;
}

const streak = (list: boolean[], n: number) => {
  let run = 0;
  for (const v of list) {
    run = v ? run + 1 : 0;
    if (run >= n) return true;
  }
  return false;
};

export const DYNASTY_ACHIEVEMENTS: DynastyAchievement[] = [
  { id: 'gen3', emoji: '🌳', title: tr`Drei Generationen`, description: tr`Die dritte Generation der Familie spielt.`, check: (d) => d.generation >= 3 },
  { id: 'gen5', emoji: '🏰', title: tr`Fünf Generationen`, description: tr`Die fünfte Generation der Familie spielt.`, check: (d) => d.generation >= 5 },
  { id: 'gen8', emoji: '👑', title: tr`Familienlegende`, description: tr`Acht Generationen in einer Linie.`, check: (d) => d.generation >= 8 },
  { id: 'familienfirma', emoji: '🏭', title: tr`Familienunternehmen`, description: tr`Eine Firma an das eigene Kind übergeben.`, check: (_d, c) => c.firmPassed },
  { id: 'traditionsfirma', emoji: '🏛️', title: tr`Traditionsbetrieb`, description: tr`Eine Firma drei Generationen lang in der Familie gehalten.`, check: (d) => !!d.firm && d.generation - d.firm.since >= 2 },
  { id: 'millionen', emoji: '💰', title: tr`Familienvermögen`, description: tr`Ein Familienmitglied hinterlässt über eine Million Euro.`, check: (d) => d.members.some((m) => m.worthEur >= 1_000_000) },
  { id: 'tellerwaescher', emoji: '🪜', title: tr`Vom Tellerwäscher`, description: tr`Arm angefangen, Generationen später Millionär.`, check: (d) => d.members[0]?.wealth === 'arm' && d.members.some((m) => m.worthEur >= 1_000_000) },
  { id: 'aufstieg', emoji: '🚀', title: tr`Über die Eltern hinaus`, description: tr`Zehnmal so viel hinterlassen wie der eigene Elternteil.`, check: (d) => d.members.some((m, i) => i > 0 && m.worthEur >= 250_000 && m.worthEur >= 10 * Math.max(1, d.members[i - 1].worthEur)) },
  { id: 'akademiker', emoji: '🎓', title: tr`Akademikerfamilie`, description: tr`Drei Generationen hintereinander mit Hochschulabschluss.`, check: (d) => streak(d.members.map((m) => m.isced >= 6), 3) },
  { id: 'langlebig', emoji: '🧓', title: tr`Gute Gene`, description: tr`Drei Familienmitglieder wurden 80 oder älter.`, check: (d) => d.members.filter((m) => m.age >= 80).length >= 3 },
  { id: 'clan', emoji: '👨‍👩‍👧‍👦', title: tr`Großer Clan`, description: tr`Zusammen mindestens zehn Kinder in der Familie.`, check: (d) => d.members.reduce((s, m) => s + m.children.length, 0) >= 10 },
  { id: 'fiskus', emoji: '🧾', title: tr`Lieblinge des Finanzamts`, description: tr`Über alle Generationen eine Million Euro Erbschaftssteuer gezahlt.`, check: (d) => d.totalTaxEur >= 1_000_000 },
  { id: 'schwarzesschaf', emoji: '🐑', title: tr`Das schwarze Schaf`, description: tr`Ein Familienmitglied saß im Gefängnis.`, check: (d) => d.members.some((m) => m.prison) },
  { id: 'weltfamilie', emoji: '🌍', title: tr`In aller Welt`, description: tr`Familienmitglieder lebten in mindestens zwei Ländern.`, check: (d) => new Set(d.members.map((m) => m.countryId)).size >= 2 },
];

function checkDynastyAchievements(d: DynastyData, ctx: { firmPassed: boolean }): string[] {
  const have = new Set(d.achievements.map((a) => a.id));
  return DYNASTY_ACHIEVEMENTS.filter((a) => !have.has(a.id) && a.check(d, ctx)).map((a) => a.id);
}

// ---------------------------------------------------------------------------
// Übersicht

export interface DynastyView {
  name: string;
  generation: number;
  members: DynastyMember[];
  /** Die laufende Figur als letzte Zeile. */
  current: { firstName: string; lastName: string; gender: Gender; age: number; alive: boolean; worthEur: number };
  achievements: (DynastyAchievement & { gen: number })[];
  totalTaxEur: number;
  firm: DynastyData['firm'];
  trust: DynastyData['trust'];
}

export function dynastyView(state: GameState): DynastyView {
  const d = dynastyOf(state);
  return {
    name: d.name,
    generation: d.generation,
    members: d.members,
    current: {
      firstName: state.character.firstName,
      lastName: state.character.lastName,
      gender: figureGender(state),
      age: state.character.age,
      alive: state.character.alive,
      worthEur: toEur(state, netWorth(state)),
    },
    achievements: d.achievements.map((a) => ({ ...DYNASTY_ACHIEVEMENTS.find((x) => x.id === a.id)!, gen: a.gen })).filter((a) => a.title),
    totalTaxEur: d.totalTaxEur,
    firm: d.firm,
    trust: d.trust,
  };
}
