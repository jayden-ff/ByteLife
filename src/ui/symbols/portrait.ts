/*
 * Zeichnet eine Figur als SVG-Text: rund (nur Kopf und Schultern) oder ganz (Halbfigur für die Bühne in Entscheidungen).
 * Reihenfolge: Haare hinten, Rumpf mit Kleidung, Hals, Kopf, Gesicht, Bart, Haare vorn, Kopfbedeckung.
 */
import { BAERTE, BRILLEN, FRISUREN, HUETE, SEITENHAAR, type Frisur, type Teil } from './frisuren';
import { hell, misch, type Look } from './look';
import { OUTFITS, type Farben, type Outfit } from './outfits';

export interface Miene {
  /** 0 bis 100: wütend, traurig, neutral, freundlich, strahlend. */
  mood?: number;
  alive?: boolean;
  /** Blickrichtung: -1 links, 1 rechts. */
  blick?: number;
  /** Spuren aus der Schönheitsklinik (schoenheit.ts). */
  work?: { lippen: boolean; brauen: boolean; elfen: boolean; pflaster: boolean };
}

const RUMPF = 'M19 36.500C12 38.500 5.500 40 4.500 49L3 76h42l-1.500-27C42.500 40 36 38.500 29 36.500z';
const p = (d: string, fill: string, mehr = '') => `<path d="${d}" fill="${fill}"${mehr}/>`;
const l = (d: string, stroke: string, w: number, mehr = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${mehr}/>`;
const c = (x: number, y: number, r: number, fill: string, mehr = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${mehr}/>`;

function kopf(k: Look, jung: boolean): string {
  if (jung) return `<ellipse cx="24" cy="23" rx="13.400" ry="13" fill="${k.haut}"/>`;
  if (k.form === 1) return `<ellipse cx="24" cy="23" rx="12.900" ry="13.400" fill="${k.haut}"/>`;
  if (k.form === 2) return p('M11.600 21C11.600 13.500 16.500 9.200 24 9.200S36.400 13.500 36.400 21v5.500c0 5.500-5 10.300-12.400 10.300S11.600 32 11.600 26.500z', k.haut);
  return `<ellipse cx="24" cy="23" rx="12.200" ry="14" fill="${k.haut}"/>`;
}

function augen(k: Look, m: Miene, linie: string, jung: boolean): string {
  if (m.alive === false) return l('M16.500 24.500h4.500M27 24.500h4.500', linie, 1.800);
  const mood = m.mood ?? 60;
  const dx = (m.blick ?? 0) * 0.700;
  const r = jung ? 2.500 : [2.300, 2.500, 2.200, 2.300][k.auge];
  let out = '<g class="blinzeln">';
  for (const x of [19, 29]) {
    out += c(x + dx * 0.500, 24, r, k.augen) + c(x + dx, 24, r * 0.500, '#140b08') + c(x + dx + 0.700, 23.200, 0.550, '#ffffff', ' opacity=".9"');
    // Schmale Lider bei manchen, sonst wirken alle gleich.
    if (k.auge === 2 && !jung) out += l(`M${x - 3.200} ${23.300}c1.600-1.700 4.800-1.700 6.400 0`, linie, 1.300);
  }
  out += '</g>';
  if (k.gender === 'female' && k.age >= 13) out += l('M16.200 22.500l-1.400-1.100M31.800 22.500l1.400-1.100', linie, 1.200);
  // Brauen tragen die Stimmung.
  const braue = misch(k.natur, linie, hell(k.natur) > 0.750 ? 0.450 : 0.300);
  if (k.age >= 3) {
    const w = k.gender === 'female' ? 1.200 : 1.600;
    if (m.work?.brauen && mood >= 35) out += l('M15.500 19.500c1.500-2.200 4.500-2.600 6-1M32.500 19.500c-1.500-2.200-4.500-2.600-6-1', braue, 1.500);
    else if (mood < 18) out += l('M15.500 18.700l5.700 2.200M32.500 18.700l-5.700 2.200', braue, w + 0.300);
    else if (mood < 35) out += l('M15.700 20.800c1.500-.4 3.700-1.500 5-2.600M32.300 20.800c-1.500-.4-3.700-1.500-5-2.600', braue, w);
    else if (mood < 50) out += l('M15.700 20h5M27.300 19c1.500-.9 3.500-.9 5 .3', braue, w);
    else out += l('M15.700 20.100c1.400-1.200 3.600-1.400 5-.5M32.300 20.100c-1.400-1.200-3.600-1.400-5-.5', braue, w);
  }
  return out;
}

function mund(k: Look, m: Miene, linie: string, baby: boolean): string {
  if (baby) return c(24, 31, 3.600, '#ffffff') + c(24, 31, 1.500, 'var(--strong)');
  const mood = m.mood ?? 60;
  if (m.work?.lippen) return p('M17.500 31c1.500-3.200 4.500-3.600 6.500-2 2-1.600 5-1.200 6.500 2-1.500 4.200-11.500 4.200-13 0z', '#c8405a') + l('M18.500 31.200h11', '#8e2a3c', 0.900);
  const vollbart = k.bart === 'voll' || k.bart === 'lang' || k.bart === 'kinn';
  const strich = k.lippen ?? (vollbart && hell(k.natur) < 0.450 ? misch(k.haut, '#c0504a', 0.350) : linie);
  const y = vollbart || k.bart === 'schnauzer' ? 0.900 : 0;
  if (mood >= 78) return `<g transform="translate(0 ${y})">` + p('M18.200 29.300h11.600a5.800 5.300 0 0 1-11.600 0z', '#5a1620') + p('M18.900 29.300h10.200v1.200c0 .5-.3.8-.8.8h-8.600c-.5 0-.8-.3-.8-.8z', '#ffffff') + (k.lippen ? l('M18.200 29.300h11.600a5.800 5.300 0 0 1-11.600 0z', k.lippen, 1) : '') + '</g>';
  const w = k.lippen ? 2.300 : 1.800;
  if (mood >= 55) return l(`M19 ${30.300 + y}c2 2.600 8 2.600 10 0`, strich, w);
  if (mood >= 38) return l(`M20 ${31.300 + y}c2 .9 6 .7 8-.2`, strich, w);
  if (mood >= 18) return l(`M19.800 ${32.800 + y}c2-2 6.400-2 8.400 0`, strich, w);
  return l(`M19.500 ${33.200 + y}c1.500-2.800 7.500-2.800 9 0`, strich, w) + l(`M20.500 ${31.700 + y}h7`, strich, 0.900, ' opacity=".5"');
}

/** Inhalt des SVG. Rund: viewBox 0 0 48 48, ganz: -2 -5 52 81. */
export function zeichne(k: Look, m: Miene = {}): string {
  const baby = k.age < 3;
  const jung = k.age < 13;
  const alt = k.age >= 64;
  const linie = hell(k.haut) < 0.420 ? '#1f0e07' : '#3a1d14';
  const schatten = misch(k.haut, '#5a1f10', hell(k.haut) < 0.420 ? 0.350 : 0.220);
  const haarD = hell(k.haar) < 0.200 ? misch(k.haar, '#ffffff', 0.200) : misch(k.haar, '#1a0d08', 0.280);
  const band = k.zweit;

  const outfit: Outfit = OUTFITS[k.outfit];
  const farben: Farben = { f: k.farbe, d: hell(k.farbe) < 0.250 ? misch(k.farbe, '#ffffff', 0.160) : misch(k.farbe, '#14101c', 0.200), z: k.zweit, s: k.haut, n: k.n };
  const breite = baby ? 0.660 : jung ? 0.720 + (k.age - 3) * 0.015 : k.statur * (k.age < 17 ? 0.930 : 1) * (k.gender === 'female' ? 0.940 : 1);
  const tief = jung ? 1 : 0;
  const rahmen = (inner: string) => inner && `<g transform="translate(${(24 * (1 - breite)).toFixed(2)} ${tief}) scale(${breite.toFixed(3)} 1)">${inner}</g>`;

  const hut = k.hut ? HUETE[k.hut] : undefined;
  const hutDef: { haare?: boolean; hoch?: boolean; v: (f: string, d: string, z: string) => string } | undefined = hut;
  const hutF = k.zweit;
  const hutD = hell(hutF) < 0.250 ? misch(hutF, '#ffffff', 0.180) : misch(hutF, '#14101c', 0.220);
  const frisur: Frisur = FRISUREN[k.frisur] ?? FRISUREN.kurz;
  // Schmuck im Haar verdeckt nichts, echte Hüte schon.
  const schmuck = !!k.hut && ['haarspange', 'haarreif', 'stirnband', 'diadem', 'schleier', 'kippa', 'kopfhoerer', 'krone', 'raumhelm', 'partyhut'].includes(k.hut);
  const haareZeigen = !hutDef || hutDef.haare !== false;
  const verdeckt = hutDef && !schmuck;

  let out = '';
  if (outfit.h) out += rahmen(outfit.h(farben));
  if (haareZeigen && frisur.h && !(verdeckt && frisur.hoch)) out += frisur.h(k.haar, haarD, band);
  out += rahmen(p(RUMPF, k.farbe) + (outfit.u?.(farben) ?? ''));
  out += `<rect x="19.800" y="29" width="8.400" height="${10 + tief}" rx="4.200" fill="${k.haut}"/>` + p('M19.800 33.500c2.500 3.500 6 3.500 8.400 0v2.700c-2.400 3-6 3-8.400 0z', schatten, ' opacity=".55"');
  out += rahmen(outfit.o?.(farben) ?? '');

  if (m.work?.elfen) out += p('M12.500 26.500C8 25 6 20 4.500 13.500c4 2 7.500 4 9 8zM35.500 26.500C40 25 42 20 43.500 13.500c-4 2-7.500 4-9 8z', k.haut);
  out += c(11.400, 24, 3, k.haut) + c(36.600, 24, 3, k.haut) + l('M10.700 23.200c.8.200 1.100 1 .8 1.700M37.300 23.200c-.8.200-1.100 1-.8 1.700', schatten, 0.900);
  out += kopf(k, jung);

  // Wangen, Sommersprossen, Falten
  if (jung || (m.mood ?? 60) >= 78) out += `<ellipse cx="15.800" cy="28.500" rx="2.600" ry="1.700" fill="#e8604c" opacity=".28"/><ellipse cx="32.200" cy="28.500" rx="2.600" ry="1.700" fill="#e8604c" opacity=".28"/>`;
  if (k.sprossen && !baby) out += [[15.500, 27.300], [17.300, 28.500], [15, 29.300], [32.500, 27.300], [30.700, 28.500], [33, 29.300]].map(([x, y]) => c(x, y, 0.500, '#b8622f', ' opacity=".75"')).join('');
  if (k.fleck && !jung) out += c(30.700, 29.700, 0.650, linie);
  if (alt) out += l('M13.700 26.500l-1-.9M13.900 28l-1.200.1M34.300 26.500l1-.9M34.100 28l1.200.1M19 14.700c3-.8 7-.8 10 0', schatten, 0.900) + l('M17.700 29.500c-.7 1-.9 2-.7 3M30.300 29.500c.7 1 .9 2 .7 3', schatten, 0.900);
  else if (k.age >= 48) out += l('M13.700 26.500l-1-.9M34.300 26.500l1-.9', schatten, 0.900);

  // Bart unter dem Mund, Nase, Augen
  if (k.bart && !jung) out += (BAERTE[k.bart] as Teil)(k.bart === 'stoppeln' ? misch(k.natur, linie, 0.500) : k.natur, misch(k.natur, '#1a0d08', 0.280), band);
  if (!baby) out += [l('M24 25.500v2.200', schatten, 1.300), l('M22.900 27.700c.7.600 1.600.600 2.300 0', schatten, 1.300), l('M24.500 24.500l1 3h-1.800', schatten, 1.200), l('M22 27.300c.4.900 1.100 1 2 .5.900.5 1.600.4 2-.5', schatten, 1.300), l('M23.300 25c-.4 1.500-.7 2.300-.4 2.800h1.800', schatten, 1.200)][k.nase];
  out += augen(k, m, linie, jung);
  out += mund(k, m, linie, baby);
  if (k.piercing) out += c(26, 27.700, 0.700, '#e8eaf0');
  if (k.brille && !baby) out += (BRILLEN[k.brille] as Teil)(k.brille === 'halb' ? '#8d7a52' : k.n % 3 ? linie : misch(k.zweit, '#14101c', 0.250), haarD, band);
  if (m.work?.pflaster) out += l('M20 26.500l8 3.400', '#f3e3c8', 3.600);

  // Haare vorn und Kopfbedeckung
  if (haareZeigen && !verdeckt) out += frisur.v?.(k.haar, haarD, band) ?? '';
  else if (haareZeigen && !baby && k.frisur !== 'glatze') out += SEITENHAAR(k.haar);
  if (hutDef && !baby) out += hutDef.v(hutF, hutD, k.farbe === hutF ? '#ffffff' : k.farbe);
  if (k.ohrring && (!hutDef || hutDef.haare !== false)) out += k.ohrring === 'punkt' ? c(11.300, 27.300, 1.100, '#f2c230') + c(36.700, 27.300, 1.100, '#f2c230') : l('M11 27a2 2.200 0 1 0 .1 0M37 27a2 2.200 0 1 0 .1 0', '#f2c230', 1.100);
  if (k.hoergeraet && (!hutDef || hutDef.haare !== false)) out += l('M36.300 20.300c2.700.2 3.500 3.700 1.700 5.700', '#ffffff', 1.800) + c(37.700, 26.300, 1.200, 'var(--strong)');
  return out;
}
