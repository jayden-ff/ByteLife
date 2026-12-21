import type { GameState, Rng } from '../core';
import filmRaw from '../content/de/projects-film.json';
import { registerFameSource, registerOwnCareer, registerYearHook } from './hooks';
import { enterOwnJob, inOwnJob, leaveOwnJob, updateOwnJob } from './own-job';
import { payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, tr } from '../i18n';

/*
 * Filmregie (Reiter ✨ Projekte → 🎬 Film). Daten: content/de/projects-film.json. Job „regie“ mit eigener Logik.
 *
 * Ablauf: Ein Film wird in einem Jahr gedreht und beim nächsten Altern veröffentlicht. Kurzfilme zahlst du selbst
 * (ab 12), alles ab Independent finanziert ein Studio, dann ist Regie dein Beruf. Mit eigener Produktionsfirma kannst
 * du Independent- und Kinofilme selbst finanzieren: Du trägst das Budget und bekommst die Hälfte der Einnahmen.
 *
 * Modell (gerundet, bitte prüfen):
 * - Qualität = 30 + Können × 0,35 + Drehbuch (selbst: (Intelligenz − 50)/5) + Besetzung + Genre-Erfahrung (1,5 je Film,
 *   max. 6) + Momente + Zufall (Streuung je Besetzung). Kritik = Qualität + Genre-Bonus ± 6.
 * - Publikum = Qualität × 0,6 + 18. Einnahmen = Budget × 1,2 × Genre × Besetzung × Stoff × (Publikum/55)^2,5 × Zufall.
 *   Hit ab 2,5 × Budget, Flop unter 1 × Budget.
 * - Regiegage = Budget × fee (Studio), Erfolgsbeteiligung 1 % der Einnahmen bei Hits. Läuft als Lohn (versteuert).
 * - Ruf = (Kritik − 55)/4 ± Hit/Flop ± Festival, Zugewinne × (1 − Ruf/120); Kurzfilme (Kritik − 40)/4 × 0,6, mindestens 1. Ruf öffnet größere Budgets und Titel.
 */

const FILM = localize(filmRaw, ['studios']);
export type FilmGenre = (typeof FILM.genres)[number] & { cheap?: boolean; bigOnly?: number };
export type FilmBudget = (typeof FILM.budgets)[number] & { self?: boolean };
export type FilmCast = (typeof FILM.cast)[number] & { minBudget?: number };
export type FilmScript = (typeof FILM.script)[number] & { own?: boolean; crowd?: number };
export const FILM_DATA = FILM;
export const FILM_MIN_AGE = 12;
const JOB = 'regie';

export interface Film {
  id: number;
  title: string;
  genre: string;
  budget: number;
  cast: string;
  script: string;
  startAge: number;
  /** Budget in Landeswährung. */
  cost: number;
  /** Selbst finanziert (eigene Produktionsfirma oder Kurzfilm). */
  self: boolean;
  base: number;
  qMod: number;
  crowdMod: number;
  streaming?: boolean;
  studio?: string;
  // nach der Veröffentlichung
  quality?: number;
  critics?: number;
  box?: number;
  award?: string;
  hit?: boolean;
  flop?: boolean;
}

export interface FilmData {
  rep: number;
  skill: number;
  genreXp: Record<string, number>;
  current: Film | null;
  films: Film[];
  nextId: number;
  sequel: string | null;
  company: boolean;
  hits: number;
  flops: number;
  awards: number;
  boxTotal: number;
  lastYear: number;
  /** Noch auszuzahlende Gagen (läuft als Lohn im nächsten Jahreslauf). */
  pending: number;
}

export function peekFilm(state: GameState): FilmData | null {
  return ((state.extra.life as { film?: FilmData } | undefined)?.film ?? null) as FilmData | null;
}
export function filmData(state: GameState): FilmData {
  const l = life(state) as { film?: FilmData };
  l.film ??= { rep: 0, skill: 10, genreXp: {}, current: null, films: [], nextId: 1, sequel: null, company: false, hits: 0, flops: 0, awards: 0, boxTotal: 0, lastYear: -1, pending: 0 };
  return l.film;
}

const byId = <T extends { id: string }>(list: readonly T[], id: string): T => list.find((x) => x.id === id) ?? list[0];
export const filmGenre = (id: string) => byId(FILM.genres as FilmGenre[], id);
const castDef = (id: string) => byId(FILM.cast as FilmCast[], id);
const scriptDef = (id: string) => byId(FILM.script as FilmScript[], id);
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

export function filmLevel(rep: number): number {
  let lvl = 0;
  FILM.levels.forEach((l, i) => { if (rep >= l.minRep) lvl = i; });
  return lvl;
}

export function isDirector(state: GameState): boolean {
  return inOwnJob(state, JOB);
}

export const COMPANY_COST = 250_000;

export interface FilmPlan {
  genre: string;
  budget: number;
  cast: string;
  script: string;
  title: string;
  self?: boolean;
}

export function filmTitleOptions(state: GameState, genre: string): string[] {
  const f = peekFilm(state);
  const used = new Set(f?.films.map((x) => x.title) ?? []);
  const list = ((FILM.titles as Record<string, string[]>)[genre] ?? []).filter((t) => !used.has(t));
  return f?.sequel ? [tr`${f.sequel} 2`, ...list] : list;
}

/** Was ein Plan kostet und ob er geht. */
export function filmPlanCheck(state: GameState, plan: FilmPlan) {
  const f = peekFilm(state);
  const b = FILM.budgets[plan.budget] as FilmBudget | undefined;
  const g = filmGenre(plan.genre);
  const c = castDef(plan.cast);
  const s = scriptDef(plan.script);
  const rep = f?.rep ?? 0;
  const age = state.character.age;
  const self = !!b?.self || (!!plan.self && !!f?.company);
  const budget = b ? price(state, b.budget) : 0;
  const extras = Math.round(budget * (c.cost + s.cost));
  const ownCost = self ? budget + extras : 0;
  let reason: string | undefined;
  if (!b) reason = tr`Unbekanntes Budget.`;
  else if (f?.current) reason = tr`Erst den laufenden Film fertig drehen.`;
  else if (age < FILM_MIN_AGE) reason = tr`ab ${FILM_MIN_AGE}`;
  else if (plan.budget > 0 && age < 18) reason = tr`ab 18`;
  else if (rep < b.minRep) reason = tr`braucht Ruf ${b.minRep}`;
  else if (g.bigOnly !== undefined && plan.budget < g.bigOnly) reason = tr`${g.name} erst ab ${FILM.budgets[g.bigOnly].name}`;
  else if (c.minBudget !== undefined && plan.budget < c.minBudget) reason = tr`Stars erst ab ${FILM.budgets[c.minBudget].name}`;
  else if (plan.self && !f?.company && !b.self) reason = tr`braucht eine eigene Produktionsfirma`;
  else if (plan.self && plan.budget > 2) reason = tr`so viel finanziert keine eigene Firma`;
  else if (ownCost > state.character.money) reason = tr`zu teuer`;
  const fee = !self && b ? Math.round(budget * b.fee) : 0;
  return { ok: !reason, reason, budget, extras, ownCost, fee, self };
}

function baseQuality(state: GameState, f: FilmData, plan: FilmPlan): number {
  const s = scriptDef(plan.script);
  const c = castDef(plan.cast);
  const st = state.character.stats;
  const g = filmGenre(plan.genre);
  const script = s.own ? (st.smarts - 50) / 5 + (st[g.stat as 'smarts'] - 50) / 10 : s.quality;
  return 30 + f.skill * 0.35 + script + c.quality + Math.min(6, (f.genreXp[plan.genre] ?? 0) * 1.5);
}

export function startFilm(state: GameState, plan: FilmPlan) {
  const check = filmPlanCheck(state, plan);
  if (!check.ok) return { state, success: false, text: check.reason ?? '' };
  const next = clone(state);
  const f = filmData(next);
  const b = FILM.budgets[plan.budget] as FilmBudget;
  const g = filmGenre(plan.genre);
  const title = plan.title || filmTitleOptions(next, plan.genre)[0] || tr`Ohne Titel`;
  const studio = check.self ? undefined : FILM.studios[(f.nextId * 7 + plan.budget) % FILM.studios.length];
  if (check.self && check.ownCost > 0) spend(next, 'film', check.ownCost);
  const film: Film = {
    id: f.nextId++,
    title,
    genre: plan.genre,
    budget: plan.budget,
    cast: plan.cast,
    script: plan.script,
    startAge: next.character.age,
    cost: check.budget + check.extras,
    self: check.self,
    base: baseQuality(next, f, plan),
    qMod: 0,
    crowdMod: 0,
    ...(studio ? { studio } : {}),
  };
  if (f.sequel && title.startsWith(f.sequel)) {
    film.crowdMod += 0.25;
    f.sequel = null;
  }
  f.current = film;
  if (!check.self) {
    const lvl = Math.max(1, filmLevel(f.rep));
    if (!isDirector(next)) enterOwnJob(next, JOB, FILM.levels[lvl].title, price(next, FILM.levels[lvl].salary), lvl, studio);
    else updateOwnJob(next, FILM.levels[lvl].title, price(next, FILM.levels[lvl].salary), lvl, studio);
    f.pending += check.fee;
  }
  setFlag(next, 'filmemacher', true);
  const text = check.self
    ? tr`${g.emoji} Klappe, die erste! Du drehst „${title}“ (${b.name}, ${g.name}) mit eigenem Geld: ${formatMoney(check.ownCost, next)}.`
    : tr`${g.emoji} Klappe, die erste! ${studio} finanziert „${title}“ (${b.name}, ${g.name}) mit ${formatMoney(check.budget, next)}. Deine Gage: ${formatMoney(check.fee, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function foundFilmCompany(state: GameState) {
  const cost = price(state, COMPANY_COST);
  const f0 = peekFilm(state);
  if (f0?.company) return { state, success: false, text: tr`Du hast schon eine Produktionsfirma.` };
  if ((f0?.rep ?? 0) < 25) return { state, success: false, text: tr`Erst ab Ruf 25 geben dir Banken und Förderer Geld.` };
  if (state.character.money < cost) return { state, success: false, text: tr`Dafür fehlt das Geld.` };
  const next = clone(state);
  spend(next, 'film', cost);
  filmData(next).company = true;
  const text = tr`🏢 Du gründest deine eigene Produktionsfirma (${formatMoney(cost, next)}). Ab jetzt kannst du Filme selbst finanzieren.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function quitDirecting(state: GameState) {
  if (!isDirector(state)) return { state, success: false, text: tr`Du arbeitest gerade nicht als Regie.` };
  const next = clone(state);
  leaveOwnJob(next, JOB, 'karriereende');
  const text = tr`🎬 Du hängst den Regiestuhl an den Nagel.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Veröffentlichung

export interface FilmResult {
  quality: number;
  critics: number;
  box: number;
}

/** Ergebnis eines Films (Tests und Jahreslauf). */
export function filmOutcome(film: Film, rng: Rng): FilmResult {
  const g = filmGenre(film.genre);
  const c = castDef(film.cast);
  const s = scriptDef(film.script);
  const quality = clamp(Math.round(film.base + film.qMod + gauss(rng) * c.spread), 1, 100);
  const critics = clamp(Math.round(quality + g.critics + gauss(rng) * 6), 1, 100);
  const audience = quality * 0.6 + 18;
  const ratio = 1.2 * g.crowd * c.crowd * (s.crowd ?? 1) * (1 + film.crowdMod) * Math.pow(audience / 55, 2.5) * Math.exp(0.35 * gauss(rng));
  const b = FILM.budgets[film.budget] as FilmBudget;
  // Kurzfilme verdienen fast nichts, egal wie gut.
  const box = b.self ? Math.round(film.cost * 0.1 * ratio) : Math.round(film.cost * ratio);
  return { quality, critics, box };
}

function release(state: GameState, f: FilmData, rng: Rng, age: number): number {
  const film = f.current;
  if (!film || film.startAge >= age) return 0;
  f.current = null;
  const b = FILM.budgets[film.budget] as FilmBudget;
  const g = filmGenre(film.genre);
  const r = filmOutcome(film, rng);
  film.quality = r.quality;
  film.critics = r.critics;
  film.box = film.streaming ? 0 : r.box;
  const ref = film.cost;
  const mikro = !!b.self;
  film.hit = !mikro && !film.streaming && r.box >= ref * 2.5;
  film.flop = !mikro && !film.streaming && r.box < ref;
  let gross = 0;
  if (film.self && !mikro && !film.streaming) {
    // Eigene Produktion: halbe Einnahmen, Budget schon bezahlt.
    const share = Math.round(r.box * 0.5);
    state.character.money += Math.min(share, film.cost);
    payProject(state, 'film', share - Math.min(share, film.cost));
  } else if (film.hit) gross += Math.round(r.box * 0.01);
  if (!film.streaming) f.boxTotal += film.box ?? 0;
  // Festivals
  const fest = (FILM.festivals as { id: string; emoji: string; name: string; minCritics: number; maxBudget: number; rep: number; big?: boolean }[])
    .filter((x) => r.critics >= x.minCritics && film.budget <= x.maxBudget)
    .reverse()
    .find((x) => rng.chance(x.big ? 0.35 : 0.5));
  // Ein Flop wiegt schwerer, je mehr Geld er verbrannt hat.
  let repDelta = (r.critics - 55) / 4 + (film.hit ? 4 : 0) - (film.flop ? 1 + film.budget * 1.5 : 0);
  if (fest) {
    film.award = fest.id;
    f.awards += 1;
    repDelta += fest.rep;
    setFlag(state, 'festival_preis', true);
    if (fest.big) setFlag(state, 'goldene_linse', true);
  }
  // Kurzfilme: kleiner Maßstab, aber jeder fertige Film bringt etwas Ruf.
  if (mikro) repDelta = Math.max(1, ((r.critics - 40) / 4 + (fest?.rep ?? 0)) * 0.6);
  // Oben wird die Luft dünn: Zugewinne schrumpfen mit dem Ruf, ebenso das Können mit der Erfahrung.
  const d = clamp(repDelta, -12, 20);
  f.rep = clamp(Math.round(f.rep + (d > 0 ? d * (1 - f.rep / 120) : d)), 0, 100);
  f.skill = clamp(f.skill + (3 + state.character.stats.smarts / 50) * (1 - f.skill / 110), 0, 100);
  f.genreXp[film.genre] = (f.genreXp[film.genre] ?? 0) + 1;
  if (film.hit) f.hits += 1;
  if (film.flop) f.flops += 1;
  if (film.hit && film.budget >= 3) setFlag(state, 'blockbuster', true);
  if (f.boxTotal >= price(state, 1_000_000_000)) setFlag(state, 'film_milliarde', true);
  f.films.push(film);
  if (f.films.length > 60) f.films.shift();
  addStat(state, 'happiness', film.hit || fest ? 6 : film.flop ? -5 : 1);
  const crit = tr`Kritik ${r.critics}/100`;
  const money = film.streaming ? tr`läuft im Stream` : mikro ? tr`${crit}` : tr`${crit}, Einnahmen ${formatMoney(r.box, state)}`;
  const verdict = film.hit ? tr` Ein Hit!` : film.flop ? tr` Ein Flop.` : '';
  log(state, tr`${g.emoji} „${film.title}“ startet: ${mikro ? crit : money}.${verdict}${fest ? tr` ${fest.emoji} Preis beim ${fest.name}!` : ''}`, age);
  return gross;
}

/** Jahreslauf: Film veröffentlichen, Stufe anpassen. Gibt zusätzliches Brutto zurück (Gage, Beteiligung). */
function filmYear(state: GameState, rng: Rng, age: number): number {
  const f = peekFilm(state);
  if (!f || f.lastYear === age) return 0;
  f.lastYear = age;
  const released = !!f.current && f.current.startAge < age;
  let gross = release(state, f, rng, age);
  if (isDirector(state)) {
    const lvl = Math.max(1, filmLevel(f.rep));
    const j = life(state).job!;
    updateOwnJob(state, FILM.levels[lvl].title, price(state, FILM.levels[lvl].salary), lvl, j.employer);
    if (lvl === FILM.levels.length - 1) setFlag(state, 'starregie', true);
    gross += f.pending;
    f.pending = 0;
  } else if (f.pending > 0) {
    payProject(state, 'film', f.pending);
    f.pending = 0;
  }
  // Wer nicht dreht, wird vergessen.
  if (!released && !f.current) f.rep = Math.max(0, f.rep - 2);
  return gross;
}

registerOwnCareer(JOB, {
  year: (state, _content, rng, age) => filmYear(state, rng, age),
  promote: (state) => {
    const f = peekFilm(state);
    if (f) f.rep = clamp(f.rep + 5, 0, 100);
    return true;
  },
  reason: () => tr`Läuft über den Reiter ✨ Projekte → 🎬 Film.`,
});

registerYearHook((state, _content, rng, age) => {
  if (!state.character.alive) return;
  filmYear(state, rng, age);
});

// ---------------------------------------------------------------------------
// Anmeldung

function lastFilm(state: GameState): Film | undefined {
  const f = peekFilm(state);
  return f?.films[f.films.length - 1];
}

registerProjectKind({
  id: 'film',
  emoji: '🎬',
  name: tr`Film`,
  pitch: tr`Drehbuch, Besetzung, Festivals.`,
  minAge: FILM_MIN_AGE,
  order: 10,
  status: (s) => {
    const f = peekFilm(s);
    if (!f) return null;
    if (f.current) return tr`Dreh: ${f.current.title}`;
    return f.films.length === 1 ? tr`1 Film · Ruf ${f.rep}` : f.films.length ? tr`${f.films.length} Filme · Ruf ${f.rep}` : null;
  },
  active: (s) => !!peekFilm(s)?.current || isDirector(s),
  amount: (s) => {
    const f = peekFilm(s);
    return Math.max(price(s, 5_000), f?.current?.cost ?? lastFilm(s)?.cost ?? 0);
  },
  when: (s, key, v) => {
    const f = peekFilm(s);
    if (!f) return false;
    const last = lastFilm(s);
    switch (key) {
      case 'shooting': return !!f.current === !!v;
      case 'cast': return f.current?.cast === v;
      case 'minBudget': return (f.current?.budget ?? -1) >= Number(v);
      case 'maxBudget': return (f.current?.budget ?? 99) <= Number(v);
      case 'lastFlop': return !!last?.flop === !!v && !f.current && last?.startAge !== undefined && s.character.age - last.startAge <= 2;
      case 'lastHit': return !!last?.hit === !!v && !f.sequel && s.character.age - (last?.startAge ?? -9) <= 2;
      case 'minRep': return f.rep >= Number(v);
      default: return undefined;
    }
  },
  fill: (s, text) => text.replace(/\{titel\}/g, peekFilm(s)?.current?.title ?? tr`deinem Film`).replace(/\{letzter\}/g, lastFilm(s)?.title ?? tr`dein letzter Film`),
  fx: (s, key, v) => {
    const f = peekFilm(s);
    if (!f) return;
    const n = Number(v);
    switch (key) {
      case 'quality': if (f.current) f.current.qMod += n; return;
      case 'crowd': if (f.current) f.current.crowdMod += n; return;
      case 'rep': f.rep = clamp(f.rep + n, 0, 100); return;
      case 'image': f.rep = clamp(f.rep + Math.round(n / 2), 0, 100); return;
      case 'streaming': if (f.current) f.current.streaming = true; return;
      case 'sequel': f.sequel = lastFilm(s)?.title ?? null; return;
      default:
    }
  },
  moments: FILM.moments as unknown as ProjectMomentDef[],
});

registerFameSource((s) => {
  const f = peekFilm(s);
  if (!f || !f.films.length) return 0;
  const active = isDirector(s) ? 1 : 0.6;
  return Math.round((f.rep * 0.6 + f.hits * 3 + f.awards * 4) * active);
});
registerLifeCondition('film', (s, v) => {
  const f = peekFilm(s);
  if (typeof v === 'boolean') return (!!f && f.films.length > 0) === v;
  const w = v as { minRep?: number; director?: boolean };
  if (!f) return false;
  if (w.minRep !== undefined && f.rep < w.minRep) return false;
  if (w.director !== undefined && isDirector(s) !== w.director) return false;
  return true;
});

export function filmYearForTests(state: GameState, _content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => filmYear(next, rng, next.character.age));
  return next;
}
