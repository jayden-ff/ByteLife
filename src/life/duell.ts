/*
 * Duell zu zweit: Zwei Menschen leben abwechselnd an einem Handy, in derselben Stadt und im selben Jahrgang. Das Leben,
 * das gerade dran ist, ist der normale Spielstand. Das andere wartet als Text in state.extra.duell.andere, deshalb
 * speichern, exportieren und laden beide immer zusammen. Der andere Mensch steht als Person `mitspieler` im
 * Bekanntenkreis (Person.spieler), nur dieses Modul ändert sie. Was man dem anderen antut, wartet als Post und kommt
 * bei der Übergabe an (weitergeben). Aktionen, Antworten und Wettkämpfe stehen in duell-taten.ts, Texte in content/de/duell.json.
 */
import { applyEffects, clampStat, type Effects, type EventCatalog, type GameState, type Rng, type Stats } from '../core';
import { getCountry, place, world as worldState, type Appearance } from '../world';
import { tr } from '../i18n';
import { netWorth } from './assets';
import type { CharacterOptions } from './character';
import { peekFame } from './fame-state';
import { advisorTier, book } from './hooks';
import { justice, wantedLevel } from './justice';
import { migrateState } from './life';
import { breakUp, formatLifeText, living, partnerOf, people, personDies, playerGender, type FamilyWealth, type Gender, type Person } from './people';
import { startLifeAt } from './spaetstart';
import { peekStaat } from './staat';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

/** Feste Id des anderen Menschen im Bekanntenkreis. */
export const MITSPIELER = 'mitspieler';
/** Bis hierhin läuft ein Zug, wenn niemand mehr zum Abwechseln da ist. */
const OHNE_ENDE = 999;

export type Platz = 0 | 1;
export type Band = 'nichts' | 'paar' | 'ehe' | 'ex';

/** Was der andere bei der letzten Übergabe war. Werte und Geld sieht man erst nach dem Auskundschaften. */
export interface Steckbrief {
  firstName: string;
  lastName: string;
  gender: Gender;
  look?: Appearance;
  age: number;
  alive: boolean;
  beruf?: string;
  firma?: string;
  stadt: string;
  stadtId: string;
  haft: boolean;
  schule: boolean;
  krimi: boolean;
  /** Fester Partner aus der Spielwelt, nie der Mitspieler. */
  partner?: string;
  ehe?: boolean;
  kinder: number;
  /** Konto und Vermögen in Euro. */
  geld: number;
  vermoegen: number;
  stats: Stats;
  ruhm: number;
  affaere: boolean;
  /** Name des eigenen Landes und Zahl der überlebten Inselaufenthalte. */
  staat?: string;
  inseln?: number;
}

/** Unterwegs zum anderen: wirkt bei der Übergabe oder wartet dort auf eine Antwort. */
export interface Post {
  art: 'text' | 'tat' | 'antrag' | 'bitte' | 'duell';
  /** Id der Aktion, des Antrags oder des Wettkampfs. */
  id: string;
  /** Vorlage für die Zeile (art text). {name} ist, wer sie schickt. */
  text?: string;
  /** Fliegt die Tat auf? Sonst kommt sie von „Jemand“. */
  offen?: boolean;
  /** Nur bei Unfug aus der Nachbarschaft: Der Mitspieler war es nicht. */
  fremd?: boolean;
  /** Euro für den Empfänger, negativ kostet es. */
  eur?: number;
  taktik?: number;
  fx?: Effects;
  band?: Band;
}

/** Offene Frage an den Menschen, der dran ist. */
export interface Frage extends Post {
  /** Sichtbare Antworten: „s2“ aus der Aktion, „p5“ aus dem gemeinsamen Pool, feste wie „schuld“, „t0“, „nein“. */
  wahl: string[];
}

export interface Chronik { age: number; von: Platz | null; emoji: string; text: string; geheim?: boolean }

export interface DuellStart {
  figuren: [CharacterOptions, CharacterOptions];
  startAge: number;
  /** Jahre je Zug. */
  takt: number;
  /** Alter, mit dem beide aufhören. null = bis zum Lebensende. */
  ende: number | null;
  /** Beide Familien sind gleich wohlhabend. */
  gleich: boolean;
}

export interface DuellData {
  v: 1;
  /** Wer gerade spielt. */
  ich: Platz;
  brief: [Steckbrief, Steckbrief];
  /** Das wartende Leben als JSON, ohne dieses Feld. */
  andere: string;
  start: DuellStart;
  takt: number;
  ende: number | null;
  /** Mit diesem Alter ist das Handy weiterzugeben. */
  bis: number;
  /** −100 (Erzfeinde) bis 100 (unzertrennlich). */
  naehe: number;
  band: Band;
  post: Post[];
  fragen: Frage[];
  /** Was seit dem letzten Zug passiert ist, fertige Zeilen. */
  neues: string[];
  /** In diesem Zug schon gemacht. */
  genutzt: string[];
  /** Gemeinheiten in diesem Zug: Jede weitere fliegt leichter auf. */
  verdacht: number;
  punkte: [number, number];
  siege: [number, number];
  /** Wer hat den anderen in diesem Zug ausgekundschaftet? */
  einblick: boolean;
  /** Was die beiden einander schulden, in Euro. */
  schuld: [number, number];
  chronik: Chronik[];
  /** Ganzer Bildschirm außerhalb des normalen Lebens. */
  schirm: 'uebergabe' | 'neues' | 'geist' | 'zurueck' | 'ergebnis' | null;
  /** Nächste Geisterstunde des verstorbenen Mitspielers und die Auswahl dafür. */
  geistAb?: number;
  geistWahl?: number[];
  /** Zähler für gemeinsame Kinder. */
  kinder: number;
}

export const peekDuell = (state: GameState): DuellData | undefined => state.extra.duell as DuellData | undefined;
export function duell(state: GameState): DuellData {
  const d = peekDuell(state);
  if (!d) throw new Error(tr`Gerade läuft kein Duell.`);
  return d;
}
export const gegner = (d: DuellData): Steckbrief => d.brief[1 - d.ich];
export const mitspieler = (state: GameState): Person | undefined => people(state).list.find((p) => p.id === MITSPIELER);
export const kurs = (state: GameState): number => getCountry(world.countryId(state)).eurRate || 1;

/** Text mit dem Mitspieler als {name}, {sie}, {s:…|…}. */
export const sag = (state: GameState, text: string): string => formatLifeText({ ...state, subjectId: MITSPIELER }, text);

/** Euro gutschreiben oder abbuchen, in der Währung vor Ort. */
export function zahle(state: GameState, eur: number) {
  const n = Math.round(eur * kurs(state));
  if (!n) return;
  state.character.money += n;
  book(state, 'geschenke', n);
}

export const euro = (state: GameState, eur: number): string => formatMoney(eur * kurs(state), state);

export function punkte(d: DuellData, platz: Platz, n: number) {
  d.punkte[platz] = Math.max(0, d.punkte[platz] + n);
}

export function merke(state: GameState, c: Omit<Chronik, 'age'>) {
  const d = duell(state);
  d.chronik = [...d.chronik, { age: state.character.age, ...c }].slice(-60);
}

export function naeher(state: GameState, n: number) {
  const d = duell(state);
  d.naehe = Math.round(clamp(d.naehe + n, -100, 100));
  spiegeln(state);
}

// ---------------------------------------------------------------------------
// Steckbrief und Spiegelbild im anderen Leben

export function steckbriefVon(state: GameState): Steckbrief {
  const l = life(state);
  const ch = state.character;
  const p = partnerOf(state);
  const { city } = place(state);
  const rate = kurs(state);
  return {
    firstName: ch.firstName,
    lastName: ch.lastName,
    gender: playerGender(state),
    look: worldState(state).appearance,
    age: ch.age,
    alive: ch.alive,
    beruf: l.job?.title,
    firma: l.business?.name,
    stadt: city.name,
    stadtId: city.id,
    haft: hasFlag(state, 'inHaft'),
    schule: !!l.stage,
    krimi: wantedLevel(state) > 0 || (!!l.justice && justice(state).cases.length > 0),
    ...(p && !p.spieler ? { partner: p.firstName, ehe: p.role === 'ehepartner' } : {}),
    kinder: living(state, 'kind').filter((k) => ch.age + k.ageOffset >= 0).length,
    geld: Math.round(ch.money / rate),
    vermoegen: Math.round(netWorth(state) / rate),
    stats: { ...ch.stats },
    ruhm: peekFame(state)?.fame ?? 0,
    affaere: hasFlag(state, 'affaere'),
    staat: peekStaat(state)?.name,
    inseln: l.inseln?.length ?? 0,
  };
}

const ROLLE = (d: DuellData): Person['role'] =>
  d.band === 'ehe' ? 'ehepartner' : d.band === 'paar' ? 'partner' : d.band === 'ex' ? 'ex' : d.naehe >= 30 ? 'freund' : 'bekannt';

/** Trägt den Mitspieler in den Bekanntenkreis ein und bringt ihn auf den Stand des Steckbriefs. */
export function spiegeln(state: GameState) {
  const d = duell(state);
  const b = gegner(d);
  let p = mitspieler(state);
  if (!p) {
    p = { id: MITSPIELER, firstName: b.firstName, lastName: b.lastName, gender: b.gender, role: 'bekannt', ageOffset: 0, bond: 50, alive: true, origin: 'nachbarschaft', sinceAge: state.character.age, spieler: true };
    people(state).list.push(p);
  }
  Object.assign(p, { firstName: b.firstName, lastName: b.lastName, gender: b.gender, bond: clampStat((d.naehe + 100) / 2) });
  if (b.beruf) p.occupation = b.beruf;
  else delete p.occupation;
  // Wer schon ein paar Jahre weiter ist, wird trotzdem im selben Jahr geboren.
  p.ageOffset = 0;
  if (p.alive && p.role !== 'ex' && (p.role !== 'ehepartner' || d.band === 'ehe')) p.role = ROLLE(d);
}

/** Neue Beziehung zwischen den Spielern in diesem Leben eintragen. Wer noch vergeben ist, trennt sich dafür. */
export function setBand(state: GameState, band: Band) {
  const d = duell(state);
  const p = mitspieler(state);
  if (!p) return;
  if (band === 'paar' || band === 'ehe') {
    for (const alt of living(state, 'ehepartner', 'partner')) if (!alt.spieler) breakUp(state, alt, tr`Für ${p.firstName} hast du ${alt.firstName} verlassen.`);
    setFlag(state, 'inBeziehung', true);
    if (band === 'ehe') {
      p.marriedAge = state.character.age;
      delete p.splitAge;
      for (const f of ['verheiratet', 'warVerheiratet', 'duell_ehe']) setFlag(state, f, true);
    }
    d.band = band;
    p.role = ROLLE(d);
    return;
  }
  if (p.role === 'partner' || p.role === 'ehepartner') breakUp(state, p, tr`Du und ${p.firstName}, das war es.`);
  d.band = band;
}

// ---------------------------------------------------------------------------
// Start

/** Beim ersten Zug jeder Person. */
const anleitung = (n: string): string[] => [
  tr`${n} wohnt nur ein paar Straßen weiter. Ihr seid gleich alt und werdet euch nicht mehr los.`,
  tr`👥 Unter „Menschen“ kannst du ${n} helfen, ärgern, herausfordern oder später heiraten.`,
  tr`📱 Ist dein Zug vorbei, gibt der große Knopf unten das Handy weiter.`,
];

/** Ein neues Duell. Beide sind im selben Jahr in derselben Stadt geboren. Spieler 1 beginnt. */
export function startDuell(content: LifeContent, catalog: EventCatalog, start: DuellStart, wealth: FamilyWealth): GameState {
  const leben = start.figuren.map((f) => startLifeAt(content, catalog, { ...f, ...(start.gleich ? { wealth, royal: false } : {}) }, start.startAge)) as [GameState, GameState];
  const brief = leben.map(steckbriefVon) as [Steckbrief, Steckbrief];
  const [erstes, zweites] = leben;
  const d: DuellData = {
    v: 1, ich: 0, brief, andere: JSON.stringify(zweites), start, takt: start.takt, ende: start.ende, bis: 0, naehe: 10, band: 'nichts', post: [], fragen: [], neues: [],
    genutzt: [], verdacht: 0, punkte: [0, 0], siege: [0, 0], einblick: false, schuld: [0, 0], chronik: [], schirm: 'uebergabe', kinder: 0,
  };
  d.bis = zielAlter(d, erstes.character.age);
  erstes.extra.duell = d;
  spiegeln(erstes);
  d.neues = anleitung(brief[1].firstName);
  return erstes;
}

const zielAlter = (d: DuellData, age: number): number => {
  const letztes = d.ende ?? OHNE_ENDE;
  return gegner(d).alive ? Math.min(age + d.takt, letztes) : letztes;
};

/** Ist der Zug vorbei? Dann gibt der Hauptknopf das Handy weiter, statt älter zu machen. */
export function zugVorbei(state: GameState): boolean {
  const d = peekDuell(state);
  return !!d && state.character.alive && state.character.age >= d.bis;
}

const fertig = (d: DuellData, x: { alive: boolean; age: number }) => !x.alive || (d.ende !== null && x.age >= d.ende);

/** Haben beide ihr Leben hinter sich? */
export function duellVorbei(state: GameState): boolean {
  const d = peekDuell(state);
  return !!d && fertig(d, state.character) && fertig(d, gegner(d));
}

// ---------------------------------------------------------------------------
// Übergabe

/** Was man über das andere Leben erfährt, ohne zu fragen: höchstens fünf Zeilen. */
function neuigkeiten(d: DuellData, alt: Steckbrief, b: Steckbrief, rng: Rng, gemeinsameKinder: number): string[] {
  const n = b.firstName;
  const out: string[] = [];
  if (!b.alive) return [tr`🕯️ ${n} ist mit ${b.age} Jahren gestorben. Ab jetzt bist du allein dran.`];
  if (b.haft && !alt.haft) out.push(tr`🔒 ${n} sitzt jetzt im Gefängnis.`);
  if (!b.haft && alt.haft) out.push(tr`🔓 ${n} ist wieder auf freiem Fuß.`);
  if (b.staat && !alt.staat) out.push(tr`🏴 ${n} hat ein eigenes Land gegründet: ${b.staat}. Such schon mal deinen Pass.`);
  if (!b.staat && alt.staat) out.push(tr`🏚️ Das Land ${alt.staat} gibt es nicht mehr. ${n} spricht von einem Rücktritt aus Zeitgründen.`);
  if ((b.inseln ?? 0) > (alt.inseln ?? 0)) out.push(tr`🏝️ ${n} war auf einer Insel gestrandet und trinkt jetzt nie wieder Kokoswasser.`);
  if (b.stadtId !== alt.stadtId) out.push(tr`📦 ${n} ist umgezogen und wohnt jetzt in ${b.stadt}.`);
  if (b.partner !== alt.partner) {
    if (alt.partner) out.push(tr`💔 Zwischen ${n} und ${alt.partner} ist es aus.`);
    if (b.partner && !b.ehe) out.push(tr`💞 ${n} ist frisch verliebt, in ${b.partner}.`);
  }
  if (b.partner && b.ehe && !(alt.ehe && alt.partner === b.partner)) out.push(tr`💍 ${n} hat ${b.partner} geheiratet.`);
  if (b.kinder - gemeinsameKinder > alt.kinder) out.push(tr`🍼 ${n} hat Nachwuchs bekommen.`);
  if (b.firma && b.firma !== alt.firma) out.push(tr`🏢 ${n} hat eine Firma gegründet: ${b.firma}.`);
  if (b.beruf && b.beruf !== alt.beruf) out.push(tr`💼 ${n} arbeitet jetzt als ${b.beruf}.`);
  if (!b.beruf && alt.beruf && !b.haft) out.push(b.age >= 63 ? tr`🏖️ ${n} ist in Rente.` : tr`💼 ${n} hat keinen Job mehr.`);
  for (const [grenze, text] of [[1e6, tr`eine Million`], [1e7, tr`zehn Millionen`], [1e8, tr`hundert Millionen`], [1e9, tr`eine Milliarde`]] as const) {
    if (b.vermoegen >= grenze && alt.vermoegen < grenze) out.push(tr`💰 Man munkelt, ${n} habe jetzt über ${text} Euro.`);
  }
  if (b.geld < 0 && alt.geld >= 0) out.push(tr`🧾 ${n} soll Schulden haben.`);
  if (b.ruhm >= 40 && alt.ruhm < 40) out.push(tr`🌟 ${n} ist jetzt berühmt. Alle fragen dich nach einem Autogramm, aber nicht nach deinem.`);
  if (b.affaere && !alt.affaere && (d.band === 'paar' || d.band === 'ehe') && rng.chance(0.45)) out.push(tr`👀 Im Treppenhaus wird geflüstert: ${n} hat eine Affäre.`);
  return out.slice(0, 5);
}

/** Gemeinsame Kinder und deren Kinder in das andere Leben übertragen. Gibt neue Kinder zurück. */
function kinderAbgleichen(d: DuellData, von: GameState, zu: GameState): Person[] {
  const quelle = people(von);
  const ziel = people(zu);
  // Enkel gehören ab der ersten Übergabe auch dem anderen Elternteil.
  for (const e of quelle.list) {
    const eltern = e.role === 'enkel' && !e.duell && !e.temp ? quelle.list.find((k) => k.id === e.parentId && k.duell) : undefined;
    if (eltern) e.duell = `${eltern.duell}e${e.id}s${d.ich}`;
  }
  const neu: Person[] = [];
  const gleich = (p: Person | undefined) => (p?.duell ? ziel.list.find((x) => x.duell === p.duell) : undefined);
  const geteilt = quelle.list.filter((p) => p.duell);
  for (const p of geteilt) {
    let q = gleich(p);
    if (!q) {
      if (!p.alive) continue;
      q = { ...structuredClone(p), id: `p${ziel.nextId++}`, sinceAge: zu.character.age };
      ziel.list.push(q);
      neu.push(q);
      setFlag(zu, p.role === 'enkel' ? 'grosseltern' : 'elternteil', true);
    } else if (q.alive) {
      if (!p.alive) personDies(zu, q, zu.character.age, tr`plötzlich und unerwartet`);
      Object.assign(q, { firstName: p.firstName, lastName: p.lastName, kid: structuredClone(p.kid), occupation: p.occupation, sector: p.sector });
    }
  }
  for (const p of geteilt) {
    const q = gleich(p);
    if (!q) continue;
    const zwilling = gleich(quelle.list.find((x) => x.id === p.twinId));
    if (zwilling) q.twinId = zwilling.id;
    const eltern = gleich(quelle.list.find((x) => x.id === p.parentId));
    if (eltern) q.parentId = eltern.id;
  }
  return neu;
}

/** Scheidung unter Spielern: Wer mehr hat, gibt ein Drittel des Unterschieds ab. Ein eigener Anwalt drückt die Summe. */
function teilen(von: GameState, zu: GameState) {
  const a = Math.max(0, von.character.money / kurs(von));
  const b = Math.max(0, zu.character.money / kurs(zu));
  const [reich, arm] = a >= b ? [von, zu] : [zu, von];
  const eur = Math.round((Math.abs(a - b) / 3) * (1 - 0.12 * advisorTier(reich, 'anwalt')));
  if (eur < 1) return;
  zahle(reich, -eur);
  zahle(arm, eur);
  log(reich, tr`⚖️ Die Scheidung kostet dich ${euro(reich, eur)}. Das Geld geht an ${arm.character.firstName}.`);
  log(arm, tr`⚖️ Bei der Scheidung bekommst du ${euro(arm, eur)} von ${reich.character.firstName}.`);
}

/** Was vom Verstorbenen bleibt: Verheiratete erben die Hälfte (ohne Kinder alles), gute Freunde eine Kleinigkeit. */
function erbe(d: DuellData, tot: GameState, lebt: GameState): string | null {
  const reichtum = Math.max(0, netWorth(tot) / kurs(tot));
  const n = tot.character.firstName;
  const anteil = d.band === 'ehe' ? (living(tot, 'kind').length ? 0.5 : 1) : d.band === 'paar' ? 0.1 : d.naehe >= 60 ? 0.03 : 0;
  const eur = Math.round(reichtum * anteil);
  if (eur < 1) return d.naehe <= -60 ? tr`📜 Im Testament von ${n} steht über dich nur ein Satz: „Der Toaster ist kaputt, den kann ${lebt.character.firstName} haben.“` : null;
  zahle(lebt, eur);
  setFlag(lebt, 'geerbt', true);
  return tr`📜 ${n} hat dir ${euro(lebt, eur)} vermacht.`;
}

/** Wie duell-taten.ts eine Post beim Empfänger auspackt. Angemeldet, damit es keinen Kreisimport gibt. */
interface Zustellung {
  /** Offene Frage mit sichtbaren Antworten vorbereiten. */
  frage: (state: GameState, post: Post) => Frage;
  /** Unfug aus der Nachbarschaft, der nicht vom Mitspieler kommt. */
  fremdes: (state: GameState, rng: Rng) => Post | null;
  handlers: (content: LifeContent) => Parameters<typeof applyEffects>[3];
}
let zustellung: Zustellung | undefined;
export function registerZustellung(z: Zustellung) {
  zustellung = z;
}

/**
 * Ende eines Zugs: Das eigene Leben wird schlafen gelegt, das andere geweckt. Dabei kommen Nachrichten, Taten,
 * Anträge und gemeinsame Kinder an.
 */
export function weitergeben(state: GameState, content: LifeContent): GameState {
  const s = clone(state);
  const d = duell(s);
  const ich = d.ich;
  const du = (1 - ich) as Platz;
  const alt = d.brief[ich];
  d.brief[ich] = steckbriefVon(s);
  const b = d.brief[ich];
  if (fertig(d, b) && fertig(d, d.brief[du])) {
    d.schirm = 'ergebnis';
    return s;
  }
  if (!d.brief[du].alive) {
    d.bis = zielAlter(d, b.age);
    return s;
  }

  const next = migrateState(JSON.parse(d.andere) as GameState);
  // Trennung durch ein Ereignis oder von Hand: im anderen Leben nachholen.
  const p = mitspieler(s);
  if (p?.role === 'ex' && d.band !== 'ex') d.band = 'ex';

  delete s.extra.duell;
  next.extra.duell = d;
  d.ich = du;
  const drueben = mitspieler(next);
  const warEhe = drueben?.role === 'ehepartner';
  const erster = next.character.age === d.start.startAge && alt.age === d.start.startAge;
  const neues: string[] = erster ? anleitung(b.firstName) : [];
  if (drueben && d.band === 'ex' && (drueben.role === 'partner' || drueben.role === 'ehepartner')) {
    breakUp(next, drueben, tr`💔 ${b.firstName} hat sich von dir getrennt.`);
    neues.push(warEhe ? tr`💔 ${b.firstName} hat die Scheidung eingereicht.` : tr`💔 ${b.firstName} hat Schluss gemacht.`);
    if (warEhe) teilen(s, next);
  }
  if (drueben && p?.wedding && !drueben.wedding) {
    drueben.wedding = p.wedding;
    setFlag(next, `hochzeit_${p.wedding.mood}`, true);
    addStat(next, 'happiness', { traum: 10, schoen: 5, chaos: -3 }[p.wedding.mood]);
    neues.push({ traum: tr`💒 Eure Hochzeit war ein Traum. ${p.wedding.guests} Gäste, und keiner wollte gehen.`, schoen: tr`💒 Eure Hochzeit war schön. ${p.wedding.guests} Gäste, ein Koch in Tränen.`, chaos: tr`💒 Eure Hochzeit war ein einziges Chaos. ${p.wedding.guests} Gäste können das bezeugen.` }[p.wedding.mood]);
  }
  const babys = kinderAbgleichen(d, s, next);
  spiegeln(next);

  // Zinsen auf Schulden unter euch: 4 % im Jahr.
  const jahre = Math.max(0, b.age - alt.age);
  d.schuld = d.schuld.map((x) => (x > 0 ? Math.round(x * 1.04 ** (jahre / 2)) : 0)) as [number, number];

  withRng(next, (rng) => {
    neues.push(...neuigkeiten(d, alt, b, rng, babys.filter((k) => k.role === 'kind').length));
    for (const k of babys) neues.push(k.role === 'enkel' ? tr`🍼 ${k.firstName} ist da, euer Enkelkind.` : k.origin === 'adoption' ? tr`🧸 ${k.firstName} gehört jetzt zu euch.` : tr`👶 Euer Kind ist da: ${k.firstName}!`);
    if (!b.alive) {
      const letzte = erbe(d, s, next);
      if (letzte) neues.push(letzte);
      if (drueben) personDies(next, drueben, next.character.age, s.character.causeOfDeath ?? tr`unbekannte Ursache`);
      d.geistAb = next.character.age + 3;
    }
    const post = d.post;
    d.post = [];
    d.fragen = [];
    for (const x of post) {
      if (x.band) setBand(next, x.band);
      if (x.art !== 'text') {
        // Tote warten auf keine Antwort mehr.
        if (b.alive || x.art === 'tat') d.fragen.push(zustellung!.frage(next, x));
        continue;
      }
      applyEffects(next, x.fx, rng, zustellung!.handlers(content));
      if (x.eur) zahle(next, x.eur);
      if (x.text) neues.push(sag(next, x.text));
    }
    const fremd = b.alive && next.character.age >= 5 ? zustellung!.fremdes(next, rng) : null;
    if (fremd) d.fragen.push(zustellung!.frage(next, fremd));
  });
  // Den Tod selbst trägt personDies in den Lebenslauf ein.
  for (const zeile of neues.slice(erster ? 3 : 0)) if (!zeile.startsWith('🕯️')) log(next, zeile);

  next.gezeigt = s.gezeigt;
  d.andere = JSON.stringify({ ...s, gezeigt: undefined });
  d.neues = neues.length ? neues : [ruhig(next, b.firstName)];
  d.genutzt = [];
  d.verdacht = 0;
  d.einblick = false;
  d.bis = zielAlter(d, next.character.age);
  d.schirm = 'uebergabe';
  return next;
}

/** Nichts passiert ist auch eine Nachricht. */
function ruhig(s: GameState, n: string): string {
  const zeilen = [
    tr`Bei ${n} war nichts Besonderes. Sagt ${n}.`, tr`${n} hat ein ruhiges Jahr hinter sich. Verdächtig ruhig.`, tr`Von ${n} gibt es nichts zu berichten, außer einem auffällig unschuldigen Blick.`,
    tr`${n} grüßt freundlich. Das kann alles bedeuten.`, tr`${n} hat angeblich nur an sich selbst gearbeitet.`,
  ];
  return zeilen[(s.character.age + (s.seed % 7)) % zeilen.length];
}

/** Trotz erreichtem Schlussalter weiterspielen, bis niemand mehr da ist. */
export function ohneEnde(state: GameState, content: LifeContent): GameState {
  const s = clone(state);
  const d = duell(s);
  d.ende = null;
  d.schirm = null;
  return weitergeben(s, content);
}

/** Bildschirm wechseln, z. B. von der Übergabe zu den Neuigkeiten. */
export function schirm(state: GameState, to: DuellData['schirm']): GameState {
  const s = clone(state);
  duell(s).schirm = to;
  return s;
}

/** Beide Leben in der Reihenfolge der Plätze, für den Vergleich am Ende. */
export function beideLeben(state: GameState): [GameState, GameState] {
  const d = duell(state);
  const other = JSON.parse(d.andere) as GameState;
  return d.ich === 0 ? [state, other] : [other, state];
}
