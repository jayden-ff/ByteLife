/*
 * Musikkarriere (Thema Projekte → Musik): Band oder solo, Songs, Auftritte, Alben, Touren, Plattenvertrag, Streit, Trennung, Comeback.
 * Zustand life.musik, Inhalte in content/de/projects-musik.json (auch Momente und die Szene „tour“), Ereignisse in events-musik.json.
 *
 * Grundregeln:
 * - Kein Aktionslimit. Alles, was die Band tut, macht Spannung (stress). Ab 35 kann nach jeder Aktion ein Krach kommen.
 *   Mehr als zwei Songs im Jahr werden schwächer, jede weitere Veröffentlichung im Jahr erreicht weniger Leute.
 * - Bandmitglieder sind echte Personen (origin „band“ oder alte Freunde). Ihre Bindung ist die Stimmung, unter 15 steigen sie aus.
 * - Songgüte q 0 bis 100 aus Können, Talent, Besetzung, Thema und Zufall. Reichweite aus Fans, Label und Bekanntheit.
 * - Geld in data.catalog und earned ist Euro auf deutschem Niveau. Tantiemen laufen als Lohn (registerIncome oder Gehalt).
 */
import { Rng, type GameState, type StatKey } from '../core';
import raw from '../content/de/projects-musik.json';
import { localize, numberLocale, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { advisorTier, fameScore, registerFameSource, registerIncome, registerOwnCareer, registerTextWords, registerWealth, registerYearHook } from './hooks';
import { enterOwnJob, inOwnJob, leaveOwnJob, updateOwnJob } from './own-job';
import { addPerson, formatLifeText, living, partnerOf, people, personAge, personById, type Person } from './people';
import { openProjectMoment, payProject, projectMomentFits, projectPrompt, projects, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { currentScene, openScene, registerSceneKind, type SceneKind } from './scenes';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

export interface MusicGenre { id: string; name: string; emoji: string; best: string[]; bad: string[]; critics: number; crowd: number; star: string }
export interface MusicTheme { id: string; name: string; emoji: string; about?: 'partner' | 'ex' | 'eltern' | 'kind'; flag?: string; minAge?: number; good?: string; bad?: string }
export interface MusicPart { id: string; name: string; emoji: string; job: string }
export interface MusicTrait { id: string; name: string; emoji: string; hint: string; q?: number; live?: number; stress?: number; money?: number }
export interface MusicVenue {
  id: string; name: string; emoji: string; hint: string; minFans: number; minSkill: number; pay: [number, number]; perFan?: number; gain: [number, number]; pct: number;
  diff: number; stress: number; ruf?: number; minAge?: number; ok: string[]; flop: string[];
}
export interface MusicTour { id: string; name: string; emoji: string; hint: string; minFans: number; cap: number; rate: number; price: number; margin: number; diff: number; stress: number; free?: boolean }
export interface MusicStudio { id: string; name: string; emoji: string; hint: string; cost: number; q: number; spread: number; minFans?: number }
interface LabelDef { id: string; name: string; emoji: string; kind: LabelKind; text: string }
type LabelKind = 'klein' | 'indie' | 'major' | 'hai';

const DATA = localize(raw) as unknown as {
  genres: MusicGenre[]; themes: MusicTheme[]; parts: MusicPart[]; traits: MusicTrait[]; venues: MusicVenue[]; tours: MusicTour[]; studios: MusicStudio[]; labels: LabelDef[];
  lists: { id: string; list: string[] }[]; moments: ProjectMomentDef[]; scenes: unknown[];
};
export const MUSIC = DATA;
export const MUSIC_SCENES: unknown[] = DATA.scenes;
export const MUSIC_MIN_AGE = 13;
export const ALBUM_MIN = 5;
const ALBUM_MAX = 10;
const JOB = 'musik';
const FULL_BAND = 3;
const list = (id: string) => DATA.lists.find((l) => l.id === id)?.list ?? [];
const byId = <T extends { id: string }>(all: readonly T[], id: string): T => all.find((x) => x.id === id) ?? all[0];
export const musicGenre = (id: string) => byId(DATA.genres, id);
export const musicTheme = (id: string) => byId(DATA.themes, id);
export const musicPart = (id: string) => byId(DATA.parts, id);
export const musicTrait = (id: string) => byId(DATA.traits, id);
const labelDef = (id: string) => byId(DATA.labels, id);

export interface Song { id: number; title: string; theme: string; q: number; age: number; about?: string; out?: number; pos?: number; album?: number }
export type Metal = 'gold' | 'platin' | 'diamant';
export interface Album { id: number; title: string; band: string; age: number; critics: number; sales: number; pos?: number; tracks: number[]; label?: string; metal?: Metal }
export interface Mate { id: string; name: string; part: string; trait: string; since: number }
export interface LabelDeal { label: string; share: number; push: number; albums: number; open: number; since: number }
export interface LabelOffer { id: string; label: string; share: number; push: number; albums: number; advance: number; until: number; tried?: boolean }
export interface MusikData {
  name: string; genre: string; part: string; solo: boolean; since: number; status: 'aktiv' | 'ende'; ended?: number;
  skill: number; talent: number; fans: number; peak: number;
  /** Glaubwürdigkeit 0 bis 100: hält Fans, hebt die Kritik. */
  ruf: number;
  /** Spannung in der Band (solo: Stress) 0 bis 100. */
  stress: number;
  songs: Song[]; albums: Album[]; mates: Mate[]; old: Mate[];
  deal: LabelDeal | null; offers: LabelOffer[];
  tours: { id: string; age: number; perf: number; seen: number }[];
  awards: { age: number; name: string }[];
  /** Frühere Bands und Projekte. */
  past: { name: string; genre: string; from: number; to: number }[];
  nextId: number; written: number; released: number;
  /** Einmaliges in diesem Jahr (Auftritte, Album, Tour …). */
  done: string[];
  /** Tantiemen im Jahr und bisher verdient, in deutschen Euro. */
  catalog: number; earned: number;
  best?: number; back?: number; lastOut?: number;
  /** Fans zu Jahresbeginn (Bremse in addFans). */
  yr?: number;
}
type Result = { state: GameState; success: boolean; text: string };

export const peekMusic = (state: GameState): MusikData | undefined => (state.extra.life as LifeData | undefined)?.musik;
/** Laufende Karriere, sonst undefined. */
export const activeMusic = (state: GameState) => { const m = peekMusic(state); return m?.status === 'aktiv' ? m : undefined; };
export const isMusician = (state: GameState) => inOwnJob(state, JOB);
const no = (state: GameState, text: string): Result => ({ state, success: false, text });
const jailed = (state: GameState) => hasFlag(state, 'inHaft');

/** Können aus Musikhobbys (Gitarre, Klavier, Gesang). */
const hobbySkill = (state: GameState) => Math.max(0, ...(life(state).hobbies ?? []).filter((h) => ['gitarre', 'klavier', 'gesang'].includes(h.id)).map((h) => h.skill));
/** Musikalisches Können aus Hobby und Karriere, 0 = gar keine Musik. */
export const musicSkill = (state: GameState) => Math.max(hobbySkill(state), peekMusic(state)?.skill ?? 0);

export const musicMates = (state: GameState): { mate: Mate; person: Person }[] =>
  (peekMusic(state)?.mates ?? []).flatMap((mate) => { const person = personById(state, mate.id); return person?.alive ? [{ mate, person }] : []; });

/** Zahlen für Texte: 1.234, 45.000, 1,2 Mio. */
export function crowdText(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 10_000) return v.toLocaleString(numberLocale());
  if (v < 1_000_000) return tr`${Math.round(v / 1000)} Tsd.`;
  return tr`${Math.round(v / 100_000) / 10} Mio.`;
}

// ---------------------------------------------------------------------------
// Gemeinsamer Ablauf

const KRACH = DATA.moments.filter((d) => (d.weight ?? 1) === 0).map((d) => d.id);

/** Nach jeder Aktion: Bei hoher Spannung kommt es zum Krach (ein Moment mit Gewicht 0). */
function maybeRow(state: GameState, rng: Rng, m: MusikData) {
  if (m.status !== 'aktiv' || projectPrompt(state) || currentScene(state)) return;
  if (!rng.chance(clamp((m.stress - 35) / 100, 0, 0.6))) return;
  const seen = projects(state).momentAges;
  const open = KRACH.filter((id) => state.character.age - (seen[id] ?? -99) >= 4 && projectMomentFits(state, 'musik', id));
  if (open.length && openProjectMoment(state, rng, 'musik', rng.pick(open))) m.stress = clamp(m.stress - 12, 0, 100);
}

function act(state: GameState, fn: (next: GameState, m: MusikData, rng: Rng) => string, row = true): Result {
  const next = clone(state);
  const text = withRng(next, (rng) => {
    const m = peekMusic(next)!;
    const t = formatLifeText(next, fn(next, m, rng));
    log(next, t);
    if (row) maybeRow(next, rng, m);
    return t;
  });
  refreshJob(next);
  return { state: next, success: true, text };
}

const addStress = (state: GameState, m: MusikData, v: number) => {
  const mood = musicMates(state).reduce((s, x) => s + (musicTrait(x.mate.trait).stress ?? 0), 0);
  m.stress = clamp(m.stress + (v > 0 ? Math.max(1, v + mood * 0.5) : v), 0, 100);
};
const bondMates = (state: GameState, d: number) => musicMates(state).forEach(({ person }) => { person.bond = clamp(person.bond + d, 0, 100); });
const skillCap = (m: MusikData) => 62 + m.talent * 0.45;
/** Dazulernen, das Talent setzt die Grenze. */
const learn = (m: MusikData, v: number) => { m.skill = clamp(m.skill + v * Math.max(0, 1 - m.skill / skillCap(m)), 0, 100); };
/** So viele Leute kann diese Musik überhaupt begeistern: Können, Talent und die fünf besten Songs, von 500 bis etwa 20 Mio. */
function audience(m: MusikData): number {
  const top = m.songs.filter((s) => s.out !== undefined).map((s) => s.q).sort((a, b) => b - a).slice(0, 5);
  const songs = top.length ? top.reduce((a, b) => a + b, 0) / top.length : m.skill * 0.7;
  return Math.max(500, Math.pow(10, (m.skill * 0.3 + m.talent * 0.45 + songs * 0.25) * 0.085 - 0.635)) * musicGenre(m.genre).crowd;
}
/** Neue Fans, gebremst durch das mögliche Publikum und dadurch, wie viele dieses Jahr schon kamen. Liefert die echte Zahl. */
function addFans(m: MusikData, n: number): number {
  const base = (m.yr ?? m.fans) + 1200;
  const gain = Math.round(n > 0 ? n * clamp(1 - m.fans / audience(m), 0.03, 1) / (1 + 4 * Math.max(0, m.fans / base - 1)) : n);
  m.fans = Math.max(0, m.fans + gain);
  m.peak = Math.max(m.peak, m.fans);
  return gain;
}
const split = (m: MusikData) => 1 / (1 + 0.8 * m.mates.length);

/** Anteil der Figur auszahlen. viaLabel: Tonträger laufen über das Label und tilgen zuerst den Vorschuss. */
function payout(state: GameState, m: MusikData, euro: number, viaLabel: boolean): number {
  let own = euro;
  if (own > 0 && viaLabel) {
    own *= m.deal ? m.deal.share : 0.8;
    if (m.deal && m.deal.open > 0) { const back = Math.min(m.deal.open, own); m.deal.open = Math.round(m.deal.open - back); own -= back; }
  } else if (own > 0 && m.deal && labelDef(m.deal.label).kind === 'hai') own *= 0.7;
  own *= split(m) * (1 + musicMates(state).reduce((s, x) => s + (musicTrait(x.mate.trait).money ?? 0), 0));
  m.earned += Math.max(0, Math.round(own));
  return payProject(state, 'musik', world.localPrice(state, own));
}

// ---------------------------------------------------------------------------
// Anfangen und Besetzung

/** Namensvorschläge. roll zählt hoch, wenn neue gewünscht sind. */
export function musicNames(state: GameState, solo: boolean, roll = 0): string[] {
  const rng = new Rng(state.seed + 977 * (roll + 1) + (solo ? 5 : 0));
  const used = new Set([...(peekMusic(state)?.past ?? []).map((p) => p.name), peekMusic(state)?.name]);
  const pool = list(solo ? 'solo' : 'band').map((n) => n.replace('{name}', state.character.firstName)).filter((n) => !used.has(n));
  const out = solo && !roll ? [`${state.character.firstName} ${state.character.lastName}`] : [];
  while (out.length < 4 && pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  return out;
}

export function musicBlocker(state: GameState): string | undefined {
  if (state.character.age < MUSIC_MIN_AGE) return tr`Ab ${MUSIC_MIN_AGE}.`;
  return jailed(state) ? tr`Nicht aus der Haft.` : undefined;
}

/** Freie Rollen: Gesang und Schlagzeug zuerst, damit es nach Band klingt. */
function openParts(m: MusikData): string[] {
  const taken = [m.part, ...m.mates.map((x) => x.part)];
  return ['gesang', 'schlagzeug', 'gitarre', 'bass', 'tasten'].filter((p) => !taken.includes(p));
}

/** Holt jemanden in die Band: am liebsten Freunde, sonst neue Leute. */
function recruit(state: GameState, content: LifeContent, rng: Rng, m: MusikData, want?: Person): Person {
  const inBand = new Set(m.mates.map((x) => x.id));
  const age = state.character.age;
  const friends = living(state, 'freund').filter((p) => !inBand.has(p.id) && p.bond >= 40 && Math.abs(p.ageOffset) <= 8 && personAge(state, p) >= 12);
  const part = openParts(m)[0] ?? 'gitarre';
  const p = want ?? (friends.length && rng.chance(0.6) ? rng.pick(friends) : addPerson(state, content, rng, {
    role: 'freund', origin: 'band', ageRange: [Math.max(12, age - 5), Math.max(13, age + 6)], bond: rng.int(48, 66), sector: 'kultur', ...(age >= 18 ? { occupation: musicPart(part).job } : {}),
  }));
  const traits = DATA.traits.filter((t) => !m.mates.some((x) => x.trait === t.id));
  m.mates.push({ id: p.id, name: p.firstName, part, trait: rng.pick(traits.length ? traits : DATA.traits).id, since: age });
  return p;
}

/** Und-Liste für Texte. */
const names = (l: string[]) => (l.length < 2 ? l.join('') : tr`${l.slice(0, -1).join(', ')} und ${l.at(-1)!}`);

function begin(state: GameState, content: LifeContent, rng: Rng, o: { genre: string; part: string; name: string; solo: boolean }, want?: Person): string {
  const l = life(state);
  const old = l.musik;
  const age = state.character.age;
  if (old && old.status === 'aktiv') return '';
  const m: MusikData = {
    name: o.name, genre: o.genre, part: o.part, solo: o.solo, since: age, status: 'aktiv',
    skill: Math.max(old?.skill ?? 0, Math.round(8 + hobbySkill(state) * 0.75)), talent: old?.talent ?? clamp(Math.round(50 + gauss(rng) * 18 + (hobbySkill(state) > 40 ? 6 : 0)), 5, 99),
    fans: Math.round((old?.fans ?? 0) * 0.5), peak: 0, ruf: 50, stress: 8, songs: [], albums: old?.albums ?? [], mates: [], old: old?.old ?? [], deal: null, offers: [],
    tours: old?.tours ?? [], awards: old?.awards ?? [], past: old?.past ?? [], nextId: old?.nextId ?? 1, written: 0, released: 0, done: [], catalog: old?.catalog ?? 0, earned: old?.earned ?? 0,
    ...(old?.best ? { best: old.best } : {}),
  };
  l.musik = m;
  setFlag(state, 'musiker', true);
  addStat(state, 'happiness', 5);
  if (o.solo) return tr`🎤 ${o.name} betritt die Bühne. Noch ist es dein Zimmer, aber die Akustik stimmt.`;
  if (want) recruit(state, content, rng, m, want);
  while (m.mates.length < FULL_BAND) recruit(state, content, rng, m);
  return tr`🎸 Ihr seid jetzt „${o.name}“: ${names(m.mates.map((x) => x.name))} und du. Der Keller ist feucht, der Plan ist groß.`;
}

export function startMusic(state: GameState, content: LifeContent, o: { genre: string; part: string; name: string; solo: boolean }): Result {
  const b = musicBlocker(state) ?? (activeMusic(state) ? tr`Du machst schon Musik.` : undefined);
  if (b) return no(state, b);
  const next = clone(state);
  const text = withRng(next, (rng) => begin(next, content, rng, o));
  log(next, text);
  return { state: next, success: true, text };
}

/** Freien Platz besetzen. */
export function findMate(state: GameState, content: LifeContent): Result {
  const m0 = activeMusic(state);
  if (!m0 || m0.mates.length >= FULL_BAND) return no(state, tr`Die Band ist voll.`);
  if (musicBlocker(state)) return no(state, musicBlocker(state)!);
  return act(state, (next, m, rng) => {
    m.solo = false;
    const p = recruit(next, content, rng, m);
    const mate = m.mates.at(-1)!;
    return tr`🎶 Vorspielen im Proberaum. Nach acht Katastrophen kommt ${p.firstName} (${musicPart(mate.part).name}) und ihr hört auf zu suchen.`;
  }, false);
}

function removeMate(m: MusikData, id: string) {
  const mate = m.mates.find((x) => x.id === id);
  m.mates = m.mates.filter((x) => x.id !== id);
  if (mate) m.old = [...m.old.filter((x) => x.id !== id), mate];
}

export function fireMate(state: GameState, id: string): Result {
  const m0 = activeMusic(state);
  if (!m0?.mates.some((x) => x.id === id)) return no(state, '');
  return act(state, (next, m) => {
    const p = personById(next, id);
    removeMate(m, id);
    if (p) p.bond = clamp(p.bond - 35, 0, 100);
    bondMates(next, -4);
    m.fans = Math.round(m.fans * 0.95);
    m.stress = clamp(m.stress - 10, 0, 100);
    return tr`🚪 ${p?.firstName ?? tr`Jemand`} ist raus aus „${m.name}“. Offiziell in Freundschaft. Die Plektren sind auch weg.`;
  }, false);
}

// ---------------------------------------------------------------------------
// Songs

/** Person, von der ein Thema handelt. */
function aboutWho(state: GameState, t: MusicTheme): Person | undefined {
  if (t.about === 'partner') return partnerOf(state);
  if (t.about === 'ex') return living(state, 'ex').at(-1);
  if (t.about === 'eltern') return living(state, 'mutter', 'vater')[0];
  if (t.about === 'kind') return living(state, 'kind').filter((k) => personAge(state, k) >= 0)[0];
  return undefined;
}

export interface ThemeView { def: MusicTheme; who?: Person; fit: -1 | 0 | 1 }
export function songThemes(state: GameState): ThemeView[] {
  const m = peekMusic(state);
  if (!m) return [];
  const g = musicGenre(m.genre);
  return DATA.themes
    .filter((t) => (!t.flag || hasFlag(state, t.flag) || (t.flag === 'inHaft' && !!life(state).vars?.haftGesamt)) && state.character.age >= (t.minAge ?? 0) && (!t.about || !!aboutWho(state, t)))
    .map((def) => ({ def, who: aboutWho(state, def), fit: g.best.includes(def.id) ? 1 : g.bad.includes(def.id) ? -1 : 0 }));
}

/** Ein Ex in der Band macht die Songs besser und die Proben schlimmer. */
const exInBand = (state: GameState) => musicMates(state).some(({ person }) => person.role === 'ex');

/** Songgüte ohne Zufall. */
function songBase(state: GameState, m: MusikData, theme: string): number {
  const g = musicGenre(m.genre);
  const t = musicTheme(theme);
  const mates = musicMates(state);
  const crew = m.solo ? 1 : mates.reduce((s, x) => s + (musicTrait(x.mate.trait).q ?? 0), 0) - (FULL_BAND - mates.length) * 4;
  return 10 + m.skill * 0.42 + m.talent * 0.22 + (state.character.stats.smarts - 50) * 0.08 + crew + (g.best.includes(theme) ? 7 : g.bad.includes(theme) ? -7 : 0)
    + (t.about ? 4 : 0) + (exInBand(state) ? 5 : 0) + (jailed(state) ? 5 : 0) - Math.max(0, m.written - 1) * 6 - (m.stress > 75 ? 5 : 0);
}

export const songWord = (q: number) => (q >= 86 ? tr`Jahrhundertsong` : q >= 72 ? tr`Ohrwurm` : q >= 57 ? tr`Stark` : q >= 42 ? tr`Solide` : tr`Lückenfüller`);
export const freeSongs = (m: MusikData) => m.songs.filter((s) => s.album === undefined && (s.out === undefined || s.out >= m.since));
export const drawer = (m: MusikData) => m.songs.filter((s) => s.out === undefined && s.album === undefined);

function newTitle(m: MusikData, rng: Rng, key: string): string {
  const used = new Set([...m.songs.map((s) => s.title), ...m.albums.map((a) => a.title)]);
  const all = list(key);
  const free = all.filter((t) => !used.has(t));
  if (free.length) return rng.pick(free);
  let t = rng.pick(all);
  for (let i = 2; used.has(t) && i < 40; i++) t = tr`${all[i % all.length]}, Teil ${i}`;
  return t;
}

export function writeSong(state: GameState, theme: string): Result {
  const m0 = activeMusic(state);
  const view = songThemes(state).find((t) => t.def.id === theme);
  if (!m0 || !view) return no(state, tr`Dafür fehlt gerade der Stoff.`);
  return act(state, (next, m, rng) => {
    const t = view.def;
    const q = clamp(Math.round(songBase(next, m, theme) + gauss(rng) * 9), 3, 100);
    const song: Song = { id: m.nextId++, title: newTitle(m, rng, theme), theme, q, age: next.character.age, ...(view.who ? { about: view.who.id } : {}) };
    m.songs.push(song);
    if (m.songs.length > 90) m.songs.splice(m.songs.findIndex((s) => s.out === undefined || s.album === undefined), 1);
    m.written += 1;
    learn(m, m.written <= 3 ? 2 : 0.6);
    addStress(next, m, 3 + m.written);
    addStat(next, 'happiness', q >= 57 ? 2 : 0);
    const about = view.who ? tr` Es geht um ${view.who.firstName}, auch wenn du das nie zugeben würdest.` : '';
    const verdict = q >= 86 ? tr`Danach sagt minutenlang niemand etwas. Das ist er.` : q >= 72 ? tr`Den wirst du nicht mehr los. Die Nachbarn auch nicht.` : q >= 57 ? tr`Der hat was.` : q >= 42 ? tr`Kann man machen.` : tr`Strophe zwei reimt sich nur mit viel gutem Willen.`;
    return `${t.emoji} ${tr`Neuer Song: „${song.title}“.`} ${verdict}${about}`;
  });
}

export function dropSong(state: GameState, id: number): Result {
  const next = clone(state);
  const m = peekMusic(next);
  if (!m) return no(state, '');
  m.songs = m.songs.filter((s) => s.id !== id || s.out !== undefined || s.album !== undefined);
  return { state: next, success: true, text: tr`Der Song wandert in den Papierkorb. Er summt noch.` };
}

// ---------------------------------------------------------------------------
// Veröffentlichen

const push = (m: MusikData) => m.deal?.push ?? 0;
/** So viele Leute bekommen eine Veröffentlichung überhaupt mit. */
const exposure = (state: GameState, m: MusikData) => 60 + m.fans * 0.6 + push(m) + (fameScore(state) / 100) ** 3 * 250_000;

/** Chartplatz aus Güte und Reichweite, undefined = nicht in den Top 100. */
function chartPos(s: number, reach: number): number | undefined {
  const c = s * 0.55 + 11 * (Math.log10(reach + 10) - 3);
  const pos = c >= 92 ? 1 : Math.round(Math.exp((92 - c) / 9));
  return pos <= 100 ? Math.max(1, pos) : undefined;
}

function noteChart(state: GameState, m: MusikData, pos: number | undefined) {
  if (!pos) return;
  m.best = Math.min(m.best ?? 101, pos);
  setFlag(state, 'charts', true);
  if (pos <= 10) setFlag(state, 'chart_hit', true);
  if (pos === 1) setFlag(state, 'nummer_eins', true);
}

/** Wie die besungene Person reagiert. Bei einem Hit über den Ex kommt später ein Ereignis. */
function reaction(state: GameState, s: Song): string {
  const t = musicTheme(s.theme);
  const p = personById(state, s.about);
  if (!t.about || !p?.alive) return '';
  const good = t.about === 'ex' ? s.q >= 80 : s.q >= 45;
  p.bond = clamp(p.bond + (good ? 7 : t.about === 'ex' ? -8 : -3), 0, 100);
  if (t.about === 'ex' && (s.pos ?? 999) <= 40) (state.scheduled ??= []).push({ eventId: 'mus_ex_song', atAge: state.character.age + 1, subjectId: p.id });
  return ` ${((good ? t.good : t.bad) ?? '').replace('{wer}', p.firstName)}`;
}

export function releaseSingle(state: GameState, id: number): Result {
  const m0 = activeMusic(state);
  if (!m0 || !drawer(m0).some((s) => s.id === id)) return no(state, tr`Dieser Song ist schon draußen.`);
  return act(state, (next, m, rng) => {
    const s = m.songs.find((x) => x.id === id)!;
    const luck = clamp(s.q + gauss(rng) * 7, 1, 105);
    const viral = rng.chance(0.02 + (s.q >= 72 ? 0.05 : 0));
    const reach = (exposure(next, m) * Math.pow(luck / 55, 2.5) + (viral ? 6000 + m.fans * 1.5 : 0)) * Math.pow(0.6, m.released) * musicGenre(m.genre).crowd;
    s.out = next.character.age;
    s.pos = chartPos(luck, reach);
    m.released += 1;
    m.lastOut = s.out;
    const gain = Math.max(1, addFans(m, Math.round(reach * 0.35 + rng.int(2, 9))));
    noteChart(next, m, s.pos);
    const euro = (m.fans * 8 + reach * 25) * Math.pow(s.q / 60, 2) * 0.0032;
    m.catalog += euro * 0.3 * (m.deal ? m.deal.share : 0.8) * split(m);
    const net = payout(next, m, euro, true);
    addStress(next, m, 2);
    addStat(next, 'happiness', (s.pos ?? 999) <= 10 ? 8 : s.pos ? 4 : 1);
    if (s.pos && s.pos <= 10) bondMates(next, 3);
    const chart = s.pos === 1 ? tr` Platz 1! Im Supermarkt singt die Kassiererin deinen Refrain.` : s.pos ? tr` Platz ${s.pos} der Charts.` : m.released > 2 ? tr` Es ist die dritte Single in einem Jahr. Selbst die Fans überspringen sie.` : '';
    return `🎶 ${tr`„${s.title}“ ist draußen.`}${viral ? tr` Ein Video damit geht um die Welt.` : ''}${chart} ${tr`${crowdText(gain)} neue Fans.`}${net > 0 ? tr` ${formatMoney(net, next)} für dich.` : ''}${reaction(next, s)}`;
  });
}

export function albumBlock(state: GameState, m: MusikData, st: MusicStudio): string | undefined {
  if (jailed(state)) return tr`Nicht aus der Haft.`;
  if (m.done.includes('album')) return tr`Ein Album im Jahr reicht.`;
  if (freeSongs(m).length < ALBUM_MIN) return tr`Braucht ${ALBUM_MIN} Songs.`;
  if (st.minFans && m.fans < st.minFans) return tr`Ab ${crowdText(st.minFans)} Fans.`;
  if (!m.deal && state.character.money < world.localPrice(state, st.cost)) return tr`Zu teuer.`;
  return undefined;
}

const METALS: [Metal, number][] = [['diamant', 2_000_000], ['platin', 500_000], ['gold', 100_000]];
export const METAL_NAME: Record<Metal, string> = { gold: tr`Gold`, platin: tr`Platin`, diamant: tr`Diamant` };

/** Album aus den besten freien Songs. Mit Label zahlt das Label das Studio (und holt es sich später). */
export function recordAlbum(state: GameState, studioId: string): Result {
  const st = byId(DATA.studios, studioId);
  const m0 = activeMusic(state);
  const b = m0 ? albumBlock(state, m0, st) : tr`Gerade nicht möglich.`;
  if (b) return no(state, b);
  return act(state, (next, m, rng) => {
    const songs = [...freeSongs(m)].sort((a, c) => c.q - a.q).slice(0, ALBUM_MAX);
    const g = musicGenre(m.genre);
    if (m.deal) m.deal.open += st.cost;
    else if (st.cost) spend(next, 'musik', world.localPrice(next, st.cost));
    const top = songs.slice(0, 3).reduce((s, x) => s + x.q, 0) / 3;
    const avg = songs.reduce((s, x) => s + x.q, 0) / songs.length;
    const q = clamp(top * 0.5 + avg * 0.5 + st.q + (songs.length - ALBUM_MIN) * 0.6 + gauss(rng) * st.spread, 1, 104);
    const critics = clamp(Math.round(q + g.critics + (m.ruf - 50) / 8 + gauss(rng) * 5), 1, 100);
    const reach = exposure(next, m) * 1.5 * Math.pow(q / 55, 2.3) * Math.pow(0.75, m.released) * g.crowd;
    const sales = Math.round((m.fans * 0.14 + reach * 0.1) * Math.pow(q / 60, 1.4));
    const album: Album = { id: m.nextId++, title: newTitle(m, rng, 'alben'), band: m.name, age: next.character.age, critics, sales, tracks: songs.map((s) => s.q), ...(m.deal ? { label: labelDef(m.deal.label).name } : {}) };
    album.pos = chartPos(q, reach * 1.3);
    album.metal = METALS.find(([, n]) => sales >= n)?.[0];
    for (const s of songs) { s.album = album.id; s.out ??= next.character.age; }
    m.albums.push(album);
    m.done.push('album');
    m.released += 1;
    m.lastOut = next.character.age;
    addFans(m, Math.round(reach * 0.3));
    noteChart(next, m, album.pos);
    m.ruf = clamp(m.ruf + (critics - 55) / 6, 0, 100);
    const euro = sales * 6.5;
    m.catalog += euro * 0.16 * (m.deal ? m.deal.share : 0.8) * split(m);
    const net = payout(next, m, euro, true);
    addStress(next, m, 14);
    addStat(next, 'happiness', critics >= 60 ? 7 : critics >= 40 ? 3 : -3);
    setFlag(next, 'album', true);
    if (album.metal) setFlag(next, 'goldene_platte', true);
    if (album.metal === 'platin' || album.metal === 'diamant') setFlag(next, 'platin_platte', true);
    let text = tr`💿 Euer Album „${album.title}“ ist da: Kritik ${critics}/100, ${crowdText(sales)} verkauft.`;
    if (m.solo) text = tr`💿 Dein Album „${album.title}“ ist da: Kritik ${critics}/100, ${crowdText(sales)} verkauft.`;
    if (album.pos) text += album.pos === 1 ? tr` Platz 1 der Albumcharts!` : tr` Platz ${album.pos} der Albumcharts.`;
    if (album.metal) text += tr` Dafür gibt es ${METAL_NAME[album.metal]}. Die Platte hängt jetzt im Bad.`;
    if (net > 0) text += tr` ${formatMoney(net, next)} für dich.`;
    else if (m.deal?.open) text += tr` Dein Anteil tilgt erst den Vorschuss.`;
    if (m.deal) {
      m.deal.albums -= 1;
      if (m.deal.albums <= 0) { text += tr` Der Vertrag mit ${labelDef(m.deal.label).name} ist damit erfüllt.`; m.deal = null; }
    }
    return text;
  });
}

// ---------------------------------------------------------------------------
// Bühne

/** Live-Stärke 0 bis 100. */
export function liveSkill(state: GameState, m: MusikData): number {
  const st = state.character.stats;
  const crew = m.solo ? 3 : musicMates(state).reduce((s, x) => s + 1 + (musicTrait(x.mate.trait).live ?? 0), 0);
  return clamp(m.skill * 0.6 + (st.happiness + st.fitness + st.looks) / 15 + crew + (m.stress > 60 ? -(m.stress - 60) / 4 : 0), 0, 100);
}

export interface VenueView { def: MusicVenue; reason?: string; chance: number; pay: [number, number] }
export function musicVenues(state: GameState): VenueView[] {
  const m = activeMusic(state);
  if (!m) return [];
  const live = liveSkill(state, m);
  return DATA.venues.map((def) => {
    const reason = jailed(state) ? tr`Nicht aus der Haft.` : m.done.includes(`gig:${def.id}`) ? tr`Dieses Jahr schon gespielt.` : def.minAge && state.character.age < def.minAge ? tr`Ab ${def.minAge}.`
      : m.fans < def.minFans ? tr`Ab ${crowdText(def.minFans)} Fans.` : m.skill < def.minSkill ? tr`Ab Können ${def.minSkill}.` : undefined;
    const f = (def.perFan ?? 0) * m.fans;
    const pay = (v: number) => Math.round(world.localPrice(state, (v + f) * split(m)) * 0.75);
    return { def, ...(reason ? { reason } : {}), chance: clamp(0.5 + (live - def.diff) / 45, 0.08, 0.95), pay: [pay(def.pay[0]), pay(def.pay[1])] };
  });
}

export function playGig(state: GameState, id: string): Result {
  const v = musicVenues(state).find((x) => x.def.id === id);
  if (!v || v.reason) return no(state, v?.reason ?? '');
  return act(state, (next, m, rng) => {
    const d = v.def;
    const ok = rng.chance(v.chance);
    m.done.push(`gig:${id}`);
    learn(m, 1.5);
    const net = payout(next, m, (rng.int(d.pay[0], d.pay[1]) + (d.perFan ?? 0) * m.fans) * (ok ? 1 : 0.6), false);
    const gain = addFans(m, ok ? rng.int(d.gain[0], d.gain[1]) + m.fans * d.pct : d.gain[0] / 3);
    addStress(next, m, d.stress);
    m.ruf = clamp(m.ruf + (d.ruf ?? 0) + (ok ? 1 : -1), 0, 100);
    addStat(next, 'happiness', ok ? 3 : -2);
    if (ok) bondMates(next, 1);
    return `${d.emoji} ${rng.pick(ok ? d.ok : d.flop)}${net > 0 ? tr` ${formatMoney(net, next)} für dich.` : ''}${gain > 0 ? tr` ${crowdText(gain)} neue Fans.` : ''}`;
  });
}

export interface TourView { def: MusicTour; reason?: string; seen: number; pay: number }
/** Ergebnis einer Tour bei dieser Stimmung (0 bis 1). */
function tourResult(m: MusikData, t: MusicTour, perf: number, age: number) {
  const seen = Math.round(Math.min(t.cap, m.fans * t.rate) * (0.6 + 0.8 * perf));
  const nostalgia = m.back !== undefined && age - m.back <= 2 ? 1.4 : 1;
  return { seen, euro: seen * t.price * t.margin * (1.9 * perf - 0.1) * nostalgia };
}
export function musicTours(state: GameState): TourView[] {
  const m = activeMusic(state);
  if (!m) return [];
  const age = state.character.age;
  const album = m.albums.some((a) => a.band === m.name && age - a.age <= 3) || (m.back !== undefined && age - m.back <= 2);
  const l = life(state);
  return DATA.tours.map((def, i) => {
    const reason = jailed(state) ? tr`Nicht aus der Haft.` : m.done.includes('tour') ? tr`Dieses Jahr gab es schon eine Tour.` : m.fans < def.minFans ? tr`Ab ${crowdText(def.minFans)} Fans.`
      : i > 0 && !album ? tr`Erst mit einem frischen Album.` : def.free && l.job && l.job.id !== JOB ? tr`Dein Job gibt dir dafür nicht frei.` : def.free && age < 16 ? tr`Ab 16.` : undefined;
    const r = tourResult(m, def, 0.55, age);
    return { def, ...(reason ? { reason } : {}), seen: r.seen, pay: Math.round(world.localPrice(state, r.euro * split(m)) * 0.75) };
  });
}

export function startTour(state: GameState, content: LifeContent, id: string): Result {
  const v = musicTours(state).find((x) => x.def.id === id);
  if (!v || v.reason || currentScene(state)) return no(state, v?.reason ?? tr`Gerade nicht möglich.`);
  const next = clone(state);
  const text = withRng(next, (rng) => {
    const m = peekMusic(next)!;
    m.done.push('tour');
    const mate = m.mates.length ? rng.pick(m.mates).name : tr`Der Busfahrer`;
    openScene(next, content, rng, 'tour' as SceneKind, {
      tour: id, base: clamp(0.5 + (liveSkill(next, m) - v.def.diff) / 60, 0.1, 0.95), sceneTitle: v.def.name, speaker: tr`Gitti, Tourleitung`, employer: m.name, title: mate, band: m.solo ? 0 : 1, gross: v.def.minFans >= 50_000 ? 1 : 0,
    });
    return tr`${v.def.emoji} Abfahrt! ${v.def.name} mit „${m.name}“.`;
  });
  return { state: next, success: true, text };
}

const tourMood = (base: number, perf: number) => clamp(base * 0.45 + perf * 0.75 - 0.05, 0.02, 1);
registerSceneKind('tour' as SceneKind, {
  label: tr`Stimmung auf der Tour`,
  chance: (_s, sc, perf) => tourMood(Number(sc.ctx.base), perf),
  finish: (state, _content, sc, perf, rng) => {
    const m = peekMusic(state);
    const t = byId(DATA.tours, String(sc.ctx.tour));
    if (!m) return { text: tr`Die Tour ist vorbei.`, emoji: '🚐', good: false };
    const mood = clamp(tourMood(Number(sc.ctx.base), perf) + gauss(rng) * 0.05, 0, 1);
    const n = (k: string) => Number(sc.ctx[k]) || 0;
    const r = tourResult(m, t, mood, state.character.age);
    const net = payout(state, m, r.euro * (1 + n('geld') / 100), false);
    const gain = addFans(m, m.fans * (0.04 + 0.22 * mood + n('fans') / 100) + rng.int(5, 60));
    addStress(state, m, t.stress - mood * 8 + n('stress'));
    m.ruf = clamp(m.ruf + (mood - 0.45) * 12 + n('ruf'), 0, 100);
    learn(m, 3);
    m.tours.push({ id: t.id, age: state.character.age, perf: Math.round(mood * 100), seen: r.seen });
    bondMates(state, Math.round((mood - 0.45) * 14) + n('bond'));
    addStat(state, 'happiness', mood >= 0.5 ? 6 : -3);
    addStat(state, 'health', -2);
    const partner = partnerOf(state);
    if (partner) partner.bond = clamp(partner.bond - 3, 0, 100);
    setFlag(state, 'auf_tour', true);
    if (t.id === 'stadien' || t.id === 'welt') setFlag(state, 'stadiontour', true);
    const feel = mood >= 0.8 ? tr`Davon werden sie noch ihren Enkeln erzählen.` : mood >= 0.5 ? tr`Laut, verschwitzt, schön.` : mood >= 0.3 ? tr`Der Bus riecht nach Streit.` : tr`Am Ende spricht nur noch das Navi.`;
    const text = tr`${t.emoji} ${t.name}: ${crowdText(r.seen)} Leute waren da. ${feel} ${net >= 0 ? tr`${formatMoney(net, state)} für dich` : tr`${formatMoney(-net, state)} Verlust`}, ${crowdText(gain)} neue Fans.`;
    log(state, text);
    if (partner && partner.bond < 35) log(state, tr`${partner.firstName} hat die Zahnbürsten sortiert. Deine liegt draußen.`);
    return { text, emoji: mood >= 0.5 ? '🤩' : '😮‍💨', good: mood >= 0.45 };
  },
});

// ---------------------------------------------------------------------------
// Bandleben

export const EVENING_COST = 150;
export function bandAction(state: GameState, id: 'proben' | 'abend' | 'pause'): Result {
  const m0 = activeMusic(state);
  if (!m0) return no(state, '');
  if (m0.done.includes(id) || jailed(state)) return no(state, jailed(state) ? tr`Nicht aus der Haft.` : tr`Dieses Jahr schon gemacht.`);
  const cost = world.localPrice(state, EVENING_COST);
  if (id === 'abend' && state.character.money < cost) return no(state, tr`Zu teuer.`);
  return act(state, (next, m, rng) => {
    m.done.push(id);
    if (id === 'proben') {
      learn(m, 3 + m.talent / 40);
      addStress(next, m, 5);
      return m.solo ? tr`🎼 Du übst, bis die Finger glühen. Die Nachbarn kennen jetzt alle Texte.` : tr`🎼 Zehn Wochen Proberaum. Ihr klingt enger, und der Teppich lebt.`;
    }
    if (id === 'abend') {
      spend(next, 'musik', cost);
      m.stress = clamp(m.stress - 18, 0, 100);
      bondMates(next, 7);
      addStat(next, 'happiness', 3);
      return m.solo ? tr`🎳 Ein Abend ohne Musik. Du hattest vergessen, dass Stille auch gut klingt.` : rng.pick([tr`🎳 Bowling mit der Band. Niemand redet über Musik, alle lachen.`, tr`🍕 Pizza auf dem Proberaumdach. Ihr redet bis vier Uhr früh und ausnahmsweise nicht über Geld.`]);
    }
    m.stress = clamp(m.stress - 38, 0, 100);
    m.fans = Math.round(m.fans * 0.93);
    addStat(next, 'health', 2);
    return tr`🏝️ Auszeit. Kein Studio, keine Bühne, kein Bassist um vier Uhr früh.`;
  }, false);
}

/** Stufe im Beruf: 0 Straße, 1 Berufsmusik, 2 Plattenvertrag, 3 Star. */
const level = (m: MusikData) => (m.fans >= 1_500_000 ? 3 : m.deal || m.fans >= 80_000 ? 2 : m.fans >= 2000 ? 1 : 0);
const BASE_PAY = [6000, 12_000, 18_000, 24_000];
const jobTitle = (m: MusikData, lvl: number) => [tr`Straßenmusiker/in`, tr`Berufsmusiker/in`, tr`Musikprofi`, musicGenre(m.genre).star][lvl];
/** Grundeinkommen aus Unterricht und kleinen Auftritten plus Tantiemen. */
const jobPay = (state: GameState, m: MusikData, lvl: number) => world.localPrice(state, BASE_PAY[lvl] + m.catalog);

function refreshJob(state: GameState) {
  const m = peekMusic(state);
  if (!m || !isMusician(state)) return;
  const lvl = level(m);
  updateOwnJob(state, jobTitle(m, lvl), jobPay(state, m, lvl), lvl, m.deal ? labelDef(m.deal.label).name : m.name);
}

export function fullTimeBlock(state: GameState): string | undefined {
  const m = activeMusic(state);
  if (!m) return tr`Gerade nicht möglich.`;
  if (state.character.age < 16) return tr`Ab 16.`;
  if (jailed(state)) return tr`Nicht aus der Haft.`;
  if (life(state).retired) return tr`Du bist in Rente. Musik machst du nur noch zum Vergnügen.`;
  return m.skill < 25 ? tr`Ab Können ${25}.` : undefined;
}

/** Musik zum Beruf machen (der alte Job endet) oder wieder nebenbei. */
export function goFullTime(state: GameState): Result {
  const b = fullTimeBlock(state) ?? (isMusician(state) ? tr`Das ist schon dein Beruf.` : undefined);
  if (b) return no(state, b);
  return act(state, (next, m) => {
    const old = life(next).job?.title;
    const lvl = level(m);
    enterOwnJob(next, JOB, jobTitle(m, lvl), jobPay(next, m, lvl), lvl, m.deal ? labelDef(m.deal.label).name : m.name);
    addStat(next, 'happiness', 6);
    return old ? tr`🎤 Du kündigst als ${old} und lebst ab jetzt von der Musik. Deine Familie fragt vorsichtig nach dem Plan B.` : tr`🎤 Ab jetzt lebst du von der Musik. Oder sie von dir.`;
  }, false);
}

export function quitFullTime(state: GameState): Result {
  if (!isMusician(state)) return no(state, '');
  return act(state, (next) => {
    leaveOwnJob(next, JOB, 'gekündigt');
    return tr`🎤 Musik machst du ab jetzt wieder nebenbei. Der Bus gehört trotzdem noch dir.`;
  }, false);
}

function endBand(state: GameState, m: MusikData) {
  const age = state.character.age;
  m.status = 'ende';
  m.ended = age;
  m.old = [...m.old.filter((o) => !m.mates.some((x) => x.id === o.id)), ...m.mates];
  m.mates = [];
  m.offers = [];
  m.deal = null;
  m.past.push({ name: m.name, genre: m.genre, from: m.since, to: age });
  setFlag(state, 'band_getrennt', true);
  leaveOwnJob(state, JOB, 'karriereende');
}

/** Band auflösen oder Solokarriere beenden. Ein Comeback bleibt möglich. */
export function splitUp(state: GameState): Result {
  if (!activeMusic(state)) return no(state, '');
  return act(state, (next, m) => {
    const solo = m.solo;
    bondMates(next, -8);
    endBand(next, m);
    addStat(next, 'happiness', -5);
    return solo ? tr`🎤 „${m.name}“ sagt Tschüss. Zum ersten Mal. So etwas hält in der Branche meistens zwei Jahre.` : tr`💔 „${m.name}“ löst sich auf. In der Pressemitteilung steht „kreative Differenzen“. Es ging um einen Kühlschrank.`;
  }, false);
}

function soloStep(state: GameState, m: MusikData): string {
  bondMates(state, -22);
  m.past.push({ name: m.name, genre: m.genre, from: m.since, to: state.character.age });
  m.old = [...m.old, ...m.mates];
  m.mates = [];
  const band = m.name;
  m.solo = true;
  m.name = `${state.character.firstName} ${state.character.lastName}`;
  m.fans = Math.round(m.fans * 0.7);
  m.stress = 10;
  setFlag(state, 'solokarriere', true);
  return tr`🎤 Du gehst solo. „${band}“ erfährt es aus dem Radio. ${crowdText(m.fans)} Fans kommen mit.`;
}
export function goSolo(state: GameState): Result {
  const m0 = activeMusic(state);
  if (!m0 || m0.solo) return no(state, '');
  return act(state, (next, m) => soloStep(next, m), false);
}

// ---------------------------------------------------------------------------
// Comeback

export interface ComebackView { years: number; chance: number; mates: Person[]; reason?: string }
export function comebackView(state: GameState): ComebackView | null {
  const m = peekMusic(state);
  if (!m || m.status !== 'ende') return null;
  const years = state.character.age - (m.ended ?? 0);
  const mates = m.old.flatMap((x) => { const p = personById(state, x.id); return p?.alive ? [p] : []; }).slice(-FULL_BAND);
  const bond = mates.length ? mates.reduce((s, p) => s + p.bond, 0) / mates.length : 60;
  const reason = jailed(state) ? tr`Nicht aus der Haft.` : years < 2 ? tr`Frühestens zwei Jahre nach dem Ende.` : m.done.includes('comeback') ? tr`Dieses Jahr hat es nicht geklappt.` : undefined;
  return { years, mates, chance: clamp(0.25 + bond / 150 + Math.min(12, years) * 0.02, 0.1, 0.95), ...(reason ? { reason } : {}) };
}

/** Wieder da: je länger weg, desto mehr Nostalgie. */
function doComeback(state: GameState, content: LifeContent, rng: Rng, m: MusikData): string {
  const age = state.character.age;
  const years = age - (m.ended ?? age);
  const old = m.old.filter((x) => personById(state, x.id)?.alive).slice(-FULL_BAND);
  const last = m.past.at(-1);
  if (last && last.name === m.name) m.past.pop();
  m.status = 'aktiv';
  delete m.ended;
  m.back = age;
  m.done = [];
  if (!m.solo) {
    m.mates = old;
    m.old = m.old.filter((x) => !old.includes(x));
    for (const { person } of musicMates(state)) person.bond = clamp(Math.max(person.bond, 35) + 10, 0, 100);
    while (m.mates.length < FULL_BAND) recruit(state, content, rng, m);
  }
  m.stress = 22;
  m.fans = Math.max(m.fans, Math.round(m.peak * (0.25 + 0.45 * Math.min(1, years / 12))));
  m.ruf = clamp(m.ruf + 5, 0, 100);
  setFlag(state, 'comeback', true);
  addStat(state, 'happiness', 10);
  return tr`🔥 Comeback! „${m.name}“ steht nach ${years} Jahren wieder auf der Bühne. ${crowdText(m.fans)} Fans haben die alten Shirts gefunden. Sie passen nicht mehr allen.`;
}

export function tryComeback(state: GameState, content: LifeContent): Result {
  const v = comebackView(state);
  if (!v || v.reason) return no(state, v?.reason ?? '');
  return act(state, (next, m, rng) => {
    if (rng.chance(v.chance)) return doComeback(next, content, rng, m);
    m.done.push('comeback');
    addStat(next, 'happiness', -3);
    const p = v.mates.length ? rng.pick(v.mates).firstName : undefined;
    return p ? tr`📞 ${p} geht ran, hört „Comeback“ und legt auf. Vielleicht nächstes Jahr.` : tr`📞 Der Veranstalter sagt, es sei gerade „kein Nostalgiejahr“.`;
  }, false);
}

// ---------------------------------------------------------------------------
// Plattenvertrag

const TERMS: Record<LabelKind, { share: [number, number]; push: number; perFan: number; base: number; albums: [number, number] }> = {
  klein: { share: [55, 65], push: 1500, perFan: 0.2, base: 500, albums: [1, 1] },
  indie: { share: [42, 52], push: 9000, perFan: 0.5, base: 3000, albums: [1, 2] },
  major: { share: [16, 24], push: 90_000, perFan: 1.1, base: 25_000, albums: [2, 4] },
  hai: { share: [6, 10], push: 45_000, perFan: 1.6, base: 40_000, albums: [4, 6] },
};

function makeOffers(state: GameState, m: MusikData, rng: Rng) {
  const kinds: LabelKind[] = m.fans < 6000 ? ['klein', 'indie', 'hai'] : m.fans < 40_000 ? ['indie', 'major', 'hai'] : ['indie', 'major', 'major', 'hai'];
  const pool = DATA.labels.filter((l) => kinds.includes(l.kind));
  const out: LabelOffer[] = [];
  for (let i = 0; i < 1 + Number(rng.chance(0.55)) && pool.length; i++) {
    const l = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    const t = TERMS[l.kind];
    out.push({
      id: `${l.id}_${state.character.age}`, label: l.id, share: rng.int(t.share[0], t.share[1]) / 100, push: t.push + Math.round(m.fans * (l.kind === 'major' ? 0.15 : 0.05)), albums: rng.int(t.albums[0], t.albums[1]),
      advance: Math.round(Math.min(6_000_000, t.base + m.fans * t.perFan) * (0.8 + rng.next() * 0.5) / 100) * 100, until: state.character.age + 1,
    });
  }
  m.offers = out;
}

export interface LabelOfferView { offer: LabelOffer; def: LabelDef; advance: number; haggle: number; warning?: string }
export function labelOffers(state: GameState): LabelOfferView[] {
  const m = activeMusic(state);
  const lawyer = advisorTier(state, 'anwalt');
  return (m?.offers ?? []).map((offer) => {
    const def = labelDef(offer.label);
    return {
      offer, def, advance: Math.round(world.localPrice(state, offer.advance * split(m!)) * 0.75), haggle: clamp(0.42 + (state.character.stats.smarts - 50) / 110 + lawyer * 0.12, 0.1, 0.92),
      ...(lawyer ? { warning: def.kind === 'hai' ? tr`Dein Anwalt: Auf Seite 61 gehören denen auch 30 % der Gagen. Finger weg.` : tr`Dein Anwalt findet nichts Schlimmes.` } : def.kind === 'hai' ? { warning: tr`Der Vertrag hat 94 Seiten. Du hast die Bilder angeschaut.` } : {}),
    };
  });
}
export const currentLabel = (m: MusikData) => (m.deal ? labelDef(m.deal.label) : undefined);

export function signDeal(state: GameState, id: string): Result {
  const v = labelOffers(state).find((x) => x.offer.id === id);
  if (!v || jailed(state)) return no(state, tr`Dieses Angebot ist weg.`);
  return act(state, (next, m) => {
    const o = v.offer;
    m.deal = { label: o.label, share: o.share, push: o.push, albums: o.albums, open: o.advance, since: next.character.age };
    m.offers = [];
    const own = o.advance * split(m);
    m.earned += Math.round(own);
    const net = payProject(next, 'musik', world.localPrice(next, own));
    setFlag(next, 'plattenvertrag', true);
    addStat(next, 'happiness', 8);
    return tr`✍️ Unterschrieben! ${v.def.name} nimmt „${m.name}“ unter Vertrag. Anteil: ${Math.round(o.share * 100)} %, Alben: ${o.albums}. Vom Vorschuss bleiben dir ${formatMoney(net, next)}.`;
  }, false);
}

export function haggleDeal(state: GameState, id: string): Result {
  const v = labelOffers(state).find((x) => x.offer.id === id);
  if (!v || v.offer.tried) return no(state, tr`Mehr ist nicht drin.`);
  return act(state, (_next, m, rng) => {
    const o = m.offers.find((x) => x.id === id)!;
    o.tried = true;
    if (rng.chance(v.haggle)) {
      o.share = Math.round((o.share + 0.05) * 100) / 100;
      o.advance = Math.round(o.advance * 1.25);
      return tr`🤝 Du schweigst so lange, bis ${v.def.name} nachlegt: ${Math.round(o.share * 100)} % und mehr Vorschuss.`;
    }
    if (rng.chance(0.4)) {
      m.offers = m.offers.filter((x) => x.id !== id);
      return tr`🤝 ${v.def.name} zieht das Angebot zurück. Den Kugelschreiber wollen sie auch wieder.`;
    }
    return tr`🤝 ${v.def.name} lacht freundlich. Alles bleibt, wie es ist.`;
  }, false);
}

export function refuseDeal(state: GameState, id: string): Result {
  const next = clone(state);
  const m = peekMusic(next);
  if (m) m.offers = m.offers.filter((x) => x.id !== id);
  return { state: next, success: true, text: tr`Du lehnst ab. Unabhängig klingt auch gut.` };
}

export const buyoutCost = (state: GameState, m: MusikData) => (m.deal ? world.localPrice(state, Math.max(8000, m.deal.open * 1.2 + m.deal.albums * m.fans * 0.15)) : 0);
export function buyOut(state: GameState): Result {
  const m0 = activeMusic(state);
  if (!m0?.deal || state.character.money < buyoutCost(state, m0)) return no(state, tr`Dafür fehlt das Geld.`);
  return act(state, (next, m) => {
    const cost = buyoutCost(next, m);
    spend(next, 'musik', cost);
    const name = labelDef(m.deal!.label).name;
    m.deal = null;
    m.ruf = clamp(m.ruf + 6, 0, 100);
    return tr`✂️ Du kaufst dich bei ${name} frei (${formatMoney(cost, next)}). Im Aufzug drückst du alle Knöpfe.`;
  }, false);
}

export const catalogValue = (state: GameState) => world.localPrice(state, (peekMusic(state)?.catalog ?? 0) * 6);
export function sellCatalog(state: GameState): Result {
  const v = catalogValue(state);
  if (v < world.localPrice(state, 1000)) return no(state, tr`Deine Songs bringen noch zu wenig ein.`);
  return act(state, (next, m) => {
    m.earned += Math.round(m.catalog * 6);
    m.catalog = 0;
    m.ruf = clamp(m.ruf - 6, 0, 100);
    const net = payProject(next, 'musik', v);
    setFlag(next, 'songs_verkauft', true);
    return tr`📜 Du verkaufst die Rechte an deinen Songs für ${formatMoney(net, next)} nach Steuern. Morgen läuft dein größter Hit in einer Werbung für Kloreiniger.`;
  }, false);
}

// ---------------------------------------------------------------------------
// Jahreslauf und Anmeldungen

function awards(state: GameState, m: MusikData, rng: Rng, age: number) {
  const top = Math.max(0, ...m.albums.filter((a) => a.age === age - 1).map((a) => a.critics));
  const hit = m.songs.some((s) => s.out === age - 1 && (s.pos ?? 999) <= 3);
  const won = (n: string) => m.awards.some((a) => a.name === n);
  const give = (name: string, text: string) => {
    m.awards.push({ age, name });
    addFans(m, m.fans * 0.08);
    m.ruf = clamp(m.ruf + 5, 0, 100);
    addStat(state, 'happiness', 8);
    setFlag(state, 'musikpreis', true);
    log(state, text, age);
  };
  const leise = tr`Die Leise`;
  const laute = tr`Die Laute`;
  const ehre = tr`Die Uralte Laute`;
  if (age - m.since <= 5 && !won(leise) && m.fans >= 1500 && (top >= 58 || hit) && rng.chance(0.3)) give(leise, tr`🏆 „${m.name}“ gewinnt „Die Leise“, den Preis für neue Musik. Die Dankesrede geht im Applaus unter.`);
  else if (m.fans >= 60_000 && (top >= 74 || hit) && rng.chance(0.3 / (1 + 0.6 * m.awards.length))) { setFlag(state, 'die_laute', true); give(laute, tr`🏆 „Die Laute“ geht an „${m.name}“. Der wichtigste Musikpreis des Landes ist aus Blei und passt in keinen Koffer.`); }
  else if (age >= 58 && m.peak >= 100_000 && !won(ehre) && rng.chance(0.15)) give(ehre, tr`🏆 Für dein Lebenswerk bekommst du „Die Uralte Laute“. Du bist noch gar nicht fertig.`);
}

function yearMusic(state: GameState, rng: Rng, age: number) {
  const m = peekMusic(state);
  if (!m) return;
  m.catalog = m.catalog < 5 ? 0 : m.catalog * 0.86;
  if (m.status === 'ende') {
    m.fans = Math.max(Math.round(m.peak * 0.05), Math.round(m.fans * 0.86));
    m.done = [];
    return;
  }
  const busy = m.done.length > 0 || m.released > 0 || m.written > 0;
  // Wer aus dem Leben oder der Band verschwindet
  for (const mate of [...m.mates]) {
    const p = personById(state, mate.id);
    if (p?.alive && p.bond >= 15) continue;
    if (p && !p.alive) {
      m.mates = m.mates.filter((x) => x.id !== mate.id);
      log(state, tr`🕯️ „${m.name}“ spielt das nächste Konzert mit einem leeren Mikrofonständer für ${mate.name}.`, age);
      addStat(state, 'happiness', -4);
      continue;
    }
    removeMate(m, mate.id);
    m.fans = Math.round(m.fans * 0.94);
    log(state, tr`🚪 ${mate.name} steigt bei „${m.name}“ aus. Die Nachricht kommt nachts um drei und besteht aus einem Wort.`, age);
  }
  if (jailed(state)) m.fans = Math.round(m.fans * 0.9);
  else m.fans = Math.round(m.fans * (1 - clamp((m.lastOut !== undefined && age - m.lastOut <= 2 ? 0.06 : 0.15) + (50 - m.ruf) / 900, 0.02, 0.25)));
  const cap = skillCap(m);
  m.skill = busy ? clamp(m.skill + (1.5 + m.talent / 50 + Number(hobbySkill(state) > 0) + Number(isMusician(state))) * (1 - m.skill / cap), Math.min(m.skill, cap), 100) : Math.max(5, m.skill - 1);
  if (m.stress > 70) { addStat(state, 'happiness', -2); addStat(state, 'health', -1); }
  m.stress = clamp(m.stress * 0.72 - 4, 0, 100);
  m.ruf = clamp(m.ruf + (50 - m.ruf) * 0.08, 0, 100);
  // Gute Leistung aus Berufsereignissen (jobPerformance) wird zu Fans.
  const j = life(state).job;
  if (j?.id === JOB) { m.fans = Math.round(m.fans * (1 + clamp((j.performance - 60) / 400, -0.1, 0.1))); j.performance = 60; }
  if (m.fans >= 1_500_000) setFlag(state, 'musikstar', true);
  awards(state, m, rng, age);
  // Labels
  m.offers = m.offers.filter((o) => o.until >= age);
  if (m.deal && age - Math.max(m.deal.since, ...m.albums.map((a) => a.age)) >= 5) {
    log(state, tr`📪 ${labelDef(m.deal.label).name} wartet seit fünf Jahren auf ein Album und löst den Vertrag auf. Den Vorschuss darfst du behalten, den Kalender nicht.`, age);
    m.deal = null;
  }
  if (!m.deal && !m.offers.length && !jailed(state) && age >= 16 && m.fans >= 1200 && m.lastOut !== undefined && age - m.lastOut <= 2 && rng.chance(m.best ? 0.6 : 0.35)) {
    makeOffers(state, m, rng);
    log(state, m.offers.length > 1 ? tr`📨 Zwei Labels wollen „${m.name}“ unter Vertrag nehmen.` : tr`📨 ${labelDef(m.offers[0].label).name} will „${m.name}“ unter Vertrag nehmen.`, age);
  }
  m.written = 0;
  m.released = 0;
  m.done = [];
  m.yr = m.fans;
  refreshJob(state);
}

registerYearHook((state, _content, rng, age) => { if (state.character.alive) yearMusic(state, rng, age); });

registerOwnCareer(JOB, {
  year: (state) => { if (!activeMusic(state)) leaveOwnJob(state, JOB, 'karriereende'); return 0; },
  promote: (state) => { const m = activeMusic(state); if (m) addFans(m, m.fans * 0.3 + 200); return !!m; },
  reason: () => tr`Läuft unter Abenteuer → Projekte → 🎸 Musik.`,
});

// Tantiemen, solange Musik nicht der Hauptberuf ist (sonst stecken sie im Gehalt).
registerIncome((state, _rng, age) => {
  const m = peekMusic(state);
  if (!m || isMusician(state) || m.catalog < 20) return 0;
  const sum = world.localPrice(state, m.catalog);
  m.earned += Math.round(m.catalog);
  if (m.catalog >= 500) log(state, tr`📻 Tantiemen für deine Songs: ${formatMoney(sum, state)} (brutto).`, age);
  return sum;
});
registerWealth((state) => catalogValue(state), 'musik');
registerFameSource((state) => {
  const m = peekMusic(state);
  if (!m || m.fans < 300) return 0;
  return clamp((Math.log10(m.fans) - 2.4) * 18 + (['gesang'].includes(m.part) || m.solo ? 2 : -2), 0, 96) * (m.status === 'aktiv' ? 1 : 0.7);
});

/** Alte Spielstände: Wer den früheren Job „Musik“ hatte, bekommt eine passende Solokarriere. */
export function migrateMusic(state: GameState): GameState {
  if (!isMusician(state) || peekMusic(state)) return state;
  const next = clone(state);
  const lvl = clamp(life(next).job?.level ?? 0, 0, 3);
  const m: MusikData = {
    name: `${next.character.firstName} ${next.character.lastName}`, genre: 'pop', part: 'gesang', solo: true, since: life(next).job!.sinceAge, status: 'aktiv', skill: [28, 46, 64, 82][lvl], talent: [45, 55, 70, 85][lvl],
    fans: [300, 9000, 90_000, 2_000_000][lvl], peak: [300, 9000, 90_000, 2_000_000][lvl], ruf: 55, stress: 10, songs: [], albums: [], mates: [], old: [], deal: null, offers: [], tours: [], awards: [], past: [], nextId: 1,
    written: 0, released: 0, done: [], catalog: [0, 800, 8000, 120_000][lvl], earned: 0,
  };
  life(next).musik = m;
  setFlag(next, 'musiker', true);
  refreshJob(next);
  return next;
}

// ---------------------------------------------------------------------------
// Momente und Ereignisse

const lastSong = (m: MusikData) => [...m.songs].filter((s) => s.out !== undefined).sort((a, b) => (a.pos ?? 500) - (b.pos ?? 500))[0] ?? m.songs.at(-1);

/** Bedingungen für Momente und Ereignisse. */
function test(state: GameState, m: MusikData | undefined, key: string, v: unknown): boolean | undefined {
  if (key === 'aktiv') return (m?.status === 'aktiv') === !!v;
  if (key === 'ende') return (m?.status === 'ende') === !!v;
  if (!m) return false;
  const n = Number(v);
  switch (key) {
    case 'band': return (!m.solo && musicMates(state).length > 0) === !!v;
    case 'solo': return m.solo === !!v;
    case 'minFans': return m.fans >= n;
    case 'maxFans': return m.fans <= n;
    case 'minPeak': return m.peak >= n;
    case 'vertrag': return !!m.deal === !!v;
    case 'hai': return (!!m.deal && labelDef(m.deal.label).kind === 'hai') === !!v;
    case 'song': return m.songs.some((s) => s.out !== undefined) === !!v;
    case 'schublade': return drawer(m).length >= n;
    case 'hit': return ((m.best ?? 999) <= 10) === !!v;
    case 'album': return m.albums.length > 0 === !!v;
    case 'verriss': return m.albums.some((a) => a.critics < 45 && state.character.age - a.age <= 2) === !!v;
    case 'jahreWeg': return m.ended !== undefined && state.character.age - m.ended >= n;
    case 'stress': return m.stress >= n;
    case 'beruf': return isMusician(state) === !!v;
    default: return undefined;
  }
}

/** Wirkungen für Momente und Ereignisse. */
function change(state: GameState, content: LifeContent, rng: Rng, key: string, v: unknown, mateId?: string): string | void {
  if (key === 'start') {
    const o = v as { genre?: string; solo?: boolean; mit?: boolean };
    if (activeMusic(state) || state.character.age < MUSIC_MIN_AGE) return;
    const solo = !!o.solo;
    const genre = o.genre ?? rng.pick(DATA.genres).id;
    const want = o.mit ? personById(state, state.subjectId) : undefined;
    if (want?.temp) { want.temp = false; want.role = 'freund'; want.origin = 'band'; }
    return `${begin(state, content, rng, { genre, part: rng.pick(DATA.parts).id, solo, name: rng.pick(musicNames(state, solo)) }, want)} ${tr`Weiter geht es unter Abenteuer bei „Projekte“.`}`;
  }
  const m = peekMusic(state);
  if (!m) return;
  const n = Number(v);
  switch (key) {
    case 'fans': addFans(m, m.fans * (n / 100) + (n > 0 ? rng.int(3, 30) : 0)); return;
    case 'ruf': m.ruf = clamp(m.ruf + n, 0, 100); return;
    case 'stress': m.stress = clamp(m.stress + n, 0, 100); return;
    case 'skill': m.skill = clamp(m.skill + n, 0, 100); return;
    case 'katalog': m.catalog = Math.max(0, m.catalog * (1 + n / 100)); return;
    case 'alle': bondMates(state, n); return;
    case 'stats': for (const [k, x] of Object.entries(v as Partial<Record<StatKey, number>>)) addStat(state, k as StatKey, x ?? 0); return;
    case 'mate': {
      const p = personById(state, mateId);
      if (p) p.bond = clamp(p.bond + n, 0, 100);
      return;
    }
    case 'geht': {
      const mate = m.mates.find((x) => x.id === mateId);
      if (!mate) return;
      removeMate(m, mate.id);
      m.fans = Math.round(m.fans * 0.94);
      return tr`${mate.name} verlässt die Band.`;
    }
    case 'neu': if (m.status === 'aktiv' && !m.solo && m.mates.length < FULL_BAND) return tr`${recruit(state, content, rng, m).firstName} ist neu in der Band.`; return;
    case 'song': {
      const theme = rng.pick(songThemes(state)).def.id;
      const s: Song = { id: m.nextId++, title: newTitle(m, rng, theme), theme, q: clamp(Math.round(songBase(state, m, theme) + n + gauss(rng) * 6), 5, 100), age: state.character.age };
      m.songs.push(s);
      return tr`„${s.title}“ liegt jetzt in deiner Schublade.`;
    }
    case 'frei': m.deal = null; return;
    case 'solo': if (m.status === 'aktiv' && !m.solo) return soloStep(state, m); return;
    case 'aus': if (m.status === 'aktiv') { bondMates(state, -8); endBand(state, m); return tr`„${m.name}“ gibt es nicht mehr.`; } return;
    case 'comeback': if (m.status === 'ende') return doComeback(state, content, rng, m); return;
    default:
  }
}

const fillMusic = (state: GameState, text: string, mate?: string) => {
  const m = peekMusic(state);
  if (!m) return text;
  return text
    .replace(/\{band\}/g, m.name)
    .replace(/\{mitglied\}/g, mate ?? m.mates[0]?.name ?? m.old.at(-1)?.name ?? tr`Der Bassist`)
    .replace(/\{song\}/g, lastSong(m)?.title ?? tr`dein neuer Song`)
    .replace(/\{album\}/g, m.albums.at(-1)?.title ?? tr`dein Album`)
    .replace(/\{label\}/g, m.deal ? labelDef(m.deal.label).name : tr`Das Label`);
};

registerProjectKind({
  id: 'musik',
  emoji: '🎸',
  name: tr`Musik`,
  pitch: tr`Band, Songs, Touren, Streit.`,
  minAge: MUSIC_MIN_AGE,
  order: 5,
  status: (s) => { const m = peekMusic(s); return !m ? null : m.status === 'ende' ? tr`${m.name} · getrennt` : tr`${m.name} · ${crowdText(m.fans)} Fans`; },
  active: (s) => !!activeMusic(s) && !jailed(s),
  amount: (s) => world.localPrice(s, Math.max(400, (peekMusic(s)?.fans ?? 0) * 0.12)),
  when: (s, key, v) => test(s, peekMusic(s), key, v),
  context: (s, _def, rng): Record<string, string> => { const mates = musicMates(s); if (!mates.length) return {}; const x = rng.pick(mates); return { mate: x.mate.id, mateName: x.person.firstName }; },
  fill: (s, text, data) => fillMusic(s, text, data.mateName as string | undefined),
  fx: (s, key, v, rng, _amount, data, content) => change(s, content, rng, key, v, data.mate as string | undefined),
  moments: DATA.moments,
});

registerLifeCondition('musik', (s, v) => {
  const m = peekMusic(s);
  if (typeof v === 'boolean') return !!m === v;
  return Object.entries(v as Record<string, unknown>).every(([k, x]) => test(s, m, k, x) === true);
});
registerLifeEffect('musik', (content) => (s, v, rng) => {
  const notes = Object.entries(v as Record<string, unknown>).map(([k, x]) => change(s, content, rng, k, x, s.subjectId ?? undefined)).filter(Boolean);
  for (const t of notes) log(s, t as string);
  refreshJob(s);
});

registerTextWords((s): Record<string, string> => {
  const m = peekMusic(s);
  if (!m) return {};
  const out = m.songs.filter((x) => x.out !== undefined);
  const hit = [...out].sort((a, b) => (a.pos ?? 999) - (b.pos ?? 999) || b.q - a.q)[0] ?? m.songs[0];
  return { band: m.name, hit: hit?.title ?? tr`Lied ohne Titel` };
});

registerMetric('musikFans', (c) => peekMusic(c.state)?.peak ?? 0);
registerMetric('musikAlben', (c) => peekMusic(c.state)?.albums.length ?? 0);
registerMetric('musikSongs', (c) => peekMusic(c.state)?.songs.length ?? 0);
registerMetric('musikTouren', (c) => peekMusic(c.state)?.tours.length ?? 0);

// ---------------------------------------------------------------------------
// Lebensende und Hinweise

/** Alle Bands und Projekte für Lebenslauf und Rückblick. */
export function musicHistory(state: GameState): { name: string; emoji: string; from: number; to: number; albums: number; best?: number }[] {
  const m = peekMusic(state);
  if (!m) return [];
  const all = [...m.past, ...(m.status === 'aktiv' ? [{ name: m.name, genre: m.genre, from: m.since, to: state.character.age }] : [])];
  return all.map((x) => {
    const albums = m.albums.filter((a) => a.band === x.name);
    const best = Math.min(999, ...albums.map((a) => a.pos ?? 999), ...m.songs.filter((s) => s.out !== undefined && s.out >= x.from && s.out <= x.to).map((s) => s.pos ?? 999));
    return { name: x.name, emoji: musicGenre(x.genre).emoji, from: x.from, to: x.to, albums: albums.length, ...(best < 999 ? { best } : {}) };
  });
}

/** Ein Satz, was sich gerade lohnt. */
export function musicHint(state: GameState): string {
  const m = activeMusic(state);
  if (!m) return '';
  const free = freeSongs(m).length;
  const tours = musicTours(state);
  if (m.stress >= 60) return m.solo ? tr`Du läufst heiß. Gönn dir eine Pause, sonst kracht es.` : tr`In der Band knistert es. Macht zusammen einen Abend frei, sonst kracht es.`;
  if (m.offers.length) return tr`Ein Label wartet auf deine Antwort.`;
  if (!m.solo && m.mates.length < FULL_BAND) return tr`Auf der Bühne ist ein Platz leer. Such jemanden.`;
  if (!m.songs.length) return tr`Schreib deinen ersten Song. Über irgendwas. Alle fangen so an.`;
  if (drawer(m).length && !m.released) return tr`In der Schublade liegt ein Song. Dort hört ihn keiner.`;
  if (free >= ALBUM_MIN && !m.done.includes('album')) return tr`Genug Songs für ein Album.`;
  if (tours.some((t) => !t.reason)) return tr`Die Straße ruft: Eine Tour ist möglich.`;
  if (!m.done.some((d) => d.startsWith('gig:'))) return tr`Raus aus dem Keller: Fans gewinnst du zuerst auf der Bühne.`;
  if (free < ALBUM_MIN) return ALBUM_MIN - free === 1 ? tr`Noch ein Song bis zum Album.` : tr`Noch ${ALBUM_MIN - free} Songs bis zum Album.`;
  return tr`Gutes Jahr. Lass die Instrumente kurz abkühlen.`;
}

/** Personen, die gerade in der Band sind (für die Ansicht Menschen). */
export const bandMate = (state: GameState, p: Person) => activeMusic(state)?.mates.find((x) => x.id === p.id);
export const oldMates = (state: GameState) => (peekMusic(state)?.old ?? []).flatMap((x) => { const p = people(state).list.find((y) => y.id === x.id); return p ? [p] : []; });
