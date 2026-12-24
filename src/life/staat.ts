import type { GameState, Rng } from '../core';
import { WORLD } from '../world';
import raw from '../content/de/projects-staat.json';
import { fameScore } from './hooks';
import { peekLuxury } from './luxus';
import { livingPets, petViews } from './haustiere';
import { kroneRank } from './krone';
import { formatLifeText, isLost, living, partnerOf, people, personAge, playerGender, roleLabel, type Gender, type Person } from './people';
import { politics } from './politics';
import { niceAmount, type ProjectMomentDef } from './projects';
import { seededRng } from './tenants';
import type { LifeData } from './types';
import { clamp, formatMoney, hash, life } from './util';
import { world } from './world';
import { localize, numberLocale, tr } from '../i18n';

/*
 * Eigener Staat (Reiter Projekte → Staat): Zustand, Gebiete, Gesetze, Kabinett und die Vorschau aufs nächste Jahr.
 * Handlungen stehen in staat-aktionen.ts, Jahreslauf, Krisen und Anmeldungen in staat-jahr.ts. Daten: content/de/projects-staat.json.
 *
 * Modell (alle Beträge in deutschen Euro, umgerechnet mit localPrice):
 * - Einwohner: Zuzug = (2 + Einwohner × 8 %) × Reiz × freier Platz, Wegzug = Einwohner × (16 % − Stimmung / 700).
 * - Stimmung geht jedes Jahr 35 % auf ihr Ziel zu: 50 + Staatsform + Gesetze und Bauten (abnehmend, höchstens etwa +40)
 *   + Festministerium − Steuern − Enge − Streit mit Nachbarn − Unruhe.
 * - Anerkennung wächst mit Gesetzen, Botschaften, Außenministerium, Ruhm, guten Nachbarn und Größe. Je mehr Staaten
 *   euch schon kennen, desto schneller geht es. Grenze je Gebiet: Garten 12, Festung 70, Insel 193.
 * - Staatskasse: Steuern, Gäste, Gesetze und Handel gegen Verwaltung und Bauten. Sie zählt nicht zum Vermögen. Dein Gehalt
 *   läuft wie ein Projektgewinn (25 % Steuer). Ist sie leer, geht dein Erspartes drauf, aber nie ins Minus.
 * - Unruhe statt begrenzter Züge: Jede Änderung macht Unruhe. Ab 30 kann sofort jemand vor der Tür stehen.
 */

export interface Flagge { m: string; c: string[]; e: string }
export interface Gebiet { id: string; emoji: string; name: string; desc: string; preis: number; platz: number; tour: number; max: number; reiz: number }
export interface Staatsform { id: string; emoji: string; name: string; amt: [string, string]; desc: string; mood: number; recog: number; tour: number; rel: number; beute?: number }
/** Folgen, die Gesetze, Bauten und Bewerber gemeinsam haben. */
interface Wirkung { mood?: number; tour?: number; reiz?: number; recog?: number; rel?: number; heimat?: number; steuer?: number; kopf?: number; fix?: number; jeStaat?: number; jeKopf?: number; abwehr?: number; glueck?: number }
export interface Gesetz extends Wirkung { id: string; gruppe: string; emoji: string; name: string; desc: string; abStaaten?: number; nicht?: string[] }
export interface GesetzWer { id: string; text: string; anteil: number; tourist?: boolean; mood?: number; rel?: number; mal?: number; quatsch?: boolean; du?: boolean }
export interface GesetzTat { id: string; text: string; gut: number; oft: number }
export interface GesetzFolge { id: string; text: string; art: 'strafe' | 'lohn'; geld?: number; mood?: number; tour?: number; recog?: number; hart?: boolean; bilanz: string }
export interface NachbarDef { id: string; emoji: string; name: string; chef: string; desc: string; laune: number; macht: number; flagge: Flagge; mag: string[]; hasst: string[]; kalt: string; warm: string }
export interface Ministerium { id: string; emoji: string; name: string; amt: [string, string]; desc: string }
export interface Bau extends Wirkung { id: string; emoji: string; name: string; desc: string; preis: number; unterhalt: number; platz?: number; max: number; relEinmal?: number; ertrag?: number; gebiete?: string[]; x?: number; y?: number }
export type BewerberFx = { mood?: number; kasse?: number; leute?: number; recog?: number; tour?: number; abwehr?: number; heimat?: number; rel?: number; unruhe?: number };
export interface BewerberDef { id: string; emoji: string; beruf: [string, string]; text: string; fx: BewerberFx; haken: { chance: number; text: string; fx: BewerberFx } }

export const STAAT = localize(raw, ['c']) as unknown as {
  gebiete: Gebiet[]; formen: Staatsform[]; gesetze: Gesetz[]; wer: GesetzWer[]; tat: GesetzTat[]; folge: GesetzFolge[];
  nachbarn: NachbarDef[]; ministerien: Ministerium[]; bauten: Bau[]; bewerber: BewerberDef[]; sprueche: { id: string; text: string }[];
  moments: ProjectMomentDef[]; scenes: unknown[];
};
export const STAAT_SCENES = STAAT.scenes;
export const STAAT_MIN_AGE = 18;
export const UNO_AB = 97;
export const ALLE_STAATEN = 193;

export const STEUERN = [
  { id: 'nix', satz: 0, mood: 10 },
  { id: 'wenig', satz: 0.1, mood: 3 },
  { id: 'normal', satz: 0.25, mood: -4 },
  { id: 'viel', satz: 0.45, mood: -18 },
] as const;
export const LOEHNE = [
  { id: 'nix', anteil: 0, mood: 2 },
  { id: 'beamt', anteil: 0.1, mood: 0 },
  { id: 'fuerst', anteil: 0.35, mood: -3 },
  { id: 'alles', anteil: 0.8, mood: -12 },
] as const;

export interface EigenesGesetz { w: string; t: string; f: string; nr: number }
export interface Nachbar { id: string; rel: number; /** 0 friedlich, 1 beleidigt, 2 Boykott, 3 Blockade, 4 Krieg */ zoff: number; handel?: boolean; anerkannt?: boolean }
export interface StegGast { uid: number; id: string; name: string; g: Gender }

export interface StaatData {
  name: string;
  /** Alter bei der Gründung. */
  since: number;
  form: string;
  land: string;
  flag: Flagge;
  /** Id des Wahlspruchs (sprueche). */
  motto: string;
  pop: number;
  startPop: number;
  mood: number;
  /** Staaten, die euch anerkennen (mit Nachkommastellen). */
  recog: number;
  kasse: number;
  tax: string;
  lohn: string;
  laws: string[];
  own: EigenesGesetz[];
  nr: number;
  builds: Record<string, number>;
  /** Ministerium → Person-Id oder "pet:<id>". */
  cabinet: Record<string, string>;
  nb: Nachbar[];
  heimat: number;
  heimatAnerkannt?: boolean;
  unruhe: number;
  abwehr: number;
  steg: StegGast[];
  haken: { id: string; name: string; ab: number }[];
  /** [Alter, Einwohner, Staaten, Überschuss] */
  years: [number, number, number, number][];
  /** Rückenwind bei den Gästen, verblasst. */
  tourSchub: number;
  ruhm: number;
  /** Wert der eingebrachten Privatinsel, kommt nur bei freiwilliger Auflösung zurück. */
  inselWert?: number;
  /** Du bist Bürger/in des eigenen Landes und zahlst dort Steuern. */
  wohnsitz?: boolean;
  nextWahl?: number;
  nextId: number;
  /** Fällige Krisen fürs nächste Jahr (Moment-Ids). */
  faellig: string[];
  /** Wie oft etwas dieses Jahr schon passiert ist, z. B. geschenk:ostrien (wirkt dann schwächer). */
  heuer: Record<string, number>;
  siege: number;
  uno?: boolean;
  /** Was letztes Jahr los war, für die Ansicht. */
  news: string[];
}
export type StaatEnde = 'gestuerzt' | 'abgedankt' | 'abgewaehlt' | 'aufgeloest' | 'verwaist';
export interface StaatAkte { name: string; from: number; to: number; ende: StaatEnde; form: string; land: string; flag: Flagge; pop: number; recog: number; uno?: boolean }
export interface StaatHaus { jetzt?: StaatData | null; /** Läuft ohne dich weiter und kann dich zurückrufen. */ alt?: StaatData; chronik: StaatAkte[] }

const haus = (state: GameState): StaatHaus | undefined => (state.extra.life as LifeData | undefined)?.staat;
export const peekStaat = (state: GameState): StaatData | null => haus(state)?.jetzt ?? null;
export const staatChronik = (state: GameState): StaatAkte[] => haus(state)?.chronik ?? [];
export const staatAlt = (state: GameState): StaatData | undefined => haus(state)?.alt;
export function staatHaus(state: GameState): StaatHaus {
  return (life(state).staat ??= { chronik: [] });
}

const by = <T extends { id: string }>(list: readonly T[], id: string): T => list.find((x) => x.id === id) ?? list[0];
export const gebietOf = (st: Pick<StaatData, 'land'>) => by(STAAT.gebiete, st.land);
export const formOf = (st: Pick<StaatData, 'form'>) => by(STAAT.formen, st.form);
export const nachbarDef = (id: string) => by(STAAT.nachbarn, id);
export const steuerOf = (st: StaatData) => STEUERN.find((x) => x.id === st.tax) ?? STEUERN[1];
export const lohnOf = (st: StaatData) => LOEHNE.find((x) => x.id === st.lohn) ?? LOEHNE[0];
export const spruch = (id: string) => by(STAAT.sprueche, id).text;
export const eur = (state: GameState, v: number) => Math.round(world.localPrice(state, v));
export const zahl = (n: number) => Math.round(n).toLocaleString(numberLocale());
/** Amtsbezeichnung der Figur, z. B. „Präsidentin“. */
export const staatsAmt = (state: GameState, st: Pick<StaatData, 'form'>) => formOf(st).amt[playerGender(state) === 'f' ? 0 : 1];
export const heimatName = (state: GameState) => WORLD.countries.find((c) => c.id === world.countryId(state))?.name ?? tr`die alte Heimat`;
export const zoffName = (z: number) => [tr`friedlich`, tr`beleidigt`, tr`Boykott`, tr`Blockade`, tr`Krieg`][clamp(z, 0, 4)];

/** Führt die Figur gerade das Land, aus dem der Staat herausgelöst ist? Dann kann sie sich selbst anerkennen. */
export function imAmt(state: GameState): boolean {
  const o = politics(state)?.office?.id;
  return o === 'regierungschef' || o === 'praesident' || kroneRank(state) === 'herrscher';
}

// ---------------------------------------------------------------------------
// Name und Flagge

/** Namensvorschläge aus Name und Wohnort. Alle ohne Artikel, damit sie in jeden Satz passen. */
export function staatNamen(state: GameState): string[] {
  const { firstName: f, lastName: n } = state.character;
  const stamm = f.replace(/[aeiouy]+$/i, '') || f;
  const stadt = life(state).city;
  return [`${n}land`, `${stamm}ien`, ...(stadt ? [tr`Neu-${stadt}`] : []), `Sankt ${f}`, `${stamm}istan`, `Kap ${n}`, tr`Klein-${heimatName(state)}`, tr`Montagsland`, tr`Feierabendien`, `Utopia Light`];
}

export const FLAGGEN = ['quer3', 'hoch3', 'quer2', 'kreuz', 'schraeg', 'keil', 'halb', 'ringe', 'wellen', 'schach'];
export const EMBLEME = ['', 'star', 'crown', 'anchor', 'sun', 'moon', 'fish', 'bird', 'tree', 'heart', 'mountain', 'skull', 'gem', 'cat', 'snail'];
export const FARBEN = ['b3322c', 'e2752d', 'e3b23c', '4f8a4c', '2a7f86', '2f5fa5', '6a4796', 'c9668a', '7a5236', '1d2129', 'f6f1e3'];

export function zufallsFlagge(rng: Rng): Flagge {
  const c: string[] = [];
  while (c.length < 3) {
    const x = rng.pick(FARBEN);
    if (!c.includes(x)) c.push(x);
  }
  return { m: rng.pick(FLAGGEN), c, e: rng.pick(EMBLEME) };
}

// ---------------------------------------------------------------------------
// Kabinett: echte Menschen aus dem Leben und Haustiere

export interface MinisterKandidat { key: string; name: string; rolle: string; bond: number; person?: Person; emoji?: string; talent: number; amt?: string }

const talentOf = (name: string, key: string, ministerium: string) => 1 + (hash(`${ministerium}/${key}/${name}`) % 5);

function kandidat(state: GameState, key: string, ministerium: string): MinisterKandidat | null {
  if (key.startsWith('pet:')) {
    const pet = petViews(state).find((p) => p.alive && `pet:${p.id}` === key);
    return pet ? { key, name: pet.name, rolle: pet.label, bond: pet.bond, emoji: pet.emoji, talent: talentOf(pet.name, key, ministerium) } : null;
  }
  const p = people(state).list.find((x) => x.id === key);
  if (!p || !p.alive || isLost(state, p)) return null;
  return { key, name: p.firstName, rolle: roleLabel(p), bond: p.bond, person: p, talent: talentOf(p.firstName, key, ministerium) };
}

export function minister(state: GameState, st: StaatData, ministerium: string): MinisterKandidat | null {
  const key = st.cabinet[ministerium];
  return key ? kandidat(state, key, ministerium) : null;
}

/** Wirkung eines Ministeriums, 0 bis 5. Wer dich nicht leiden kann, arbeitet nur halb. */
export function kabinettKraft(state: GameState, st: StaatData, ministerium: string): number {
  const m = minister(state, st, ministerium);
  return m ? m.talent * (m.bond < 35 ? 0.5 : 1) : 0;
}

export function ministerKandidaten(state: GameState, st: StaatData, ministerium: string): MinisterKandidat[] {
  const belegt = new Map(Object.entries(st.cabinet).map(([m, key]) => [key, m]));
  const leute = living(state).filter((p) => !p.temp && !isLost(state, p) && personAge(state, p) >= 6);
  return [...leute.map((p) => p.id), ...livingPets(state).map((p) => `pet:${p.id}`)]
    .map((key) => kandidat(state, key, ministerium))
    .filter((k): k is MinisterKandidat => !!k)
    .map((k) => (belegt.has(k.key) ? { ...k, amt: belegt.get(k.key) } : k))
    .sort((a, b) => b.bond - a.bond);
}
export const talentWort = (t: number) => [tr`überfordert`, tr`bemüht`, tr`solide`, tr`stark`, tr`Naturtalent`][clamp(Math.round(t) - 1, 0, 4)];

// ---------------------------------------------------------------------------
// Eigene Gesetze: Wer + Tat + Folge

export function gesetzText(state: GameState, g: Pick<EigenesGesetz, 'w' | 't' | 'f'>): string {
  const wer = by(STAAT.wer, g.w).text;
  const tat = by(STAAT.tat, g.t).text;
  const folge = formatLifeText(state, by(STAAT.folge, g.f).text);
  return tr`${wer}, die ${tat}, ${folge}.`;
}

export interface GesetzWirkung { mood: number; tour: number; recog: number; rel: number; geld: number; faelle: number }

/** Was ein selbst geschriebenes Gesetz im Jahr auslöst. Gutes belohnen und Schlechtes bestrafen mögen die Leute, umgekehrt freuen sich die Gäste. */
export function eigenesWirkung(st: StaatData, g: Pick<EigenesGesetz, 'w' | 't' | 'f'>): GesetzWirkung {
  const w = by(STAAT.wer, g.w);
  const t = by(STAAT.tat, g.t);
  const f = by(STAAT.folge, g.f);
  const strafe = f.art === 'strafe';
  const passt = strafe ? -t.gut : t.gut;
  const gewicht = w.quatsch || w.tourist ? 0.4 : 0.5 + Math.sqrt(w.anteil) * 0.8;
  const basis = passt > 0 ? 3 : passt === 0 ? (strafe ? -1 : 1) : strafe ? -4 : -1.5;
  const mood = basis * gewicht + (f.mood ?? 0) * gewicht + (strafe ? w.mood ?? 0 : 0) + (w.quatsch ? 1 : 0) - (f.hart && !w.tourist ? 2 : 0);
  const menge = w.tourist ? Math.max(4, st.pop * 0.8) : w.du ? 6 : Math.max(1, st.pop * w.anteil);
  const faelle = Math.max(1, Math.round(menge * t.oft));
  return {
    mood: Math.round(mood * 10) / 10,
    tour: (t.gut === 0 ? 0.05 : passt < 0 ? 0.06 : 0.01) + (w.quatsch ? 0.03 : 0) + (f.tour ?? 0),
    recog: (f.recog ?? 0) - (f.hart ? 0.2 : 0),
    rel: strafe ? (w.rel ?? 0) : 0,
    geld: (f.geld ?? 0) * faelle * (w.mal ?? 1),
    faelle,
  };
}

// ---------------------------------------------------------------------------
// Vorschau

const bauten = (st: StaatData) => STAAT.bauten.filter((b) => st.builds[b.id]).map((b) => ({ b, n: st.builds[b.id] }));
const gesetze = (st: StaatData) => STAAT.gesetze.filter((g) => st.laws.includes(g.id));

export function staatPlatz(st: StaatData): number {
  return Math.round(gebietOf(st).platz * (1 + bauten(st).reduce((s, { b, n }) => s + (b.platz ?? 0) * n, 0)));
}

export interface StaatVorschau {
  platz: number;
  zuzug: number;
  wegzug: number;
  moodZiel: number;
  moodTeile: { id: string; v: number }[];
  recogPlus: number;
  recogMax: number;
  /** Zeilen für die Kasse, Einnahmen positiv. */
  posten: { id: string; v: number }[];
  einnahmen: number;
  ausgaben: number;
  /** Was der Staat vor deinem Gehalt übrig hat. */
  saldo: number;
  lohn: number;
  gaeste: number;
  relPlus: number;
  heimatPlus: number;
}

export function staatVorschau(state: GameState, st: StaatData, laune = 1): StaatVorschau {
  const geb = gebietOf(st);
  const form = formOf(st);
  const tax = steuerOf(st);
  const lohn = lohnOf(st);
  const G = gesetze(st);
  const B = bauten(st);
  const own = st.own.map((g) => eigenesWirkung(st, g));
  const sum = (key: keyof Wirkung) => G.reduce((s, g) => s + (g[key] ?? 0), 0) + B.reduce((s, { b, n }) => s + (b[key] ?? 0) * n, 0);
  const ownSum = (key: keyof GesetzWirkung) => own.reduce((s, g) => s + g[key], 0);
  const kraft = (m: string) => kabinettKraft(state, st, m);
  const platz = staatPlatz(st);
  const zoff = Math.max(0, ...st.nb.map((n) => n.zoff));

  // Stimmung: Gutes nutzt sich ab, Schlechtes nicht.
  const teile = [...G.map((g) => g.mood ?? 0), ...own.map((o) => o.mood)];
  const gutG = teile.filter((v) => v > 0).reduce((s, v) => s + v, 0);
  const schlechtG = teile.filter((v) => v < 0).reduce((s, v) => s + v, 0);
  const bauMood = B.reduce((s, { b, n }) => s + (b.mood ?? 0) * n, 0);
  const regeln = Math.max(0, G.length + st.own.length - 8) * -2;
  const eng = st.pop > platz ? -Math.min(20, Math.round((st.pop / platz - 1) * 60)) : 0;
  const streit = st.nb.reduce((s, n) => s - [0, 0, 1, 5, 14][n.zoff], 0);
  const moodTeile = [
    { id: 'form', v: form.mood },
    { id: 'gesetze', v: Math.round(32 * (1 - Math.exp(-gutG / 26)) + schlechtG) },
    { id: 'bauten', v: Math.round(bauMood > 0 ? 16 * (1 - Math.exp(-bauMood / 12)) : bauMood) },
    { id: 'kultur', v: Math.round(kraft('kultur') * 1.6) },
    { id: 'steuern', v: tax.mood },
    { id: 'lohn', v: lohn.mood },
    { id: 'dschungel', v: regeln },
    { id: 'eng', v: eng },
    { id: 'streit', v: streit },
    { id: 'unruhe', v: -Math.round(st.unruhe / 6) },
  ].filter((t) => t.v);
  const moodZiel = clamp(50 + moodTeile.reduce((s, t) => s + t.v, 0), 0, 100);

  const ruhm = fameScore(state);
  const reiz = Math.max(0.15, geb.reiz * (1 + sum('reiz') + kraft('fisch') * 0.02) * (0.5 + st.mood / 100) * (1 + ruhm / 200) * (zoff >= 4 ? 0.3 : zoff === 3 ? 0.7 : 1) * laune);
  const frei = clamp(((platz - st.pop) / Math.max(1, platz)) * 2.5, 0, 1);
  const zuzug = Math.round((2 + st.pop * 0.08) * reiz * frei);
  const wegzug = Math.round(st.pop * clamp(0.16 - st.mood / 700 + (st.pop > platz ? 0.06 : 0), 0.01, 0.4));

  // Geld
  const steuern = eur(state, st.pop * 22_000 * tax.satz * Math.max(0.2, 1 + sum('steuer')) * (1 + kraft('kasse') * 0.04));
  const boykott = st.nb.reduce((f, n) => f * [1, 1, 0.88, 0.7, 0.35][n.zoff], 1);
  const tour = eur(
    state,
    geb.tour * Math.max(0.2, 1 + form.tour + sum('tour') + ownSum('tour') + st.tourSchub) * (0.4 + st.mood / 100) * (1 + ruhm / 60) * (1 + Math.log10(1 + st.recog) / 2) * (1 + kraft('fisch') * 0.05) * boykott * (st.heimat < -50 ? 0.85 : 1) * laune,
  );
  const plus = (v: number) => Math.max(0, v);
  const gesetzPlus = eur(state, G.reduce((s, g) => s + plus(g.fix ?? 0) + (g.jeStaat ?? 0) * st.recog + (g.jeKopf ?? 0) * st.pop, 0) * (1 + kraft('kasse') * 0.04) + plus(ownSum('geld')));
  const gesetzMinus = eur(state, G.reduce((s, g) => s + plus(-(g.fix ?? 0)) + plus(-(g.kopf ?? 0)) * st.pop, 0) + plus(-ownSum('geld')));
  const handel = eur(state, st.nb.reduce((s, n) => s + (n.handel ? nachbarDef(n.id).macht * 5000 * (1 + Math.log10(Math.max(1, st.pop))) : 0), 0));
  const beute = form.beute ? eur(state, form.beute * (geb.id === 'garten' ? 0.03 : 1) * laune) : 0;
  const ertrag = eur(state, B.reduce((s, { b, n }) => s + (b.ertrag ?? 0) * n, 0));
  const verwaltung = eur(state, st.pop * 2600);
  const unterhalt = eur(state, B.reduce((s, { b, n }) => s + b.unterhalt * n, 0) + geb.preis * 0.01 + (geb.id === 'insel' ? 90_000 : 0));
  const posten = [
    { id: 'steuern', v: steuern },
    { id: 'gaeste', v: tour },
    { id: 'gesetze', v: gesetzPlus },
    { id: 'handel', v: handel },
    { id: 'strom', v: ertrag },
    { id: 'beute', v: beute },
    { id: 'verwaltung', v: -verwaltung },
    { id: 'bauten', v: -unterhalt },
    { id: 'zusagen', v: -gesetzMinus },
  ].filter((p) => p.v);
  const einnahmen = posten.reduce((s, p) => s + plus(p.v), 0);
  const ausgaben = posten.reduce((s, p) => s + plus(-p.v), 0);
  const saldo = einnahmen - ausgaben;

  // Anerkennung
  const freunde = st.nb.filter((n) => n.rel >= 40).length;
  const roh = 0.6 + form.recog + sum('recog') + ownSum('recog') + kraft('aussen') * 0.3 + ruhm / 30 + freunde * 0.5 + Math.log10(Math.max(1, st.pop)) * 0.7 + (st.heimatAnerkannt ? 0.8 : 0) + (hasOffice(state) ? 0.8 : 0) - (st.heimat < -50 ? 0.8 : 0) - (zoff >= 3 ? 1 : 0);
  const tempo = 0.5 * (1 + Math.min(st.recog, 100) / 110) * (1 - st.recog / 230) * (st.mood < 30 ? 0.5 : 1);
  const recogPlus = st.recog >= geb.max ? 0 : Math.round((roh > 0 ? roh * tempo * laune : roh * 0.6) * 10) / 10;

  return {
    platz, zuzug, wegzug, moodZiel, moodTeile, recogPlus, recogMax: geb.max, posten, einnahmen, ausgaben, saldo,
    lohn: Math.round(Math.max(0, saldo) * lohn.anteil),
    gaeste: Math.round(tour / Math.max(1, eur(state, 90))),
    relPlus: form.rel + sum('rel') + ownSum('rel') + kraft('aussen') * 0.7,
    heimatPlus: sum('heimat') + (st.wohnsitz ? -8 : 0) + (st.heimatAnerkannt ? 4 : 0),
  };
}
const hasOffice = (state: GameState) => !!politics(state)?.office;

// ---------------------------------------------------------------------------
// Chancen in Krisen

/** Chance, einen Krieg zu überstehen: Tretboote, Verteidigungsministerium und Leute gegen die Macht des Nachbarn. */
export function kriegsChance(state: GameState, st: StaatData, macht = Math.max(1, ...st.nb.filter((n) => n.zoff === Math.max(...st.nb.map((x) => x.zoff))).map((n) => nachbarDef(n.id).macht))): number {
  const abwehr = gesetze(st).reduce((s, g) => s + (g.abwehr ?? 0), 0) + kabinettKraft(state, st, 'wehr') * 0.04 + clamp(st.abwehr, 0, 5) * 0.03;
  return clamp(0.42 + abwehr + Math.log10(Math.max(1, st.pop)) * 0.05 - macht * 0.05, 0.05, 0.92);
}
export const wahlChance = (state: GameState, st: StaatData) => clamp(0.5 + (st.mood - 45) / 60 + fameScore(state) / 300, 0.05, 0.95);
export const umfrage = (st: StaatData) => Math.round(clamp(50 + (st.mood - 45) * 0.6, 8, 92));

export function staatOdds(state: GameState, odds: Record<string, number>): number {
  const st = peekStaat(state);
  if (!st) return 0.5;
  if (odds.krieg !== undefined) return kriegsChance(state, st) + odds.krieg;
  if (odds.wahl !== undefined) return wahlChance(state, st) + odds.wahl;
  return st.mood / 100 + (odds.stimmung ?? 0);
}

/** Risiko pro Jahr, gestürzt zu werden (Königreich, Alleinherrschaft, Freibeuter). */
export function sturzRisiko(st: StaatData): number {
  if (st.form === 'republik' || st.form === 'rat') return 0;
  return clamp((38 - st.mood) / 90 + st.unruhe / 400 + (st.form === 'allein' ? 0.03 : 0), 0, 0.6);
}

// ---------------------------------------------------------------------------
// Neue Leute am Steg

export function neueGaeste(state: GameState, st: StaatData, rng: Rng): StegGast[] {
  const platz = staatPlatz(st);
  if (st.pop >= platz) return [];
  const n = clamp(1 + (rng.chance(0.35 + st.recog / 100) ? 1 : 0) + (rng.chance(st.mood / 200) ? 1 : 0), 0, 3);
  const wartend = new Set(st.haken.map((h) => h.id));
  const pool = STAAT.bewerber.filter((b) => !wartend.has(b.id));
  const names = WORLD.names[world.countryId(state)];
  const out: StegGast[] = [];
  for (let i = 0; i < n && pool.length; i++) {
    const b = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    const g: Gender = rng.chance(0.5) ? 'f' : 'm';
    const list = (g === 'f' ? names?.female : names?.male) ?? (g === 'f' ? ['Miriam', 'Nora', 'Lea', 'Ida'] : ['Jonas', 'Emil', 'Karim', 'Piet']);
    out.push({ uid: st.nextId++, id: b.id, name: rng.pick(list), g });
  }
  return out;
}
export const bewerberDef = (id: string) => by(STAAT.bewerber, id);

/** Die drei Nachbarn, fest je Leben: So sieht man sie schon vor der Gründung. */
export function nachbarnFuer(state: GameState): Nachbar[] {
  const rng = seededRng(`staat:${state.seed ?? 0}:${state.character.firstName}:${staatChronik(state).length}`);
  const pool = [...STAAT.nachbarn];
  return [0, 1, 2].map(() => {
    const d = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    return { id: d.id, rel: Math.round(14 - d.laune * 36 + rng.next() * 14), zoff: 0 };
  });
}

/** Leute, die vom ersten Tag an dabei sind: Haushalt und ein paar Freunde. */
export function gruenderZahl(state: GameState): number {
  const kinder = living(state, 'kind').filter((p) => personAge(state, p) < 18).length;
  return clamp(3 + (partnerOf(state) ? 1 : 0) + kinder, 3, 8);
}

/** Kurze Wirkungszeile für Gesetze und Bauten, z. B. „Stimmung +4, Gäste −8 %“. */
export function wirkungText(state: GameState, st: StaatData | null, w: Wirkung & { platz?: number; unterhalt?: number; ertrag?: number; relEinmal?: number }): string {
  const s = (v: number) => (v > 0 ? `+${v}` : `−${Math.abs(v)}`);
  const pop = st?.pop ?? 5;
  const geld = (w.fix ?? 0) + (w.kopf ?? 0) * pop + (w.jeStaat ?? 0) * (st?.recog ?? 0) + (w.jeKopf ?? 0) * pop + (w.ertrag ?? 0) - (w.unterhalt ?? 0);
  const teile = [
    w.platz && st ? tr`Platz +${zahl(gebietOf(st).platz * w.platz)}` : '',
    w.mood ? tr`Stimmung ${s(w.mood)}` : '',
    w.tour ? tr`Gäste ${s(Math.round(w.tour * 100))} %` : '',
    w.steuer ? tr`Steuern ${s(Math.round(w.steuer * 100))} %` : '',
    w.reiz ? tr`Zuzug ${s(Math.round(w.reiz * 100))} %` : '',
    w.recog ? (w.recog > 0 ? tr`mehr Anerkennung` : tr`weniger Anerkennung`) : '',
    w.rel || w.relEinmal ? ((w.rel ?? 0) + (w.relEinmal ?? 0) > 0 ? tr`freut die Nachbarn` : tr`ärgert die Nachbarn`) : '',
    w.heimat ? (w.heimat > 0 ? tr`freut die alte Heimat` : tr`ärgert die alte Heimat`) : '',
    w.abwehr ? tr`hilft bei Krieg` : '',
    w.glueck ? tr`macht dich glücklich` : '',
    geld ? tr`${geld > 0 ? '+' : '−'}${formatMoney(niceAmount(eur(state, Math.abs(geld))), state)} im Jahr` : w.jeStaat ? tr`bringt mehr, je mehr Staaten euch kennen` : '',
  ].filter(Boolean);
  return teile.join(', ');
}
export const gesetzName = (state: GameState, g: Gesetz) => formatLifeText(state, g.name);

/** Für Lebenslauf und Grabrede: alle Länder dieses Lebens, das laufende zuletzt. */
export function staatStationen(state: GameState): { name: string; amt: string; from: number; to: number; ende?: StaatEnde; pop: number; recog: number }[] {
  const st = peekStaat(state);
  const out: ReturnType<typeof staatStationen> = staatChronik(state).map((a) => ({ name: a.name, amt: staatsAmt(state, a), from: a.from, to: a.to, ende: a.ende, pop: a.pop, recog: a.recog }));
  if (st) out.push({ name: st.name, amt: staatsAmt(state, st), from: st.since, to: state.character.age, pop: st.pop, recog: Math.floor(st.recog) });
  return out;
}

/** Wie ein Staat endete, in einem Wort. */
export const staatEndeWort = (e: StaatEnde) => ({ gestuerzt: tr`gestürzt`, abgedankt: tr`zurückgetreten`, abgewaehlt: tr`abgewählt`, aufgeloest: tr`aufgelöst`, verwaist: tr`verwaist` })[e];
/** Für den Hinweis im Alltag: Privatinsel vorhanden, aber noch kein Land daraus gemacht. */
export const staatBereit = (state: GameState) =>
  state.character.age >= STAAT_MIN_AGE && !peekStaat(state) && !staatChronik(state).length && !!peekLuxury(state)?.items.some((i) => i.id === 'insel');
