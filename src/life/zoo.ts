import type { GameState, Rng } from '../core';
import { getCity, hasWorld, world as worldState } from '../world';
import zooRaw from '../content/de/projects-zoo.json';
import { registerFameSource, registerWealth, registerYearHook } from './hooks';
import { payProject, registerProjectKind, niceAmount, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { localize, numberLocale, tr } from '../i18n';

/*
 * Eigener Tierpark (Reiter ✨ Projekte → 🦁 Zoo). Daten: content/de/projects-zoo.json.
 *
 * Modell (gerundet, bitte prüfen):
 * - Größen von Streichelzoo bis Safaripark mit Platz (Gehege-Einheiten), Grundkosten, Pflegekosten je belegter Einheit,
 *   Bezugsbesuchern und Eintrittspreis. Gekauft wird bar, der Zoo zählt mit seinem Wert zum Vermögen.
 * - Zugkraft je Art: attraction × √(Anteil an der Gruppengröße) × (1 + 0,1·log2(mehr als die Gruppe)). Viele Arten
 *   ziehen mehr als viele Tiere einer Art. Füllung = Zugkraft / (0,8 × Platz, ab 25 Einheiten halb gezählt),
 *   Besucherfaktor = min(Füllung, 1,3)^0,75.
 * - Besucher = Bezug × Füllung × Ruf (0,6 + Ruf/125) × Stadtgröße × Attraktionen × Preis × Werbung × Zufall (±8 %).
 * - Umsatz = Besucher × Eintritt × (1 + Zusatzumsatz). Kosten = Grundkosten + Pfleger je Einheit + Futter/Tierarzt je Tier
 *   (beides mal Pflegestufe) + Unterhalt der Attraktionen. Gewinn nach 25 % Steuer aufs Konto, Verlust vom Konto.
 *   Bei gutem Betrieb etwa 6 bis 12 % Rendite auf das eingesetzte Geld, schlecht geführt deutlich Verlust.
 * - Wohl je Art strebt zu 62 + Pflegestufe − Anspruch + Platz − zu kleine Gruppe; Ruf strebt zum Wohl plus Vielfalt,
 *   Attraktionen und Artenschutz. Schlechtes Wohl: mehr Todesfälle, Kontrollen, Bußgelder, nach drei Verstößen Schließung.
 */

const ZOO = localize(zooRaw);
export type ZooSize = (typeof ZOO.sizes)[number];
export type ZooSpecies = (typeof ZOO.species)[number] & { threatened?: boolean };
export type ZooAttraction = (typeof ZOO.attractions)[number] & { space?: number; breed?: number };
export const ZOO_DATA = ZOO;
export const ZOO_MIN_AGE = 18;

export interface ZooAnimal {
  id: string;
  count: number;
  welfare: number;
}

export interface ZooData {
  name: string;
  size: number;
  since: number;
  /** Eingesetztes Geld (Kauf, Ausbau, Tiere, Attraktionen). */
  invested: number;
  rep: number;
  care: string;
  price: string;
  animals: ZooAnimal[];
  attractions: string[];
  /** Zusatzbesucher aus Momenten für das nächste Jahr (Anteil, verfällt). */
  boost: number;
  campaign: boolean;
  /** [Alter, Besucher, Umsatz, Gewinn] */
  years: [number, number, number, number][];
  bornLast: string[];
  births: number;
  visitorsTotal: number;
  strikes: number;
  peakAnimals: number;
  threatenedBred: number;
}

export function speciesDef(id: string): ZooSpecies | undefined {
  return ZOO.species.find((s) => s.id === id) as ZooSpecies | undefined;
}
function attractionDef(id: string): ZooAttraction | undefined {
  return ZOO.attractions.find((a) => a.id === id) as ZooAttraction | undefined;
}
function careDef(id: string) {
  return ZOO.care.find((c) => c.id === id) ?? ZOO.care[1];
}
function priceDef(id: string) {
  return ZOO.prices.find((c) => c.id === id) ?? ZOO.prices[1];
}

export function peekZoo(state: GameState): ZooData | null {
  return ((state.extra.life as { zoo?: ZooData | null } | undefined)?.zoo ?? null) as ZooData | null;
}

function setZoo(state: GameState, z: ZooData | null) {
  (life(state) as { zoo?: ZooData | null }).zoo = z;
}

const price = (state: GameState, eur: number) => world.localPrice(state, eur);

// ---------------------------------------------------------------------------
// Kennzahlen

export function usedSpace(z: ZooData): number {
  return z.animals.reduce((s, a) => s + (speciesDef(a.id)?.space ?? 1) * a.count, 0);
}
export function capacity(z: ZooData): number {
  return ZOO.sizes[z.size].space + z.attractions.reduce((s, id) => s + (attractionDef(id)?.space ?? 0), 0);
}
export function animalCount(z: ZooData): number {
  return z.animals.reduce((s, a) => s + a.count, 0);
}
function speciesPull(a: ZooAnimal): number {
  const d = speciesDef(a.id);
  if (!d || a.count <= 0) return 0;
  const share = Math.min(a.count, d.social) / d.social;
  const extra = a.count > d.social ? 1 + 0.1 * Math.log2(a.count / d.social) : 1;
  return d.attraction * Math.sqrt(share) * extra;
}
export function zooFill(z: ZooData): number {
  const pull = z.animals.reduce((s, a) => s + speciesPull(a), 0);
  // Große Anlagen brauchen nicht doppelt so viele Arten: ab 25 Einheiten zählt der Platz nur halb.
  const space = ZOO.sizes[z.size].space;
  return pull / (0.8 * (space <= 25 ? space : 25 + 0.5 * (space - 25)));
}
export function avgWelfare(z: ZooData): number {
  const n = animalCount(z);
  if (!n) return 60;
  return z.animals.reduce((s, a) => s + a.welfare * a.count, 0) / n;
}
/** Lage: Kleinstädte bringen weniger Besucher, Großstädte mehr (0,8 bis 1,25). */
export function cityFactor(state: GameState): number {
  if (!hasWorld(state)) return 1;
  const pop = getCity(worldState(state).cityId).population ?? 500_000;
  return clamp(Math.pow(pop / 500_000, 0.12), 0.8, 1.25);
}

export interface ZooForecast {
  visitors: number;
  revenue: number;
  costs: number;
  profit: number;
  fill: number;
  ticket: number;
}

/** Erwartetes Jahr ohne Zufall (für die Anzeige und die Simulation). */
export function zooForecast(state: GameState, z: ZooData, noise = 1): ZooForecast {
  const size = ZOO.sizes[z.size];
  const care = careDef(z.care);
  const pr = priceDef(z.price);
  const attr = z.attractions.map(attractionDef).filter((a): a is ZooAttraction => !!a);
  const fill = zooFill(z);
  const vf = Math.pow(Math.min(1.3, fill), 0.75);
  const rf = 0.6 + z.rep / 125;
  const visitors = Math.round(size.visitors * vf * rf * cityFactor(state) * (1 + attr.reduce((s, a) => s + a.visitors, 0)) * pr.visitors * (1 + z.boost + (z.campaign ? 0.12 : 0)) * noise);
  const ticket = price(state, ZOO.ticket * size.ticket) * pr.factor;
  const revenue = Math.round(visitors * ticket * (1 + ZOO.spend + attr.reduce((s, a) => s + a.spend, 0)));
  const used = usedSpace(z);
  const upkeep = z.animals.reduce((s, a) => s + (speciesDef(a.id)?.upkeep ?? 0) * a.count, 0);
  const costs = Math.round(price(state, size.fixed + (size.keeper * used + upkeep) * care.factor + attr.reduce((s, a) => s + a.upkeep, 0)) + (z.campaign ? campaignCost(state, z) : 0));
  return { visitors, revenue, costs, profit: revenue - costs, fill, ticket: Math.round(ticket) };
}

export function campaignCost(state: GameState, z: ZooData): number {
  return niceAmount(price(state, ZOO.sizes[z.size].visitors * ZOO.ticket * ZOO.sizes[z.size].ticket * 0.05));
}

/** Verkaufswert: Gelände und Bauten, Tiere, dazu ein Aufschlag für laufende Gewinne. */
export function zooValue(state: GameState, z: ZooData): number {
  const size = ZOO.sizes[z.size];
  const buildings = price(state, size.cost * 0.7 + z.attractions.reduce((s, id) => s + (attractionDef(id)?.cost ?? 0) * 0.6, 0));
  const animals = price(state, z.animals.reduce((s, a) => s + (speciesDef(a.id)?.cost ?? 0) * a.count * 0.6, 0));
  const recent = z.years.slice(-3);
  const avgProfit = recent.length ? recent.reduce((s, y) => s + y[3], 0) / recent.length : 0;
  return Math.round(buildings + animals + Math.max(0, avgProfit) * 4);
}

// ---------------------------------------------------------------------------
// Aktionen

export interface ZooSizeOption {
  size: ZooSize;
  index: number;
  price: number;
  eligible: boolean;
  reason?: string;
}

export function zooNameOptions(state: GameState): string[] {
  const city = hasWorld(state) ? getCity(worldState(state).cityId).name : tr`Stadt`;
  return ZOO.names.map((n) => n.replace('{stadt}', city).replace('{nachname}', state.character.lastName));
}

export function zooSizeOptions(state: GameState): ZooSizeOption[] {
  const z = peekZoo(state);
  return ZOO.sizes.map((size, index) => {
    const full = price(state, size.cost);
    const cost = z ? Math.max(0, full - Math.round(price(state, ZOO.sizes[z.size].cost) * 0.85)) : full;
    let reason: string | undefined;
    if (state.character.age < ZOO_MIN_AGE) reason = tr`ab ${ZOO_MIN_AGE}`;
    else if (z && index <= z.size) reason = tr`hast du schon`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { size, index, price: cost, eligible: !reason, reason };
  });
}

export function openZoo(state: GameState, sizeIndex: number, name: string) {
  const opt = zooSizeOptions(state)[sizeIndex];
  if (!opt) throw new Error('Diese Größe gibt es nicht.');
  if (peekZoo(state)) return { state, success: false, text: tr`Du hast schon einen Zoo.` };
  if (hasFlag(state, 'inHaft')) return { state, success: false, text: tr`Nicht aus der Haft.` };
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  spend(next, 'zoo', opt.price);
  const z: ZooData = {
    name: name.trim() || zooNameOptions(state)[0],
    size: sizeIndex,
    since: next.character.age,
    invested: opt.price,
    rep: 35,
    care: 'normal',
    price: 'normal',
    animals: [],
    attractions: [],
    boost: 0,
    campaign: false,
    years: [],
    bornLast: [],
    births: 0,
    visitorsTotal: 0,
    strikes: 0,
    peakAnimals: 0,
    threatenedBred: 0,
  };
  setZoo(next, z);
  setFlag(next, 'zoo_gruender', true);
  addStat(next, 'happiness', 6);
  const text = tr`${opt.size.emoji} Du eröffnest ${z.name} (${opt.size.name}) für ${formatMoney(opt.price, next)}. Jetzt fehlen nur noch Tiere.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function upgradeZoo(state: GameState, sizeIndex: number) {
  const z0 = peekZoo(state);
  const opt = zooSizeOptions(state)[sizeIndex];
  if (!z0 || !opt) throw new Error('Kein Zoo.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const z = peekZoo(next)!;
  spend(next, 'zoo', opt.price);
  z.size = sizeIndex;
  z.invested += opt.price;
  if (sizeIndex === 3) setFlag(next, 'zoo_safari', true);
  const text = tr`${opt.size.emoji} ${z.name} wächst zum ${opt.size.name}. Ausbau ${formatMoney(opt.price, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export interface SpeciesOption {
  def: ZooSpecies;
  owned: number;
  price: number;
  /** Tiere, die sinnvoll zusammen kommen (Gruppengröße, höchstens was passt). */
  group: number;
  eligible: boolean;
  reason?: string;
}

export function speciesOptions(state: GameState): SpeciesOption[] {
  const z = peekZoo(state);
  if (!z) return [];
  const free = capacity(z) - usedSpace(z);
  return (ZOO.species as ZooSpecies[]).map((def) => {
    const owned = z.animals.find((a) => a.id === def.id)?.count ?? 0;
    const group = Math.max(1, Math.min(def.social - owned, 2));
    const cost = price(state, def.cost);
    let reason: string | undefined;
    if (def.minSize > z.size) reason = tr`erst ab ${ZOO.sizes[def.minSize].name}`;
    else if (def.space > free + 1e-9) reason = tr`kein Platz`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { def, owned, price: cost, group, eligible: !reason, reason };
  });
}

export function buyAnimals(state: GameState, speciesId: string, n = 1) {
  const z0 = peekZoo(state);
  const def = speciesDef(speciesId);
  if (!z0 || !def) throw new Error('Kein Zoo oder unbekanntes Tier.');
  const free = capacity(z0) - usedSpace(z0);
  const fit = Math.max(0, Math.floor((free + 1e-9) / def.space));
  const count = Math.min(n, fit);
  if (def.minSize > z0.size) return { state, success: false, text: tr`Dafür ist dein Zoo zu klein.` };
  if (count <= 0) return { state, success: false, text: tr`Dafür fehlt der Platz. Baue aus oder gib Tiere ab.` };
  const cost = price(state, def.cost) * count;
  if (state.character.money < cost) return { state, success: false, text: tr`So viel Geld hast du nicht.` };
  const next = clone(state);
  const z = peekZoo(next)!;
  spend(next, 'zoo', cost);
  z.invested += cost;
  const a = z.animals.find((x) => x.id === def.id);
  if (a) a.count += count;
  else z.animals.push({ id: def.id, count, welfare: 60 });
  z.peakAnimals = Math.max(z.peakAnimals, animalCount(z));
  const text = count === 1 ? tr`${def.emoji} Ein ${def.name} zieht in ${z.name} ein (${formatMoney(cost, next)}).` : tr`${def.emoji} ${count} × ${def.name} ziehen in ${z.name} ein (${formatMoney(cost, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function giveAwayAnimals(state: GameState, speciesId: string, n = 1) {
  const z0 = peekZoo(state);
  const def = speciesDef(speciesId);
  const a0 = z0?.animals.find((x) => x.id === speciesId);
  if (!z0 || !def || !a0) throw new Error('Dieses Tier hast du nicht.');
  const next = clone(state);
  const z = peekZoo(next)!;
  const a = z.animals.find((x) => x.id === speciesId)!;
  const count = Math.min(n, a.count);
  a.count -= count;
  if (a.count <= 0) z.animals = z.animals.filter((x) => x.count > 0);
  const back = Math.round(price(next, def.cost) * 0.45 * count);
  next.character.money += back;
  const text = tr`${def.emoji} ${count} × ${def.name} gehen an einen anderen Zoo. Du bekommst ${formatMoney(back, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export interface AttractionOption {
  def: ZooAttraction;
  built: boolean;
  price: number;
  eligible: boolean;
  reason?: string;
}

export function attractionOptions(state: GameState): AttractionOption[] {
  const z = peekZoo(state);
  if (!z) return [];
  return (ZOO.attractions as ZooAttraction[]).map((def) => {
    const built = z.attractions.includes(def.id);
    const cost = price(state, def.cost);
    let reason: string | undefined;
    if (built) reason = tr`gebaut`;
    else if (def.minSize > z.size) reason = tr`erst ab ${ZOO.sizes[def.minSize].name}`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { def, built, price: cost, eligible: !reason, reason };
  });
}

export function buildAttraction(state: GameState, id: string) {
  const opt = attractionOptions(state).find((o) => o.def.id === id);
  if (!opt) throw new Error('Unbekannte Attraktion.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const z = peekZoo(next)!;
  spend(next, 'zoo', opt.price);
  z.invested += opt.price;
  z.attractions.push(id);
  const text = tr`${opt.def.emoji} ${opt.def.name} eröffnet (${formatMoney(opt.price, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function setZooCare(state: GameState, care: string) {
  const next = clone(state);
  const z = peekZoo(next);
  if (!z) throw new Error('Kein Zoo.');
  z.care = careDef(care).id;
  return { state: next, success: true, text: tr`${careDef(care).emoji} Pflege: ${careDef(care).name}.` };
}

export function setZooPrice(state: GameState, p: string) {
  const next = clone(state);
  const z = peekZoo(next);
  if (!z) throw new Error('Kein Zoo.');
  z.price = priceDef(p).id;
  return { state: next, success: true, text: tr`${priceDef(p).emoji} Eintritt: ${priceDef(p).name}.` };
}

export function zooCampaign(state: GameState) {
  const z0 = peekZoo(state);
  if (!z0) throw new Error('Kein Zoo.');
  if (z0.campaign) return { state, success: false, text: tr`Die Kampagne läuft schon.` };
  const cost = campaignCost(state, z0);
  if (state.character.money < cost) return { state, success: false, text: tr`So viel Geld hast du nicht.` };
  const next = clone(state);
  const z = peekZoo(next)!;
  z.campaign = true;
  const text = tr`📣 Plakate, Radiospots, Gutscheine: Die Werbekampagne für ${z.name} läuft dieses Jahr (${formatMoney(cost, next)}, wird mit dem Jahresergebnis verrechnet).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function sellZoo(state: GameState) {
  const z0 = peekZoo(state);
  if (!z0) throw new Error('Kein Zoo.');
  const next = clone(state);
  const value = zooValue(next, z0);
  next.character.money += value;
  setZoo(next, null);
  const text = tr`🤝 Du verkaufst ${z0.name} für ${formatMoney(value, next)}. Die Tiere bleiben in guten Händen.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Jahreslauf

function yearAnimals(state: GameState, z: ZooData, rng: Rng): { born: string[]; died: string[] } {
  const care = careDef(z.care);
  const crowded = usedSpace(z) > capacity(z) * 0.92;
  const conservation = z.attractions.includes('artenschutz');
  const born: string[] = [];
  const died: string[] = [];
  for (const a of z.animals) {
    const d = speciesDef(a.id);
    if (!d) continue;
    const vorbild = care.id === 'vorbildlich';
    const target = clamp(
      62 + care.welfare - Math.max(0, d.care - 2) * (vorbild ? 2 : 5) - (crowded ? 10 : 0) - (a.count < d.social ? 14 * (1 - a.count / d.social) : 0) + (conservation && d.threatened ? 5 : 0),
      5,
      98,
    );
    a.welfare = clamp(Math.round(a.welfare + (target - a.welfare) * 0.45 + 3 * gauss(rng)), 0, 100);
    // Sterben: Alter und schlechtes Wohl
    const pDie = 0.8 / d.life + (a.welfare < 40 ? (40 - a.welfare) / 400 : 0);
    let deaths = 0;
    for (let i = 0; i < a.count; i++) if (rng.chance(pDie)) deaths++;
    if (deaths > 0) {
      a.count -= deaths;
      died.push(d.id);
    }
    // Nachwuchs
    if (a.count >= 2 && a.welfare >= 45) {
      const pairs = Math.max(1, Math.floor(a.count / 2));
      const p = d.breed * (a.welfare / 80) * (conservation ? 1 + 0.4 : 1);
      let kids = 0;
      for (let i = 0; i < Math.min(pairs, 3); i++) if (rng.chance(Math.min(0.9, p))) kids += rng.int(d.litter[0], d.litter[1]);
      if (kids > 0) {
        const free = capacity(z) - usedSpace(z);
        const fit = Math.max(0, Math.floor((free + 1e-9) / d.space));
        const keep = Math.min(kids, fit);
        a.count += keep;
        z.births += kids;
        if (d.threatened) z.threatenedBred += kids;
        if (kids > keep) {
          const back = Math.round(price(state, d.cost) * 0.3 * (kids - keep));
          state.character.money += back;
        }
        born.push(d.id);
      }
    }
  }
  z.animals = z.animals.filter((a) => a.count > 0);
  z.peakAnimals = Math.max(z.peakAnimals, animalCount(z));
  return { born, died };
}

function repTarget(z: ZooData): number {
  const species = z.animals.length;
  const attr = z.attractions.reduce((s, id) => s + (attractionDef(id)?.rep ?? 0), 0);
  const threatened = z.animals.filter((a) => speciesDef(a.id)?.threatened && a.count >= 2).length;
  return clamp(avgWelfare(z) * 0.62 + Math.min(14, species) + attr + Math.min(10, threatened * 2) + priceDef(z.price).rep - (z.animals.length ? 0 : 20), 0, 100);
}

/** Kontrolle durch das Veterinäramt (Moment oder von selbst bei schlechtem Wohl). severity 0,5 bis 1,6. */
function inspect(state: GameState, z: ZooData, severity: number): string {
  const w = avgWelfare(z) - (severity - 1) * 10;
  if (w >= 66) {
    z.rep = clamp(z.rep + 3, 0, 100);
    return tr`Ergebnis der Kontrolle: vorbildlich.`;
  }
  if (w >= 50) return tr`Ergebnis: kleinere Auflagen, nichts Ernstes.`;
  const fine = niceAmount(price(state, ZOO.sizes[z.size].fixed * 0.06 * severity));
  state.character.money -= fine;
  z.strikes += 1;
  z.rep = clamp(z.rep - 8, 0, 100);
  if (w < 35) {
    const worst = [...z.animals].sort((a, b) => a.welfare - b.welfare)[0];
    if (worst) {
      const d = speciesDef(worst.id);
      z.animals = z.animals.filter((a) => a !== worst);
      return tr`Bußgeld ${formatMoney(fine, state)}. Das Amt beschlagnahmt die ${d?.name ?? ''}. Verwarnung ${z.strikes} von 3.`;
    }
  }
  return tr`Bußgeld ${formatMoney(fine, state)}. Verwarnung ${z.strikes} von 3.`;
}

function closeByAuthority(state: GameState, z: ZooData, age: number) {
  const value = Math.round(zooValue(state, z) * 0.6);
  state.character.money += value;
  setZoo(state, null);
  setFlag(state, 'zoo_geschlossen', true);
  addStat(state, 'happiness', -12);
  log(state, tr`⛔ Nach drei Verstößen entzieht das Amt ${z.name} die Erlaubnis. Die Tiere werden verteilt, das Gelände wird für ${formatMoney(value, state)} verkauft.`, age);
}

export function yearZoo(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const z = peekZoo(state);
  if (!z || !state.character.alive) return;
  const { born, died } = yearAnimals(state, z, rng);
  z.bornLast = born;
  const f = zooForecast(state, z, Math.exp(0.08 * gauss(rng)));
  z.visitorsTotal += f.visitors;
  z.years.push([age, f.visitors, f.revenue, f.profit]);
  if (z.years.length > 60) z.years.shift();
  payProject(state, 'zoo', f.profit);
  z.rep = clamp(Math.round(z.rep + (repTarget(z) - z.rep) * 0.3), 0, 100);
  z.boost = Math.round(z.boost * 0.4 * 100) / 100;
  z.campaign = false;
  if (z.threatenedBred > 0) setFlag(state, 'artenschutz', true);
  if (z.animals.length >= 20) setFlag(state, 'zoo_vielfalt', true);
  addStat(state, 'happiness', f.profit >= 0 ? 1 : -2);
  const parts = [tr`🦁 ${z.name}: ${f.visitors.toLocaleString(numberLocale())} Besucher, ${f.profit >= 0 ? tr`Gewinn ${formatMoney(f.profit, state)}` : tr`Verlust ${formatMoney(-f.profit, state)}`}`];
  if (born.length) parts.push(tr`Nachwuchs bei ${born.map((id) => speciesDef(id)?.emoji ?? '').join('')}`);
  if (died.length) parts.push(tr`Abschied von ${died.map((id) => speciesDef(id)?.emoji ?? '').join('')}`);
  log(state, `${parts.join(', ')}.`, age);
  // Schlechtes Wohl ruft das Amt auch ohne Anzeige.
  if (avgWelfare(z) < 45 && animalCount(z) > 0 && rng.chance(0.3)) log(state, `📋 ${inspect(state, z, 1.2)}`, age);
  if (z.strikes >= 3) closeByAuthority(state, z, age);
}

// ---------------------------------------------------------------------------
// Anmeldung: Projekt, Momente, Vermögen, Ruhm, Umzug

function pickOwned(z: ZooData, rng: Rng, filter: (d: ZooSpecies, a: ZooAnimal) => boolean): ZooAnimal | undefined {
  const list = z.animals.filter((a) => {
    const d = speciesDef(a.id);
    return !!d && filter(d, a);
  });
  return list.length ? rng.pick(list) : undefined;
}

function offerSpecies(z: ZooData): ZooSpecies[] {
  const free = capacity(z) - usedSpace(z);
  return (ZOO.species as ZooSpecies[]).filter((d) => d.minSize <= z.size && !z.animals.some((a) => a.id === d.id) && d.space * 2 <= free && d.attraction >= 2);
}

registerProjectKind({
  id: 'zoo',
  emoji: '🦁',
  name: tr`Zoo`,
  pitch: tr`Eigener Tierpark: Gehege, Tiere, Besucher.`,
  minAge: ZOO_MIN_AGE,
  order: 40,
  status: (s) => {
    const z = peekZoo(s);
    return z ? tr`${z.name} · ${animalCount(z)} Tiere` : null;
  },
  active: (s) => !!peekZoo(s),
  amount: (s) => {
    const z = peekZoo(s);
    if (!z) return 0;
    const last = z.years[z.years.length - 1];
    return Math.max(price(s, 15_000), (last?.[2] ?? zooForecast(s, z).revenue) * 0.1);
  },
  when: (s, key, v) => {
    const z = peekZoo(s);
    if (!z) return false;
    switch (key) {
      case 'danger': return z.animals.some((a) => (speciesDef(a.id)?.danger ?? 0) >= Number(v));
      case 'births': return z.bornLast.length > 0 === !!v;
      case 'maxWelfare': return animalCount(z) > 0 && avgWelfare(z) <= Number(v);
      case 'minVisitors': return (z.years[z.years.length - 1]?.[1] ?? 0) >= Number(v);
      case 'offer': return offerSpecies(z).length > 0 === !!v;
      case 'animals': return animalCount(z) >= Number(v);
      case 'minRep': return z.rep >= Number(v);
      case 'minSize': return z.size >= Number(v);
      case 'threatened': return z.animals.some((a) => speciesDef(a.id)?.threatened && a.count >= 2) === !!v;
      case 'care': return (v as string[]).includes(z.care);
      default: return undefined;
    }
  },
  context: (s, def: ProjectMomentDef, rng): Record<string, string> => {
    const z = peekZoo(s);
    if (!z) return {};
    const w = def.when ?? {};
    let a: ZooAnimal | undefined;
    if (w.danger !== undefined) a = pickOwned(z, rng, (d) => d.danger >= Number(w.danger));
    else if (w.births) a = pickOwned(z, rng, (d) => z.bornLast.includes(d.id));
    else if (w.threatened) a = pickOwned(z, rng, (d, x) => !!d.threatened && x.count >= 2);
    a ??= pickOwned(z, rng, () => true);
    const offers = offerSpecies(z);
    const offer = offers.length ? rng.pick(offers) : undefined;
    return { tier: a?.id ?? '', angebot: offer?.id ?? '' };
  },
  fill: (s, text, data) => {
    const z = peekZoo(s);
    const t = speciesDef(String(data.tier ?? ''));
    const o = speciesDef(String(data.angebot ?? ''));
    return text
      .replace(/\{projekt\}/g, z?.name ?? tr`deinem Zoo`)
      .replace(/\{tier\}/g, t ? `${t.emoji} ${t.name}` : tr`Tier`)
      .replace(/\{angebot\}/g, o ? `${o.emoji} ${o.name}` : tr`seltenes Tier`);
  },
  fx: (s, key, v, _rng, _amount, data) => {
    const z = peekZoo(s);
    if (!z) return;
    switch (key) {
      case 'rep': z.rep = clamp(z.rep + Number(v), 0, 100); return;
      case 'visitors': z.boost = clamp(z.boost + Number(v), -0.3, 0.5); return;
      case 'welfare': for (const a of z.animals) a.welfare = clamp(a.welfare + Number(v), 0, 100); return;
      case 'setCare': z.care = String(v); return;
      case 'loseAnimal': {
        const id = String(data.tier ?? '');
        const a = z.animals.find((x) => x.id === id) ?? z.animals[0];
        if (!a) return;
        a.count = Math.max(0, a.count - Number(v));
        z.animals = z.animals.filter((x) => x.count > 0);
        return;
      }
      case 'gainOffer': {
        const d = speciesDef(String(data.angebot ?? ''));
        if (!d) return;
        const n = d.social >= 2 ? 2 : 1;
        const a = z.animals.find((x) => x.id === d.id);
        if (a) a.count += n;
        else z.animals.push({ id: d.id, count: n, welfare: 55 });
        z.peakAnimals = Math.max(z.peakAnimals, animalCount(z));
        return;
      }
      case 'inspect': return `📋 ${inspect(s, z, Number(v))}`;
      default:
    }
  },
  moments: ZOO.moments as unknown as ProjectMomentDef[],
});

registerYearHook(yearZoo);
registerWealth((s) => {
  const z = peekZoo(s);
  return z ? zooValue(s, z) : 0;
}, 'zoo');
registerFameSource((s) => {
  const z = peekZoo(s);
  return z ? Math.round(z.size * 6 + z.rep / 10) : 0;
});
registerLifeCondition('zoo', (s, v) => {
  const z = peekZoo(s);
  if (typeof v === 'boolean') return !!z === v;
  const w = v as { minAnimals?: number; minRep?: number; size?: number };
  if (!z) return false;
  if (w.minAnimals !== undefined && animalCount(z) < w.minAnimals) return false;
  if (w.minRep !== undefined && z.rep < w.minRep) return false;
  if (w.size !== undefined && z.size < w.size) return false;
  return true;
});

export function _zooForTests(state: GameState, fn: (z: ZooData) => void) {
  const next = clone(state);
  const z = peekZoo(next);
  if (z) fn(z);
  return next;
}
export function zooYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearZoo(next, content, rng, next.character.age));
  return next;
}
