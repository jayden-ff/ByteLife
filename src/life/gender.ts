/*
 * Geschlechtsrichtige Berufsbezeichnungen. Inhalte schreiben Titel in Doppelform
 * („Architekt/in“, „Zahnarzt/-ärztin“, „Abgeordnete/r“, „Psychologe/Psychologin“, „Bankkaufmann/-frau“).
 * Für eine konkrete Person wird daraus die passende Einzelform. Englische Titel haben keine Doppelform
 * und bleiben unverändert.
 */

export type TitleGender = 'f' | 'm';

const UMLAUT: Record<string, string> = { ä: 'a', ö: 'o', ü: 'u', Ä: 'a', Ö: 'o', Ü: 'u' };
const norm = (s: string) => s.replace(/[äöüÄÖÜ]/g, (c) => UMLAUT[c]).toLowerCase();

/** „Zahnarzt“ + „-ärztin“ → „Zahnärztin“, „Bankkaufmann“ + „-frau“ → „Bankkauffrau“. */
function joinSuffix(male: string, suffix: string): string {
  if (/^frau/.test(suffix) && male.endsWith('mann')) return male.slice(0, -4) + suffix;
  const ns = norm(suffix);
  for (let i = 0; i < male.length - 1; i++) {
    const tail = norm(male.slice(i));
    if (tail.length >= 2 && ns.startsWith(tail)) return male.slice(0, i) + suffix;
  }
  return male + suffix;
}

function genderWord(word: string, g: TitleGender): string {
  // Architekt/in, Chef/in
  let m = /^(.+)\/in$/.exec(word);
  if (m) return g === 'f' ? `${m[1]}in` : m[1];
  // Abgeordnete/r
  m = /^(.+e)\/r$/.exec(word);
  if (m) return g === 'f' ? m[1] : `${m[1]}r`;
  // Zahnarzt/-ärztin, Bankkaufmann/-frau
  m = /^(.+)\/-(.+)$/.exec(word);
  if (m) return g === 'f' ? joinSuffix(m[1], m[2]) : m[1];
  // Psychologe/Psychologin, Hauptmann/Hauptfrau
  m = /^(.+)\/(\p{Lu}.*)$/u.exec(word);
  if (m) return g === 'f' ? m[2] : m[1];
  return word;
}

/** Einzelform eines Titels für eine Person. Unbekanntes Geschlecht → weibliche Form (wie im Spiel üblich). */
export function genderTitle(title: string, g: TitleGender | undefined): string {
  if (!title.includes('/')) return title;
  return title
    .split(' ')
    .map((w) => genderWord(w, g === 'm' ? 'm' : 'f'))
    .join(' ');
}
