/*
 * Wer steht bei einer Entscheidung auf der Bühne? Immer die eigene Figur, dazu die Person des Ereignisses, im Text genannte
 * Menschen aus dem eigenen Leben und Nebenrollen (Polizistin, Richter, Nachbar …). Nur Bild, keine Spiellogik.
 */
import type { GameState } from '../../core';
import { getLocale } from '../../i18n';
import { life, partnerOf, personAge, personById, type Person, type Role } from '../../life';
import { world } from '../../world';
import type { LookAngaben } from '../symbols/look';
import type { Look } from '../symbols/look';
import { variantOf } from '../symbols/look';
import type { OutfitId } from '../symbols/outfits';
import { fremderLook, personLook, playerLook, type Anlass } from '../symbols/person';
import type { Frage, KulisseId } from './kulissen';

export interface Darsteller {
  key: string;
  look: Look;
  mood: number;
  /** Höhe auf der Bühne, 1 = Erwachsene. */
  hoehe: number;
}

interface Rolle { re: RegExp; outfit?: OutfitId; hut?: LookAngaben['hut']; alter?: [number, number]; g?: 'f' | 'm'; mood?: number; paar?: boolean; /** So alt wie die eigene Figur. */ gleich?: 'schule' | 'jetzt' }

const EN = getLocale() === 'en';
/** Ganze Wörter. \\b kennt keine Umlaute und fände „Mutter“ in „Großmutter“. */
const wort = (w: string) => new RegExp(`(?<!\\p{L})(?:${w})(?!\\p{L})`, 'iu');

/** Nebenrollen nach Wörtern im Text (Deutsch und Englisch). Weibliche Formen (-in, Frau, Dame) machen eine Frau daraus. */
const ROLLEN: Rolle[] = [
  { re: /polizist(?:in)?\b|polizei|streife\b|police|officer\b|constable/i, outfit: 'polizei', mood: 40 },
  { re: /kommissar(?:in)?\b|ermittler(?:in)?\b|detektiv(?:in)?\b|\bdetective|\binspector/i, outfit: 'leder', mood: 42 },
  { re: /richter(?:in)?\b|staatsanw[aä]lt(?:in)?\b|\bjudge\b|prosecutor/i, outfit: 'robe', alter: [45, 66], mood: 40 },
  { re: /anwalt\b|anwältin\b|notar(?:in)?\b|\blawyer|solicitor|\bnotary/i, outfit: 'anzug', alter: [34, 62] },
  { re: /chirurg(?:in)?\b|\barzt\b|ärztin\b|zahnarzt|doktor\b|\bdoctor|surgeon|dentist/i, outfit: 'kittel', alter: [32, 62] },
  { re: /pfleger(?:in)?\b|krankenschwester|hebamme|sanitäter(?:in)?\b|\bnurse|midwife|paramedic/i, outfit: 'kasack' },
  { re: /feuerwehr|firefighter|fire brigade/i, outfit: 'feuerwehr' },
  { re: /lehrer(?:in)?\b|direktor(?:in)?\b|rektor(?:in)?\b|professor(?:in)?\b|schulleiter(?:in)?\b|\bteacher|headmaster|headmistress|principal/i, outfit: 'cardigan', alter: [36, 63], mood: 45 },
  { re: /pfarrer(?:in)?\b|priester(?:in)?\b|\bpriest|\bvicar|\bpastor/i, outfit: 'priester', alter: [40, 70] },
  { re: EN ? /\bthe chef\b|\bcook\b|\bbaker\b/i : /\bkoch\b|köchin\b|bäcker(?:in)?\b|küchenchef/i, outfit: 'koch' },
  { re: /kellner(?:in)?\b|barkeeper(?:in)?\b|\bwirt(?:in)?\b|\bwaiter|\bwaitress|bartender|barista/i, outfit: 'kellner' },
  { re: /pilot(?:in)?\b|kapitän(?:in)?\b|\bcaptain\b/i, outfit: 'pilot', alter: [36, 60] },
  { re: /steward(?:ess)?\b|flugbegleiter(?:in)?\b|flight attendant|cabin crew/i, outfit: 'kabine' },
  { re: /soldat(?:in)?\b|rekrut(?:en|in)?\b|feldwebel|\bmajor\b|\bsoldier|\brecruit|sergeant/i, outfit: 'tarn' },
  { re: /handwerker(?:in)?\b|klempner(?:in)?\b|elektriker(?:in)?\b|monteur(?:in)?\b|hausmeister(?:in)?\b|mechaniker(?:in)?\b|\bplumber|electrician|caretaker|\bmechanic\b|janitor|handyman/i, outfit: 'blaumann' },
  { re: /bauarbeiter(?:in)?\b|polier(?:in)?\b|builder\b|construction worker/i, outfit: 'warnweste' },
  { re: /trainer(?:in)?\b|\bcoach\b/i, outfit: 'trainer', alter: [35, 62] },
  { re: /spieler(?:in)?\b|stürmer(?:in)?\b|torwart|\bstriker|goalkeeper|\bplayer\b/i, outfit: 'trikot', alter: [19, 32] },
  { re: /verkäufer(?:in)?\b|kassierer(?:in)?\b|händler(?:in)?\b|friseur(?:in)?\b|\bcashier|shop assistant|salesperson|hairdresser|\btrader\b|shopkeeper/i, outfit: 'schuerze' },
  { re: /reporter(?:in)?\b|journalist(?:in)?\b|moderator(?:in)?\b|\bpresenter|\bhost\b/i, outfit: 'blazer', mood: 72 },
  { re: /\bchef(?:in)?\b(?!koch)|vorgesetzte|personalabteilung|\bboss\b|\bmanager(?:in)?\b|abteilungsleiter/i, outfit: 'anzug', alter: [40, 62], mood: 42 },
  { re: /minister(?:in)?\b|bürgermeister(?:in)?\b|politiker(?:in)?\b|kanzler(?:in)?\b|präsident(?:in)?\b|\bmayor|politician|president|chancellor/i, outfit: 'anzug', alter: [45, 68] },
  { re: /investor(?:in)?\b|bankberater(?:in)?\b|\bbanker(?:in)?\b|makler(?:in)?\b|vermieter(?:in)?\b|headhunter|milliardär(?:in)?\b|\blandlord|\blandlady|estate agent|billionaire|bank adviser/i, outfit: 'anzug', alter: [34, 64] },
  { re: /steuerprüfer(?:in)?\b|betriebsprüf|beamt(?:er|in|e)\b|sachbearbeiter(?:in)?\b|finanzamt|dame am schalter|\btax inspector|\bofficial\b|\bclerk\b/i, outfit: 'krawatte', alter: [34, 63], mood: 40 },
  { re: /\bkönig\b|\bkönigin\b|monarch|\bthe king\b|\bthe queen\b/i, outfit: 'koenig', hut: 'krone', alter: [55, 78] },
  { re: /\bprinz\b|\bprinzessin\b|\bprince\b|\bprincess\b/i, outfit: 'schaerpe', alter: [20, 40] },
  { re: /\bclown/i, outfit: 'clown' },
  { re: /astronaut(?:in)?\b/i, outfit: 'raumanzug' },
  { re: /einbrecher(?:in)?\b|\bdieb(?:in)?\b|räuber|entführer|\bburglar|\bthief|\brobber|kidnapper/i, outfit: 'maske' },
  { re: /mithäftling|zellengenoss|\bcellmate|\binmate/i, outfit: 'haft' },
  { re: /dealer(?:in)?\b|gangster|\bmafia|schmuggler(?:in)?\b|hehler(?:in)?\b|\bsmuggler|der boss|organisation braucht/i, outfit: 'leder', mood: 38 },
  { re: /forscher(?:in)?\b|wissenschaftler(?:in)?\b|\bscientist|\bresearcher/i, outfit: 'kittel' },
  { re: /taxifahrer(?:in)?\b|busfahrer(?:in)?\b|\bfahrer(?:in)?\b|schaffner(?:in)?\b|\bdriver\b|conductor/i, outfit: 'polo' },
  { re: /postbot(?:e|in)|paketbot|postman|courier/i, outfit: 'polo', hut: 'cap' },
  { re: /bauer\b|bäuerin\b|\bfarmer/i, outfit: 'latzhose', hut: 'strohhut' },
  { re: /praktikant(?:in)?\b|\bazubi|\bintern\b|trainee/i, outfit: 'hemd', alter: [18, 24] },
  { re: /influencer(?:in)?\b|streamer(?:in)?\b|\bfans?\b/i, outfit: 'kapuze', alter: [17, 28], mood: 80 },
  { re: /mitschüler(?:in|innen)?\b|schulhof|deine klasse|klassenkamerad|classmate|your class\b|playground/i, gleich: 'schule', paar: true },
  { re: /klassentreffen|jahrgangstreffen|class reunion|school reunion/i, gleich: 'jetzt', paar: true, mood: 74 },
  { re: wort('omas?|großmutter|großmama|grandmother|grandma|granny|gran'), alter: [68, 82], g: 'f', mood: 72 },
  { re: wort('opas?|großvater|grandfather|grandpa'), alter: [68, 84], g: 'm', mood: 72 },
  { re: /kolleg(?:e|en|in|innen)\b|colleague|coworker|abteilung\b|weihnachtsfeier|office party/i, outfit: 'hemd', paar: true },
  { re: /nachbar(?:n|in|innen|skinder)?\b|neighbou?r/i, alter: [28, 74] },
  { re: /alte (?:frau|dame)|ältere (?:frau|dame)|rentnerin|old (?:woman|lady)|elderly (?:woman|lady)/i, alter: [70, 86], g: 'f' },
  { re: /alter mann|älterer (?:mann|herr)|rentner\b|old man|elderly (?:man|gentleman)/i, alter: [70, 86], g: 'm' },
  { re: /ein (?:kleiner )?junge\b|\ba (?:little |small )?boy\b/i, alter: [6, 11], g: 'm' },
  { re: /ein (?:kleines )?mädchen|\ba (?:little |small )?girl\b/i, alter: [6, 11], g: 'f' },
  { re: /ein (?:kleines )?kind\b|\ba (?:little |small )?child\b/i, alter: [5, 11] },
  { re: /\bein paar\b(?= (?:streitet|sitzt|küsst|will|steht))|\ba couple\b/i, paar: true, alter: [24, 50] },
  { re: /\bein(?:e)? (?:fremde|unbekannte|frau)\b|\bdie frau\b|\ba (?:strange )?woman\b|\bthe woman\b/i, g: 'f', alter: [24, 60] },
  { re: /\bein (?:fremder|unbekannter|mann|typ|herr)\b|\bder (?:mann|typ)\b|\ba (?:strange )?(?:man|guy)\b|\bthe (?:man|guy)\b/i, g: 'm', alter: [24, 60] },
  { re: /\bkunde\b|\bkundin\b|\bgast\b|\bjemand\b|\bfremde[rn]?\b|sitznachbar|\bcustomer\b|\bguest\b|\bstranger|\bsomeone\b|\bsomebody\b/i, alter: [22, 66] },
];

/** Wörter für Menschen, die es im eigenen Leben wirklich gibt. */
const VERWANDTE: [RegExp, Role[], boolean?][] = [
  [wort('mutter|mama|mutti|mother|mum|mom'), ['mutter']],
  [wort('vater|papa|father|dad'), ['vater']],
  [wort('eltern|parents'), ['mutter', 'vater'], true],
  [wort('omas?|opas?|großmutter|großvater|großeltern|grandmother|grandfather|grandma|grandpa|gran|grandparents'), ['grosseltern']],
  [wort('bruder|schwester|geschwister|brother|sister|siblings?'), ['geschwister']],
  [wort('deine kinder|deinen kindern|dein kind|dein sohn|deine tochter|your (?:kids|children|son|daughter|child)'), ['kind'], true],
  [wort('enkel(?:kind|in|kinder|n)?|grandchild(?:ren)?'), ['enkel'], true],
  [wort('familie|family'), ['ehepartner', 'partner', 'kind', 'mutter', 'vater', 'geschwister'], true],
  [wort('freunde[ns]?|clique|freundeskreis|friends|mates'), ['freund'], true],
];

/** Kleidung, die der Anlass verlangt. */
function anlassFuer(k: KulisseId, f: Frage, age: number, frau: boolean, held: boolean): Anlass {
  const text = `${f.title} ${f.text}`;
  if (age < 3) return {};
  if (/🎂|🥳/u.test(f.emoji ?? '')) return { hut: 'partyhut' };
  switch (k) {
    case 'hochzeit': return age < 14 ? {} : held && /💍|💒|👰|🤵/u.test(f.emoji ?? '') && /\bja\b|altar|\bi do\b|eure hochzeit|your wedding|deine hochzeit/i.test(text) ? (frau ? { outfit: 'braut', hut: 'schleier' } : { outfit: 'frack' }) : { outfit: frau ? 'abendkleid' : 'anzug' };
    case 'schloss': return age < 14 ? {} : held ? {} : { outfit: frau ? 'abendkleid' : 'frack' };
    case 'strand': return { outfit: 'traeger', ...(age > 12 && held ? { hut: '' as const } : {}) };
    case 'insel': return { outfit: 'lumpen' };
    case 'winter': return /weihnacht|christmas/i.test(text) ? { hut: 'weihnacht' } : { outfit: 'daunen', hut: 'muetze' };
    case 'berge': return { outfit: 'daunen', hut: 'muetze' };
    case 'klinik': return held && /krankenhaus|hospital|operation|\bop\b|narkose|surgery|notaufnahme|emergency|aufwach|papierhemd/i.test(text) ? { outfit: 'patient', hut: '' } : {};
    case 'schlafzimmer': return held && /\bbett\b|\bbed\b|aufwach|wachst|wake|matratze|mattress/i.test(text) ? { outfit: 'bademantel', hut: '' } : {};
    case 'stadion': return held && /spiel|match|turnier|tournament|finale|elfmeter|penalty|marathon/i.test(text) ? { outfit: 'trikot', hut: '' } : {};
    case 'studiofit': return { outfit: 'trainer' };
    case 'weltall': return /raumstation|space station|\bmars\b|\bmond\b|\bthe moon\b|rakete|rocket/i.test(text) && held && age >= 16 ? { outfit: 'raumanzug' } : {};
    case 'schule': return held && age >= 6 && age < 19 ? { outfit: 'schule' } : {};
    case 'garten': case 'natur': case 'strasse': case 'nacht': case 'party': case 'lokal': return {};
    default: return {};
  }
}

/** Kulissen, in denen die eigene Figur ihre Freizeitkleidung statt der Berufskleidung trägt. */
const PRIVAT = new Set<KulisseId>(['zuhause', 'kueche', 'garten', 'natur', 'party', 'lokal', 'spielplatz', 'kinderzimmer', 'schlafzimmer', 'nacht', 'strasse', 'bahnhof', 'flughafen', 'markt', 'laden', 'stadt', 'kirche', 'hafen', 'sturm', 'vulkan', 'bank', 'unterwelt', 'schule', 'studio', 'buehne']);

/** Körperhöhe auf der Bühne nach Alter. */
export function hoeheVon(age: number, cm?: number): number {
  const kind = age < 1 ? 0.6 : age < 18 ? Math.min(1, 0.62 + age * 0.0225) : 1;
  const gross = cm ? Math.max(0.93, Math.min(1.08, cm / 174)) : 1;
  return kind * (age >= 16 ? gross : 1) * (age >= 74 ? 0.96 : 1);
}

const zwischen = (n: number, [a, b]: [number, number]) => a + (n % (b - a + 1));

/** Stimmung der eigenen Figur zur Lage: das Glück, gedrückt bei ernsten Themen. */
const ERNST = new Set<KulisseId>(['friedhof', 'haft', 'polizei', 'gericht', 'sturm', 'vulkan', 'klinik']);

const SCHLIMM = wort('gestürzt|krank|schwer verletzt|gestorben|stirbt|tot|tod|unfall|streit\\p{L}*|geldnot|schulden|weint|verloren|verliert|gekündigt|kündigung|entlassen|betrogen|betrug|verrat\\p{L}*|trennung|scheidung|wütend|brüllt|schreit|anzeige|festnahme|angst|panik|ausgebrochen|sterben|tote|krise|pleite|insolvenz|erpress\\p{L}*|peinlich|fallen|ill|sick|injured|died|dies|dead|death|accident|argument|fight|debts?|crying|cries|lost|fired|cheated|betray\\p{L}*|break-?up|divorce|angry|shouts?|yells?|arrest(?:ed)?|scared|fear|crisis|bankrupt|blackmail\\p{L}*|embarrassing');
const SCHOEN = wort('feier\\p{L}*|party|gewonnen|gewinnst|geburtstag|hochzeit|jubel\\p{L}*|applaus|urlaub|herzlichen glückwunsch|befördert|lacht|strahlt|liebe|celebrat\\p{L}*|won|birthday|wedding|cheer\\p{L}*|applause|holiday|congratulations|promoted|laughs?|beams?|love');

export interface Szenenbild { ich: Darsteller; andere: Darsteller[] }

/** Besetzung einer Entscheidung: die eigene Figur und höchstens zwei weitere. */
export function besetzung(state: GameState, f: Frage, k: KulisseId, subjectId?: string | null): Szenenbild {
  const { age, stats } = state.character;
  const a = world(state).appearance;
  const frau = a?.gender === 'female' || (a?.gender === 'diverse' && state.seed % 2 === 0);
  const text = `${f.title} ${f.text}`;
  const passend = anlassFuer(k, f, age, frau, true);
  const zivil: Anlass = PRIVAT.has(k) && !passend.outfit && age >= 16 && life(state).job && !life(state).insel ? freizeitAnlass(state) : {};
  // Miene zur Lage: bei schlechten Nachrichten lacht niemand, das breite Lachen gibt es nur, wenn es etwas zu feiern gibt.
  const lage = SCHLIMM.test(text) || ERNST.has(k) ? -1 : SCHOEN.test(text) ? 1 : 0;
  const miene = (wert: number) => (lage < 0 ? Math.min(wert, 40) - (wert < 50 ? 12 : 0) : lage > 0 ? Math.max(wert, 58) : Math.min(wert, 72));
  const mood = miene(stats.happiness);
  const ich: Darsteller = { key: 'ich', look: playerLook(state, { ...zivil, ...passend }), mood, hoehe: hoeheVon(age, a?.height) };

  const andere: Darsteller[] = [];
  const dabei = new Set<string>();
  const person = (p: Person | undefined) => {
    if (!p || !p.alive || dabei.has(p.id) || andere.length >= 2) return;
    dabei.add(p.id);
    const alter = personAge(state, p);
    if (alter < 0) return;
    const an = anlassFuer(k, f, alter, p.gender === 'f', false);
    andere.push({ key: p.id, look: personLook(state, p, f.id?.startsWith('nacht_') ? { ...an, hut: '' } : an), mood: lage < 0 ? Math.min(30, p.bond) : miene(p.bond), hoehe: hoeheVon(alter) });
  };

  const subject = subjectId ? personById(state, subjectId) : undefined;
  // Ereignisse ohne Person behalten manchmal die des letzten Ereignisses. Nur zeigen, wer im Text auch vorkommt.
  if (subject && (text.includes(subject.firstName) || /\{name\}|\{voll\}/.test(text))) person(subject);
  const partner = partnerOf(state);
  if (partner && text.includes(partner.firstName)) person(partner);

  const leute = life(state).people?.list ?? [];
  if (andere.length < 2) for (const p of leute) if (p.alive && p.firstName.length > 2 && new RegExp(`(^|[^\\p{L}])${p.firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u').test(text)) person(p);

  for (const [re, rollen, mehrere] of VERWANDTE) {
    if (andere.length >= 2 || !re.test(text)) continue;
    const da = leute.filter((p) => p.alive && rollen.includes(p.role)).sort((x, y) => rollen.indexOf(x.role) - rollen.indexOf(y.role) || y.bond - x.bond);
    da.slice(0, mehrere ? 2 : 1).forEach(person);
  }

  const treffer = ROLLEN.map((r) => ({ r, m: r.re.exec(text) })).filter((x): x is { r: Rolle; m: RegExpExecArray } => !!x.m).sort((x, y) => x.m.index - y.m.index);
  for (const { r, m } of treffer) {
    if (andere.length >= 2 || (dabei.size > 0 && !r.outfit)) continue;
    const zahl = r.paar && andere.length === 0 ? 2 : 1;
    for (let i = 0; i < zahl; i++) {
      const key = `${f.id ?? f.title}|${r.outfit ?? 'x'}|${m[0].toLowerCase()}|${i}|${state.seed}`;
      const n = variantOf(key);
      const vorher = text.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
      const g = r.g ?? (/in(?:nen)?$|frau|dame|woman|lady|ess$/i.test(m[0]) || /\b(eine|die|deine|frau|dame|she|her|ms|mrs)\s$/.test(vorher) && !/polizei|feuerwehr|abteilung|klasse|organisation|streife/i.test(m[0]) ? 'f' : !EN && /\b(ein|der|dein|herr|einem|einen|dem|den)\s$/.test(vorher) ? 'm' : n % 2 ? 'f' : 'm');
      const alter = r.gleich === 'jetzt' ? age : r.gleich ? Math.max(5, Math.min(18, age)) : zwischen(n >>> 3, r.alter ?? [27, 58]);
      const an = r.outfit ? { outfit: r.outfit, hut: r.hut } : anlassFuer(k, f, alter, g === 'f', false);
      andere.push({ key, look: fremderLook(key, g, alter, an.outfit, an.hut), mood: miene(r.mood ?? 38 + (n % 45)), hoehe: hoeheVon(alter) });
    }
  }
  return { ich, andere };
}

/** Freizeitkleidung statt Uniform, außer jemand hat sich selbst etwas ausgesucht. */
function freizeitAnlass(state: GameState): Anlass {
  if (world(state).appearance?.stil?.outfit) return {};
  const look = playerLook({ ...state, extra: { ...state.extra, life: { ...life(state), job: null } } });
  return { outfit: look.outfit };
}
