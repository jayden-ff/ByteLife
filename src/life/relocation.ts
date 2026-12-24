import type { GameState, Rng } from '../core';
import { citiesOf, getCity, getCountry, hasWorld, syncWorldFlags, WORLD, world as worldState } from '../world';
import type { CityDef, CountryDef } from '../world';
import type { Assets } from './assets';
import { endJob } from './career';
import { hasVisibleRecord } from './justice';
import { HOUSING, housing, householdSize, peekHousing, yearHousing } from './housing';
import { registerContactBonus, runMoveHooks, type MoveInfo } from './hooks';
import { foldLedger } from './finance';
import { breakUp, partnerOf, people, personAge } from './people';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { tr, numberLocale } from '../i18n';

/*
 * Umziehen: innerhalb des Landes oder ins Ausland. Wohnungswechsel in derselben Stadt liegen in housing.ts.
 *
 * Annahmen (gerundet, bitte prüfen):
 * - Umzugskosten: 3.500 € im Land, 9.000 € ins Ausland, +30 % je weiterer Person im Haushalt.
 * - Job: Bei Stadtwechsel endet er, außer die Versetzung klappt. Chance im Land 25 % (+30 % bei großen
 *   Arbeitgebern, +20 % in IT und Medien, + Leistung), ins Ausland nur bei großen Arbeitgebern oder IT/Medien.
 *   Gehalt nach Versetzung: Lohnniveau der neuen Stadt.
 * - Freizügigkeit: EU-Länder und die Schweiz untereinander. Sonst Visum mit Chance aus Abschluss, Vermögen,
 *   Sprache; ein Versuch pro Jahr, die Gebühr ist weg, wenn es nicht klappt. Mit Fahndung kein Visum,
 *   mit Vorstrafe deutlich schlechter.
 * - Staatsbürgerschaft nach 8 Jahren mit Sprachkenntnis ab 60 und ohne Vorstrafe.
 * - Sprache: Kinder lernen schnell (+30 im Jahr), Jugendliche +15, Erwachsene +8, dazu Intelligenz.
 *   Englisch aus der Schule: 15 bis 75 je nach Intelligenz und Abschluss. Bewerbungen im Land wirken mit
 *   30 % bis 100 % je nach Sprachkenntnis (ab 80 kein Nachteil).
 * - Heimweh: ins Ausland 30 (älter, ohne Partner mehr), im Land 10. Kostet jedes Jahr Glück und
 *   klingt mit Sprache und Freunden ab.
 * - Geld: Alle Beträge im Spielstand werden zum Wechselkurs in die neue Währung umgerechnet.
 */

const LANG = HOUSING.countryLanguage as Record<string, string>;
const LANG_INFO = HOUSING.languages as Record<string, { name: string; emoji: string }>;
const FREE = HOUSING.freeMovement as string[];
type VisaRule = { base: number; degree: number; master: number; wealth: number; language: number; desc: string };
const VISA = HOUSING.visa as Record<string, VisaRule>;

export function languageOf(countryId: string): string {
  return LANG[countryId] ?? 'en';
}

export function languageName(lang: string): string {
  return LANG_INFO[lang]?.name ?? lang;
}

function birthCountry(state: GameState): string {
  if (!hasWorld(state)) return 'DE';
  const w = worldState(state);
  try {
    return getCity(w.birthCityId).country;
  } catch {
    return w.countryId;
  }
}

/** Sprachkenntnis 0 bis 100. Englisch aus der Schule, wenn noch nichts gespeichert ist. */
export function languageLevel(state: GameState, lang: string): number {
  const stored = peekHousing(state)?.languages[lang];
  if (stored !== undefined) return stored;
  if (lang === languageOf(birthCountry(state))) return 100;
  if (lang === 'en' && state.character.age >= 12) return Math.round(clamp(15 + state.character.stats.smarts * 0.4 + world.iscedLevel(state) * 3, 0, 75));
  return 0;
}

/** Sprachkenntnis für Alltag und Arbeit im Land (in den Niederlanden zählt Englisch fast so gut). */
export function workLanguage(state: GameState, countryId = world.countryId(state)): number {
  const local = languageLevel(state, languageOf(countryId));
  return (HOUSING.englishFriendly as string[]).includes(countryId) ? Math.max(local, Math.round(languageLevel(state, 'en') * 0.9)) : local;
}

/** Faktor auf Bewerbungen durch Sprache (1 ohne Nachteil). */
export function languageFactor(state: GameState): number {
  if (!hasWorld(state) || !state.extra.life) return 1;
  const lvl = workLanguage(state);
  return lvl >= 80 ? 1 : 0.3 + (0.7 * lvl) / 80;
}

registerContactBonus((state) => languageFactor(state));

export function citizenships(state: GameState): string[] {
  if (!hasWorld(state)) return ['DE'];
  return worldState(state).citizenships ?? [birthCountry(state)];
}

export function isCitizen(state: GameState, countryId: string): boolean {
  return citizenships(state).includes(countryId);
}

/** Darf ohne Visum dort leben (Staatsbürger oder Freizügigkeit). */
export function freeToMove(state: GameState, countryId: string): boolean {
  if (isCitizen(state, countryId)) return true;
  return FREE.includes(countryId) && citizenships(state).some((c) => FREE.includes(c));
}

export function visaRule(countryId: string): VisaRule {
  return VISA[countryId] ?? VISA.EU;
}

/** Chance auf ein Visum (0 bis 1) und kurze Begründung. */
export function visaChance(state: GameState, countryId: string): { chance: number; hint: string } {
  if (freeToMove(state, countryId)) return { chance: 1, hint: isCitizen(state, countryId) ? tr`Du hast den Pass.` : tr`Freizügigkeit, kein Visum nötig.` };
  if (hasFlag(state, 'gesucht')) return { chance: 0, hint: tr`Mit Haftbefehl gibt es kein Visum.` };
  const r = visaRule(countryId);
  const isced = world.iscedLevel(state);
  const worth = state.character.money + ((state.extra.life as { assets?: Assets }).assets?.investments.reduce((s, i) => s + i.value, 0) ?? 0);
  let p = r.base;
  const parts: string[] = [];
  if (isced >= 6) (p += r.degree), parts.push(tr`Studium`);
  if (isced >= 7) (p += r.master), parts.push(tr`Master`);
  if (worth >= world.localPrice(state, 500_000)) (p += r.wealth), parts.push(tr`Vermögen`);
  if (workLanguage(state, countryId) >= 60) (p += r.language), parts.push(tr`Sprache`);
  if (hasVisibleRecord(state)) (p *= 0.4), parts.push(tr`Vorstrafe`);
  const chance = clamp(p, 0.03, 0.95);
  return { chance, hint: `${r.desc}${parts.length ? tr` (zählt: ${parts.join(', ')})` : ''}` };
}

function rateOf(countryId: string): number {
  try {
    return getCountry(countryId).eurRate;
  } catch {
    return 1;
  }
}

/** Chance, den Job mitzunehmen (0 bis 1). */
export function transferChance(state: GameState, content: LifeContent, target: CityDef): number {
  const l = life(state);
  const job = l.job;
  if (!job) return 0;
  const def = content.jobs.find((j) => j.id === job.id);
  if (def?.countries && !def.countries.includes(target.country)) return 0;
  const employer = content.employers.find((e) => e.id === job.employerId);
  const big = (employer?.prestige ?? 2) >= 4;
  const remote = ['it', 'medien', 'beratung'].includes(def?.sector ?? '');
  const abroad = target.country !== world.countryId(state);
  if (abroad) return big || remote ? clamp(0.1 + (big ? 0.15 : 0) + (remote ? 0.15 : 0) + job.performance / 500, 0, 0.6) : 0;
  return clamp(0.25 + (big ? 0.3 : 0) + (remote ? 0.2 : 0) + job.performance / 400, 0, 0.9);
}

/** Chance, dass Partner oder Partnerin mitkommt. */
export function partnerComes(state: GameState, abroad: boolean): number {
  const p = partnerOf(state);
  if (!p) return 1;
  const married = p.role === 'ehepartner' ? 0.15 : 0;
  return clamp((abroad ? 0.2 + p.bond / 150 : 0.5 + p.bond / 200) + married, 0.1, 0.97);
}

export function moveCost(state: GameState, target: CityDef): number {
  const abroad = target.country !== world.countryId(state);
  const base = abroad ? HOUSING.moving.abroad : HOUSING.moving.domestic;
  return world.localPrice(state, base * (1 + HOUSING.moving.perPerson * (householdSize(state) - 1)));
}

/** Warum gerade kein Umzug geht (oder undefined). */
export function moveBlocker(state: GameState, target?: CityDef): string | undefined {
  const ch = state.character;
  if (!hasWorld(state)) return tr`Dieser Spielstand kennt keine Orte.`;
  if (ch.age < 18) return tr`Als Kind ziehst du mit deinen Eltern um.`;
  if (hasFlag(state, 'inHaft')) return tr`Nicht in Haft.`;
  const w = worldState(state);
  if (target && target.id === w.cityId) return tr`Hier wohnst du schon. Eine andere Wohnung findest du unter Wohnen.`;
  if (w.enrollment) return tr`Erst Schule, Ausbildung oder Studium beenden oder abbrechen.`;
  const abroad = target && target.country !== w.countryId;
  if (abroad && hasFlag(state, 'gesucht')) return tr`Mit Haftbefehl kommst du nicht über die Grenze.`;
  const biz = (state.extra.life as { business?: { ousted?: boolean } | null }).business;
  if (abroad && biz) return tr`Deine Firma bleibt hier. Verkaufe sie vorher oder schließe sie.`;
  if (abroad && !freeToMove(state, target!.country) && life(state).actionsThisYear.includes('visum')) return tr`Dieses Jahr hast du schon ein Visum beantragt.`;
  if (target && ch.money < moveCost(state, target)) return tr`Für den Umzug fehlt das Geld.`;
  return undefined;
}

export interface Compare {
  now: number;
  then: number;
  /** Veränderung in Prozent. */
  change: number;
}

const cmp = (now: number, then: number): Compare => ({ now: Math.round(now), then: Math.round(then), change: now ? Math.round((then / now - 1) * 100) : 0 });

export interface MovePreview {
  city: CityDef;
  country: CountryDef;
  abroad: boolean;
  cost: number;
  /** Beträge unten in deiner jetzigen Währung. */
  living: Compare;
  rent: Compare;
  homePrice: Compare;
  wage: Compare;
  /** Abgabenquote auf dein Gehalt (Prozent). */
  tax?: Compare;
  /** Dein Gehalt dort (bei Versetzung), in jetziger Währung. */
  salary?: Compare;
  job: { has: boolean; transfer: number; retired: boolean };
  visa: { needed: boolean; chance: number; hint: string; fee: number };
  language: { lang: string; name: string; level: number };
  partner?: { name: string; chance: number };
  kids: number;
  friends: number;
  homesLeft: number;
  currency?: { from: string; to: string; rate: number };
  blocked?: string;
}

function scratchAt(state: GameState, city: CityDef): GameState {
  const s = { ...state, extra: { ...state.extra, world: { ...worldState(state), countryId: city.country, regionId: city.region, cityId: city.id } } };
  return s as GameState;
}

/** Was ein Umzug nach cityId bedeutet, mit Zahlen im Vergleich. Ändert nichts. */
export function movePreview(state: GameState, content: LifeContent, cityId: string): MovePreview {
  const city = getCity(cityId);
  const country = getCountry(city.country);
  const w = worldState(state);
  const abroad = city.country !== w.countryId;
  const there = scratchAt(state, city);
  const rate = rateOf(city.country) / rateOf(w.countryId);
  const conv = (v: number) => v / rate;
  const l = life(state);
  const pr = (s: GameState, kind: 'rent' | 'goods' | 'car') => world.localPrice(s, 10_000, kind);
  const job = l.job;
  const def = job ? content.jobs.find((j) => j.id === job.id) : undefined;
  const wageNow = world.localWage(state, 50_000);
  const wageThen = conv(world.localWage(there, 50_000));
  const visa = visaChance(state, city.country);
  const p = partnerOf(state);
  const list = people(state).list.filter((x) => x.alive);
  const kids = list.filter((x) => x.role === 'kind' && personAge(state, x) < 18 && personAge(state, x) >= 0).length;
  const friends = list.filter((x) => x.role === 'freund').length;
  const homes = (l.assets?.homes ?? []).length;
  const lang = languageOf(city.country);
  const preview: MovePreview = {
    city,
    country,
    abroad,
    cost: moveCost(state, city),
    living: cmp(world.livingCost(state), conv(world.livingCost(there))),
    rent: cmp(pr(state, 'rent'), conv(pr(there, 'rent'))),
    homePrice: cmp(pr(state, 'rent') * ((peekHousing(state)?.index[w.countryId] ?? 100) / 100), conv(pr(there, 'rent')) * ((peekHousing(state)?.index[city.country] ?? 100) / 100)),
    wage: cmp(wageNow, wageThen),
    job: { has: !!job, transfer: transferChance(state, content, city), retired: l.retired },
    visa: { needed: !freeToMove(state, city.country), chance: visa.chance, hint: visa.hint, fee: world.localPrice(state, 600) },
    language: { lang, name: languageName(lang), level: workLanguage(state, city.country) },
    partner: p ? { name: p.firstName, chance: partnerComes(state, abroad) } : undefined,
    kids,
    friends,
    homesLeft: homes,
    blocked: moveBlocker(state, city),
  };
  const gross = job?.salary ?? (def ? world.localSalary(state, def.levels[0].salary) : 0);
  if (gross > 0) {
    const salaryThen = gross * (wageThen / wageNow);
    const taxNow = 1 - world.netIncome(state, gross) / gross;
    const taxThen = 1 - world.netIncome(there, salaryThen * rate) / (salaryThen * rate);
    preview.tax = cmp(taxNow * 100, taxThen * 100);
    preview.tax.change = Math.round((taxThen - taxNow) * 100);
    if (job) preview.salary = cmp(gross, salaryThen);
  }
  if (rate !== 1 || country.currency !== getCountry(w.countryId).currency) preview.currency = { from: getCountry(w.countryId).currency, to: country.currency, rate };
  return preview;
}

/** Zielländer mit ihren Städten (größte zuerst). */
export function moveDestinations(): { country: CountryDef; cities: CityDef[] }[] {
  return WORLD.countries.map((c) => ({ country: c, cities: citiesOf(c.id) }));
}

// ---------------------------------------------------------------------------
// Geld umrechnen

/** Alle Geldbeträge des Spielstands mit dem Faktor rate umrechnen. Verändert state direkt. */
export function convertCurrency(state: GameState, rate: number) {
  if (rate === 1) return;
  const r = (v: number | undefined) => (v === undefined ? v : Math.round(v * rate));
  const ch = state.character;
  ch.money = r(ch.money)!;
  const l = life(state);
  foldLedger(l);
  if (l.job) {
    l.job.salary = r(l.job.salary)!;
    if (l.job.maxSalary !== undefined) l.job.maxSalary = r(l.job.maxSalary);
  }
  if (l.sideJob) l.sideJob.salary = r(l.sideJob.salary)!;
  l.pension = r(l.pension)!;
  l.peakMoney = r(l.peakMoney)!;
  if (l.lifetimeEarnings !== undefined) l.lifetimeEarnings = r(l.lifetimeEarnings);
  if (l.lastYear) l.lastYear = { income: r(l.lastYear.income)!, expenses: r(l.lastYear.expenses)! };
  for (const c of l.career) c.lastSalary = r(c.lastSalary)!;
  l.offers = [];
  const a = l.assets;
  if (a) {
    for (const c of a.cars) (c.value = r(c.value)!), (c.loan = r(c.loan)!), (c.upkeep = r(c.upkeep)!);
    for (const h of a.homes) {
      h.value = r(h.value)!;
      h.debt = r(h.debt)!;
      h.payment = r(h.payment)!;
      h.rentSaved = r(h.rentSaved)!;
      h.rentIncome = r(h.rentIncome)!;
      h.upkeep = r(h.upkeep)!;
      h.price = r(h.price);
    }
    for (const i of a.investments) (i.value = r(i.value)!), (i.invested = r(i.invested));
  }
  const m = l.market;
  if (m) {
    if (m.plan) m.plan.amount = r(m.plan.amount)!;
    m.allowanceUsed = r(m.allowanceUsed)!;
    for (const p of m.pending) p.amount = r(p.amount)!;
  }
  for (const b of l.businessHistory ?? []) {
    (b.peakValue = r(b.peakValue)!), (b.payout = r(b.payout)), (b.invested = r(b.invested)), (b.raised = r(b.raised));
    b.years = b.years?.map(([age, revenue, profit, value, staff, cash]) => [age, r(revenue)!, r(profit)!, r(value)!, staff, r(cash)!]);
  }
  for (const k of Object.keys(l.lifeLedger ?? {})) l.lifeLedger![k] = r(l.lifeLedger![k])!;
  for (const p of l.people?.list ?? []) if (p.estate !== undefined) p.estate = r(p.estate);
  for (const e of l.history ?? []) (e[1] = r(e[1])!), (e[2] = r(e[2])!);
}

// ---------------------------------------------------------------------------
// Umziehen

export interface MoveOptions {
  /** Flucht (Justiz): keine Prüfung von Visum, Haft und Kosten. */
  flight?: boolean;
  reason?: string;
  /** Ausgang der Versetzung (sonst endet der Job). */
  keepJob?: boolean;
  /** Ausgang beim Partner (Standard: kommt mit). */
  partnerStays?: boolean;
  /** Mietwohnung am neuen Ort (Standard: so groß wie nötig). */
  rental?: string;
}

export interface MoveReport {
  from: MoveInfo;
  abroad: boolean;
  rate: number;
  lines: string[];
}

function rentalForHousehold(size: number): string {
  return size >= 4 ? 'familie' : size >= 2 ? 'mittel' : 'klein';
}

/**
 * Ortswechsel ohne Kopie und ohne Prüfung: Ort, Währung, Job, Wohnung, Menschen, Sprache, Heimweh, Hooks.
 * Für den Spieler gibt es relocate(); die Justiz nutzt applyMove für die Flucht.
 */
export function applyMove(state: GameState, _content: LifeContent, cityId: string, opts: MoveOptions = {}): MoveReport {
  const w = worldState(state);
  const target = getCity(cityId);
  const from = { country: w.countryId, region: w.regionId, city: w.cityId };
  const abroad = target.country !== from.country;
  const age = state.character.age;
  const l = life(state);
  const hd = housing(state);
  const lines: string[] = [];
  const fromCity = getCity(from.city);
  const fromCountry = getCountry(from.country);
  const toCountry = getCountry(target.country);
  const rate = rateOf(target.country) / rateOf(from.country);

  // Job: Versetzung mit Gehalt nach Lohnniveau, sonst Kündigung.
  if (l.job) {
    if (opts.keepJob) {
      const f = (toCountry.wageIndex * target.wage * toCountry.eurRate) / (fromCountry.wageIndex * fromCity.wage * fromCountry.eurRate);
      l.job.salary = Math.round(l.job.salary * f);
      if (l.job.maxSalary !== undefined) l.job.maxSalary = Math.round(l.job.maxSalary * f);
      lines.push(tr`💼 Deine Versetzung klappt. Neues Gehalt ${formatMoneyIn(target.country, l.job.salary)}.`);
    } else {
      lines.push(tr`💼 Du kündigst als ${l.job.title}.`);
      endJob(state, 'gekündigt');
    }
  }
  if (l.sideJob) l.sideJob = null;
  // Geld umrechnen (Job schon umgerechnet).
  const salary = l.job ? { s: l.job.salary, m: l.job.maxSalary } : null;
  convertCurrency(state, rate);
  if (l.job && salary) (l.job.salary = salary.s), (l.job.maxSalary = salary.m);
  if (rate !== 1) lines.push(tr`💱 Dein Geld wird in ${toCountry.currency} umgetauscht: ${formatMoneyIn(target.country, state.character.money)}.`);

  // Ort
  w.countryId = target.country;
  w.regionId = target.region;
  w.cityId = target.id;
  w.residenceSinceAge = age;
  if (abroad) w.countrySinceAge = age;
  w.citizenships ??= [birthCountryOf(w.birthCityId, from.country)];
  l.city = target.name;
  syncWorldFlags(state);

  // Wohnung: eigene Immobilien bleiben, werden vermietet.
  if (hd.homeUid) {
    const h = l.assets?.homes.find((x) => x.uid === hd.homeUid);
    hd.homeUid = null;
    if (h) {
      h.letting = 'markt';
      lines.push(tr`🔑 Dein ${h.name} bleibt dir. Du suchst dort Mieter.`);
    }
  }
  // Menschen
  const p = partnerOf(state);
  if (p?.spieler) lines.push(tr`💌 ${p.firstName} lebt das eigene Leben weiter. Ab jetzt ist es eine Fernbeziehung.`);
  else if (p && opts.partnerStays) {
    if (p.role === 'ehepartner') {
      p.bond = Math.max(0, p.bond - 30);
      lines.push(tr`💔 ${p.firstName} bleibt zurück. Eure Ehe wird zur Fernbeziehung.`);
    } else {
      breakUp(state, p, tr`💔 ${p.firstName} will nicht mitkommen. Ihr trennt euch.`);
    }
  } else if (p) lines.push(tr`💕 ${p.firstName} kommt mit.`);
  for (const x of people(state).list) {
    if (!x.alive || x === p) continue;
    const xa = personAge(state, x);
    if (x.role === 'kind' && xa < 18) {
      x.bond = Math.max(0, x.bond - (abroad ? 8 : 4));
      continue;
    }
    const loss = x.role === 'freund' || x.role === 'bekannt' ? (abroad ? 30 : 15) : x.role === 'kollege' || x.role === 'chef' ? 40 : abroad ? 10 : 5;
    x.bond = Math.max(0, x.bond - loss);
  }
  const kids = people(state).list.filter((x) => x.alive && x.role === 'kind' && personAge(state, x) < 18 && personAge(state, x) >= 6).length;
  if (kids && abroad) lines.push(tr`🎒 ${kids === 1 ? tr`Dein Kind wechselt` : tr`Deine Kinder wechseln`} auf eine Schule in ${toCountry.name} und ${kids === 1 ? tr`muss` : tr`müssen`} sich erst eingewöhnen.`);

  hd.rental = opts.rental ?? rentalForHousehold(householdSize(state));
  hd.auto = !opts.rental;
  hd.sinceAge = age;
  hd.moves++;
  // Heimweh
  const home = birthCountryOf(w.birthCityId, from.country);
  if (target.country === home && abroad) {
    hd.homesick = 0;
    addStat(state, 'happiness', 5);
    lines.push(tr`🏡 Wieder zu Hause. Alles fühlt sich vertraut an.`);
  } else {
    const add = abroad ? 30 + (age >= 40 ? 10 : 0) + (p && opts.partnerStays ? 15 : 0) - (p && !opts.partnerStays ? 10 : 0) : 10 + (p && opts.partnerStays ? 10 : 0);
    hd.homesick = clamp(hd.homesick + add, 0, 100);
  }
  const lang = languageOf(target.country);
  hd.languages[lang] ??= languageLevel(state, lang);
  if (abroad && workLanguage(state) < 40) lines.push(tr`🗣️ ${languageName(lang)} kannst du kaum. Am Anfang wird alles schwer, auch die Jobsuche.`);

  setFlag(state, 'umgezogen', true);
  if (abroad) setFlag(state, 'ausgewandert', target.country !== home);
  const move: MoveInfo = { fromCountry: from.country, fromRegion: from.region, fromCity: from.city, toCountry: target.country, toRegion: target.region, toCity: target.id, age, rate };
  runMoveHooks(state, move);
  return { from: move, abroad, rate, lines };
}

function birthCountryOf(birthCityId: string, fallback: string): string {
  try {
    return getCity(birthCityId).country;
  } catch {
    return fallback;
  }
}

function formatMoneyIn(countryId: string, value: number): string {
  const currency = getCountry(countryId).currency;
  return new Intl.NumberFormat(numberLocale(), { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}

/** Umziehen mit allen Prüfungen und Würfen (Visum, Versetzung, Partner). */
export function relocate(state: GameState, content: LifeContent, cityId: string, opts: { rental?: string } = {}) {
  const target = getCity(cityId);
  const blocked = moveBlocker(state, target);
  if (blocked) return { state, success: false, text: blocked };
  const next = clone(state);
  const pre = movePreview(next, content, cityId);
  const text = withRng(next, (rng) => {
    if (pre.visa.needed) {
      life(next).actionsThisYear.push('visum');
      next.character.money -= pre.visa.fee;
      if (!rng.chance(pre.visa.chance)) {
        const t = tr`🛂 Dein Visum für ${pre.country.emoji} ${pre.country.name} wurde abgelehnt. Die Gebühr von ${formatMoney(pre.visa.fee, next)} ist weg. Nächstes Jahr kannst du es wieder versuchen.`;
        log(next, t);
        return t;
      }
    }
    next.character.money -= pre.cost;
    const keepJob = pre.job.has && rng.chance(pre.job.transfer);
    const partnerStays = !!pre.partner && !rng.chance(pre.partner.chance);
    const report = applyMove(next, content, cityId, { keepJob, partnerStays, rental: opts.rental });
    const head = tr`${pre.abroad ? '✈️' : '🚚'} Du ziehst nach ${target.name} (${pre.country.emoji} ${pre.country.name}). Umzug ${formatMoney(Math.round(pre.cost * report.rate), next)}.`;
    const t = [head, ...report.lines].join(' ');
    log(next, t);
    return t;
  });
  return { state: next, success: hasWorld(next) && worldState(next).cityId === cityId, text };
}

// ---------------------------------------------------------------------------
// Sprache lernen und Jahreslauf

export function languageCourseCost(state: GameState): number {
  return world.localPrice(state, 1500);
}

/** Sprachkurs für die Landessprache (oder eine Sprache nach Wahl), einmal im Jahr. */
export function takeLanguageCourse(state: GameState, lang = languageOf(world.countryId(state))) {
  const cost = languageCourseCost(state);
  if (state.character.age < 12) return { state, success: false, text: tr`Ab 12.` };
  if (life(state).actionsThisYear.includes('sprachkurs')) return { state, success: false, text: tr`Dieses Jahr schon gemacht.` };
  if (state.character.money < cost) return { state, success: false, text: tr`Dafür reicht dein Geld nicht.` };
  const now = languageLevel(state, lang);
  if (now >= 100) return { state, success: false, text: tr`${languageName(lang)} sprichst du fließend.` };
  const next = clone(state);
  const hd = housing(next);
  life(next).actionsThisYear.push('sprachkurs');
  next.character.money -= cost;
  const gain = Math.round(12 + next.character.stats.smarts / 8);
  hd.languages[lang] = Math.min(100, now + gain);
  addStat(next, 'smarts', 1);
  const text = tr`🗣️ Sprachkurs ${languageName(lang)}: jetzt ${hd.languages[lang]} von 100 (${formatMoney(cost, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

function yearAbroad(state: GameState, rng: Rng, age: number) {
  if (!hasWorld(state)) return;
  const hd = housing(state);
  const w = worldState(state);
  const lang = languageOf(w.countryId);
  const lvl = languageLevel(state, lang);
  if (lvl < 100 && w.countryId !== birthCountry(state)) {
    const gain = (age < 12 ? 30 : age < 20 ? 15 : 8) + Math.round(state.character.stats.smarts / 12) + rng.int(0, 3);
    hd.languages[lang] = Math.min(100, lvl + gain);
    if (lvl < 40 && age >= 18) addStat(state, 'happiness', -1);
  }
  if (hd.homesick > 0) {
    addStat(state, 'happiness', -Math.ceil(hd.homesick / 12));
    const friends = people(state).list.filter((p) => p.alive && p.role === 'freund' && p.bond >= 40).length;
    hd.homesick = Math.max(0, hd.homesick - (6 + Math.round(workLanguage(state) / 10) + Math.min(4, friends) * 2));
    if (hd.homesick > 25 && rng.chance(0.3)) log(state, tr`🥲 Du hast Heimweh. Ein Anruf bei der Familie hilft ein bisschen.`, age);
  }
  // Staatsbürgerschaft
  const since = w.countrySinceAge ?? 0;
  if (!isCitizen(state, w.countryId) && age - since >= HOUSING.citizenshipYears && workLanguage(state) >= 60 && !hasVisibleRecord(state) && age >= 18) {
    w.citizenships = [...citizenships(state), w.countryId];
    const c = getCountry(w.countryId);
    log(state, tr`🛂 Nach ${age - since} Jahren bekommst du den Pass von ${c.emoji} ${c.name}.`, age);
    addStat(state, 'happiness', 3);
  }
}

/** Wohnen im Jahreslauf: Schäden, Mieter, Zwangsversteigerung (housing.ts), Sprache und Heimweh. */
export function yearHome(state: GameState, content: LifeContent, rng: Rng, age: number) {
  yearHousing(state, content, rng, age);
  yearAbroad(state, rng, age);
}
