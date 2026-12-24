/*
 * Gezeichnete Dinge in echten Farben: Häuser, Autos, Haustiere, Geld. Für die Szenen (szenen.ts) und als Bild in Listen (Bildchen.tsx).
 * Jedes Ding steht auf der Unterkante seines Rasters (w × h). Fenster tragen die Klasse f und leuchten nachts.
 */
export interface Ding { w: number; h: number; svg: string }

export const R = (x: number, y: number, w: number, h: number, f: string, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${rx ? ` rx="${rx}"` : ''}/>`;
export const C = (x: number, y: number, r: number, f: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
export const E = (x: number, y: number, rx: number, ry: number, f: string) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}"/>`;
export const P = (d: string, f: string) => `<path d="${d}" fill="${f}"/>`;
export const L = (d: string, s: string, w = 2) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** Fenster mit Sprossen. */
const F = (x: number, y: number, w: number, h: number, rahmen = '#fffaf0') => `<rect class="f" x="${x}" y="${y}" width="${w}" height="${h}" stroke="${rahmen}" stroke-width="2"/>` + L(`M${x + w / 2} ${y}v${h}`, rahmen, 1.4);
const viele = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');

export const TINTE = '#1d1b26';
const WAND = ['#f6e7cd', '#f3cfa4', '#d9e4d2', '#f4d6cf', '#cfdfe9', '#fbf3e2'];
const DACH = ['#b4472f', '#7d4a3a', '#3f5a78', '#8f3b46', '#4c6b52'];
const TUER = ['#2f6a5c', '#8c2f39', '#2d4a7c', '#c0702a', '#54406e'];
const aus = <T,>(list: readonly T[], n: number) => list[n % list.length];

const busch = (x: number, y: number, s: number, f = '#4d8a55') => C(x, y, s, f) + C(x - s * 0.9, y + s * 0.3, s * 0.75, f) + C(x + s * 0.9, y + s * 0.35, s * 0.7, f);

export type HausArt = 'block' | 'reihe' | 'haus' | 'villa' | 'strand' | 'boot' | 'turm' | 'muehle' | 'kapelle' | 'bunker' | 'burg' | 'penthouse';

/** Welche Zeichnung zu einer Mietwohnung (housing.json) oder eigenen Immobilie (assets.json) gehört. */
export const HAUS_ART: Record<string, HausArt> = {
  eltern: 'haus', wg: 'block', klein: 'block', mittel: 'block', familie: 'block', haus: 'haus', luxus: 'penthouse',
  wohnung_klein: 'block', wohnung_gross: 'block', reihenhaus: 'reihe', villa: 'villa', ferienhaus: 'strand', hausboot: 'boot',
  leuchtturm: 'turm', muehle: 'muehle', kapelle: 'kapelle', bunker: 'bunker', burg: 'burg',
};

const einzel = (x: number, w: number, wand: string, dach: string, tuer: string) =>
  R(x, 40, w, 64, wand) + P(`M${x - 4} 42L${x + w / 2} 12l${w / 2 + 4} 30z`, dach) + F(x + w / 2 - 6, 26, 12, 11) + R(x + 6, 74, 14, 30, tuer, 2) + F(x + w - 19, 76, 13, 14) + F(x + 6, 50, 12, 13) + F(x + w - 18, 50, 12, 13);

const HAEUSER: Record<HausArt, (n: number) => Ding> = {
  haus: (n) => {
    const [wand, dach, tuer] = [aus(WAND, n), aus(DACH, n >>> 3), aus(TUER, n >>> 6)];
    return { w: 134, h: 104, svg: R(92, 12, 12, 28, '#9c5b45') + R(90, 9, 16, 5, '#7d4a3a') + R(20, 46, 94, 58, wand) + P('M8 50L67 8l59 42z', dach) + P('M8 50h118l-6-4.500H14z', 'rgba(0,0,0,.14)') + C(67, 32, 8, '#fffaf0') + '<circle class="f" cx="67" cy="32" r="6"/>' + F(30, 60, 20, 18) + F(84, 60, 20, 18) + R(28, 79, 24, 5, '#8a5a3a', 1) + R(82, 79, 24, 5, '#8a5a3a', 1) + viele(4, (i) => C(31 + i * 6, 78, 2.6, i % 2 ? '#e8506a' : '#f2b632') + C(85 + i * 6, 78, 2.6, i % 2 ? '#f2b632' : '#e8506a')) + R(57, 66, 21, 38, tuer, 2) + '<rect class="f" x="62" y="71" width="11" height="9" rx="1"/>' + C(74, 88, 1.5, '#f2c230') + R(52, 100, 31, 4, '#a79d92', 1) + busch(16, 97, 8) + busch(120, 98, 7, '#5d9a5a') };
  },
  reihe: (n) => ({ w: 142, h: 104, svg: einzel(4, 42, aus(WAND, n), aus(DACH, n >>> 2), aus(TUER, n)) + einzel(50, 42, aus(WAND, n + 1), aus(DACH, (n >>> 2) + 1), aus(TUER, n + 1)) + einzel(96, 42, aus(WAND, n + 2), aus(DACH, (n >>> 2) + 2), aus(TUER, n + 3)) }),
  block: (n) => {
    const wand = aus(['#e9b48c', '#d8c7b0', '#c8d3d6', '#e3a48f', '#efd9a8'], n);
    const mein = n % 4;
    const fenster = viele(16, (i) => { const x = 13 + (i % 4) * 24; const y = 16 + Math.floor(i / 4) * 24; return F(x, y, 14, 14) + (i === 4 + mein ? R(x - 4, y + 11, 22, 8, aus(TUER, n >>> 4), 1) + C(x + 1, y + 10, 3, '#4d8a55') + C(x + 13, y + 10, 3, '#e8506a') : ''); });
    return { w: 114, h: 126, svg: R(4, 6, 106, 120, wand) + R(0, 3, 114, 7, 'rgba(0,0,0,.22)') + fenster + R(48, 108, 20, 18, aus(TUER, n >>> 2), 2) + R(44, 104, 28, 4, 'rgba(0,0,0,.25)') + L('M86 3V-8M80-4h12', '#6b6a72', 1.6) };
  },
  penthouse: () => ({ w: 116, h: 128, svg: R(18, 34, 80, 94, '#8fa6c2') + viele(24, (i) => `<rect class="f" x="${25 + (i % 4) * 18}" y="${44 + Math.floor(i / 4) * 14}" width="12" height="8"/>`) + R(8, 28, 100, 7, '#5d7391', 2) + R(24, 6, 60, 22, '#fbf3e2') + '<path class="f" d="M28 10h24v18H28zM56 10h24v18H56z"/>' + R(20, 2, 68, 5, '#5d7391', 1) + busch(98, 22, 6) + busch(14, 23, 4) }),
  villa: (n) => ({ w: 176, h: 100, svg: R(14, 40, 148, 60, '#fbf3e2') + P('M6 42l14-18h136l14 18z', aus(DACH, n >>> 2)) + P('M58 42l30-26 30 26z', '#fff8ea') + C(88, 33, 5, '#e2d2b4') + viele(4, (i) => R(62 + i * 15, 42, 6, 58, '#ffffff', 1)) + R(56, 40, 64, 4, '#e2d2b4') + R(80, 66, 16, 34, aus(TUER, n), 7) + viele(2, (i) => F(24 + i * 17, 52, 11, 17) + F(24 + i * 17, 78, 11, 14) + F(125 + i * 17, 52, 11, 17) + F(125 + i * 17, 78, 11, 14)) + R(52, 96, 72, 4, '#cdbfa8') + busch(12, 92, 9) + busch(164, 92, 9) + P('M46 100l5-20 5 20zM120 100l5-20 5 20z', '#3f7a50') }),
  strand: (n) => ({ w: 136, h: 100, svg: L('M30 74v26M58 74v26M86 74v26M104 74v26', '#7d5a3c', 5) + R(22, 40, 90, 36, aus(['#7cc3c0', '#f0a58a', '#f3d27a'], n)) + P('M12 44L67 12l55 32z', '#d9a552') + P('M12 44h110l-5-4H17z', 'rgba(0,0,0,.12)') + F(32, 50, 16, 15) + F(86, 50, 16, 15) + R(58, 48, 18, 28, '#fff8ea', 1) + R(14, 74, 106, 5, '#a87848', 1) + L('M118 79l12 21M112 84h9M116 92h10', '#7d5a3c', 2.6) }),
  boot: (n) => ({ w: 146, h: 84, svg: R(34, 26, 76, 32, aus(WAND, n)) + R(28, 20, 88, 7, aus(DACH, n), 2) + F(42, 34, 14, 13) + F(64, 34, 14, 13) + R(88, 32, 14, 26, aus(TUER, n), 2) + L('M124 58V24', '#7d5a3c', 2.4) + P('M124 24l14 5-14 6z', '#e8506a') + P('M8 56h130l-12 24H22z', '#7a3b2e') + P('M8 56h130l-3 6H11z', '#fbf3e2') + viele(3, (i) => C(40 + i * 28, 69, 3.4, '#fbf3e2')) }),
  turm: () => ({ w: 74, h: 128, svg: P('M22 34h30l7 94H15z', '#fffaf0') + P('M20.500 52h33l1.500 18h-36zM17.700 88h38.600l1.500 20H16.200z', '#d8433b') + R(18, 29, 38, 6, '#3b3f55', 1) + '<rect class="f" x="26" y="14" width="22" height="15"/>' + L('M33 14v15M41 14v15', '#3b3f55', 1.6) + P('M22 15L37 3l15 12z', '#d8433b') + R(31, 108, 12, 20, '#3b3f55', 6) + '<rect class="f" x="33" y="74" width="8" height="10" rx="4"/>' }),
  muehle: (n) => ({ w: 128, h: 102, svg: R(36, 44, 74, 58, '#e6d2ac') + L('M36 62h74M36 82h74M56 44v58M90 44v58', '#8a5a3a', 3.4) + P('M26 48L73 12l47 36z', aus(DACH, n)) + F(62, 66, 18, 14) + F(65, 28, 15, 12) + R(94, 74, 13, 28, '#6d4630', 2) }),
  kapelle: () => ({ w: 112, h: 122, svg: R(36, 60, 70, 62, '#f4ecdb') + P('M30 62L71 34l41 28z', '#6d5a78') + R(10, 42, 30, 80, '#fbf5e8') + P('M6 44L25 10l19 34z', '#6d5a78') + L('M25 11V0M21 4h8', '#c79a2c', 2) + '<path class="f" d="M50 104V82a7 7 0 0 1 14 0v22zM78 104V82a7 7 0 0 1 14 0v22z"/>' + C(25, 58, 6, '#c79a2c') + R(17, 92, 16, 30, '#7d4a3a', 8) }),
  bunker: () => ({ w: 146, h: 68, svg: P('M4 68q8-52 69-54 61 2 69 54z', '#9aa39a') + P('M4 68q2-14 9-26 28-14 60-14t60 14q7 12 9 26z', '#7f8a80') + R(56, 34, 34, 34, '#4c554e', 3) + C(73, 51, 8, '#9aa39a') + L('M73 44v14M66 51h14', '#4c554e', 2.6) + '<rect class="f" x="18" y="46" width="24" height="6" rx="2"/><rect class="f" x="104" y="46" width="24" height="6" rx="2"/>' + L('M100 15V2h9v5', '#4c554e', 3) + busch(12, 62, 6) + busch(134, 62, 6) }),
  burg: () => ({ w: 172, h: 126, svg: R(40, 52, 92, 74, '#c3b6a6') + viele(6, (i) => R(42 + i * 15.500, 44, 9, 9, '#c3b6a6')) + R(8, 34, 36, 92, '#d3c7b7') + R(128, 34, 36, 92, '#d3c7b7') + P('M4 36L26 4l22 32zM124 36l22-32 22 32z', '#8f3b46') + '<path class="f" d="M21 66v-9a5 5 0 0 1 10 0v9zM141 66v-9a5 5 0 0 1 10 0v9zM60 78v-8a4 4 0 0 1 8 0v8zM104 78v-8a4 4 0 0 1 8 0v8z"/>' + P('M70 126V98a16 16 0 0 1 32 0v28z', '#5b4636') + L('M78 126V88M86 126V83M94 126V88M70 104h32M70 114h32', '#3c2e24', 1.6) }),
};

export const hausArt = (id: string): HausArt => HAUS_ART[id] ?? 'haus';
export const haus = (id: string, n = 0): Ding => HAEUSER[hausArt(id)](n);

/** Seitenansicht nach rechts: Länge, Dach von/bis, Dachhöhe, Schräge, Radgröße. */
const AUTOS: Record<string, [number, number, number, number, number, number]> = {
  klein: [46, 7, 28, 10, 5, 5.4], kompakt: [54, 7, 32, 10, 7, 5.6], mittel: [62, 12, 36, 9, 9, 5.8], ober: [68, 13, 40, 9, 11, 6], suv: [60, 5, 36, 13, 7, 7], van: [64, 3, 46, 18, 8, 6],
  pickup: [70, 24, 42, 12, 7, 6.8], sport: [64, 16, 32, 7, 14, 6.4], luxus: [78, 15, 46, 9, 12, 6.4], elektro: [56, 7, 34, 11, 10, 5.8],
};
const LACK = ['#d8433b', '#2f6fb8', '#f2b632', '#f4f1ea', '#3f8f6b', '#5a5f73', '#e87a3c', '#8d5bb0', '#26303f'];

export function auto(klasse = 'kompakt', n = 0): Ding {
  const [l, a, b, h, s, rad] = AUTOS[klasse] ?? AUTOS.kompakt;
  const f = klasse === 'luxus' ? aus(['#26303f', '#4b1f2c', '#e6e0d2'], n) : klasse === 'sport' ? aus(['#d8433b', '#f2b632', '#e87a3c', '#2f6fb8'], n) : aus(LACK, n);
  const y = h + 3;
  const boden = y + (klasse === 'sport' ? 9 : klasse === 'suv' || klasse === 'pickup' ? 14 : 12);
  const vorn = l - rad - 7;
  const reifen = (x: number) => C(x, boden, rad, TINTE) + C(x, boden, rad * 0.5, '#c9ccd4');
  return {
    w: l, h: boden + rad,
    svg: P(`M2 ${boden}V${y + 3}q0-3 3-3h${a - 3}l${s * 0.5}-${h}h${b - a}l${s} ${h}h${l - a - b + a - s * 1.5 - 10}q7 1 7 6v${boden - y - 6}z`, f)
      + P(`M${a + 4} ${y}l${s * 0.42 + 1}-${h - 2.5}h${(b - a) / 2 - 4}v${h - 2.5}zM${a + s * 0.5 + (b - a) / 2 + 1} ${y}v-${h - 2.5}h${(b - a) / 2 - 2}l${s - 1.500} ${h - 2.5}z`, '#cfe6f2')
      + (klasse === 'sport' ? P(`M1 ${y - 3}h9l-2 4H2z`, f) : '') + R(2, boden - 2.5, l - 5, 2.5, 'rgba(0,0,0,.25)')
      + R(l - 7, y + 3, 4.500, 3.500, '#ffe9a0', 1) + R(2, y + 3, 3, 3.500, '#a51f2c', 1) + reifen(rad + 7) + reifen(vorn),
  };
}

const auge = (x: number, y: number, r = 1.7) => C(x, y, r, TINTE) + C(x + r * 0.35, y - r * 0.35, r * 0.35, '#fff');
const FELL: Record<string, [string, string][]> = {
  hund: [['#c98a4b', '#7d4a2c'], ['#f0dfc2', '#c98a4b'], ['#4a3a34', '#2b211e'], ['#f7f2e8', '#4a3a34']],
  katze: [['#e8944a', '#b9612a'], ['#8b8f9b', '#5d606c'], ['#2f2b33', '#1d1b26'], ['#f7f2e8', '#c98a4b']],
  kaninchen: [['#d9c4a8', '#f3b7b0'], ['#f7f2e8', '#f3b7b0'], ['#8a7468', '#e0a59a']],
  hamster: [['#e3a75c', '#fbf0dc'], ['#c9b8a2', '#fbf6ea']],
  papagei: [['#d8433b', '#2f6fb8'], ['#3f9a5a', '#f2b632'], ['#2f7fc4', '#f2b632']],
  schildkroete: [['#7fae5b', '#5a7a3a'], ['#9bb26a', '#7d5a3c']],
  pferd: [['#8a5232', '#3c241a'], ['#c98a4b', '#f3e2c0'], ['#4a3a34', '#1d1b26'], ['#efe7da', '#a79d92']],
};

/** Haustier, blickt nach rechts. */
export function tier(art: string, n = 0): Ding {
  const [f, d] = aus(FELL[art] ?? FELL.hund, n);
  switch (art) {
    case 'katze': return { w: 40, h: 42, svg: L('M9 38q-8-3-5-14 1-5 4-6', f, 4) + P('M9 42q-1-18 9-21h7q7 5 7 21z', f) + P('M24 42q-2-10 2-14 5 3 5 14z', d === '#c98a4b' ? d : 'rgba(255,255,255,.35)') + P('M15 12V2l7 5zM35 12V2l-7 5z', f) + P('M17 9V5.500l3 2.500zM33 9V5.500l-3 2.500z', '#f0a9a0') + E(25, 14, 10.5, 9, f) + L('M20 6.500v4M25 5.500v4M30 6.500v4', d, 1.6) + auge(21, 14) + auge(30, 14) + P('M24 17.500h3.500l-1.700 2z', '#e07a7a') + L('M34 17l6-1M34 19l5 1.500M16 17l-6-1', d, 0.8) };
    case 'kaninchen': return { w: 38, h: 40, svg: C(7, 33, 4, '#fff') + E(17, 32, 12, 8.5, f) + E(24, 7, 2.8, 8, f) + E(30, 7.500, 2.8, 8, f) + E(24, 8, 1.2, 5.5, d) + E(30, 8.500, 1.2, 5.5, d) + E(27, 21, 8.5, 7.5, f) + auge(29, 19.500) + C(35, 22, 1.4, '#d9707a') + E(24, 39, 5, 1.8, f) };
    case 'hamster': return { w: 30, h: 26, svg: E(15, 16, 13, 10, f) + E(17, 19, 8, 6.5, d) + C(8, 7, 3.2, f) + C(21, 6, 3.2, f) + C(21, 6, 1.6, '#f0a9a0') + auge(20, 12) + C(27, 14.500, 1.3, '#d9707a') + E(11, 25.500, 3, 1.2, '#f0a9a0') + E(20, 25.500, 3, 1.2, '#f0a9a0') };
    case 'papagei': return { w: 34, h: 52, svg: R(2, 44, 30, 3, '#8a5a3a', 1.5) + R(15, 46, 4, 6, '#8a5a3a') + P('M12 40l-6 12h7l5-12z', d) + E(17, 28, 9, 15, f) + P('M9 24q-3 12 4 18 6-6 4-18z', d) + C(20, 13, 9, f) + C(23, 12, 4.4, '#fffaf0') + auge(23.500, 12) + P('M27 10q7 1 5 8-3-1-6-2z', '#3a3640') + L('M14 44v2M19 44v2', '#6d6a72', 1.8) };
    case 'schildkroete': return { w: 46, h: 26, svg: E(39, 14, 6, 5.5, f) + R(9, 18, 6, 8, f, 3) + R(27, 18, 6, 8, f, 3) + P('M5 20l-5 2 5 1z', f) + P('M4 20Q8 3 21 3t17 17z', d) + L('M14 19l3-9h8l3 9M17 10l-4-4M25 10l4-4', f, 1.6) + auge(41, 13, 1.3) };
    case 'pferd': return { w: 74, h: 72, svg: L('M9 34q-6 6-4 20', d, 5) + R(13, 44, 6, 28, f, 2) + R(21, 44, 5.5, 28, f, 2) + R(41, 44, 6, 28, f, 2) + R(49, 42, 5.5, 30, f, 2) + E(32, 38, 24, 12, f) + P('M44 36L54 10l12 4-6 26z', f) + P('M54 8l16 12-3 8-15-7z', f) + P('M54 9l1-8 5 6z', f) + L('M52 11q-8 9-9 20', d, 5) + auge(60, 14) + C(68, 23, 1, TINTE) + R(12, 69, 8, 3, TINTE) + R(20, 69, 7.5, 3, TINTE) + R(40, 69, 8, 3, TINTE) + R(48, 69, 7.5, 3, TINTE) };
    default: return { w: 44, h: 42, svg: L('M9 36q-7-4-5-13', f, 4.4) + P('M9 42q-2-18 9-21h8q7 5 7 21z', f) + P('M25 42q-2-11 3-15 5 4 4 15z', '#fff8ea') + C(26, 14, 9.5, f) + E(35, 17, 6, 4.4, d === '#c98a4b' || f === '#f7f2e8' ? '#fff8ea' : f) + C(39.500, 15, 2, TINTE) + auge(28.500, 11.500) + P('M20 5q-8 2-6 16 6 0 8-12z', d) + L('M19 24q6 3 12 0', '#d8433b', 2.6) + C(27, 26.500, 1.8, '#f2c230') + L('M33 20.500q3 1.500 5-.5', TINTE, 1) };
  }
}

const muenze = (x: number, y: number) => E(x, y, 9, 3.4, '#c98f1a') + R(x - 9, y - 3, 18, 3, '#c98f1a') + E(x, y - 3, 9, 3.4, '#f2c230') + E(x, y - 3, 5.5, 1.8, '#dca521');
/** Münzstapel mit n Münzen. */
export const stapel = (n: number): Ding => ({ w: 20, h: n * 4 + 8, svg: viele(n, (i) => muenze(10, n * 4 + 4 - i * 4)) });
const barren = (x: number, y: number) => P(`M${x} ${y}l4-9h16l4 9z`, '#e0a91f') + P(`M${x + 4} ${y - 9}h16l-3-2h-10z`, '#f9dc6b');
export const goldbarren: Ding = { w: 76, h: 36, svg: [0, 25, 50].map((x) => barren(x + 1, 36)).join('') + [13, 38].map((x) => barren(x, 25)).join('') + barren(25, 14) };
export const sparschwein: Ding = { w: 52, h: 40, svg: R(12, 28, 7, 12, '#e07f92', 2) + R(32, 28, 7, 12, '#e07f92', 2) + E(26, 22, 19, 13, '#f3a0b0') + P('M31 6l9 1-3 8z', '#e07f92') + R(20, 8.500, 11, 2.4, '#8f3b4c', 1) + E(46, 22, 5, 6, '#e07f92') + C(47, 20.500, 1, '#8f3b4c') + C(47, 24, 1, '#8f3b4c') + auge(38, 17) + L('M7 20q-5-1-5-6', '#e07f92', 2.4) };
export const tresor: Ding = { w: 78, h: 80, svg: R(6, 74, 10, 6, '#2d3445') + R(62, 74, 10, 6, '#2d3445') + R(0, 0, 78, 76, '#5b6880', 5) + R(7, 7, 64, 62, '#7f8ea8', 3) + C(39, 38, 17, '#5b6880') + C(39, 38, 12, '#c9d1de') + L('M39 29v18M30 38h18M33 32l12 12M45 32L33 44', '#5b6880', 2.4) + C(39, 38, 3.4, '#5b6880') + R(66, 18, 7, 9, '#2d3445', 1) + R(66, 50, 7, 9, '#2d3445', 1) };
export const goldberg: Ding = { w: 210, h: 62, svg: P('M0 62q18-26 48-34 22-26 56-28 36 0 56 26 32 8 50 36z', '#e0a91f') + P('M22 62q14-20 36-26 20-20 46-22 30 2 48 24 26 8 38 24z', '#f2c230') + viele(16, (i) => E(24 + ((i * 53) % 160), 34 + ((i * 17) % 24), 6, 2.6, i % 2 ? '#fbe28a' : '#d99b1a')) + P('M96 12l6-8h10l6 8-11 12z', '#7fd6e8') + P('M150 34l4-5h7l4 5-7 8z', '#e8506a') };
export const geldbeutel: Ding = { w: 54, h: 34, svg: R(2, 10, 50, 24, '#8a5a3a', 5) + P('M6 11L44 2l5 9z', '#6d4630') + R(37, 18, 17, 9, '#6d4630', 4) + C(43, 22.500, 2, '#f2c230') + L('M8 15h26', '#a87848', 1.2) };
export const motte: Ding = { w: 18, h: 14, svg: P('M9 8Q3-2 0 6q2 4 9 4zM9 8Q15-2 18 6q-2 4-9 4z', '#bfb3a0') + E(9, 9, 1.6, 4.4, '#7d6a58') };

/** Firmensitz: wächst mit der Zahl der Leute. licht = Anteil heller Fenster. */
export function firmensitz(leute: number, n: number, licht: number): Ding {
  const farbe = aus(['#c96f4a', '#5d8aa8', '#d9a552', '#6d9a7c', '#8a78a8'], n);
  const an = (i: number) => (((i * 37 + n) % 100) / 100 < licht ? 'f fan' : 'f faus');
  const raster = (x: number, y: number, sp: number, z: number, dx: number, dy: number, w: number, h: number) => viele(sp * z, (i) => `<rect class="${an(i)}" x="${x + (i % sp) * dx}" y="${y + Math.floor(i / sp) * dy}" width="${w}" height="${h}"/>`);
  if (leute <= 2) return { w: 104, h: 66, svg: R(6, 20, 92, 46, '#e6d2ac') + P('M0 24L52 2l52 22z', '#7d4a3a') + R(18, 32, 46, 34, '#fbf5e8') + L('M18 40h46M18 48h46M18 56h46', '#cdbfa8', 1.6) + F(74, 34, 15, 13) };
  if (leute <= 12) return { w: 120, h: 78, svg: R(6, 14, 108, 64, farbe) + R(2, 8, 116, 8, 'rgba(0,0,0,.25)') + '<path class="f" d="M14 40h40v28H14zM82 40h24v28H82z"/>' + R(60, 40, 17, 38, '#3b3f55', 2) + viele(7, (i) => P(`M${8 + i * 15} 28h15v7a7.500 6 0 0 1-15 0z`, i % 2 ? '#fffaf0' : '#d8433b')) };
  if (leute <= 60) return { w: 126, h: 104, svg: R(6, 8, 114, 96, farbe) + R(2, 4, 122, 6, 'rgba(0,0,0,.28)') + raster(16, 20, 5, 3, 20, 20, 13, 11) + R(50, 80, 26, 24, '#3b3f55', 2) + '<path class="f" d="M53 83h9v21h-9zM64 83h9v21h-9z"/>' };
  if (leute <= 400) return { w: 142, h: 124, svg: R(84, 50, 54, 74, 'rgba(0,0,0,.2)') + R(84, 50, 54, 74, farbe) + R(84, 50, 54, 74, 'rgba(0,0,0,.14)') + raster(90, 58, 3, 5, 16, 12, 10, 6) + R(6, 6, 80, 118, farbe) + R(2, 2, 88, 6, 'rgba(0,0,0,.28)') + raster(14, 16, 4, 7, 18, 13, 12, 8) + R(32, 106, 28, 18, '#3b3f55', 2) };
  return { w: 170, h: 130, svg: R(2, 56, 44, 74, farbe) + R(2, 56, 44, 74, 'rgba(0,0,0,.16)') + raster(8, 64, 3, 5, 13, 12, 8, 6) + R(126, 40, 42, 90, farbe) + R(126, 40, 42, 90, 'rgba(0,0,0,.1)') + raster(132, 48, 3, 6, 12, 12, 8, 6) + P('M44 130V16L86-2l42 18v114z', '#a9c6da') + P('M86-2l42 18v114H86z', 'rgba(0,0,0,.12)') + raster(52, 24, 5, 8, 14, 12, 9, 7) + R(72, 116, 28, 14, '#3b3f55', 2) };
}
