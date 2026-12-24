/*
 * Szenen oben in jedem Bereich: Sie zeigen das Leben, wie es gerade ist (Haus, Familie, Arbeitsplatz, Geld, Firma, Projekte).
 * Reine Anzeige aus dem Spielstand, kein Zufallszug. Raster 390 × 150, sichtbar ist die untere Höhe SICHT. x = Mitte, y = Abstand vom Boden.
 */
import type { GameState } from '../../core';
import {
  activeBahn, animalCount, currentBusiness, currentHome, hasFlag, localFactors, isPro, life, living, livingPets, militaryData, netWorth, partnerOf, peekAgent, peekCollection, peekFame, peekFilm,
  peekHousing, peekLuxury, peekMovement, peekMusic, peekRacing, peekStartups, peekZoo, personAge, pieceEmoji, projectTiles, speciesDef, sportData, wantedLevel, type LifeContent, type Person,
} from '../../life';
import { world } from '../../world';
import { hoeheVon, type Darsteller } from '../buehne/besetzung';
import { c, KULISSEN, p, r, tanne, viele, type KulisseId } from '../buehne/kulissen';
import { genderOf } from '../components/PersonFace';
import { variantOf } from '../symbols/look';
import type { OutfitId } from '../symbols/outfits';
import { fremderLook, personLook, playerLook, type Anlass } from '../symbols/person';
import { shapeFor } from '../symbols/Sym';
import type { ShapeId } from '../symbols/shapes';
import type { PlaceId } from '../places';
import { auto, C, E, firmensitz, geldbeutel, goldbarren, goldberg, haus, hausArt, L, motte, P, R, sparschwein, stapel, tier, TINTE, tresor, type Ding } from './dinge';

/** Bewegungen, siehe panorama.css. Alle laufen nur über transform und opacity. */
export type Bewegung = 'treib' | 'rauch' | 'weh' | 'schweb' | 'fahr' | 'flieg' | 'blink' | 'funkel' | 'pendel' | 'strahl' | 'dreh' | 'huepf' | 'nick' | 'fall' | 'steig' | 'flacker' | 'puls' | 'flatter' | 'platz';

export interface Teil {
  id: string;
  x: number;
  y?: number;
  w: number;
  h: number;
  /** Fertiges SVG im Raster w × h oder ein eigenes Symbol. */
  svg?: string;
  sym?: ShapeId;
  tut?: Bewegung;
  /** Dauer und Versatz in Sekunden. */
  s?: number;
  ab?: number;
  /** Vor den Menschen statt dahinter. */
  vorn?: boolean;
  /** Symbol steht auf heller Tafel und bleibt nachts dunkel. */
  tafel?: boolean;
  /** Töne der Lebensphase statt echter Farben (Klassen a, b, c, w wie in kulissen.ts). */
  ton?: boolean;
}

export interface Stehend extends Darsteller { x: number; y?: number; g?: number; blick?: number }
export type Licht = 'tag' | 'abend' | 'nacht';

export interface Szene {
  /** Kulisse in Tönen der Lebensphase. */
  hinten: string;
  drinnen?: boolean;
  licht: Licht;
  teile: Teil[];
  leute: Stehend[];
}

/** Uhrzeit und Jahreszeit des Geräts: Wer abends spielt, sieht den Abend. */
export interface Umwelt { stunde: number; monat: number; tag: number }
export const jetzt = (d = new Date()): Umwelt => ({ stunde: d.getHours(), monat: d.getMonth() + 1, tag: d.getDate() });

const SUEDEN = new Set(['AU', 'ZA', 'AR', 'BR']);
const WARM = new Set(['AE', 'IN', 'NG', 'BR', 'MX']);
type Zeit = 'winter' | 'fruehling' | 'sommer' | 'herbst';
function jahreszeit(monat: number, land: string): Zeit {
  if (WARM.has(land)) return 'sommer';
  const m = SUEDEN.has(land) ? ((monat + 5) % 12) + 1 : monat;
  return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'fruehling' : m <= 8 ? 'sommer' : 'herbst';
}
const lichtVon = (h: number): Licht => (h >= 21 || h < 6 ? 'nacht' : h >= 18 || h < 8 ? 'abend' : 'tag');

interface Kontext { state: GameState; content: LifeContent; u: Umwelt; age: number; zeit: Zeit; licht: Licht; advent: boolean }

// ---------------------------------------------------------------------------
// Bausteine

export const ding = (id: string, d: Ding, x: number, y = 0, mehr: Partial<Teil> & { mal?: number } = {}): Teil => {
  const { mal = 1, ...rest } = mehr;
  return { id, x, y, w: d.w * mal, h: d.h * mal, svg: `<svg viewBox="0 0 ${d.w} ${d.h}" overflow="visible">${d.svg}</svg>`, ...rest };
};
export const bild = (id: string, w: number, h: number, svg: string, x: number, y = 0, mehr: Partial<Teil> = {}): Teil => ding(id, { w, h, svg }, x, y, mehr);
export const zeichen = (id: string, sym: ShapeId | undefined, x: number, y: number, w: number, mehr: Partial<Teil> = {}): Teil => ({ id, sym: sym ?? 'star', x, y, w, h: w, ...mehr });

const ich = (k: Kontext, x: number, anlass: Anlass = {}, mehr: Partial<Stehend> = {}): Stehend => ({
  key: 'ich', look: playerLook(k.state, anlass), mood: k.state.character.stats.happiness, hoehe: hoeheVon(k.age, world(k.state).appearance?.height), x, blick: 1, ...mehr,
});
const fest = (k: Kontext) => k.u.monat === 12 && k.u.tag >= 24 && k.u.tag <= 26;
const muetze = (k: Kontext) => (fest(k) ? 'weihnacht' as const : 'muetze' as const);
/** Zu Hause und in der Freizeit bleibt die Arbeitskleidung im Schrank, im Winter kommt draußen eine Mütze dazu. */
function privat(k: Kontext, draussen = true): Anlass {
  const l = life(k.state);
  if (hasFlag(k.state, 'inHaft') || l.insel || !l.job && !((draussen || fest(k)) && k.zeit === 'winter')) return {};
  const wahl = world(k.state).appearance?.stil;
  return { ...(l.job && !wahl?.outfit ? { outfit: undefined, hut: undefined } : {}), ...((draussen || fest(k)) && k.zeit === 'winter' && wahl?.hut === undefined ? { hut: muetze(k) } : {}) };
}
const mensch = (k: Kontext, q: Person, x: number, mehr: Partial<Stehend> = {}, warm = false): Stehend => ({ key: q.id, look: personLook(k.state, q, warm && k.zeit === 'winter' && hash(q.id) % 2 ? { hut: muetze(k) } : {}), mood: q.bond, hoehe: hoeheVon(personAge(k.state, q)), x, blick: x > 195 ? -1 : 1, ...mehr });
const fremd = (name: string, x: number, outfit?: OutfitId, mood = 60, g?: 'f' | 'm'): Stehend => ({ key: name, look: fremderLook(name, g ?? genderOf(name), 30 + (name.length * 7) % 30, outfit, ''), mood, hoehe: 1, x, blick: x > 195 ? -1 : 1 });

const FLOCKEN = Array.from({ length: 34 }, (_, i) => [(i * 97) % 390, (i * 61) % 150, 1 + (i % 3) * 0.7]);
const BLAETTER = Array.from({ length: 9 }, (_, i) => [(i * 113 + 30) % 390, (i * 47) % 150]);
const doppelt = (s: string) => `${s}<g transform="translate(0 150)">${s}</g>`;
const fallend = (id: string, s: string, dauer: number, vorn = true): Teil => ({ id, x: 195, y: 0, w: 390, h: 300, svg: `<svg viewBox="0 0 390 300">${doppelt(s)}</svg>`, tut: 'fall', s: dauer, vorn });
const schnee = () => fallend('schnee', FLOCKEN.map(([x, y, s]) => C(x, y, s, '#ffffff')).join(''), 14);
const regen = (id = 'regen') => fallend(id, FLOCKEN.map(([x, y]) => L(`M${x} ${y}l-3 9`, 'rgba(255,255,255,.75)', 1.6)).join(''), 1.5);
const muenzregen = () => fallend('muenzregen', BLAETTER.map(([x, y], i) => E(x, y, 5, i % 2 ? 5 : 2.4, '#f2c230') + E(x, y, 3, i % 2 ? 3 : 1.2, '#dca521')).join(''), 5);

const flagge = (id: string, x: number, y: number, f1: string, f2: string, hoch = 46): Teil[] => [
  bild(`${id}-mast`, 4, hoch, R(1, 0, 2, hoch, '#7d6a58', 1), x, y),
  bild(id, 26, 16, P('M0 0h26l-5 8 5 8H0z', f1) + R(0, 5.4, 22, 5.2, f2), x + 14.5, y + hoch - 17, { tut: 'weh', s: 2.6 }),
];
const rauch = (id: string, x: number, y: number, n = 3, gross = 1): Teil[] => Array.from({ length: n }, (_, i) => bild(`${id}${i}`, 14 * gross, 14 * gross, C(7 * gross, 7 * gross, 6 * gross, 'rgba(255,255,255,.62)'), x, y, { tut: 'rauch', s: 5.4, ab: i * -1.8 }));
const dampf = (id: string, x: number, y: number): Teil[] => [0, 1].map((i) => bild(`${id}${i}`, 6, 14, L('M3 13q-3-3 0-6t0-6', 'rgba(255,255,255,.8)', 1.8), x + i * 6, y, { tut: 'rauch', s: 3.4, ab: i * -1.7, vorn: true }));
export const herzen = (x: number, y: number, n = 2): Teil[] => Array.from({ length: n }, (_, i) => bild(`herz${i}`, 12, 11, P('M6 11L1 5.500A3 3 0 0 1 6 2.500 3 3 0 0 1 11 5.500z', '#ee4e6b'), x + (i % 2 ? 9 : -6), y, { tut: 'steig', s: 4.2, ab: i * -1.6, vorn: true }));

/** Himmel für draußen: Sonne oder Mond nach Uhrzeit, Wolken, im Winter Schnee. */
function himmel(k: Kontext, o: { wolken?: number; sonne?: boolean; wetter?: boolean } = {}): Teil[] {
  const { wolken = 2, sonne = true, wetter = true } = o;
  const t: Teil[] = [];
  if (k.licht === 'nacht') {
    t.push(bild('sterne', 390, 90, viele([18, 52, 96, 141, 178, 223, 262, 301, 338, 372], (x, i) => C(x, 8 + ((i * 29) % 62), 1 + (i % 3) * 0.5, '#fff')), 195, 56, { tut: 'funkel', s: 3.6 }));
    if (sonne) t.push(bild('mond', 30, 30, P('M19 2a13 13 0 1 0 9 19A11 11 0 0 1 19 2z', '#fff3c9'), 336, 86));
  } else if (sonne) {
    const lauf = Math.max(0, Math.min(1, (k.u.stunde - 6) / 15));
    t.push(bild('sonne', 34, 34, C(17, 17, 17, 'rgba(255,240,180,.5)') + C(17, 17, 12, k.licht === 'abend' ? '#ff9a5c' : '#ffd75e'), 232 + lauf * 124, 60 + Math.sin(lauf * Math.PI) * 27, { tut: 'puls', s: 6 }));
  }
  if (k.licht === 'nacht' && (k.u.monat === 12 && k.u.tag === 31 || k.u.monat === 1 && k.u.tag === 1)) t.push(...[[70, 60, '#ff5d7a'], [180, 78, '#ffe08a'], [292, 58, '#6fd0ff']].map(([x, y, f], i) => bild(`rakete${i}`, 56, 56, viele(Array.from({ length: 12 }, (_, j) => j), (j) => `<g transform="rotate(${j * 30} 28 28)">${L('M28 20V6', f as string, 2.4)}${C(28, 2.500, 1.8, '#fff')}</g>`), x as number, y as number, { tut: 'platz', s: 2.6, ab: -i * 0.9 })));
  const wo = (id: string, x: number, y: number, s: number, ab: number) => bild(id, s * 4, s * 2, `<g opacity="${k.licht === 'nacht' ? 0.28 : 0.85}">${C(s * 1.9, s, s, '#fff') + C(s * 3, s * 1.2, s * 0.8, '#fff') + C(s * 0.9, s * 1.3, s * 0.7, '#fff') + R(s * 0.3, s * 1.2, s * 3.4, s * 0.8, '#fff', s * 0.4)}</g>`, x, y, { tut: 'treib', s: 26 + s, ab });
  if (wolken > 0) t.push(wo('wolke1', 70, 92, 11, 0));
  if (wolken > 1) t.push(wo('wolke2', 208, 102, 8, -9));
  if (wolken > 2) t.push(wo('wolke3', 310, 88, 13, -15));
  if (wetter && k.zeit === 'winter') t.push(schnee());
  if (wetter && k.zeit === 'herbst') t.push(fallend('laub', BLAETTER.map(([x, y], i) => P(`M${x} ${y}q6-6 9 1-5 5-9-1z`, ['#d9742c', '#e0a23a', '#b4472f'][i % 3])).join(''), 11));
  if (wetter && k.zeit === 'fruehling') t.push(fallend('blueten', BLAETTER.map(([x, y], i) => E(x, y, 3, 2, i % 2 ? '#ffd3e2' : '#ffffff')).join(''), 13));
  return t;
}

/** Ruhiger Taghimmel für Erinnerungsbilder. */
export const himmelRuhig = (): Teil[] => [
  bild('sonne', 34, 34, C(17, 17, 17, 'rgba(255,240,180,.5)') + C(17, 17, 12, '#ffd75e'), 330, 84),
  bild('wolke', 62, 30, C(20, 16, 12, '#fff') + C(38, 17, 10, '#fff') + C(10, 20, 8, '#fff') + R(6, 18, 44, 10, '#fff', 5), 62, 88),
];

/** Boden: im Winter weiß, sonst Wiese in Tönen der Phase. */
const huegel = (k: Kontext) => p('M0 110q90-20 190-6t200-8v60H0z', 'b') + p('M0 128q120-12 210-2t180-4v34H0z', k.zeit === 'winter' ? 'w' : 'c');
const wald = (k: Kontext) => (k.zeit === 'winter' ? tanne(26, 132, 52) + tanne(58, 128, 38, 'a') + tanne(366, 132, 58) + tanne(334, 128, 36, 'a') : c(24, 88, 17, 'a') + r(21, 96, 6, 34, 'c') + c(364, 84, 20, 'a') + r(361, 96, 6, 34, 'c') + c(338, 98, 12, 'a') + r(336, 104, 4, 24, 'c'));

const fensterblick = (k: Kontext, x: number, y: number, w: number, h: number): Teil[] => {
  const him = k.licht === 'nacht' ? '#27325e' : k.licht === 'abend' ? '#ffc48a' : '#bfe4f7';
  const t = [bild('fenster', w, h, R(0, 0, w, h, him, 3) + (k.licht === 'nacht' ? C(w * 0.76, h * 0.26, 5, '#fff3c9') + C(w * 0.2, h * 0.2, 1, '#fff') + C(w * 0.42, h * 0.36, 1, '#fff') : C(w * 0.76, h * 0.28, 6, '#ffd75e') + E(w * 0.3, h * 0.34, 9, 3.6, '#fff')) + P(`M0 ${h * 0.72}q${w * 0.3}-${h * 0.16} ${w * 0.6}-2t${w * 0.4}-3v${h * 0.32}H0z`, k.zeit === 'winter' ? '#fff' : '#7fb87a') + (k.zeit === 'winter' ? viele([0.15, 0.3, 0.5, 0.62, 0.85], (f, i) => C(w * f, h * (0.2 + (i * 0.17) % 0.5), 1.3, '#fff')) : '') + `<rect x="1.500" y="1.500" width="${w - 3}" height="${h - 3}" rx="3" fill="none" stroke="#fffaf0" stroke-width="3"/>` + L(`M${w / 2} 0v${h}M0 ${h * 0.46}h${w}`, '#fffaf0', 2.4), x, y)];
  return t;
};
const lichterkette = (x: number, y: number, w: number): Teil[] => [0, 1].map((j) => bild(`kette${j}`, w, 14, (j ? '' : L(`M0 1Q${w / 4} 14 ${w / 2} 3T${w} 1`, '#5a6b5a', 1)) + viele([0.06, 0.16, 0.27, 0.38, 0.5, 0.62, 0.73, 0.84, 0.94], (f, i) => (i % 2 === j ? C(w * f, 3 + Math.abs(Math.sin(f * Math.PI * 2)) * 6, 2.3, ['#ff5d5d', '#ffd75e', '#6fd08c', '#6fb7ff'][i % 4]) : '')), x, y, { tut: 'blink', s: 1.8, ab: j * -0.9 }));
const christbaum = (x: number): Teil => bild('christbaum', 46, 70, R(19, 60, 8, 10, '#7d4a3a') + P('M23 4l12 20h-6l10 18h-7l11 19H3l11-19H7l10-18h-6z', '#3f7a50') + viele([[17, 26], [28, 34], [15, 42], [30, 50], [20, 55], [35, 57], [24, 20]], ([a, b], i) => C(a, b, 2.4, ['#ffd75e', '#ff5d5d', '#6fb7ff'][i % 3])) + P('M23 0l2 4 4 .5-3 3 1 4-4-2-4 2 1-4-3-3 4-.5z', '#ffd75e'), x);
const autoVon = (k: Kontext) => life(k.state).assets?.cars.at(-1);
const hash = (s: string) => variantOf(s);
const vorbei = (id: string, d: Ding, s: number, ab: number, y = 1, vorn = false): Teil => ding(id, d, 0, y, { tut: 'fahr', s, ab, vorn });

// ---------------------------------------------------------------------------
// Bereiche

const haft = (k: Kontext): Szene => ({ hinten: KULISSEN.haft, drinnen: true, licht: k.licht, leute: [ich(k, 195)], teile: [bild('lampe', 60, 80, P('M22 0h16l22 80H0z', 'rgba(255,240,180,.35)'), 195, 58, { tut: 'flacker', s: 7 })] });

function zimmer(k: Kontext): Szene {
  const { state, age, content } = k;
  const l = life(state);
  const regal: ShapeId[] = [];
  const dazu = (e: string | undefined) => { const s = e && shapeFor(e); if (s && !regal.includes(s)) regal.push(s); };
  for (const h of l.hobbies ?? []) { dazu(content.hobbies.find((x) => x.id === h.id)?.emoji); if (h.wins) dazu('🏆'); }
  if (age < 13) dazu('🧸');
  if (l.completedStages.length > 2 || age >= 22) dazu('🎓');
  if (l.reisen?.length) dazu('🌍');
  if (militaryData(state)?.medals.length) dazu('🎖️');
  if (state.character.stats.smarts >= 60) dazu('📚');
  if (partnerOf(state)?.role === 'ehepartner') dazu('💍');
  if (regal.length < 3) dazu('🪴');
  if (regal.length < 3) dazu('📷');
  const tiere = livingPets(state).slice(0, 2);
  const teile: Teil[] = [
    ...fensterblick(k, 78, 52, 84, 58),
    ...(k.advent ? [...lichterkette(78, 104, 96), christbaum(150)] : []),
    bild('teppich', 210, 16, E(105, 8, 105, 8, 'rgba(255,255,255,.4)'), 205, 2),
    bild('brett', 128, 40, R(0, 15, 128, 4, '#a87848', 2) + R(0, 36, 128, 4, '#a87848', 2), 306, 62),
    ...regal.slice(0, 8).map((s, i) => zeichen(`regal${i}`, s, 256 + (i % 4) * 33, i < 4 ? 87 : 66, i < 4 ? 21 : 19)),
    ...tiere.map((t, i) => ding(`tier${t.id}`, tier(t.kind, t.id + hash(t.name)), i ? 118 : 268, 3, { tut: t.kind === 'papagei' ? 'nick' : 'huepf', s: 5 + i, ab: -i * 2, vorn: true, mal: t.kind === 'pferd' ? 0.7 : 1 })),
  ];
  if (age < 4) teile.push(bild('mobile', 60, 46, L('M30 0v12M6 14h48M8 14v12M30 14v18M52 14v10', '#8a5a3a', 1.6) + C(8, 30, 5, '#e8506a') + P('M30 30l2.500 5 5.500.8-4 4 1 5.500-5-2.600-5 2.600 1-5.500-4-4 5.500-.8z', '#ffd75e') + C(52, 28, 5, '#6fb7ff'), 196, 86, { tut: 'pendel', s: 5 }));
  else teile.push(bild('leuchte', 34, 96, R(15.500, 14, 3, 80, '#7d6a58') + E(17, 94, 11, 2.5, '#7d6a58') + P('M7 16L11 0h12l4 16z', '#ffd9a0'), 34, 3));
  return { hinten: r(0, 0, 390, 150, 'a') + r(0, 128, 390, 22, 'c') + p('M0 126h390', 'l'), drinnen: true, licht: k.licht, teile, leute: [ich(k, 196, privat(k, false))] };
}

function familie(k: Kontext): Szene {
  const { state } = k;
  const partner = partnerOf(state);
  const rang = (q: Person) => (q === partner ? 400 : ({ kind: 200, mutter: 180, vater: 180, geschwister: 90, enkel: 140, grosseltern: 80, freund: 60 } as Record<string, number>)[q.role] ?? 0) + q.bond;
  const leute = living(state).filter((q) => !q.temp && q.role !== 'ex' && personAge(state, q) >= 0 && rang(q) > 90).sort((x, y) => rang(y) - rang(x)).slice(0, 6);
  const plaetze = [[148, 0.96], [250, 0.96], [98, 0.9], [300, 0.9], [50, 0.84], [348, 0.84]];
  const tiere = livingPets(state).slice(0, 2);
  const nah = partner && partner.bond >= 55;
  return {
    hinten: wald(k) + huegel(k), licht: k.licht,
    leute: [ich(k, 200, privat(k)), ...leute.map((q, i) => mensch(k, q, plaetze[i][0], { g: plaetze[i][1], y: i > 1 ? 4 : 0 }, true))].reverse(),
    teile: [...himmel(k), ...(nah ? herzen(175, 98) : []), ...tiere.map((t, i) => ding(`tier${t.id}`, tier(t.kind, t.id + hash(t.name)), i ? 122 : 274, -2, { tut: 'huepf', s: 4 + i, ab: -i, vorn: true, mal: t.kind === 'pferd' ? 0.8 : 0.9 }))],
  };
}

export const ARBEIT: Record<string, KulisseId> = {
  handel: 'laden', gastro: 'lokal', logistik: 'hafen', dienstleistung: 'markt', gesundheit: 'klinik', handwerk: 'werkstatt', finanzen: 'bank', it: 'buero', sozial: 'spielplatz', staat: 'parlament', recht: 'gericht',
  beratung: 'buero', medien: 'studio', forschung: 'labor', sport: 'stadion', luftfahrt: 'flughafen', kultur: 'buehne', unterhaltung: 'buehne', natur: 'natur', bildung: 'schule', immobilien: 'stadt',
};
const kran = (x: number): Teil[] => [bild('kran', 130, 118, L('M40 118V14M52 118V14M40 104l12-12-12-12 12-12-12-12 12-12-12-12 12-12M10 14h118M46 2L12 14M46 2l80 12M46 2v12', '#d99a2b', 2.4) + R(12, 14, 14, 11, '#8a7a5a') + R(36, 14, 14, 12, '#d99a2b', 1), x, 6), bild('haken', 22, 40, L('M11 0v24', '#6b6a72', 1.4) + R(2, 24, 18, 14, '#c96f4a', 1), x + 44, 65, { tut: 'pendel', s: 5.5 })];
const fabrik = (): string => r(0, 60, 30, 90, 'a') + p('M20 150V84l34-18v18l34-18v18l34-18v84z', 'b') + r(278, 34, 14, 116, 'b') + r(312, 48, 14, 102, 'b') + r(252, 92, 138, 58, 'b') + viele([266, 292, 318, 344], (x) => r(x, 104, 14, 12, 'w')) + r(0, 134, 390, 16, 'c');

function arbeitsplatz(k: Kontext): Szene {
  const { state, age, content } = k;
  const l = life(state);
  const kollegen = living(state, 'chef', 'kollege').sort((x, y) => y.bond - x.bond).slice(0, 2);
  const mit = kollegen.map((q, i) => mensch(k, q, i ? 92 : 296, { g: 0.94 }));
  if (l.job) {
    const def = content.jobs.find((j) => j.id === l.job!.id);
    const s = def?.sector ?? '';
    const feuer = /feuerwehr|brand/i.test(l.job.title);
    const polizei = /poli[zc]|kommissar|detective/i.test(l.job.title);
    if (s === 'bau') return { hinten: r(228, 70, 120, 80, 'b') + viele([238, 264, 290, 316], (x) => r(x, 80, 14, 14, 'w') + r(x, 104, 14, 14, 'w')) + r(0, 132, 390, 18, 'c'), licht: k.licht, leute: [ich(k, 190), ...mit.slice(1)], teile: [...himmel(k, { wolken: 1 }), ...kran(70), bild('huetchen', 16, 20, P('M8 0l5 17H3zM0 17h16v3H0z', '#f07a2c') + P('M6.500 6h3l1 4h-5z', '#fff'), 252, 0, { vorn: true })] };
    if (s === 'industrie') return { hinten: fabrik(), licht: k.licht, leute: [ich(k, 190), ...mit], teile: [...himmel(k, { wolken: 1, sonne: false }), ...rauch('r', 285, 112), ...rauch('q', 319, 98)] };
    const id: KulisseId = polizei ? 'polizei' : ARBEIT[s] ?? 'buero';
    const teile: Teil[] = [];
    if (s === 'gastro') teile.push(...dampf('d', 118, 44), bild('tasse', 26, 20, R(0, 2, 20, 16, '#fffaf0', 4) + L('M20 6q6 0 5 4t-6 4', '#fffaf0', 2.6), 121, 24, { vorn: true }));
    if (s === 'luftfahrt') teile.push(bild('flieger', 60, 24, P('M4 12q0-4 8-4h32q12 0 14 5-2 4-12 4H14Q4 17 4 12z', '#fffaf0') + P('M6 9L0 0h6l9 8zM24 15l-8 9h7l13-9z', '#d8433b') + viele([20, 27, 34, 41], (x) => C(x, 11.5, 1.4, '#6fb7ff')), 0, 92, { tut: 'flieg', s: 13 }));
    if (s === 'logistik') teile.push(vorbei('laster', { w: 84, h: 40, svg: R(0, 2, 56, 28, '#d9742c', 2) + P('M58 10h14l10 12v8H58z', '#fffaf0') + P('M61 13h9l6 8H61z', '#bfe4f7') + C(14, 33, 6, TINTE) + C(44, 33, 6, TINTE) + C(70, 33, 6, TINTE) }, 11, -4));
    if (feuer) teile.push(vorbei('loesch', { w: 92, h: 40, svg: R(0, 8, 64, 22, '#d8433b', 2) + P('M66 10h14l10 11v9H66z', '#d8433b') + P('M69 13h9l7 8H69z', '#bfe4f7') + L('M4 5h52M4 1h52M12 1v4M24 1v4M36 1v4M48 1v4', '#d9d9e0', 1.6) + R(68, 5, 9, 5, '#6fb7ff', 2) + R(0, 18, 64, 3, '#fffaf0') + C(16, 33, 6, TINTE) + C(48, 33, 6, TINTE) + C(76, 33, 6, TINTE) }, 12, -5), bild('sirene', 60, 30, C(30, 15, 15, 'rgba(110,180,255,.6)'), 330, 96, { tut: 'blink', s: 1 }));
    if (s === 'it' || s === 'beratung') teile.push(...dampf('d', 296, 58), bild('schirm', 60, 44, R(0, 0, 60, 36, '#26303f', 4) + R(4, 4, 52, 28, '#4c78c9', 2) + L('M9 11h20M9 17h30M9 23h16', '#bfe4f7', 2.2) + R(26, 36, 8, 8, '#26303f'), 98, 34), bild('cursor', 6, 3, R(0, 0, 6, 3, '#fff'), 98, 45, { tut: 'blink', s: 1.2 }));
    if (polizei) teile.push(bild('sirene', 60, 40, C(18, 20, 18, 'rgba(110,180,255,.65)'), 320, 88, { tut: 'blink', s: 1 }), bild('sirene2', 60, 40, C(42, 20, 18, 'rgba(255,93,93,.6)'), 330, 88, { tut: 'blink', s: 1, ab: -0.5 }));
    if (s === 'handwerk') teile.push(bild('funken', 40, 30, viele([[6, 8], [14, 3], [24, 6], [33, 12], [20, 16]], ([a, b]) => C(a, b, 1.8, '#ffd75e')), 268, 34, { tut: 'flacker', s: 1.4, vorn: true }));
    if (s === 'gesundheit') teile.push(bild('puls', 70, 34, R(0, 0, 70, 34, '#26303f', 4) + L('M6 18h14l4-10 7 20 5-14 4 4h24', '#6fe0a0', 2.4), 306, 62), bild('punkt', 8, 8, C(4, 4, 3.4, '#ff5d5d'), 332, 82, { tut: 'blink', s: 1 }));
    return { hinten: KULISSEN[id], drinnen: !['hafen', 'markt', 'spielplatz', 'natur', 'stadt', 'stadion', 'flughafen'].includes(id), licht: k.licht, teile, leute: [ich(k, 190), ...mit] };
  }
  if (l.stage || age < 18) return { hinten: KULISSEN.schule, drinnen: true, licht: k.licht, leute: [ich(k, 190)], teile: [bild('apfel', 18, 20, C(6, 12, 6, '#d8433b') + C(12, 12, 6, '#d8433b') + L('M9 7q0-4 3-6', '#6d4630', 1.8), 248, 1, { vorn: true, tut: 'nick', s: 6 })] };
  if (l.retired) return { hinten: KULISSEN.garten, licht: k.licht, leute: [ich(k, 190)], teile: [...himmel(k), bild('schmetterling', 18, 14, P('M9 8Q3-2 0 6q2 4 9 4zM9 8Q15-2 18 6q-2 4-9 4z', '#f2b632') + E(9, 9, 1.4, 4, TINTE), 270, 52, { tut: 'flatter', s: 7, vorn: true })] };
  return { hinten: wald(k) + huegel(k), licht: k.licht, leute: [ich(k, 172)], teile: [...himmel(k), bild('bank', 84, 34, R(0, 4, 84, 6, '#a87848', 2) + R(0, 13, 84, 6, '#a87848', 2) + L('M10 4v30M74 4v30', '#6d4630', 3.4), 258, 2), bild('zeitung', 34, 24, P('M0 3l16-3v21L0 24zM18 0l16 3v21l-16-3z', '#fffaf0') + L('M3 8l10-2M3 13l10-2M21 6l10 2M21 11l10 2M21 16l10 2', '#8b8f9b', 1.4), 262, 20, { tut: 'weh', s: 4, vorn: true })] };
}

function firma(k: Kontext): Szene {
  const b = currentBusiness(k.state);
  const stadt = r(0, 84, 40, 66, 'a') + r(300, 70, 40, 80, 'a') + r(344, 92, 50, 58, 'a') + r(46, 98, 34, 52, 'a') + r(0, 132, 390, 18, 'c');
  if (!b) return { hinten: stadt, licht: k.licht, leute: [ich(k, 92, privat(k))], teile: [...himmel(k), bild('grundstueck', 170, 34, L('M4 12v22M34 12v22M64 12v22M94 12v22M124 12v22M154 12v22M0 17h166M0 26h166', '#a87848', 3), 256, 0), bild('schild', 74, 58, R(35, 28, 4, 30, '#7d6a58') + R(0, 0, 74, 34, '#fffaf0', 4), 250, 24), zeichen('schildbild', 'sprout', 250, 52, 27, { tafel: true, tut: 'nick', s: 4 })] };
  const leute = 1 + b.staff + b.team.length;
  const sitz = firmensitz(leute, hash(b.name), Math.max(0.12, Math.min(0.95, b.utilization || 0.4)));
  const gross = Math.min(1, 112 / sitz.h);
  const tafel = Math.min(84, sitz.h * gross - 14);
  const schrift = shapeFor(b.emoji) ?? 'office';
  const gut = b.lastProfit >= 0;
  return {
    hinten: stadt, licht: k.licht,
    leute: [ich(k, 72, k.state.character.age >= 18 && leute > 12 ? { outfit: 'blazer' } : privat(k)), ...b.team.slice(0, 2).map((t, i) => fremd(t.name, i ? 352 : 318, t.role === 'ceo' ? 'anzug' : undefined, t.loyalty))],
    teile: [
      ...himmel(k), ding('sitz', sitz, 200, 6, { mal: gross }),
      bild('tafel', 34, 34, R(0, 0, 34, 34, '#fffaf0', 8), 200, tafel), zeichen('logo', schrift, 200, tafel + 5, 24, { tafel: true, tut: 'puls', s: 4 }),
      ...(gut && b.lastProfit > 0 ? [0, 1, 2].map((i) => bild(`gewinn${i}`, 11, 11, C(5.5, 5.5, 5.5, '#dca521') + C(5.5, 5.5, 4, '#f2c230'), 140 + i * 9, 40, { tut: 'steig', s: 4.5, ab: -i * 1.5, vorn: true })) : []),
      ...(!gut ? rauch('sorge', 250, 90, 2) : []),
      ...(leute > 6 ? [vorbei('liefer', auto('van', hash(b.name)), 15, -6, 0, true)] : []), ...(leute > 60 ? [vorbei('liefer2', auto('kompakt', 3), 11, -2, 0, true)] : []),
    ],
  };
}

function sport(k: Kontext): Szene {
  const sp = sportData(k.state);
  const aktiv = !!sp && isPro(k.state);
  const ball = shapeFor(sp ? { fussball: '⚽', basketball: '🏀', tennis: '🎾', handball: '🤾', boxen: '🥊' }[sp.sportId] ?? '⚽' : '⚽');
  return {
    hinten: KULISSEN.stadion, licht: k.licht, leute: [ich(k, 176, sp ? { outfit: 'trikot', hut: '' } : k.age < 40 ? { outfit: 'trainer', hut: '' } : {})],
    teile: [
      ...[[40, -10], [350, 10]].map(([x], i) => bild(`flut${i}`, 70, 120, P(i ? 'M50 0L0 120h60z' : 'M20 0l50 120H10z', 'rgba(255,250,210,.32)'), x + (i ? -16 : 16), 10, { tut: 'flacker', s: 6 + i })),
      ...flagge('f1', 24, 62, '#d8433b', '#fffaf0', 40), ...flagge('f2', 340, 62, '#2f6fb8', '#fffaf0', 40),
      { ...zeichen('ball', ball ?? 'ball', 236, 2, 24), tut: 'huepf' as const, s: 1.9, vorn: true },
      ...(aktiv || sp?.titles.length ? [zeichen('pokal', 'trophy', 300, 8, 34, { tut: 'puls', s: 4 })] : []),
    ],
  };
}

function militaer(k: Kontext): Szene {
  const m = militaryData(k.state);
  const zelt = (x: number, s: number) => p(`M${x} 134l${s}-${s * 0.9} ${s} ${s * 0.9}z`, 'b') + p(`M${x + s} ${134 - s * 0.9}l-${s * 0.25} ${s * 0.9}h${s * 0.5}z`, 'c');
  return {
    hinten: p('M-10 134l70-62 56 40 60-56 74 60 60-40 90 58v20H-10z', 'a') + zelt(236, 40) + zelt(300, 46) + r(0, 132, 390, 18, 'c'), licht: k.licht,
    leute: [ich(k, 168, m?.status === 'aktiv' ? { outfit: 'tarn' } : {}), ...living(k.state, 'kamerad' as never).slice(0, 1).map((q) => mensch(k, q, 104, { g: 0.95 }))],
    teile: [...himmel(k), ...flagge('fahne', 214, 0, '#4d8a55', '#e6d2ac', 92), bild('heli', 86, 34, L('M12 3h60', '#4c554e', 2) + R(40, 3, 3, 6, '#4c554e') + P('M24 10h28q14 2 16 12-4 6-16 6H30q-8 0-8-8L4 17v-5l18 2z', '#6d7f5c') + P('M52 13q9 2 11 8H50z', '#bfe4f7') + L('M28 32h34', '#4c554e', 2), 0, 84, { tut: 'flieg', s: 17, ab: -6 })],
  };
}

function konto(k: Kontext): Szene {
  const { state } = k;
  const wert = netWorth(state) / localFactors(state).k;
  const plus = (life(state).lastYear?.change ?? 0) > 0;
  const wand = r(0, 0, 390, 150, 'a') + r(0, 130, 390, 20, 'c');
  const teile: Teil[] = [];
  let x = 120;
  let y = 0;
  if (wert < 0) teile.push(ding('beutel', geldbeutel, 246, 2, { mal: 1.5 }), ding('motte', motte, 262, 54, { tut: 'flatter', s: 6, vorn: true }), bild('netz', 70, 60, L('M0 0q34 8 70 0M0 0q8 34 0 60M0 0l46 40M0 22q16 0 22-22M0 42q34-6 44-42', 'rgba(255,255,255,.7)', 1.3), 35, 72));
  else if (wert < 1500) teile.push(ding('schwein', sparschwein, 250, 2, { mal: 1.5, tut: 'nick', s: 5 }), ding('st', stapel(Math.max(1, Math.round(wert / 300))), 312, 2));
  else if (wert < 1e6) {
    const n = Math.min(9, 2 + Math.floor(Math.log10(wert / 1000) * 3.2));
    for (let i = 0; i < n; i++) teile.push(ding(`st${i}`, stapel(3 + ((i * 5 + n) % 9) + Math.floor(n / 2)), 196 + i * 20, 2, { vorn: i % 3 === 2 }));
    if (wert < 30000) teile.push(ding('schwein', sparschwein, 340, 2, { mal: 1.1, tut: 'nick', s: 5 }));
    if (wert > 250000) teile.push(ding('barren', goldbarren, 54, 2, { mal: 0.9 }));
  } else {
    teile.push(ding('tresor', tresor, 56, 4), ding('tresor2', tresor, 340, 4, { mal: 0.9 }), ding('berg', goldberg, 200, 0, { mal: wert > 1e7 ? 1.2 : 1, vorn: true }), ...(wert > 1e7 ? [ding('barren', goldbarren, 108, 2, { mal: 0.8, vorn: true })] : []));
    x = 200; y = wert > 1e7 ? 40 : 30;
    if (wert > 1e8) teile.push(muenzregen());
  }
  if (plus && wert < 1e8) teile.push(...[0, 1, 2].map((i) => bild(`fallt${i}`, 13, 13, C(6.5, 6.5, 6.5, '#dca521') + C(6.5, 6.5, 4.6, '#f2c230'), 226 + i * 40, 60, { tut: 'steig', s: 5, ab: -i * 1.7 })));
  return { hinten: wand, drinnen: true, licht: k.licht, teile, leute: [ich(k, x, wert > 1e7 && k.age >= 18 ? { outfit: 'anzug' } : privat(k, false), { y, g: y ? 0.78 : 1 })] };
}

function boerse(k: Kontext): Szene {
  const m = life(k.state).market;
  const reihe = (m?.indexHistory ?? []).slice(-15).map(([, v]) => v);
  while (reihe.length < 15) reihe.unshift(reihe[0] ?? 100);
  const [min, max] = [Math.min(...reihe), Math.max(...reihe)];
  const hoch = reihe.map((v) => 20 + ((v - min) / Math.max(1, max - min)) * 62);
  const phase = m?.phase ?? 'normal';
  const schlecht = phase === 'crash' || phase === 'abschwung';
  const tuerme = hoch.map((h, i) => r(i * 26 + 1, 132 - h, 23, h + 18, i % 3 === 1 ? 'b' : 'a') + viele(Array.from({ length: Math.floor(h / 13) }, (_, j) => j), (j) => ((i * 7 + j * 3) % 4 ? r(i * 26 + 5, 137 - h + j * 13, 5, 6, 'w') + r(i * 26 + 15, 137 - h + j * 13, 5, 6, 'w') : ''))).join('');
  const linie = `M${hoch.map((h, i) => `${i * 26 + 13} ${128 - h}`).join('L')}`;
  return {
    hinten: tuerme + r(0, 132, 390, 18, 'c'), licht: k.licht, leute: [ich(k, 120, privat(k))],
    teile: [
      ...himmel(k, { sonne: !schlecht, wolken: phase === 'boom' ? 1 : schlecht ? 3 : 2, wetter: !schlecht }),
      ...(phase === 'crash' ? [bild('blitz', 24, 50, P('M14 0L2 28h9L7 50l16-30h-9z', '#ffe08a'), 290, 82, { tut: 'flacker', s: 3.2 })] : []), ...(schlecht ? [regen()] : []),
      bild('kurs', 390, 150, L(linie, schlecht ? '#d8433b' : '#1f9d57', 3.4) + C(14 * 26 + 13, 128 - hoch[14], 5, schlecht ? '#d8433b' : '#1f9d57'), 195, 0),
      bild(phase === 'crash' || phase === 'abschwung' ? 'baer' : 'bulle', 74, 46, schlecht
        ? E(36, 26, 24, 15, '#7a5a48') + C(60, 20, 11, '#7a5a48') + C(55, 10, 4, '#7a5a48') + C(66, 10, 4, '#7a5a48') + E(67, 23, 5, 4, '#c9a88c') + C(70, 21.5, 1.8, TINTE) + C(62, 17, 1.6, TINTE) + R(18, 34, 9, 12, '#64483a', 3) + R(44, 34, 9, 12, '#64483a', 3)
        : E(34, 24, 25, 14, '#8a5232') + E(60, 20, 10, 9, '#8a5232') + L('M54 12q-6-3-5-10M65 11q6-3 5-10', '#f3e2c0', 3.4) + E(67, 24, 5, 4, '#f3b7a0') + C(61, 17, 1.6, TINTE) + R(16, 34, 7, 12, '#6d3e26', 2) + R(26, 34, 7, 12, '#6d3e26', 2) + R(44, 34, 7, 12, '#6d3e26', 2) + L('M9 20q-7 3-6 14', '#6d3e26', 2.6), 268, 1, { tut: 'nick', s: 4, vorn: true }),
    ],
  };
}

const BERATER: Record<string, OutfitId> = { anwalt: 'robe', steuer: 'krawatte', finanz: 'anzug', makler: 'blazer', coach: 'rolli', pr: 'bluse', arzt: 'kittel' };
function berater(k: Kontext): Szene {
  const da = Object.entries(life(k.state).advisors?.hired ?? {}).slice(0, 5);
  const platz = [268, 122, 320, 70, 360];
  return {
    hinten: r(0, 0, 390, 150, 'a') + viele([20, 112, 250, 330], (x) => r(x, 34, 44, 50, 'w')) + r(0, 130, 390, 20, 'c'), drinnen: true, licht: k.licht,
    leute: [...da.map(([id, h], i) => ({ ...fremd(h.person, platz[i], BERATER[id]), g: 0.94 })).reverse(), ich(k, 195, privat(k, false))],
    teile: [
      ...(da.length ? [] : [bild('stuhl', 36, 58, R(4, 0, 26, 32, '#5b6880', 5) + R(2, 30, 32, 8, '#4c78c9', 3) + L('M8 38v20M28 38v20', '#3b3f55', 3), 286, 4), bild('stuhl2', 36, 58, R(4, 0, 26, 32, '#5b6880', 5) + R(2, 30, 32, 8, '#4c78c9', 3) + L('M8 38v20M28 38v20', '#3b3f55', 3), 104, 4)]),
      bild('tisch', 236, 26, R(0, 0, 236, 8, '#8a5a3a', 3) + R(18, 8, 8, 18, '#6d4630') + R(210, 8, 8, 18, '#6d4630'), 195, 0, { vorn: true }),
      bild('akten', 40, 14, R(0, 9, 40, 5, '#d8433b', 1) + R(3, 4, 36, 5, '#fffaf0', 1) + R(1, 0, 36, 4, '#4c78c9', 1), 132, 26, { vorn: true }), bild('tasse', 18, 13, R(0, 1, 13, 12, '#fffaf0', 3) + L('M13 4q5 0 4 3t-4 3', '#fffaf0', 2), 262, 26, { vorn: true }), ...dampf('d', 257, 40),
    ],
  };
}

function zuhause(k: Kontext): Szene {
  const { state } = k;
  const hd = peekHousing(state);
  const eigen = currentHome(state);
  const id = eigen?.id ?? hd?.rental ?? 'eltern';
  const art = hausArt(id);
  const d = haus(id, hash(eigen?.uid ?? `${id}${hd?.sinceAge ?? 0}${state.seed}`));
  const mal = Math.min(1, 112 / d.h);
  const wasser = art === 'boot' || art === 'strand' || art === 'turm';
  const hoch = art === 'block' || art === 'penthouse';
  const leute = [partnerOf(state), ...(k.age < 18 || id === 'eltern' ? living(state, 'mutter', 'vater') : living(state, 'kind').filter((q) => { const a = personAge(state, q); return a >= 0 && a < 19; }))].filter((q): q is Person => !!q).slice(0, 3);
  const wagen = autoVon(k);
  const x = 176;
  const teile: Teil[] = [...himmel(k), ding('haus', d, x, art === 'boot' ? -2 : 5, { mal, ...(art === 'boot' ? { tut: 'schweb' as const, s: 5 } : {}) })];
  const reno = eigen?.renovations ?? {};
  if (art === 'haus') teile.push(...rauch('kamin', x + 31, 104));
  if (art === 'turm') teile.push(bild('strahl', 150, 60, P('M0 30L150 0v60z', 'rgba(255,243,190,.55)'), x + 78, 82, { tut: 'strahl', s: 7 }));
  if (art === 'muehle') teile.push(bild('rad', 58, 58, `<circle cx="29" cy="29" r="25" fill="none" stroke="#6d4630" stroke-width="5"/>${L('M29 4v50M4 29h50M11 11l36 36M47 11L11 47', '#8a5a3a', 3)}`, x - 48, 0, { tut: 'dreh', s: 12 }));
  if (art === 'burg') teile.push(...flagge('b1', x - 61, 128, '#d8433b', '#f2c230', 18));
  if (reno.solar && (art === 'haus' || art === 'reihe')) teile.push(bild('solar', 40, 22, P('M8 0h32L32 22H0z', '#26406e') + L('M18 0l-8 22M29 0l-8 22M4 11h32', '#9fc0ea', 1.2), x - 22, 72));
  if (reno.pool || art === 'villa' && k.zeit === 'sommer') teile.push(bild('pool', 74, 16, E(37, 8, 37, 8, '#fffaf0') + E(37, 8, 33, 6, '#6fc4e8') + L('M16 7q5-2 10 0t10 0 10 0', '#fff', 1.4), 334, 0, { vorn: true }));
  if (reno.garten) teile.push(bild('beet', 60, 14, viele([6, 18, 30, 42, 54], (a, i) => L(`M${a} 14V6`, '#4d8a55', 1.8) + C(a, 5, 3.6, ['#e8506a', '#f2b632', '#fffaf0'][i % 3])), 124, 0, { vorn: true, tut: 'nick', s: 5 }));
  if (k.advent) teile.push(...lichterkette(x, hoch ? 98 : 50, Math.min(110, d.w * 0.74)), { ...christbaum(56), vorn: false });
  if (k.u.monat === 10 && k.u.tag > 20) teile.push(bild('kuerbis', 30, 24, E(15, 14, 14, 10, '#e8792b') + E(15, 14, 7, 10, '#f29344') + R(13.500, 0, 3, 6, '#4d8a55', 1) + P('M8 11l4 3H6zM22 11l2 3h-6zM8 17q7 6 14 0l-3 1-2-1-2 1-2-1-2 1z', '#ffe08a'), 118, 0, { vorn: true }));
  if (k.zeit === 'winter' && k.age < 14) teile.push(bild('schneemann', 34, 50, C(17, 37, 13, '#fff') + C(17, 18, 9.5, '#fff') + C(14, 16, 1.3, TINTE) + C(20, 16, 1.3, TINTE) + P('M17 18l8 2-8 1.600z', '#f07a2c') + R(10, 5, 14, 3, TINTE) + R(12, -4, 10, 10, TINTE) + C(17, 32, 1.3, TINTE) + C(17, 38, 1.3, TINTE), 344, 0, { vorn: true }));
  if (wagen && !wasser) teile.push(ding('auto', auto(wagen.cls ?? wagen.id, hash(wagen.name)), 58, 0, { vorn: true, mal: 1.02 }));
  livingPets(state).slice(0, 2).forEach((t, i) => teile.push(ding(`tier${t.id}`, tier(t.kind, t.id + hash(t.name)), i ? 124 : 356, 0, { tut: 'huepf', s: 4.4 + i, ab: -i * 2, vorn: true, mal: t.kind === 'pferd' ? 0.8 : 0.82 })));
  const start = Math.max(262, x + d.w / 2 + 14);
  return {
    hinten: wasser ? r(0, 104, 390, 46, 'b') + p('M20 116q10-5 20 0t20 0M150 112q10-5 20 0t20 0M300 118q10-5 20 0t20 0', 'x') + (art === 'boot' ? '' : p('M0 136q90-22 200-14t190 12v20H0z', 'c')) : (hoch ? r(8, 66, 34, 90, 'a') + r(46, 84, 30, 70, 'a') + r(300, 58, 36, 96, 'a') + r(342, 82, 40, 70, 'a') : wald(k)) + huegel(k), licht: k.licht, teile,
    leute: [ich(k, start, privat(k), { g: 0.7 }), ...leute.map((q, i) => mensch(k, q, Math.min(372, start + 34 + i * 30), { g: 0.7 }, true))].slice(0, d.w > 160 ? 3 : 4),
  };
}

export const ballon = (x: number, y: number): Teil => bild('ballon', 56, 82, P('M28 0C10 0 0 13 0 27c0 14 12 24 20 34h16c8-10 20-20 20-34C56 13 46 0 28 0z', '#e8506a') + P('M28 0c-8 0-13 13-13 27s4 24 7 34h12c3-10 7-20 7-34S36 0 28 0z', '#fffaf0') + P('M28 0c-3 0-5 13-5 27s2 24 3 34h4c1-10 3-20 3-34S31 0 28 0z', '#e8506a') + L('M21 61l2 9M35 61l-2 9', '#7d6a58', 1.4) + R(20, 70, 16, 12, '#a87848', 3), x, y, { tut: 'schweb', s: 5 });

function projekte(k: Kontext): Szene {
  const aktiv = projectTiles(k.state).filter((t) => t.active && !t.jump).slice(0, 5);
  const orte = [[54, 26], [116, 38], [268, 34], [322, 20], [366, 40]];
  return {
    hinten: p('M0 104q60-34 120-6t120-10 150-6v70H0z', 'a') + wald(k) + huegel(k), licht: k.licht, leute: [ich(k, 196, privat(k))],
    teile: [...himmel(k, { sonne: false }), ballon(aktiv.length > 3 ? 160 : 300, 48), ...aktiv.flatMap((t, i) => [bild(`pfahl${i}`, 30, 48, R(13.500, 28, 3, 20, '#7d6a58') + R(0, 0, 30, 30, '#fffaf0', 8), orte[i][0], orte[i][1] - 18), zeichen(`ort${i}`, shapeFor(t.emoji), orte[i][0], orte[i][1] + 5, 21, { tafel: true, tut: 'puls', s: 4 + i * 0.7 })])],
  };
}

const kegel = (id: string, x: number, farbe: string, ab: number): Teil => bild(id, 96, 150, P('M44 0h8l44 150H0z', farbe), x, 0, { tut: 'strahl', s: 6.5, ab });
const menge = (n: number): Teil => bild('menge', 390, 26, viele(Array.from({ length: n }, (_, i) => i), (i) => { const x = (i + 0.5) * (390 / n) + ((i * 7) % 9) - 4; const h = (i * 5) % 7; return `<circle class="d" cx="${x}" cy="${10 + h}" r="6.500"/><path class="d" d="M${x - 11} 30q1-${14 - h} 11-${14 - h}t11 ${14 - h}z"/>`; }), 195, -4, { vorn: true, ton: true, tut: 'nick', s: 3 });

function ruhm(k: Kontext): Szene {
  const f = peekFame(k.state);
  const ruf = f?.fame ?? 0;
  const blitze = ruf < 12 ? 0 : Math.min(6, 1 + Math.floor(ruf / 18));
  return {
    hinten: KULISSEN.buehne, drinnen: true, licht: k.licht, leute: [ich(k, 195, privat(k, false), { y: 8 })],
    teile: [kegel('k1', 120, 'rgba(255,250,225,.4)', 0), kegel('k2', 270, 'rgba(255,250,225,.4)', -3), ...Array.from({ length: blitze }, (_, i) => bild(`blitz${i}`, 26, 26, P('M13 0l3 10 10 3-10 3-3 10-3-10-10-3 10-3z', '#fff'), 40 + ((i * 83) % 310), 28 + ((i * 37) % 60), { tut: 'flacker', s: 2.6 + i * 0.5, ab: -i, vorn: true })), ...(ruf >= 8 ? [menge(Math.min(16, 6 + Math.floor(ruf / 9)))] : []), ...(ruf >= 30 ? herzen(268, 60, 3) : [])],
  };
}

function politik(k: Kontext): Szene {
  const pol = life(k.state).politics;
  const dabei = !!pol?.party;
  return {
    hinten: KULISSEN.parlament, licht: k.licht, leute: [ich(k, 195, dabei && k.age >= 18 ? { outfit: 'anzug' } : privat(k), { y: 12 })],
    teile: [...himmel(k, { wolken: 1 }), ...(dabei ? [bild('pult', 60, 46, P('M4 6h52l-6 40H10z', '#8a5a3a') + R(0, 0, 60, 8, '#a87848', 2) + L('M22 0q-2-8 4-12M38 0q2-8-4-12', '#3b3f55', 1.6), 195, 0, { vorn: true }), menge(pol?.office || pol?.campaign ? 13 : 8)] : [bild('urne', 50, 44, R(0, 8, 50, 36, '#fffaf0', 3) + R(14, 6, 22, 4, '#3b3f55', 1), 288, 2), bild('zettel', 20, 20, R(0, 0, 20, 20, '#e6e9f5', 1) + L('M4 7h12M4 12h8', '#4c78c9', 1.6), 288, 38, { tut: 'schweb', s: 2.6 })])],
  };
}

function risiko(k: Kontext): Szene {
  const { state } = k;
  const bahn = activeBahn(state);
  const jagd = Math.max(wantedLevel(state) > 0 ? 60 : 0, bahn?.b.spur ?? 0);
  const streifenwagen: Ding = { ...auto('mittel', 3) };
  const teile: Teil[] = [
    bild('sterne', 390, 60, viele([22, 77, 131, 204, 259, 318, 371], (x, i) => C(x, 6 + ((i * 23) % 44), 1.2, '#fff')), 195, 92, { tut: 'funkel', s: 4 }),
    bild('laterne', 60, 124, R(28, 18, 4, 106, '#3b3f55') + R(18, 8, 24, 10, '#3b3f55', 4) + P('M20 18h20l20 106H0z', 'rgba(255,226,140,.3)'), 92, 2, { tut: 'flacker', s: 9 }),
    bild('neon', 58, 30, R(0, 0, 58, 30, '#26203f', 5) + `<rect x="2.500" y="2.500" width="53" height="25" rx="4" fill="none" stroke="#ff5da2" stroke-width="2.400"/>`, 310, 66), bild('neonbild', 40, 20, R(2, 2, 16, 16, '#ffe08a', 4) + C(6, 6, 1.8, '#26203f') + C(14, 14, 1.8, '#26203f') + C(10, 10, 1.8, '#26203f') + P('M30 18L22 9a5 5 0 0 1 8-5 5 5 0 0 1 8 5z', '#ff5d7a'), 310, 71, { tut: 'blink', s: 2.4 }),
  ];
  if (jagd >= 25) teile.push(ding('streife', { ...streifenwagen, svg: `${streifenwagen.svg}${R(24, -3, 7, 4, '#6fb7ff', 1)}${R(31, -3, 7, 4, '#ff5d5d', 1)}` }, 0, 0, { tut: 'fahr', s: jagd >= 60 ? 8 : 15, vorn: true }), bild('blau', 180, 110, C(90, 55, 55, 'rgba(90,160,255,.26)'), 40, 10, { tut: 'blink', s: 1 }), bild('rot', 180, 110, C(90, 55, 55, 'rgba(255,80,80,.22)'), 350, 10, { tut: 'blink', s: 1, ab: -0.5 }));
  else teile.push(ding('katze', tier('katze', 2), 264, 0, { tut: 'nick', s: 5, vorn: true, mal: 0.8 }));
  return { hinten: KULISSEN.unterwelt, licht: 'nacht', leute: [ich(k, 190, bahn || jagd ? { outfit: 'kapuze' } : privat(k)), ...(bahn ? [fremd(bahn.b.cop.name, 344, 'blazer', 30, bahn.b.cop.f ? 'f' : 'm')].map((d) => ({ ...d, g: 0.7, y: 6 })) : [])], teile };
}

// ---------------------------------------------------------------------------
// Projekte

const noten = (x: number, y: number): Teil[] => [0, 1, 2].map((i) => zeichen(`note${i}`, 'music', x + i * 14, y, 16, { tut: 'steig', s: 4.4, ab: -i * 1.5, vorn: true }));
const PROJEKT: Record<string, (k: Kontext) => Szene> = {
  musik: (k) => {
    const m = peekMusic(k.state);
    return { hinten: KULISSEN.buehne, drinnen: true, licht: 'nacht', leute: [ich(k, 195, { outfit: 'leder' }, { y: 8 }), ...(m?.mates ?? []).slice(0, 3).map((x, i) => ({ ...fremd(x.name, [286, 104, 346][i], (['leder', 'tshirt', 'jeans'] as const)[i]), g: 0.92, y: 8 }))], teile: [kegel('k1', 90, 'rgba(255,93,162,.34)', 0), kegel('k2', 200, 'rgba(111,183,255,.32)', -2), kegel('k3', 300, 'rgba(255,215,94,.32)', -4), ...noten(226, 70), zeichen('gitarre', 'guitar', 232, 6, 40, { tut: 'nick', s: 2.4, vorn: true }), menge(m && m.fans > 1000 ? 16 : 7)] };
  },
  film: (k) => ({ hinten: KULISSEN.studio, drinnen: true, licht: k.licht, leute: [ich(k, 176), ...(peekFilm(k.state)?.current ? [{ ...fremd('Star Valentina', 268, 'abendkleid', 80), g: 0.95 }, { ...fremd('Star Leonard', 324, 'frack', 70), g: 0.95 }] : [])], teile: [kegel('k1', 280, 'rgba(255,240,190,.4)', 0), zeichen('klappe', 'clapper', 226, 6, 34, { tut: 'nick', s: 3, vorn: true }), bild('kamera', 66, 84, R(8, 6, 38, 24, '#26303f', 4) + P('M46 12l14-6v24l-14-6z', '#3b4a63') + C(18, 4, 8, '#3b4a63') + C(36, 2, 9, '#3b4a63') + L('M27 30L10 84M27 30l17 54M27 30v54', '#3b4a63', 3.4), 82, 0, { vorn: true }), bild('rec', 8, 8, C(4, 4, 4, '#ff5148'), 96, 62, { tut: 'blink', s: 1.4, vorn: true })] }),
  rennsport: (k) => ({ hinten: r(0, 70, 390, 40, 'a') + viele(Array.from({ length: 26 }, (_, i) => i), (i) => c(i * 15 + 8, 74 + (i % 3) * 5, 5, i % 2 ? 'b' : 'c')) + r(0, 96, 390, 14, 'w') + viele(Array.from({ length: 13 }, (_, i) => i), (i) => r(i * 30, 96, 15, 14, 'c')) + r(0, 110, 390, 40, 'b') + p('M0 130h390', 'x'), licht: k.licht, leute: [ich(k, 92, { outfit: 'leder', hut: 'cap' }, { g: 0.9, y: 8 })], teile: [...himmel(k, { wolken: 1, wetter: false }), ...[0, 1].map((i) => bild(`ziel${i}`, 34, 24, viele(Array.from({ length: 12 }, (_, j) => j), (j) => R((j % 4) * 8.5, Math.floor(j / 4) * 8, 8.5, 8, (j + Math.floor(j / 4)) % 2 ? TINTE : '#fff')), i ? 352 : 40, 90, { tut: 'weh', s: 1.6 })), ...['#d8433b', '#2f6fb8', '#f2b632'].map((f, i) => ding(`wagen${i}`, { w: 84, h: 26, svg: P('M4 16l10-6h18l8-7h10l6 7 22 4q6 2 6 6H4z', f) + R(0, 2, 12, 5, TINTE, 1) + C(45, 6, 4.4, '#fffaf0') + C(20, 19, 7, TINTE) + C(66, 19, 7, TINTE) + C(20, 19, 3, '#c9ccd4') + C(66, 19, 3, '#c9ccd4') }, 0, 2 + (i % 2) * 6, { tut: 'fahr', s: 4.6 + i * 0.5, ab: -i * 1.4, vorn: true })), ...(peekRacing(k.state)?.titles ? [zeichen('pokal', 'trophy', 146, 10, 34, { tut: 'puls', s: 4 })] : [])] }),
  agent: (k) => ({ hinten: KULISSEN.nacht, licht: 'nacht', leute: [ich(k, 176, { outfit: 'anzug', hut: '' })], teile: [kegel('k1', 300, 'rgba(255,250,210,.3)', 0), bild('visier', 62, 62, `<circle cx="31" cy="31" r="25" fill="none" stroke="#ff5148" stroke-width="2.600"/>${L('M31 0v16M31 46v16M0 31h16M46 31h16', '#ff5148', 2.6)}`, 288, 34, { tut: 'flatter', s: 9, vorn: true }), bild('heli', 86, 34, L('M12 3h60', '#c9ccd4', 2) + R(40, 3, 3, 6, '#26203f') + P('M24 10h28q14 2 16 12-4 6-16 6H30q-8 0-8-8L4 17v-5l18 2z', '#26203f') + C(64, 24, 2, '#ff5148'), 0, 92, { tut: 'flieg', s: 15, ab: -4 }), ...(peekAgent(k.state)?.missions ? [zeichen('akte', 'folder', 236, 4, 32, { tut: 'nick', s: 4, vorn: true })] : [])] }),
  zoo: (k) => {
    const z = peekZoo(k.state);
    const arten = (z?.animals ?? []).filter((a) => a.count > 0).slice(0, 12);
    const zaun = bild('zaun', 390, 24, viele(Array.from({ length: 20 }, (_, i) => i), (i) => P(`M${i * 20 + 4} 24V6l4-5 4 5v18z`, '#a87848')) + R(0, 10, 390, 4, '#8a5a3a'), 195, -4, { vorn: true });
    return { hinten: wald(k) + huegel(k), licht: k.licht, leute: [ich(k, 195, privat(k))], teile: [...himmel(k), ...(arten.length ? arten : ['löwe', 'affe', 'elefant'].map((id) => ({ id, count: 0 }))).map((a, i) => shapeFor(speciesDef(a.id)?.emoji ?? (['🦁', '🐒', '🐘'][i] ?? '🐾'))).filter((a, i, alle) => alle.indexOf(a) === i).slice(0, 6).map((a, i) => zeichen(`tier${i}`, a, [262, 126, 312, 76, 356, 32][i], i > 1 ? 24 : 18, i > 1 ? 40 : 46, { tut: 'huepf', s: 3.4 + i * 0.6, ab: -i })), zaun, ...(z && animalCount(z) > 20 ? [ballon(332, 62)] : [])] };
  },
  casino: (k) => ({ hinten: KULISSEN.nacht, licht: 'nacht', leute: [ich(k, 118, { outfit: 'frack' })], teile: [bild('casino', 170, 92, R(8, 26, 154, 66, '#8c2f39') + R(0, 18, 170, 10, '#f2c230', 3) + P('M30 18Q85-20 140 18z', '#8c2f39') + viele([22, 52, 104, 134], (x) => `<rect class="f fan" x="${x}" y="40" width="14" height="22" rx="7"/>`) + R(72, 48, 26, 44, '#3a1320', 13), 262, 4), zeichen('wuerfel', 'die', 262, 82, 26, { tut: 'puls', s: 2 }), ...[0, 1].map((j) => bild(`birnen${j}`, 170, 10, viele(Array.from({ length: 15 }, (_, i) => i), (i) => (i % 2 === j ? C(6 + i * 11.3, 5, 2.8, '#fff3c9') : '')), 262, 70, { tut: 'blink', s: 1.2, ab: j * -0.6 })), muenzregen()] }),
  sammlung: (k) => {
    const s = peekCollection(k.state);
    const stuecke = (s?.pieces ?? []).slice(-4);
    const platz = [262, 326, 118, 56];
    return { hinten: r(0, 0, 390, 150, 'a') + viele([10, 150, 226, 366], (x) => r(x, 26, 14, 108, 'b') + r(x - 4, 20, 22, 7, 'b')) + r(0, 132, 390, 18, 'c'), drinnen: true, licht: k.licht, leute: [ich(k, 190)], teile: platz.flatMap((x, i) => [bild(`sockel${i}`, 48, 80, R(4, 0, 40, 46, 'rgba(255,255,255,.42)', 3) + R(0, 46, 48, 6, '#fffaf0', 1) + R(6, 52, 36, 28, '#e2d2b4'), x, 0), ...(stuecke[i] ? [zeichen(`stueck${i}`, shapeFor(pieceEmoji(stuecke[i])), x, 38, 28, { tut: 'funkel', s: 5 + i })] : i === 0 && !stuecke.length ? [zeichen('vase', 'vase', x, 38, 28)] : [])]) };
  },
  bewegung: (k) => {
    const m = peekMovement(k.state);
    return { hinten: KULISSEN.natur, licht: 'abend', leute: [ich(k, 195, {}, { y: 10 })], teile: [bild('schein', 160, 130, C(80, 65, 62, 'rgba(255,215,94,.32)'), 195, 4, { tut: 'puls', s: 5 }), ...[64, 118, 272, 326].map((x, i) => bild(`kerze${i}`, 12, 34, R(3, 14, 6, 20, '#fffaf0', 1), x, 14)), ...[64, 118, 272, 326].map((x, i) => bild(`flamme${i}`, 10, 14, P('M5 0q6 7 3 12-3 3-6 0-3-5 3-12z', '#ff9a3c') + P('M5 6q3 4 1 7-1 1-3 0-1-3 2-7z', '#ffe08a'), x, 32, { tut: 'flacker', s: 1.6 + i * 0.3 })), menge(m ? Math.min(16, 6 + Math.floor(Math.log10(Math.max(1, m.members)) * 3)) : 5)] };
  },
  beteiligungen: (k) => ({ hinten: r(0, 84, 390, 66, 'a') + viele([10, 60, 230, 340], (x, i) => r(x, 60 + (i % 2) * 16, 38, 90, 'b')) + r(0, 132, 390, 18, 'c'), licht: k.licht, leute: [ich(k, 160)], teile: [...himmel(k), bild('rakete', 44, 60, P('M22 0q16 18 14 50H8Q6 18 22 0z', '#fffaf0') + P('M22 0q8 9 11 20H11Q14 9 22 0z', '#d8433b') + C(22, 32, 6.5, '#4c78c9') + P('M8 38L0 60h9zM36 38l8 22h-9z', '#d8433b') + R(14, 50, 16, 5, '#3b3f55'), 262, 38, { tut: 'schweb', s: 2.8 }), bild('feuer', 20, 30, P('M10 30Q-2 12 4 0h12q6 12-6 30z', '#ff9a3c') + P('M10 20Q4 9 7 0h6q3 9-3 20z', '#ffe08a'), 262, 12, { tut: 'flacker', s: 0.8 }), ...rauch('r', 238, 2, 2, 1.6), ...rauch('q', 288, 2, 2, 1.6), ...((peekStartups(k.state)?.holdings ?? []).length ? [ding('st', stapel(8), 214, 1, { vorn: true })] : [])] }),
  luxus: (k) => {
    const viel = (peekLuxury(k.state)?.items ?? []).length;
    return { hinten: r(0, 100, 390, 50, 'b') + p('M10 112q10-5 20 0t20 0M150 110q10-5 20 0t20 0M310 114q10-5 20 0t20 0', 'x') + p('M0 138q80-16 170-8t60 20H0z', 'c'), licht: k.licht, leute: [ich(k, 96, viel ? { outfit: 'anzug' } : {})], teile: [...himmel(k, { wetter: false }), bild('jacht', 170, 70, P('M0 44h166l-14 24H22z', '#fffaf0') + P('M0 44h166l-3 6H4z', '#26406e') + P('M40 44l8-18h72l14 18z', '#eef2fa') + P('M56 26l6-12h40l10 12z', '#fffaf0') + '<path class="f" d="M52 32h66l5 8H49z"/>' + L('M82 14V0M82 2h14', '#7d6a58', 2), 262, 8, { tut: 'schweb', s: 5.5 }), bild('jet', 74, 28, P('M2 16q0-4 8-5h42q16 1 20 7-4 4-16 4H16Q2 21 2 16z', '#fffaf0') + P('M6 11L0 0h7l11 10zM28 19l-9 9h8l16-9z', '#d9a552') + viele([24, 32, 40], (x) => C(x, 15, 1.7, '#6fb7ff')), 0, 100, { tut: 'flieg', s: 12, ab: -3 })] };
  },
};

const THEMEN: Record<string, (k: Kontext) => Szene> = { du: zimmer, menschen: familie, karriere: arbeitsplatz, firma, sport, militaer, besitz: konto, anlegen: boerse, berater, wohnen: zuhause, projekte, ruhm, politik, risiko };

/** Szene zu einem Ort oder null, wenn dort schon ein eigenes großes Bild steht. */
export function szeneFuer(place: PlaceId, state: GameState, content: LifeContent, u: Umwelt = jetzt()): Szene | null {
  const [thema, projekt] = place.split(':');
  const land = world(state).countryId;
  const k: Kontext = { state, content, u, age: state.character.age, zeit: jahreszeit(u.monat, land), licht: lichtVon(u.stunde), advent: u.monat === 12 && u.tag <= 27 };
  if (projekt) return PROJEKT[projekt]?.(k) ?? null;
  if (hasFlag(state, 'inHaft') && ['du', 'wohnen', 'karriere', 'sport'].includes(thema)) return haft(k);
  return THEMEN[thema]?.(k) ?? null;
}
