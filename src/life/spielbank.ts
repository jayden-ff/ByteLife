import type { GameState, Rng } from '../core';
import { getCity, hasWorld, world as worldState } from '../world';
import casinoRaw from '../content/de/projects-casino.json';
import { book, registerFameSource, registerWealth, registerYearHook } from './hooks';
import { addLoot, justice, openCase } from './justice';
import { niceAmount, payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition } from './rules';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { cityFactor } from './zoo';
import { localize, tr } from '../i18n';

/*
 * Eigenes Casino (Reiter ✨ Projekte → 🎰 Casino). Daten: content/de/projects-casino.json.
 *
 * Modell (gerundet, bitte prüfen):
 * - Recht je Land (law): Konzession kaufbar, nur sehr teuer (monopol) oder verboten. Ohne Konzession bleibt nur das
 *   Hinterzimmer: keine Steuer, aber der Ertrag ist Schwarzgeld, und jedes Jahr kann die Polizei kommen.
 *   Eine Spielhalle braucht nur ein Zehntel der Konzession.
 * - Bruttospielertrag (Einsätze minus Gewinne) = Summe der Spiele × Ertrag je Spiel bei vollem Haus × Andrang.
 *   Andrang = Größe × Ruf (0,6 + Ruf/125) × Stadtgröße × Vielfalt (+4 % je weiterer Spielart, max. +20 %) ×
 *   Extras × Hausvorteil, höchstens 1,3.
 * - Kosten: Grundkosten, Personal je Tisch, Extras, Sicherheit (Anteil am Ertrag), Abgabe auf den Ertrag (tax),
 *   Verluste durch Falschspieler (3 % × Sicherheitsfaktor, schwankt). Gewinn nach 25 % Steuer aufs Konto.
 *   Bei gutem Betrieb ungefähr 5 bis 15 % Rendite, in Ländern mit niedriger Abgabe mehr.
 */

const CAS = localize(casinoRaw);
export type CasinoSize = (typeof CAS.sizes)[number] & { illegal?: boolean };
export type CasinoGame = (typeof CAS.games)[number] & { vip?: boolean };
export type CasinoExtra = (typeof CAS.extras)[number] & { vip?: number; spend?: number };
export const CASINO_DATA = CAS;
export const CASINO_MIN_AGE = 21;

export interface CasinoData {
  name: string;
  size: number;
  since: number;
  invested: number;
  rep: number;
  games: Record<string, number>;
  extras: string[];
  edge: string;
  security: string;
  protection: string;
  /** Mit Konzession (sonst Hinterzimmer oder ohne Erlaubnis). */
  licensed: boolean;
  /** Andrang-Bonus fürs nächste Jahr (Momente), verfällt. */
  boost: number;
  yieldMod: number;
  cheatMod: number;
  /** [Alter, Gäste, Bruttospielertrag, Gewinn] */
  years: [number, number, number, number][];
  strikes: number;
  ggrTotal: number;
}

interface Law {
  mode: 'lizenz' | 'monopol' | 'verboten';
  license: number;
  tax: number;
  info: string;
}

export function casinoLaw(state: GameState): Law {
  const law = (CAS.law as Record<string, Law>)[world.countryId(state)];
  return law ?? { mode: 'lizenz', license: 2_000_000, tax: 0.3, info: tr`Lizenz der Glücksspielaufsicht.` };
}

export function peekCasino(state: GameState): CasinoData | null {
  return ((state.extra.life as { casino?: CasinoData | null } | undefined)?.casino ?? null) as CasinoData | null;
}
function setCasino(state: GameState, c: CasinoData | null) {
  (life(state) as { casino?: CasinoData | null }).casino = c;
}
function gameDef(id: string): CasinoGame | undefined {
  return CAS.games.find((g) => g.id === id) as CasinoGame | undefined;
}
function extraDef(id: string): CasinoExtra | undefined {
  return CAS.extras.find((g) => g.id === id) as CasinoExtra | undefined;
}
const pick = <T extends { id: string }>(list: T[], id: string, fallback = 1) => list.find((x) => x.id === id) ?? list[fallback];
const price = (state: GameState, eur: number) => world.localPrice(state, eur);

export function floorUsed(c: CasinoData): number {
  return Object.entries(c.games).reduce((s, [id, n]) => s + (gameDef(id)?.units ?? 1) * n, 0);
}
export function floorSize(c: CasinoData): number {
  return CAS.sizes[c.size].floor;
}
export function tableCount(c: CasinoData): number {
  return Object.entries(c.games).reduce((s, [id, n]) => s + (id === 'automat' ? 0 : n), 0);
}
function sizeDef(c: CasinoData): CasinoSize {
  return CAS.sizes[c.size] as CasinoSize;
}

export interface CasinoForecast {
  guests: number;
  ggr: number;
  other: number;
  tax: number;
  costs: number;
  cheat: number;
  profit: number;
  traffic: number;
}

/** Erwartetes Jahr ohne Zufall (Anzeige). noise/cheatRoll für den echten Jahreslauf. */
export function casinoForecast(state: GameState, c: CasinoData, noise = 1, cheatRoll = 1): CasinoForecast {
  const size = sizeDef(c);
  const edge = pick(CAS.edges, c.edge);
  const sec = pick(CAS.security, c.security);
  const prot = pick(CAS.protection, c.protection, 0);
  const extras = c.extras.map(extraDef).filter((x): x is CasinoExtra => !!x);
  const kinds = Object.values(c.games).filter((n) => n > 0).length;
  const variety = 1 + Math.min(0.2, 0.04 * Math.max(0, kinds - 1));
  const traffic = Math.min(1.3, size.traffic * (0.6 + c.rep / 125) * cityFactor(state) * variety * (1 + extras.reduce((s, x) => s + x.traffic, 0) + c.boost) * edge.traffic);
  const vip = 1 + extras.reduce((s, x) => s + (x.vip ?? 0), 0) * 0.25;
  const raw = Object.entries(c.games).reduce((s, [id, n]) => {
    const g = gameDef(id);
    return s + (g ? g.yield * n * (g.vip ? vip : 1) : 0);
  }, 0);
  const ggr = Math.round(price(state, raw) * traffic * edge.yield * prot.yield * (1 + c.yieldMod) * noise);
  const other = Math.round(ggr * extras.reduce((s, x) => s + (x.spend ?? 0), 0));
  const law = casinoLaw(state);
  const tax = c.licensed ? Math.round(ggr * law.tax * (c.size === 1 ? 0.6 : 1)) : 0;
  const staffShare = size.illegal ? 0.5 : 1;
  const staff = Object.entries(c.games).reduce((s, [id, n]) => s + (gameDef(id)?.staff ?? 0) * n, 0) * staffShare;
  const costs = Math.round(price(state, size.fixed + staff + extras.reduce((s, x) => s + x.upkeep, 0)) + ggr * sec.cost);
  const cheat = Math.round(ggr * 0.03 * sec.cheat * (1 + c.cheatMod) * cheatRoll);
  const guests = Math.round(raw / 60 * traffic);
  return { guests, ggr, other, tax, costs, cheat, profit: ggr + other - tax - costs - cheat, traffic };
}

export function casinoValue(state: GameState, c: CasinoData): number {
  const size = sizeDef(c);
  const games = Object.entries(c.games).reduce((s, [id, n]) => s + (gameDef(id)?.cost ?? 0) * n, 0);
  const extras = c.extras.reduce((s, id) => s + (extraDef(id)?.cost ?? 0), 0);
  const recent = c.years.slice(-3);
  const avg = recent.length ? recent.reduce((s, y) => s + y[3], 0) / recent.length : 0;
  const license = c.licensed ? price(state, casinoLaw(state).license * (c.size === 1 ? 0.1 : 1)) * 0.5 : 0;
  return Math.round(price(state, size.cost * 0.6 + games * 0.4 + extras * 0.5) + license + Math.max(0, avg) * (size.illegal ? 1 : 4));
}

// ---------------------------------------------------------------------------
// Aktionen

export function casinoNameOptions(state: GameState): string[] {
  const city = hasWorld(state) ? getCity(worldState(state).cityId).name : tr`Stadt`;
  return CAS.names.map((n) => n.replace('{stadt}', city));
}

export interface CasinoSizeOption {
  size: CasinoSize;
  index: number;
  build: number;
  license: number;
  price: number;
  eligible: boolean;
  reason?: string;
}

export function casinoSizeOptions(state: GameState): CasinoSizeOption[] {
  const c = peekCasino(state);
  const law = casinoLaw(state);
  return (CAS.sizes as CasinoSize[]).map((size, index) => {
    const build = c ? Math.max(0, price(state, size.cost) - Math.round(price(state, CAS.sizes[c.size].cost) * 0.85)) : price(state, size.cost);
    // Konzession: Spielhalle ein Zehntel, Casino und Resort die volle. Wer schon eine hat, zahlt nur die Differenz.
    const full = (i: number) => ((CAS.sizes[i] as CasinoSize).illegal ? 0 : price(state, law.license * (i === 1 ? 0.1 : 1)));
    const owned = c?.licensed ? full(c.size) : 0;
    const license = Math.max(0, full(index) - owned);
    const cost = build + license;
    let reason: string | undefined;
    if (state.character.age < CASINO_MIN_AGE) reason = tr`ab ${CASINO_MIN_AGE}`;
    else if (c && index <= c.size) reason = tr`hast du schon`;
    else if (c && size.illegal) reason = tr`nicht als Ausbau`;
    else if (c && CAS.sizes[c.size].illegal && !size.illegal) reason = tr`erst schließen`;
    else if (!size.illegal && law.mode === 'verboten') reason = tr`hier verboten`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { size, index, build, license, price: cost, eligible: !reason, reason };
  });
}

export function openCasino(state: GameState, sizeIndex: number, name: string) {
  const opt = casinoSizeOptions(state)[sizeIndex];
  if (!opt) throw new Error('Diese Größe gibt es nicht.');
  if (peekCasino(state)) return { state, success: false, text: tr`Du hast schon ein Casino.` };
  if (hasFlag(state, 'inHaft')) return { state, success: false, text: tr`Nicht aus der Haft.` };
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  spend(next, 'casino', opt.price);
  const illegal = !!opt.size.illegal;
  const c: CasinoData = {
    name: name.trim() || casinoNameOptions(state)[0],
    size: sizeIndex,
    since: next.character.age,
    invested: opt.price,
    rep: 35,
    games: {},
    extras: [],
    edge: 'normal',
    security: 'solide',
    protection: 'aus',
    licensed: !illegal,
    boost: 0,
    yieldMod: 0,
    cheatMod: 0,
    years: [],
    strikes: 0,
    ggrTotal: 0,
  };
  setCasino(next, c);
  setFlag(next, illegal ? 'casino_illegal' : 'casino_besitzer', true);
  addStat(next, 'happiness', 5);
  const text = illegal
    ? tr`🚪 Hinter einer Bar stehen jetzt Spieltische: ${c.name}. Ohne Konzession. Pssst.`
    : tr`${opt.size.emoji} ${c.name} (${opt.size.name}) öffnet. Bau ${formatMoney(opt.build, next)}${opt.license ? tr`, Konzession ${formatMoney(opt.license, next)}` : ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function upgradeCasino(state: GameState, sizeIndex: number) {
  const opt = casinoSizeOptions(state)[sizeIndex];
  if (!peekCasino(state) || !opt) throw new Error('Kein Casino.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const c = peekCasino(next)!;
  spend(next, 'casino', opt.price);
  c.size = sizeIndex;
  c.invested += opt.price;
  c.licensed = true;
  if (sizeIndex === 3) setFlag(next, 'casino_resort', true);
  setFlag(next, 'casino_besitzer', true);
  const text = tr`${opt.size.emoji} ${c.name} wird zum ${opt.size.name} (${formatMoney(opt.price, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export interface CasinoGameOption {
  def: CasinoGame;
  count: number;
  price: number;
  eligible: boolean;
  reason?: string;
}

export function casinoGameOptions(state: GameState): CasinoGameOption[] {
  const c = peekCasino(state);
  if (!c) return [];
  const free = floorSize(c) - floorUsed(c);
  return (CAS.games as CasinoGame[]).map((def) => {
    const cost = price(state, def.cost);
    let reason: string | undefined;
    if (def.minSize > c.size) reason = tr`erst ab ${CAS.sizes[def.minSize].name}`;
    else if (def.units > free) reason = tr`kein Platz`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { def, count: c.games[def.id] ?? 0, price: cost, eligible: !reason, reason };
  });
}

export function addCasinoGame(state: GameState, id: string, n = 1) {
  const opt = casinoGameOptions(state).find((o) => o.def.id === id);
  if (!opt) throw new Error('Unbekanntes Spiel.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const c0 = peekCasino(state)!;
  const free = floorSize(c0) - floorUsed(c0);
  const count = Math.max(1, Math.min(n, Math.floor(free / opt.def.units), Math.floor(Math.max(0, state.character.money) / Math.max(1, opt.price))));
  const next = clone(state);
  const c = peekCasino(next)!;
  const cost = opt.price * count;
  spend(next, 'casino', cost);
  c.invested += cost;
  c.games[id] = (c.games[id] ?? 0) + count;
  const text = count > 1 ? tr`${opt.def.emoji} ${count} × ${opt.def.name} aufgestellt (${formatMoney(cost, next)}).` : tr`${opt.def.emoji} ${opt.def.name} aufgestellt (${formatMoney(cost, next)}).`;
  return { state: next, success: true, text };
}

export function removeCasinoGame(state: GameState, id: string) {
  const c0 = peekCasino(state);
  if (!c0 || !c0.games[id]) throw new Error('Dieses Spiel steht nicht im Casino.');
  const next = clone(state);
  const c = peekCasino(next)!;
  c.games[id] -= 1;
  if (c.games[id] <= 0) delete c.games[id];
  const back = Math.round(price(next, gameDef(id)?.cost ?? 0) * 0.3);
  next.character.money += back;
  return { state: next, success: true, text: tr`${gameDef(id)?.emoji ?? ''} Abgebaut, Verkauf ${formatMoney(back, next)}.` };
}

export interface CasinoExtraOption {
  def: CasinoExtra;
  built: boolean;
  price: number;
  eligible: boolean;
  reason?: string;
}

export function casinoExtraOptions(state: GameState): CasinoExtraOption[] {
  const c = peekCasino(state);
  if (!c) return [];
  return (CAS.extras as CasinoExtra[]).map((def) => {
    const built = c.extras.includes(def.id);
    const cost = price(state, def.cost);
    let reason: string | undefined;
    if (built) reason = tr`gebaut`;
    else if (def.minSize > c.size) reason = tr`erst ab ${CAS.sizes[def.minSize].name}`;
    else if (state.character.money < cost) reason = tr`zu teuer`;
    return { def, built, price: cost, eligible: !reason, reason };
  });
}

export function buildCasinoExtra(state: GameState, id: string) {
  const opt = casinoExtraOptions(state).find((o) => o.def.id === id);
  if (!opt) throw new Error('Unbekanntes Extra.');
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? '' };
  const next = clone(state);
  const c = peekCasino(next)!;
  spend(next, 'casino', opt.price);
  c.invested += opt.price;
  c.extras.push(id);
  const text = tr`${opt.def.emoji} ${opt.def.name} eröffnet (${formatMoney(opt.price, next)}).`;
  log(next, text);
  return { state: next, success: true, text };
}

export function setCasinoSetting(state: GameState, key: 'edge' | 'security' | 'protection', id: string) {
  const next = clone(state);
  const c = peekCasino(next);
  if (!c) throw new Error('Kein Casino.');
  const list = key === 'edge' ? CAS.edges : key === 'security' ? CAS.security : CAS.protection;
  const def = list.find((x) => x.id === id);
  if (!def) throw new Error('Unbekannte Einstellung.');
  c[key] = id;
  return { state: next, success: true, text: `${def.emoji} ${def.name}.` };
}

export function sellCasino(state: GameState) {
  const c0 = peekCasino(state);
  if (!c0) throw new Error('Kein Casino.');
  const next = clone(state);
  const value = casinoValue(next, c0);
  next.character.money += value;
  setCasino(next, null);
  const text = sizeDef(c0).illegal ? tr`🚪 Du baust die Tische ab und verkaufst sie unter der Hand für ${formatMoney(value, next)}.` : tr`🤝 ${c0.name} geht für ${formatMoney(value, next)} an einen neuen Betreiber.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Jahreslauf

function repTarget(c: CasinoData): number {
  const extras = c.extras.reduce((s, id) => s + (extraDef(id)?.rep ?? 0), 0);
  const kinds = Object.values(c.games).filter((n) => n > 0).length;
  return clamp(40 + Math.min(12, kinds * 2) + extras + pick(CAS.edges, c.edge).rep * 3 + pick(CAS.protection, c.protection, 0).rep * 2 - c.strikes * 6 - (floorUsed(c) ? 0 : 25) + (sizeDef(c).illegal ? -10 : 0), 0, 100);
}

function audit(state: GameState, c: CasinoData, severity: number): string {
  const good = (c.protection === 'an' ? 0.35 : 0) + (c.security === 'festung' ? 0.15 : c.security === 'solide' ? 0.08 : 0) + 0.45 - (severity - 1) * 0.2 - (hasFlag(state, 'casino_geldwaesche') ? 0.3 : 0);
  if (good >= 0.6) {
    c.rep = clamp(c.rep + 2, 0, 100);
    return tr`Ergebnis der Prüfung: keine Beanstandungen.`;
  }
  if (good >= 0.4) return tr`Ergebnis: ein paar Auflagen, nichts Ernstes.`;
  const fine = niceAmount(price(state, sizeDef(c).fixed * 0.15 * severity));
  state.character.money -= fine;
  book(state, 'casino', -fine);
  c.strikes += 1;
  c.rep = clamp(c.rep - 6, 0, 100);
  return tr`Bußgeld ${formatMoney(fine, state)}. Verwarnung ${c.strikes} von 3.`;
}

export function yearCasino(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const c = peekCasino(state);
  if (!c || !state.character.alive) return;
  const size = sizeDef(c);
  const f = casinoForecast(state, c, Math.exp(0.1 * gauss(rng)), 0.5 + rng.next());
  c.years.push([age, f.guests, f.ggr, f.profit]);
  if (c.years.length > 60) c.years.shift();
  c.ggrTotal += f.ggr;
  if (size.illegal) {
    // Ertrag des Hinterzimmers ist Schwarzgeld.
    if (f.profit > 0) {
      addLoot(state, f.profit);
      book(state, 'casino', f.profit);
    } else payProject(state, 'casino', f.profit);
    const j = justice(state);
    j.heat = clamp((j.heat ?? 0) + 4, 0, 100);
  } else payProject(state, 'casino', f.profit);
  c.rep = clamp(Math.round(c.rep + (repTarget(c) - c.rep) * 0.3), 0, 100);
  c.boost = Math.round(c.boost * 0.4 * 100) / 100;
  c.yieldMod = Math.round(c.yieldMod * 0.5 * 100) / 100;
  c.cheatMod = Math.round(c.cheatMod * 0.6 * 100) / 100;
  if (f.ggr >= price(state, 50_000_000)) setFlag(state, 'casino_mogul', true);
  addStat(state, 'happiness', f.profit >= 0 ? 1 : -2);
  const emoji = size.emoji;
  log(state, tr`${emoji} ${c.name}: Spielertrag ${formatMoney(f.ggr, state)}, ${f.profit >= 0 ? tr`Gewinn ${formatMoney(f.profit, state)}` : tr`Verlust ${formatMoney(-f.profit, state)}`}${f.tax ? tr` nach ${formatMoney(f.tax, state)} Spielbankabgabe` : ''}.`, age);
  // Hinterzimmer: Razzia ohne Vorwarnung möglich (die Momente geben eine Chance, vorher zu reagieren).
  if (size.illegal && rng.chance(0.12 + c.years.length * 0.02)) {
    openCase(state, content, rng, { crimeId: 'illegales_casino', title: tr`Illegales Glücksspiel`, emoji: '🎰', severity: 3, evidence: rng.int(35, 65) });
    setCasino(state, null);
    log(state, tr`🚨 Razzia! Die Polizei räumt das Hinterzimmer, beschlagnahmt die Tische und ermittelt gegen dich.`, age);
    return;
  }
  if (c.strikes >= 3) {
    const value = Math.round(casinoValue(state, c) * 0.5);
    state.character.money += value;
    setCasino(state, null);
    addStat(state, 'happiness', -10);
    log(state, tr`⛔ Nach drei Verwarnungen entzieht die Aufsicht ${c.name} die Konzession. Verkauf für ${formatMoney(value, state)}.`, age);
  }
}

// ---------------------------------------------------------------------------
// Anmeldung

registerProjectKind({
  id: 'casino',
  emoji: '🎰',
  name: tr`Casino`,
  pitch: tr`Spieltische, Hausvorteil, Konzession.`,
  minAge: CASINO_MIN_AGE,
  order: 50,
  status: (s) => {
    const c = peekCasino(s);
    return c ? tr`${c.name} · ${tableCount(c)} Tische` : null;
  },
  active: (s) => !!peekCasino(s),
  amount: (s) => {
    const c = peekCasino(s);
    if (!c) return 0;
    const last = c.years[c.years.length - 1];
    return Math.max(price(s, 20_000), (last?.[2] ?? casinoForecast(s, c).ggr) * 0.12);
  },
  when: (s, key, v) => {
    const c = peekCasino(s);
    if (!c) return false;
    switch (key) {
      case 'minSize': return c.size >= Number(v);
      case 'maxSize': return c.size <= Number(v);
      case 'game': return (c.games[String(v)] ?? 0) > 0;
      case 'tables': return tableCount(c) >= Number(v);
      case 'legal': return !sizeDef(c).illegal === !!v;
      case 'maxSecurity': return CAS.security.findIndex((x) => x.id === c.security) <= CAS.security.findIndex((x) => x.id === v);
      default: return undefined;
    }
  },
  fill: (s, text) => text.replace(/\{projekt\}/g, peekCasino(s)?.name ?? tr`deinem Casino`),
  fx: (s, key, v, rng, _amount) => {
    const c = peekCasino(s);
    if (!c) return;
    switch (key) {
      case 'rep': c.rep = clamp(c.rep + Number(v), 0, 100); return;
      case 'trafficNext': c.boost = clamp(c.boost + Number(v), -0.3, 0.4); return;
      case 'yieldNext': c.yieldMod = clamp(c.yieldMod + Number(v), -0.3, 0.3); return;
      case 'cheatNext': c.cheatMod = clamp(c.cheatMod + Number(v), -0.8, 1); return;
      case 'setSecurity': c.security = String(v); return;
      case 'audit': return `📋 ${audit(s, c, Number(v))}`;
      case 'close': {
        const back = Math.round(casinoValue(s, c) * 0.3);
        s.character.money += back;
        setCasino(s, null);
        void rng;
        return tr`Das Hinterzimmer ist Geschichte.`;
      }
      default:
    }
  },
  moments: CAS.moments as unknown as ProjectMomentDef[],
});

registerYearHook(yearCasino);
registerWealth((s) => {
  const c = peekCasino(s);
  return c ? casinoValue(s, c) : 0;
}, 'casino');
registerFameSource((s) => {
  const c = peekCasino(s);
  return c && !sizeDef(c).illegal ? Math.round(c.size * 7 + c.rep / 12) : 0;
});
registerLifeCondition('casino', (s, v) => {
  const c = peekCasino(s);
  if (typeof v === 'boolean') return !!c === v;
  const w = v as { minSize?: number; legal?: boolean };
  if (!c) return false;
  if (w.minSize !== undefined && c.size < w.minSize) return false;
  if (w.legal !== undefined && !sizeDef(c).illegal !== w.legal) return false;
  return true;
});

export function casinoYearForTests(state: GameState, content: LifeContent) {
  const next = clone(state);
  withRng(next, (rng) => yearCasino(next, content, rng, next.character.age));
  return next;
}
