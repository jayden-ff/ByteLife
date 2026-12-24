import { STAT_KEYS, type GameState } from '../core';
import {
  allFirms,
  bestUniPrestige,
  languageOf,
  lifestyleOf,
  living,
  netWorth,
  peekDynasty,
  peekHousing,
  people,
  personAge,
  politics,
  QUAL_ISCED,
  weekHours,
  world as lifeWorld,
  type Business,
  type LifeContent,
  type LifeData,
} from '../life';
import { getCity, getCountry, hasWorld, WORLD, world as worldState } from '../world';
import { tr } from '../i18n';
import { registerAlbum, registerCheck, registerMetric, type MetaContext, type MetaMemory } from './registry';

/*
 * Eingebaute Metriken, Prüfungen und Sammelalben für das Lebensmodul.
 * Beträge werden in Euro umgerechnet, damit Ziele wie „eine Million“ in jedem Land gleich schwer sind.
 * Daten anderer Threads (Ruhm, Sport, Militär) werden defensiv gelesen: Fehlen sie, ist der Wert 0.
 */

const CANCERS = ['lungenkrebs', 'darmkrebs', 'brustkrebs', 'prostatakrebs', 'krebs', 'hautkrebs'];
/** Zählt nicht als ernsthafte Krankheit (für „Kerngesund“). */
const MINOR = ['grippe', 'migraene'];
export const HOBBY_MASTER_SKILL = 90;

const lifeOf = (s: GameState) => s.extra.life as LifeData;
const content = (c: MetaContext) => c.content as LifeContent;

/** Wechselkurs Landeswährung je Euro im Wohnland. */
export function eurRate(state: GameState): number {
  if (!hasWorld(state)) return 1;
  return getCountry(lifeWorld.countryId(state)).eurRate || 1;
}
const eur = (state: GameState, local: number) => Math.round(local / eurRate(state));

const asList = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : [v as string]);
const add = (list: string[], id: string | undefined) => {
  if (id && !list.includes(id)) list.push(id);
};

// ---------------------------------------------------------------------------
// Gedächtnis eines Lebens

export function emptyMemory(): MetaMemory {
  return { max: {}, minHappiness: 100, minMoneyEur: 0, countries: [], ill: [], survived: [], hobbies: [], crimes: [], spouses: {}, partners: [], flags: [], luxusYears: 0, lastAge: -1 };
}

/** Hält fest, was nur kurz gilt (Höchstwerte, Länder, überstandene Krankheiten …). Verändert mem direkt. */
export function updateMemory(state: GameState, mem: MetaMemory) {
  const ch = state.character;
  const l = lifeOf(state);
  for (const k of STAT_KEYS) mem.max[k] = Math.max(mem.max[k] ?? 0, ch.stats[k]);
  mem.minHappiness = Math.min(mem.minHappiness, ch.stats.happiness);
  if (mem.minHappiness <= 15 && ch.stats.happiness >= 80) mem.rebound = true;
  mem.minMoneyEur = Math.min(mem.minMoneyEur, eur(state, ch.money));
  add(mem.countries, lifeWorld.countryId(state));

  const ill = (l.illnesses ?? []).map((i) => i.id);
  if (ch.alive) for (const id of mem.ill) if (!ill.includes(id)) add(mem.survived, id);
  mem.ill = ill;

  for (const h of l.hobbies ?? []) add(mem.hobbies, h.id);
  const j = l.justice;
  if (j) {
    for (const id of Object.keys(j.stats.kinds ?? {})) add(mem.crimes, id);
    for (const c of j.cases) add(mem.crimes, c.crimeId);
    for (const r of j.record) if (r.crimeId !== 'alt') add(mem.crimes, r.crimeId);
  }
  for (const p of l.people?.list ?? []) {
    if (p.temp) continue;
    if (p.role === 'ehepartner' && mem.spouses[p.id] === undefined) mem.spouses[p.id] = ch.age;
    if (p.role === 'partner' || p.role === 'ehepartner' || p.role === 'ex') add(mem.partners, p.id);
  }
  for (const f of ch.flags) add(mem.flags, f);
  if (mem.lastAge >= 0 && ch.age > mem.lastAge && (l.lifestyle ?? 'normal') === 'luxus') mem.luxusYears += ch.age - mem.lastAge;
  mem.lastAge = Math.max(mem.lastAge, ch.age);
}

// ---------------------------------------------------------------------------
// Hilfen

function allJobs(state: GameState) {
  const l = lifeOf(state);
  const list = l.career.map((c) => ({ id: c.id, years: c.toAge - c.fromAge, level: c.level ?? 0, steps: c.steps?.length ?? 1 }));
  if (l.job) list.push({ id: l.job.id, years: state.character.age - l.job.sinceAge, level: l.job.level ?? 0, steps: l.job.steps?.length ?? 1 });
  return list;
}

function qualIds(state: GameState): string[] {
  return lifeWorld.qualifications(state).map((q) => q.id);
}

function birthCountry(state: GameState): string {
  if (!hasWorld(state)) return 'DE';
  return getCity(worldState(state).birthCityId).country;
}

function businesses(state: GameState) {
  const l = lifeOf(state);
  return [...(l.businessHistory ?? []).map((b) => ({ id: b.id, staff: b.peakStaff, value: b.peakValue })), ...[...(l.business ? [l.business] : []), ...(l.firms ?? [])].map((b) => ({ id: b.id, staff: Math.max(b.peakStaff ?? 0, b.staff), value: Math.max(b.peakValue ?? 0, b.valuation) }))];
}

function investmentKind(c: MetaContext, id: string): string | undefined {
  return content(c).assets.investments.find((i) => i.id === id)?.kind;
}

/** Zähler aus Modulen anderer Threads (z. B. life.sport.titles), defensiv gelesen. */
function extraCount(state: GameState, area: string, field: string): number {
  const v = (lifeOf(state) as unknown as Record<string, Record<string, unknown> | undefined>)[area]?.[field];
  if (typeof v === 'number') return v;
  if (Array.isArray(v)) return v.length;
  return 0;
}

// ---------------------------------------------------------------------------
// Metriken

registerMetric('age', (c) => c.state.character.age, 'years');
registerMetric('peakMoneyEur', (c) => eur(c.state, Math.max(lifeOf(c.state).peakMoney, netWorth(c.state))), 'eur');
registerMetric('netWorthEur', (c) => eur(c.state, netWorth(c.state)), 'eur');
registerMetric('moneyEur', (c) => eur(c.state, c.state.character.money), 'eur');
registerMetric('minMoneyEur', (c) => Math.min(c.mem.minMoneyEur, eur(c.state, c.state.character.money)), 'eur');
registerMetric('salaryEur', (c) => eur(c.state, lifeOf(c.state).job?.salary ?? 0), 'eur');
registerMetric('lifetimeEarningsEur', (c) => eur(c.state, lifeOf(c.state).lifetimeEarnings ?? 0), 'eur');
registerMetric('jobs', (c) => new Set(allJobs(c.state).map((j) => j.id)).size);
registerMetric('longestJob', (c) => Math.max(0, ...allJobs(c.state).map((j) => j.years)), 'years');
registerMetric('promotions', (c) => Math.max(0, ...allJobs(c.state).map((j) => j.steps - 1)));
registerMetric('jobFields', (c) => {
  const ids = new Set(allJobs(c.state).map((j) => j.id));
  const sectors = new Set(content(c).jobs.filter((j) => ids.has(j.id)).map((j) => j.sector));
  return (content(c).jobCategories ?? []).filter((cat) => cat.sectors.some((x) => sectors.has(x))).length;
});
registerMetric('performance', (c) => lifeOf(c.state).job?.performance ?? 0, 'stat');
registerMetric('retiredYears', (c) => {
  const l = lifeOf(c.state);
  const end = l.career.find((e) => e.reason === 'rente');
  return l.retired && end ? c.state.character.age - end.toAge : 0;
}, 'years');

registerMetric('children', (c) => people(c.state).list.filter((p) => p.role === 'kind' && !p.temp && personAge(c.state, p) >= 0).length);
registerMetric('friends', (c) => living(c.state, 'freund').length);
registerMetric('closeFriends', (c) => living(c.state, 'freund').filter((p) => p.bond >= 60).length);
registerMetric('partners', (c) => c.mem.partners.length);
registerMetric('marriages', (c) => Object.keys(c.mem.spouses).length);
registerMetric('marriageYears', (c) => {
  const spouse = living(c.state, 'ehepartner')[0];
  const since = spouse ? c.mem.spouses[spouse.id] : undefined;
  return since === undefined ? 0 : c.state.character.age - since;
}, 'years');
/** Alter bei der letzten Hochzeit (0 ohne Ehe). */
registerMetric('marriageAge', (c) => Math.max(0, ...Object.values(c.mem.spouses)), 'years');
registerMetric('familyBond', (c) => Math.max(0, ...living(c.state, 'mutter', 'vater').map((p) => p.bond)), 'stat');

for (const k of STAT_KEYS) {
  registerMetric(k, (c) => c.state.character.stats[k], 'stat');
  registerMetric(`peak${k[0].toUpperCase()}${k.slice(1)}`, (c) => Math.max(c.mem.max[k] ?? 0, c.state.character.stats[k]), 'stat');
}
registerMetric('lowestStat', (c) => Math.min(...STAT_KEYS.map((k) => c.state.character.stats[k])), 'stat');

registerMetric('degrees', (c) => qualIds(c.state).filter((id) => (QUAL_ISCED[id] ?? 0) >= 6).length);
registerMetric('qualifications', (c) => new Set(qualIds(c.state)).size);
registerMetric('isced', (c) => lifeWorld.iscedLevel(c.state));
registerMetric('uniPrestige', (c) => bestUniPrestige(c.state));
registerMetric('lateDegreeAge', (c) => Math.max(0, ...lifeWorld.qualifications(c.state).filter((q) => (QUAL_ISCED[q.id] ?? 0) >= 5).map((q) => q.age ?? 0)), 'years');
registerMetric('schoolGrade', (c) => {
  if (!hasWorld(c.state)) return -1;
  const school = worldState(c.state).qualifications.filter((q) => ['hochschulreife', 'fachhochschulreife', 'mittlere_reife', 'pflichtschule'].includes(q.id));
  return Math.max(-1, ...school.map((q) => q.grade ?? -1));
}, 'stat');

registerMetric('homes', (c) => lifeOf(c.state).assets?.homes.length ?? 0);
registerMetric('propertyEur', (c) => eur(c.state, (lifeOf(c.state).assets?.homes ?? []).reduce((s, h) => s + h.value, 0)), 'eur');
registerMetric('rentedOut', (c) => (lifeOf(c.state).assets?.homes ?? []).filter((h) => (h.rentIncome ?? 0) > 0).length);
registerMetric('renovations', (c) => (lifeOf(c.state).assets?.homes ?? []).reduce((s, h) => s + Object.keys(h.renovations ?? {}).length, 0));
registerMetric('cars', (c) => lifeOf(c.state).assets?.cars.length ?? 0);
registerMetric('topCarEur', (c) => eur(c.state, Math.max(0, ...(lifeOf(c.state).assets?.cars ?? []).map((x) => x.newPrice ?? x.paid ?? x.value))), 'eur');
registerMetric('moves', (c) => peekHousing(c.state)?.moves ?? 0);
registerMetric('countries', (c) => c.mem.countries.length);
registerMetric('citizenships', (c) => (hasWorld(c.state) ? (worldState(c.state).citizenships?.length ?? 1) : 1));
registerMetric('languages', (c) => {
  const native = languageOf(birthCountry(c.state));
  return Object.entries(peekHousing(c.state)?.languages ?? {}).filter(([lang, v]) => lang !== native && v >= 70).length;
});
registerMetric('luxusYears', (c) => c.mem.luxusYears, 'years');

registerMetric('hobbies', (c) => lifeOf(c.state).hobbies?.length ?? 0);
registerMetric('hobbiesTried', (c) => c.mem.hobbies.length);
registerMetric('hobbyMasters', (c) => (lifeOf(c.state).hobbies ?? []).filter((h) => h.skill >= HOBBY_MASTER_SKILL).length);
registerMetric('hobbyWins', (c) => (lifeOf(c.state).hobbies ?? []).reduce((s, h) => s + (h.wins ?? 0), 0));
registerMetric('hobbyYears', (c) => Math.max(0, ...(lifeOf(c.state).hobbies ?? []).map((h) => c.state.character.age - h.sinceAge)), 'years');
registerMetric('hobbyEarnedEur', (c) => eur(c.state, (lifeOf(c.state).hobbies ?? []).reduce((s, h) => s + (h.earned ?? 0), 0)), 'eur');

registerMetric('illnessesSurvived', (c) => c.mem.survived.length);
registerMetric('illnesses', (c) => new Set([...c.mem.survived, ...c.mem.ill]).size);

const js = (c: MetaContext) => lifeOf(c.state).justice;
registerMetric('crimes', (c) => js(c)?.stats.committed ?? 0);
registerMetric('crimesSuccess', (c) => js(c)?.stats.success ?? 0);
registerMetric('crimeKinds', (c) => c.mem.crimes.length);
registerMetric('convictions', (c) => js(c)?.stats.convictions ?? 0);
registerMetric('acquittals', (c) => js(c)?.stats.acquittals ?? 0);
registerMetric('escapes', (c) => js(c)?.stats.escapes ?? 0);
registerMetric('snitched', (c) => js(c)?.stats.snitched ?? 0);
registerMetric('paroles', (c) => js(c)?.stats.paroles ?? 0);
registerMetric('prisonYears', (c) => lifeOf(c.state).vars?.haftGesamt ?? 0, 'years');
registerMetric('lootEur', (c) => eur(c.state, js(c)?.stats.loot ?? 0), 'eur');
registerMetric('underworldRank', (c) => (js(c)?.org ? js(c)!.org!.rank + 1 : 0));
registerMetric('underworldRep', (c) => js(c)?.rep ?? 0, 'stat');

registerMetric('electionWins', (c) => politics(c.state)?.wins ?? 0);
registerMetric('laws', (c) => politics(c.state)?.laws.length ?? 0);
registerMetric('officeTerms', (c) => politics(c.state)?.office?.terms ?? 0);
registerMetric('approval', (c) => (politics(c.state)?.office ? politics(c.state)!.approval : 0), 'stat');

registerMetric('businesses', (c) => businesses(c.state).length);
const firmMax = (c: MetaContext, f: (b: Business) => number) => Math.max(0, ...allFirms(c.state).map(f));
registerMetric('firmsNow', (c) => allFirms(c.state).length);
registerMetric('firmRegions', (c) => firmMax(c, (b) => b.regions?.length ?? 0));
registerMetric('firmProjects', (c) => firmMax(c, (b) => b.done?.length ?? 0));
registerMetric('firmHours', (c) => firmMax(c, (b) => (b.week && !b.side ? weekHours(b.week) : 0)));
registerMetric('employees', (c) => Math.max(0, ...businesses(c.state).map((b) => b.staff)));
registerMetric('companyValueEur', (c) => eur(c.state, Math.max(0, ...businesses(c.state).map((b) => b.value))), 'eur');
registerMetric('portfolioEur', (c) => eur(c.state, (lifeOf(c.state).assets?.investments ?? []).reduce((s, h) => s + h.value, 0)), 'eur');
registerMetric('cryptoEur', (c) => eur(c.state, (lifeOf(c.state).assets?.investments ?? []).filter((h) => investmentKind(c, h.id) === 'crypto').reduce((s, h) => s + h.value, 0)), 'eur');
registerMetric('advisors', (c) => Object.keys(lifeOf(c.state).advisors?.hired ?? {}).length);

registerMetric('generation', (c) => peekDynasty(c.state)?.generation ?? 1);
registerMetric('events', (c) => c.state.character.log.filter((e) => e.eventId).length);

// Andere Threads (Ruhm, Sport, Militär): Felder werden gelesen, wenn es sie gibt.
registerMetric('followers', (c) => extraCount(c.state, 'fame', 'peakFollowers'));
registerMetric('sportTitles', (c) => extraCount(c.state, 'sport', 'titles'));
registerMetric('sportCaps', (c) => extraCount(c.state, 'sport', 'caps'));
registerMetric('sportGoals', (c) => extraCount(c.state, 'sport', 'goals'));
registerMetric('medals', (c) => extraCount(c.state, 'military', 'medals'));
registerMetric('missions', (c) => extraCount(c.state, 'military', 'missions'));

// ---------------------------------------------------------------------------
// Prüfungen

const flags = (c: MetaContext) => c.state.character.flags;
registerCheck('flag', (c, arg) => asList(arg).every((f) => flags(c).includes(f)));
registerCheck('flagPrefix', (c, prefix: string) => flags(c).some((f) => f.startsWith(prefix)) || c.mem.flags.some((f) => f.startsWith(prefix)));
registerCheck('anyFlag', (c, arg: string[]) => arg.some((f) => flags(c).includes(f)));
registerCheck('noFlag', (c, arg) => !asList(arg).some((f) => flags(c).includes(f)));
registerCheck('hadFlag', (c, arg) => asList(arg).every((f) => flags(c).includes(f) || c.mem.flags.includes(f)));
registerCheck('qual', (c, arg) => qualIds(c.state).some((id) => asList(arg).includes(id)));
registerCheck('office', (c, arg) => {
  const p = politics(c.state);
  const ids = asList(arg);
  return !!p && ((!!p.office && ids.includes(p.office.id)) || p.history.some((r) => ids.includes(r.id)));
});
registerCheck('worked', (c, arg) => allJobs(c.state).some((j) => asList(arg).includes(j.id)));
registerCheck('inJob', (c, arg) => asList(arg).includes(lifeOf(c.state).job?.id ?? ''));
registerCheck('workedCategory', (c, arg: string) => {
  const cat = content(c).jobCategories?.find((x) => x.id === arg);
  if (!cat) return false;
  const ids = new Set(allJobs(c.state).map((j) => j.id));
  return content(c).jobs.some((j) => ids.has(j.id) && cat.sectors.includes(j.sector));
});
registerCheck('jobTop', (c, arg) => {
  const ids = arg === true ? null : asList(arg);
  return allJobs(c.state).some((j) => {
    const def = content(c).jobs.find((d) => d.id === j.id);
    return !!def && (!ids || ids.includes(j.id)) && j.level >= def.levels.length - 1 && def.levels.length > 1;
  });
});
registerCheck('talentJob', (c, top: boolean) =>
  allJobs(c.state).some((j) => {
    const def = content(c).jobs.find((d) => d.id === j.id);
    return !!def?.talent && (!top || j.level >= def.levels.length - 1);
  }),
);
registerCheck('neverWorked', (c, arg: boolean) => (allJobs(c.state).length === 0) === arg);
registerCheck('jobEnded', (c, arg) => lifeOf(c.state).career.some((e) => asList(arg).includes(e.reason)));
registerCheck('retired', (c, arg: boolean) => !!lifeOf(c.state).retired === arg);
registerCheck('livesIn', (c, arg) => asList(arg).includes(lifeWorld.countryId(c.state)));
registerCheck('bornIn', (c, arg) => asList(arg).includes(birthCountry(c.state)));
registerCheck('abroad', (c, arg: boolean) => (lifeWorld.countryId(c.state) !== birthCountry(c.state)) === arg);
registerCheck('returnedHome', (c) => c.mem.countries.length >= 2 && lifeWorld.countryId(c.state) === birthCountry(c.state));
registerCheck('bornInTown', (c, maxPop: number) => hasWorld(c.state) && getCity(worldState(c.state).birthCityId).population <= maxPop);
registerCheck('cityMin', (c, minPop: number) => hasWorld(c.state) && getCity(worldState(c.state).cityId).population >= minPop);
registerCheck('familyWealth', (c, arg) => asList(arg).includes(people(c.state).wealth));
registerCheck('lifestyle', (c, arg) => asList(arg).includes(lifestyleOf(c.state).id));
registerCheck('carClass', (c, arg) => (lifeOf(c.state).assets?.cars ?? []).some((x) => asList(arg).includes(x.cls ?? x.id)));
registerCheck('carFuel', (c, arg) => (lifeOf(c.state).assets?.cars ?? []).some((x) => asList(arg).includes(x.fuel ?? '')));
registerCheck('survived', (c, arg) => {
  const ids = arg === 'krebs' ? CANCERS : asList(arg);
  return c.mem.survived.some((id) => ids.includes(id));
});
registerCheck('ill', (c, arg) => {
  const ids = arg === 'krebs' ? CANCERS : asList(arg);
  return (lifeOf(c.state).illnesses ?? []).some((i) => ids.includes(i.id));
});
registerCheck('neverIll', (c, arg: boolean) => {
  const serious = [...c.mem.ill, ...c.mem.survived, ...(lifeOf(c.state).illnesses ?? []).map((i) => i.id)].filter((id) => !MINOR.includes(id));
  return (serious.length === 0) === arg;
});
registerCheck('hobbyMaster', (c, arg) => (lifeOf(c.state).hobbies ?? []).some((h) => h.skill >= HOBBY_MASTER_SKILL && asList(arg).includes(h.id)));
registerCheck('crime', (c, arg) => c.mem.crimes.some((id) => asList(arg).includes(id)));
registerCheck('inPrison', (c, arg: boolean) => flags(c).includes('inHaft') === arg);
registerCheck('bizType', (c, arg) => businesses(c.state).some((b) => asList(arg).includes(b.id)));
registerCheck('bizOutcome', (c, arg) => (lifeOf(c.state).businessHistory ?? []).some((b) => asList(arg).includes(b.outcome)));
registerCheck('marketPhase', (c, arg) => asList(arg).includes(lifeOf(c.state).market?.phase ?? 'normal'));
registerCheck('parentsAlive', (c, arg: boolean) => (living(c.state, 'mutter').length > 0 && living(c.state, 'vater').length > 0) === arg);
registerCheck('studying', (c, arg: boolean) => (hasWorld(c.state) && !!worldState(c.state).enrollment?.universityId) === arg);
registerCheck('rebound', (c, arg: boolean) => !!c.mem.rebound === arg);
registerCheck('gender', (c, arg) => asList(arg).includes(people(c.state).playerGender ?? ''));

// ---------------------------------------------------------------------------
// Sammelalben (über alle Leben)

registerAlbum({
  id: 'berufe', emoji: '💼', title: tr`Berufe`, order: 1,
  items: (ct) => (ct as LifeContent).jobs.map((j) => ({ id: j.id, emoji: j.emoji ?? '💼', title: j.title })),
  collect: (c) => allJobs(c.state).map((j) => j.id),
});
registerAlbum({
  id: 'laender', emoji: '🌍', title: tr`Länder`, order: 2,
  items: () => WORLD.countries.map((x) => ({ id: x.id, emoji: x.emoji, title: x.name })),
  collect: (c) => c.mem.countries,
});
registerAlbum({
  id: 'abschluesse', emoji: '🎓', title: tr`Abschlüsse`, order: 3,
  items: () => WORLD.qualifications.map((q) => ({ id: q.id, emoji: q.emoji ?? '🎓', title: q.name })),
  collect: (c) => qualIds(c.state),
});
registerAlbum({
  id: 'hobbys', emoji: '🎨', title: tr`Hobbys`, order: 4,
  items: (ct) => (ct as LifeContent).hobbies.map((h) => ({ id: h.id, emoji: h.emoji, title: h.name })),
  collect: (c) => c.mem.hobbies,
});
registerAlbum({
  id: 'firmen', emoji: '🏢', title: tr`Firmen`, order: 5,
  items: (ct) => ((ct as LifeContent).business?.types ?? []).map((b) => ({ id: b.id, emoji: b.emoji, title: b.name })),
  collect: (c) => businesses(c.state).map((b) => b.id),
});
registerAlbum({
  id: 'taten', emoji: '🕶️', title: tr`Straftaten`, order: 6,
  items: (ct) => (ct as LifeContent).crimes.map((x) => ({ id: x.id, emoji: x.emoji, title: x.name })),
  collect: (c) => c.mem.crimes,
});
