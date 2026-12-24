/*
 * Aussehen einer Figur: Haut, Haare, Frisur, Bart, Brille, Schmuck und Kleidung. Alles folgt fest aus einer Zahl (n),
 * dieselbe Person sieht also immer gleich aus, wird aber älter, grauer und zieht sich alle paar Jahre neu an.
 */
import type { Appearance, Gender } from '../../world';
import type { BartId, BrilleId, FrisurId, HutId } from './frisuren';
import { OUTFITS, type Outfit, type OutfitId } from './outfits';

/** Vom Spieler gewählt. Fehlt etwas, entscheidet die Zahl n. '' heißt: ausdrücklich ohne. */
export type Stil = NonNullable<Appearance['stil']>;

export interface Look {
  n: number;
  gender: Gender;
  age: number;
  haut: string;
  haar: string;
  /** Bart und Brauen: bei buntem Haar die Naturfarbe. */
  natur: string;
  augen: string;
  frisur: FrisurId;
  bart?: BartId;
  brille?: BrilleId;
  hut?: HutId;
  outfit: OutfitId;
  farbe: string;
  zweit: string;
  /** Kopfform 0 oval, 1 rund, 2 kantig. */
  form: number;
  /** Breite der Schultern, 1 = normal. */
  statur: number;
  auge: number;
  nase: number;
  sprossen: boolean;
  fleck: boolean;
  ohrring?: 'punkt' | 'ring';
  piercing: boolean;
  lippen?: string;
  hoergeraet: boolean;
}

/** 0 = neutral, 1 bis 5 die fünf Hauttöne der Figur. Andere Menschen bekommen auch Töne dazwischen. */
export const HAUT = ['#f2c9a4', '#fbdcc4', '#eebf96', '#cf955f', '#a1673a', '#6d4327'];
const HAUT_FEIN = ['#fbdcc4', '#f6cfae', '#eebf96', '#e0aa7c', '#cf955f', '#ba7f4d', '#a1673a', '#87532d', '#6d4327', '#53311d'];
export const HAARE: Record<string, string> = {
  schwarz: '#221a1c', dunkelbraun: '#432819', braun: '#6b3f22', hellbraun: '#93613a', dunkelblond: '#b98a4a', blond: '#f0c14b', platin: '#f3e3b8',
  rot: '#c9501f', kupfer: '#9c3b1c', grau: '#d9d6d2', silber: '#a9a7ab', weiss: '#f4f2ee',
  pink: '#ef5fa0', tuerkis: '#22b3b0', blau: '#3c6fe0', lila: '#8a55d6', gruen: '#4fae55',
};
const AUGEN = { braun: '#5a3418', blau: '#2f7fd0', 'grün': '#3a8f4a', grau: '#71808c' } as const;
/** Kleiderfarben, die auf allen Phasenfarben stehen. */
export const STOFF = ['#e4572e', '#e9a820', '#12807c', '#27336b', '#f4ead6', '#7a2e62', '#2f6b3c', '#6db7e8', '#e98aa5', '#33323d', '#a8461f', '#a692e0', '#c8242b', '#4d78ad', '#8fbf5a', '#ffffff'];

/** Feste Zahl aus n und einem Stichwort. */
function zahl(n: number, salz: string): number {
  let h = (n ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < salz.length; i++) h = Math.imul(h ^ salz.charCodeAt(i), 16777619) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
  return h >>> 0;
}
const quote = (n: number, salz: string) => zahl(n, salz) / 4294967296;
const aus = <T>(n: number, salz: string, list: readonly T[]): T => list[zahl(n, salz) % list.length];

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [v >>> 16, (v >>> 8) & 255, v & 255];
}
/** Mischt zwei Farben, t = Anteil der zweiten. */
export function misch(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
export const hell = (hex: string): number => { const [r, g, b] = rgb(hex); return (r * 299 + g * 587 + b * 114) / 255000; };

const KIND_F: FrisurId[] = ['rattenschwaenze', 'zoepfe', 'bob', 'puffs', 'locken', 'langpony', 'seitenzopf', 'pferdeschwanz', 'lang', 'halblang'];
const KIND_M: FrisurId[] = ['strubbel', 'kurz', 'scheitel', 'locken', 'afrokurz', 'stoppel', 'halblang', 'bob', 'cornrows', 'vokuhila'];
const JUNG_F: FrisurId[] = ['lang', 'langpony', 'wellen', 'lockenlang', 'bob', 'bobseite', 'pferdeschwanz', 'dutt', 'duttlocker', 'afro', 'rasta', 'cornrows', 'pixie', 'seitenzopf', 'undercut', 'halblang', 'zoepfe', 'puffs', 'afrokurz', 'zurueck'];
const JUNG_M: FrisurId[] = ['scheitel', 'kurz', 'tolle', 'strubbel', 'locken', 'afro', 'afrokurz', 'stoppel', 'undercut', 'rasta', 'cornrows', 'halblang', 'mannbun', 'vokuhila', 'zurueck', 'iro', 'glatze', 'lang'];
const MITTE_M: FrisurId[] = ['scheitel', 'kurz', 'tolle', 'locken', 'afrokurz', 'stoppel', 'undercut', 'zurueck', 'geheimrat', 'geheimrat', 'glatze', 'kranz', 'halblang', 'mannbun', 'rasta', 'scheitel'];
const MITTE_F: FrisurId[] = ['lang', 'wellen', 'bob', 'bobseite', 'pixie', 'dutt', 'duttlocker', 'pferdeschwanz', 'lockenlang', 'halblang', 'afrokurz', 'rasta', 'zurueck', 'dauerwelle', 'langpony', 'cornrows'];
const ALT_F: FrisurId[] = ['dauerwelle', 'dauerwelle', 'dutt', 'bobseite', 'pixie', 'duenn', 'bob', 'duttlocker', 'afrokurz', 'zurueck', 'halblang'];
const ALT_M: FrisurId[] = ['kranz', 'kranz', 'geheimrat', 'glatze', 'scheitel', 'zurueck', 'stoppel', 'duenn', 'locken', 'afrokurz'];

const TEXTUR_DUNKEL: FrisurId[] = ['afro', 'afrokurz', 'rasta', 'cornrows', 'puffs'];

function frisurVon(n: number, gender: Gender, age: number, dunkel: boolean): FrisurId {
  if (age < 1) return 'flaum';
  if (age < 3) return aus(n, 'baby', ['flaum', 'flaumlocke', 'stoppel', 'locken'] as const);
  const f = gender === 'female' || (gender === 'diverse' && quote(n, 'div') < 0.5);
  const liste = age < 13 ? (f ? KIND_F : KIND_M) : age < 35 ? (f ? JUNG_F : JUNG_M) : age < 62 ? (f ? MITTE_F : MITTE_M) : f ? ALT_F : ALT_M;
  // Alle paar Lebensabschnitte eine neue Frisur, innerhalb eines Abschnitts bleibt sie.
  const abschnitt = age < 13 ? 'k' : age < 20 ? 't' : age < 35 ? 'j' : age < 48 ? 'm' : age < 62 ? 'r' : 'a';
  const pick = aus(n, `frisur${abschnitt}`, liste);
  // Krause Haare gibt es überall, bei dunkler Haut öfter, bei heller seltener.
  if (!dunkel && TEXTUR_DUNKEL.includes(pick) && quote(n, 'kraus') < 0.75) return aus(n, `glatt${abschnitt}`, liste.filter((x) => !TEXTUR_DUNKEL.includes(x)));
  if (dunkel && age < 62 && quote(n, 'kraus') < 0.45) return aus(n, `kraus${abschnitt}`, f ? ['afro', 'puffs', 'rasta', 'cornrows', 'lockenlang', 'afrokurz'] as const : ['afrokurz', 'stoppel', 'afro', 'rasta', 'cornrows', 'locken'] as const);
  return pick;
}

function haarVon(n: number, haut: string, age: number): string {
  const dunkel = hell(haut) < 0.62;
  const natur = dunkel
    ? aus(n, 'haar', ['schwarz', 'schwarz', 'schwarz', 'dunkelbraun', 'dunkelbraun', 'braun', 'kupfer'])
    : aus(n, 'haar', ['schwarz', 'dunkelbraun', 'dunkelbraun', 'braun', 'braun', 'hellbraun', 'hellbraun', 'dunkelblond', 'dunkelblond', 'blond', 'platin', 'rot', 'kupfer']);
  if (age >= 14 && age < 45 && quote(n, `bunt${Math.floor(age / 6)}`) < 0.08) return aus(n, 'bunt', ['pink', 'tuerkis', 'blau', 'lila', 'gruen', 'platin']);
  return natur;
}

/** Zeitpunkt des Ergrauens zwischen 45 und 68, mancher färbt. */
function ergraut(farbe: string, n: number, age: number): string {
  const ab = 44 + quote(n, 'grau') * 16;
  if (age < ab || quote(n, 'faerbt') < 0.08 && age < 75) return farbe;
  const ziel = quote(n, 'weiss') < 0.35 ? HAARE.weiss : HAARE.grau;
  return misch(farbe, ziel, Math.min(1, 0.35 + (age - ab) / 14));
}

const FREIZEIT_KIND: OutfitId[] = ['tshirt', 'ringel', 'latzhose', 'kapuze', 'strick', 'punkte', 'schule', 'schule', 'polo'];
const FREIZEIT: Record<'f' | 'm', OutfitId[]> = {
  f: ['tshirt', 'ringel', 'kapuze', 'bluse', 'kleid', 'cardigan', 'blumen', 'punkte', 'rolli', 'strick', 'jeans', 'leder', 'latzhose', 'traeger', 'wickel', 'bestickt', 'blazer', 'karo', 'hemd'],
  m: ['tshirt', 'ringel', 'kapuze', 'hemd', 'karo', 'polo', 'cardigan', 'rolli', 'strick', 'jeans', 'leder', 'bestickt', 'traeger', 'blumen', 'trainer', 'latzhose', 'tshirt'],
};
const FREIZEIT_ALT: Record<'f' | 'm', OutfitId[]> = {
  f: ['cardigan', 'bluse', 'blumen', 'strick', 'rolli', 'punkte', 'wickel', 'bestickt', 'kleid'],
  m: ['cardigan', 'hemd', 'strick', 'karo', 'polo', 'rolli', 'bestickt', 'krawatte'],
};

export function freizeit(n: number, gender: Gender, age: number): OutfitId {
  if (age < 3) return 'strampler';
  const zeit = `kleid${Math.floor(age / 6)}`;
  if (age < 13) return aus(n, zeit, gender === 'female' ? [...FREIZEIT_KIND, 'kleid', 'blumen'] : FREIZEIT_KIND);
  const g = gender === 'female' || (gender === 'diverse' && quote(n, 'div') < 0.5) ? 'f' : 'm';
  return aus(n, zeit, (age >= 60 ? FREIZEIT_ALT : FREIZEIT)[g]);
}

/** Arbeitskleidung aus der Berufsbezeichnung (beide Sprachen). Reihenfolge zählt. Nur Anzeige, keine Spiellogik. */
const BERUF: [RegExp, OutfitId][] = [
  [/polizei|polizist|kommissar|police|constable|inspector|zoll|customs|sheriff|sicherheit|security guard|türsteher|bouncer|vollzug|prison officer|warden/i, 'polizei'],
  [/feuerwehr|brandmeister|brandinspektor|firefight|fire (?:chief|officer|captain)/i, 'feuerwehr'],
  [/richter|staatsanw|judge|prosecutor/i, 'robe'],
  [/ärzt|arzt|medizin|chirurg|doctor|physician|surgeon|dentist|apothek|pharmac|labor|laborant|\blab\b|wissenschaft|scientist|research|forsch|professor/i, 'kittel'],
  [/pflege|nurse|sanitäter|paramedic|rettung|hebamme|midwife|praxis|therapeut|therapist|carer/i, 'kasack'],
  [/koch|köch|küche|\bcook|\bchef\b(?!.*(?:redakteur|of|executive|arzt))|kitchen|bäcker|baker|konditor|pastry/i, 'koch'],
  [/kellner|waiter|waitress|barkeep|bartend|barista|bedienung|gastro/i, 'kellner'],
  [/maurer|bauhelfer|polier|dachdeck|baustell|builder|bricklay|roofer|construction|site manager|foreman/i, 'warnweste'],
  [/mechan|elektrik|elektro|electric|monteur|klempner|plumb|sanitär|kfz|werkstatt|tischler|schreiner|carpent|joiner|handwerk|industrie|machinist|lager|warehouse/i, 'blaumann'],
  [/soldat|soldier|gefreit|feldwebel|leutnant|hauptmann|oberst|major|general\b|sergeant|lieutenant|captain of|corporal|private\b/i, 'tarn'],
  [/pilot|kapitän|flugkapitän|captain|copilot/i, 'pilot'],
  [/flugbegleit|kabine|cabin|flight attendant|purser|hotel|rezeption|reception/i, 'kabine'],
  [/pfarr|priest|pastor|vikar|vicar|bischof|bishop|kaplan/i, 'priester'],
  [/clown|zirkus|circus|comedy|komiker|comedian/i, 'clown'],
  [/astronaut|raumfahr|kosmonaut/i, 'raumanzug'],
  [/trainer|coach|sportlehr|\bpe teacher|fitness/i, 'trainer'],
  [/fußball|spieler\/in|profi|athlet|player|sportler|rennfahr/i, 'trikot'],
  [/gärtner|garden|landwirt|farm|bauer|bäuer|förster|forst|tierpfleg|zookeeper|winzer/i, 'latzhose'],
  [/verkäuf|verkauf|kassier|cashier|shop|friseur|hairdress|florist|kita|erzieh|nursery|supermarkt|einzelhandel|sales assist/i, 'schuerze'],
  [/anwalt|anwält|lawyer|solicitor|attorney|notar|bank|manager|direktor|director|vorstand|ceo|geschäftsführ|makler|broker|estate agent|berater|consult|steuer|tax|versicher|insur|politik|minister|abgeordn|diplomat|partner\b|analyst|controll|prokurist|executive|leiter/i, 'anzug'],
  [/software|entwickl|developer|programm|data|gamedev|game design|streamer|esport|dj\b|influenc|admin\b|hacker|ux\b/i, 'kapuze'],
  [/lehrer|teacher|lektor|biblioth|librar|autor|author|writer|journalist|redakt|editor|sozial|social/i, 'cardigan'],
  [/musik|sänger|singer|gitarr|guitar|drumm|schlagzeug|bassist|tattoo|rockst|kurier|courier|biker/i, 'leder'],
  [/fahrer|driver|zusteller|post|delivery|bahn|train/i, 'polo'],
];
const SEKTOR: Record<string, OutfitId> = { gastro: 'kellner', bau: 'warnweste', gesundheit: 'kasack', handwerk: 'blaumann', finanzen: 'anzug', recht: 'anzug', beratung: 'anzug', it: 'kapuze', natur: 'latzhose', handel: 'schuerze', immobilien: 'anzug', sport: 'trainer', luftfahrt: 'kabine', industrie: 'blaumann' };

/** Arbeitskleidung zum Beruf, undefined ohne erkennbare. */
export function berufsOutfit(beruf?: string, sektor?: string): OutfitId | undefined {
  if (beruf) for (const [re, o] of BERUF) if (re.test(beruf)) return o;
  return sektor ? SEKTOR[sektor] : undefined;
}

export interface LookAngaben {
  n: number;
  gender: Gender;
  age: number;
  /** Hautfarbe als Zahl 0 bis 5 oder fertige Farbe. Ohne Angabe gewürfelt. */
  haut?: number | string;
  haar?: Appearance['hair'];
  augen?: Appearance['eyes'];
  /** Kleidung für diesen Anlass. */
  outfit?: OutfitId;
  hut?: HutId | '';
  stil?: Stil;
  /** Darf ein Kopftuch, Turban oder eine Kippa tragen (nicht bei Familie, Partnern und in Nachtszenen). */
  tuch?: boolean;
}

const GEDECKT: OutfitId[] = ['anzug', 'blazer'];

export function lookOf(a: LookAngaben): Look {
  const { n, gender, age } = a;
  const stil = a.stil ?? {};
  const f = gender === 'female';
  const m = gender === 'male';
  const haut = typeof a.haut === 'string' ? a.haut : a.haut !== undefined ? HAUT[a.haut] ?? HAUT[0] : aus(n, 'haut', HAUT_FEIN);
  const dunkel = hell(haut) < 0.55;
  const farbname = stil.haarfarbe && HAARE[stil.haarfarbe] ? stil.haarfarbe : a.haar ?? haarVon(n, haut, age);
  const haar = stil.haarfarbe ? HAARE[farbname] ?? HAARE.braun : ergraut(HAARE[farbname] ?? HAARE.braun, n, age);
  const natur = ['pink', 'tuerkis', 'blau', 'lila', 'gruen'].includes(farbname) ? HAARE[dunkel ? 'schwarz' : 'braun'] : haar;
  const frisur = stil.frisur && age >= 3 ? (stil.frisur as FrisurId) : frisurVon(n, gender, age, dunkel);

  const outfit = a.outfit ?? (stil.outfit && age >= 3 && stil.outfit in OUTFITS ? (stil.outfit as OutfitId) : freizeit(n, gender, age));
  const def: Outfit = OUTFITS[outfit];
  const zeit = Math.floor(age / 6);
  let farbe = def.farbe ?? (stil.farbe || aus(n, `stoff${zeit}`, STOFF));
  if (outfit === 'kasack') farbe = aus(n, 'kasack', ['#2a9d8f', '#3f7fc4', '#7a5bb5', '#e07a8f']);
  if (GEDECKT.includes(outfit) && !stil.farbe) farbe = aus(n, `anzug${zeit}`, ['#27336b', '#33323d', '#4a5266', '#5b3a2a', '#12807c', '#7a2e62', '#6b7280', '#2f4a3c']);
  if (outfit === 'kapuze' && hell(farbe) > 0.92) farbe = '#8d93a3';
  let zweit = def.zweit ?? aus(n, `zweit${zeit}`, STOFF);
  if (Math.abs(hell(zweit) - hell(farbe)) < 0.22) zweit = hell(farbe) > 0.5 ? aus(n, 'dunkel', ['#27336b', '#33323d', '#7a2e62', '#a8461f', '#12807c']) : aus(n, 'hell', ['#f4ead6', '#e9a820', '#ffffff', '#6db7e8']);

  let bart: BartId | undefined;
  if (stil.bart !== undefined) bart = (stil.bart || undefined) as BartId | undefined;
  else if (m && age >= 19) {
    const q = quote(n, `bart${Math.floor(age / 12)}`);
    bart = q < 0.14 ? 'stoppeln' : q < 0.27 ? 'voll' : q < 0.33 ? 'schnauzer' : q < 0.4 ? 'kinn' : q < 0.44 ? 'koteletten' : q < 0.48 && age >= 32 ? 'lang' : undefined;
    if (bart && age < 23 && bart !== 'koteletten') bart = 'stoppeln';
  }
  let brille: BrilleId | undefined;
  if (stil.brille !== undefined) brille = (stil.brille || undefined) as BrilleId | undefined;
  else if (age >= 5 && quote(n, 'brille') < (age >= 60 ? 0.6 : age >= 42 ? 0.34 : age >= 13 ? 0.2 : 0.12)) {
    brille = age >= 60 ? aus(n, 'glas', ['rund', 'halb', 'halb', 'eckig'] as const) : f ? aus(n, 'glas', ['rund', 'eckig', 'katze'] as const) : aus(n, 'glas', ['rund', 'eckig', 'eckig'] as const);
  }

  let hut: HutId | undefined;
  if (a.hut !== undefined) hut = a.hut || undefined;
  else if (stil.hut !== undefined) hut = (stil.hut || undefined) as HutId | undefined;
  else if (def.hut) hut = def.hut as HutId;
  if (hut === undefined && a.hut === undefined && stil.hut === undefined) {
    const q = quote(n, 'kopf');
    if (a.tuch && age >= 15 && f && q < 0.09) hut = q < 0.065 ? 'hijab' : 'wickeltuch';
    else if (a.tuch && age >= 15 && m && q < 0.05) hut = q < 0.03 ? 'turban' : 'kippa';
    else if (!def.hut && !a.outfit) {
      const h = quote(n, `hut${zeit}`);
      if (age >= 3 && age < 13 && h < 0.2) hut = f ? aus(n, 'hutk', ['haarspange', 'haarreif', 'haarspange', 'cap', 'muetze'] as const) : aus(n, 'hutk', ['cap', 'capback', 'muetze'] as const);
      else if (age >= 13 && age < 40 && h < 0.13) hut = f ? aus(n, 'hutj', ['muetze', 'stirnband', 'haarreif', 'cap', 'kopfhoerer', 'wickeltuch'] as const) : aus(n, 'hutj', ['cap', 'capback', 'muetze', 'kopfhoerer', 'cap'] as const);
      else if (age >= 60 && h < 0.08) hut = m ? 'strohhut' : undefined;
    }
  }
  if (hut === 'turban' && !bart && stil.bart === undefined && age >= 20) bart = 'voll';

  return {
    n, gender, age, haut, haar, natur, frisur, bart, brille, hut, outfit, farbe, zweit,
    augen: a.augen ? AUGEN[a.augen] : dunkel ? AUGEN.braun : aus(n, 'auge', [AUGEN.braun, AUGEN.braun, AUGEN.blau, AUGEN['grün'], AUGEN.grau]),
    form: zahl(n, 'form') % 3,
    statur: aus(n, 'statur', [0.9, 0.95, 1, 1, 1.05, 1.1]),
    auge: zahl(n, 'form2') % 4,
    nase: zahl(n, 'nase') % 5,
    sprossen: hell(haut) > 0.68 ? quote(n, 'sprossen') < (farbname === 'rot' || farbname === 'kupfer' ? 0.7 : 0.13) : false,
    fleck: quote(n, 'fleck') < 0.1,
    ohrring: age < 14 ? undefined : f ? (['punkt', 'ring', undefined] as const)[zahl(n, 'ohr') % 3] : quote(n, 'ohr') < 0.1 ? 'punkt' : undefined,
    piercing: age >= 16 && age < 50 && quote(n, 'piercing') < 0.06,
    lippen: f && age >= 17 && quote(n, `lippen${zeit}`) < 0.42 ? aus(n, 'lippe', ['#c8324f', '#b5485e', '#8e2a4a', '#d8603f']) : undefined,
    hoergeraet: quote(n, 'hoeren') < (age >= 65 ? 0.18 : 0.02),
  };
}

/** Kleine feste Zahl aus einer Id, damit dieselbe Person immer gleich aussieht. */
export function variantOf(id: string): number {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n;
}
