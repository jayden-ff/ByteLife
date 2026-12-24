/*
 * Duell zu zweit, was man miteinander anstellt: helfen, ärgern, herausfordern, Geld, Liebe und die Geisterstunde nach
 * dem Tod. Jede Tat geht als Post an den anderen (duell.ts) und wird dort zur Frage mit vier Antworten. Unentdeckte
 * Gemeinheiten kommen von „Jemand“, und manchmal war es wirklich nur die Nachbarschaft: Wer falsch beschuldigt, blamiert sich.
 */
import { applyEffects, pickPool, SHOWN, type Effects, type GameState, type Rng, type StatKey } from '../core';
import raw from '../content/de/duell.json';
import { localize, tr } from '../i18n';
import { registerCheck, registerMetric } from '../meta/registry';
import { duell, euro, gegner, kurs, merke, mitspieler, MITSPIELER, naeher, peekDuell, punkte, registerZustellung, sag, setBand, spiegeln, zahle, type DuellData, type Frage, type Platz, type Post, type Steckbrief } from './duell';
import { kidOf } from './kinder';
import { addPerson, childChance, haveChild, people, registerInteractions } from './people';
import { percent } from './random';
import { lifeEffectHandlers } from './rules';
import { openScene } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, hasFlag, log, setFlag, withRng } from './util';
import { epoche, jahr } from './zeit';

export interface DuellAntwort {
  label: string;
  text: string;
  textFail?: string;
  probe?: { stat: StatKey; min: number };
  chance?: number;
  ich?: Effects;
  ichFail?: Effects;
  /** Wirkung beim anderen und die Zeile dazu ({name} ist, wer antwortet). */
  du?: Effects;
  sag?: string;
  naehe?: number;
  /** Nur Anträge. */
  ja?: boolean;
  /** Nur Bitten um Geld: Anteil des Betrags, leihe = mit Rückzahlung. */
  anteil?: number;
  leihe?: boolean;
  /** Frühestes Kalenderjahr, aus dem deutschen Text (epoche): 1970 gibt es keine Umfrage per Handy. */
  ab?: number;
}

/** Bedingung an das Ziel, nach dessen Steckbrief. */
interface Wenn { job?: boolean; schule?: boolean; haft?: boolean; krimi?: boolean; partner?: boolean; paar?: boolean }

export interface DuellAktion {
  id: string;
  art: 'nett' | 'fies';
  emoji: string;
  name: string;
  hint: string;
  ab: number;
  bis?: number;
  /** Frühestes Kalenderjahr. */
  jahr?: number;
  /** Geht auch, wenn beide in verschiedenen Städten wohnen. */
  fern?: boolean;
  kosten?: number;
  wenn?: Wenn;
  /** Chance bei einem mittleren Wert und der Wert, an dem sie hängt. Ohne Angabe klappt es immer. */
  chance?: number;
  stat?: StatKey;
  /** Chance, dass die erste Gemeinheit im Zug auffliegt. */
  spur?: number;
  /** Kommt auch ohne den Mitspieler vor, als Unfug aus der Nachbarschaft. */
  zufall?: boolean;
  sonder?: 'geld' | 'klauen' | 'partner' | 'spion';
  ich: string;
  ichFail?: string;
  ok?: Effects;
  fail?: Effects;
  /** Beim Ziel. {wer} ist der Name oder „Jemand“, {betrag} das Geld. */
  text: string;
  wirkung?: Effects;
  antworten: DuellAntwort[];
}

export interface Wettkampf {
  id: string;
  emoji: string;
  name: string;
  ab: number;
  bis?: number;
  werte: StatKey[];
  /** Drei Taktiken, jede schlägt die nächste, die letzte schlägt die erste. */
  taktik: [string, string, string];
  sieg: string[];
  pleite: string[];
  patt: string;
}

export interface Antrag { id: 'date' | 'paar' | 'heirat' | 'kind' | 'urlaub'; emoji: string; name: string; hint: string; ab: number; ich: string; text: string; antworten: DuellAntwort[] }
interface Geist { id: string; emoji: string; name: string; text: string; wirkung?: Effects }

/** Merkt jeder Antwort das früheste Jahr, bevor der Text übersetzt wird. */
const mitJahr = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(mitJahr);
  if (!v || typeof v !== 'object') return v;
  const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mitJahr(x)]));
  const ab = 'label' in o ? epoche(`${o.label} ${o.text} ${o.textFail ?? ''}`) : undefined;
  return ab ? { ...o, ab } : o;
};

const DATA = localize(mitJahr(raw)) as unknown as { aktionen: DuellAktion[]; wettkaempfe: Wettkampf[]; antraege: Antrag[]; pools: { id: string; antworten: DuellAntwort[] }[]; geister: Geist[] };
export const DUELL_AKTIONEN = DATA.aktionen;
export const WETTKAEMPFE = DATA.wettkaempfe;
export const ANTRAEGE = DATA.antraege;
export const DUELL_POOLS = DATA.pools;
export const GEISTER = DATA.geister;

const aktion = (id: string) => DUELL_AKTIONEN.find((a) => a.id === id)!;
const pool = (id: string): DuellAntwort[] => DUELL_POOLS.find((p) => p.id === id)?.antworten ?? [];
const STAT_NAME: Record<StatKey, string> = { smarts: tr`Intelligenz`, looks: tr`Aussehen`, happiness: tr`Glück`, fitness: tr`Fitness`, health: tr`Gesundheit` };

type Erg = { state: GameState; text: string };
const seite = (d: DuellData): Platz => d.ich;
const drueben = (d: DuellData): Platz => (1 - d.ich) as Platz;
const schicke = (d: DuellData, p: Post) => void d.post.push(p);

// ---------------------------------------------------------------------------
// Verhältnis

/** Wie die zwei zueinander stehen, für die Anzeige. */
export function verhaeltnis(d: DuellData): { emoji: string; name: string } {
  if (d.band === 'ehe') return d.naehe < -20 ? { emoji: '🌋', name: tr`Verheiratet, unter Protest` } : { emoji: '💍', name: tr`Verheiratet` };
  if (d.band === 'paar') return { emoji: '💞', name: tr`Ein Paar` };
  if (d.naehe <= -60) return { emoji: '⚔️', name: tr`Erzfeinde` };
  if (d.naehe <= -20) return { emoji: '😤', name: tr`Rivalen` };
  if (d.band === 'ex') return { emoji: '💔', name: tr`Getrennt` };
  if (d.naehe < 30) return { emoji: '👋', name: tr`Bekannte` };
  if (d.naehe < 70) return { emoji: '🤝', name: tr`Befreundet` };
  return { emoji: '🫂', name: tr`Unzertrennlich` };
}

// ---------------------------------------------------------------------------
// Helfen und Ärgern

export interface AktionView { a: DuellAktion; kosten: number; chance?: number; spur?: number; sperre?: string }

const passt = (d: DuellData, a: DuellAktion, b: Steckbrief): boolean => {
  const w = a.wenn;
  if (!w) return true;
  const paar = d.band === 'paar' || d.band === 'ehe';
  return ([[w.job, !!b.beruf], [w.schule, b.schule], [w.haft, b.haft], [w.krimi, b.krimi], [w.partner, !!b.partner], [w.paar, paar]] as const).every(([will, ist]) => will === undefined || will === ist);
};

const chanceVon = (state: GameState, a: DuellAktion): number | undefined =>
  a.chance === undefined ? undefined : clamp(a.chance + (a.stat ? (state.character.stats[a.stat] - 50) / 160 : 0), 0.08, 0.95);
const spurVon = (d: DuellData, a: DuellAktion): number => clamp((a.spur ?? 0.3) + d.verdacht * 0.16, 0.05, 0.92);

/** Warum man gerade nicht an den anderen herankommt, unabhängig von der einzelnen Aktion. */
function weg(state: GameState, d: DuellData): string | undefined {
  const b = gegner(d);
  if (hasFlag(state, 'inHaft')) return tr`Geht nicht aus der Zelle heraus.`;
  if (b.stadtId !== d.brief[d.ich].stadtId && b.stadtId !== ortVon(state)) return tr`${b.firstName} wohnt in ${b.stadt}. Das geht nur vor Ort.`;
  if (b.haft) return tr`${b.firstName} sitzt in Haft. Da kommst du nicht ran.`;
  return undefined;
}
const ortVon = (state: GameState) => (state.extra.world as { cityId: string }).cityId;
/** Wohnen beide gerade in derselben Stadt? */
export const selbeStadt = (state: GameState): boolean => gegner(duell(state)).stadtId === ortVon(state);

export function aktionen(state: GameState, art: 'nett' | 'fies'): AktionView[] {
  const d = duell(state);
  const b = gegner(d);
  const jung = Math.min(state.character.age, b.age);
  if (!b.alive) return [];
  return DUELL_AKTIONEN.filter((a) => a.art === art && jung >= a.ab && state.character.age <= (a.bis ?? 200) && jahr(state) >= (a.jahr ?? 0) && passt(d, a, b)).map((roh) => {
    const a = { ...roh, name: sag(state, roh.name), hint: sag(state, roh.hint) };
    const kosten = a.kosten ? Math.round(a.kosten * kurs(state)) : 0;
    const nah = !selbeStadt(state) ? tr`${b.firstName} wohnt in ${b.stadt}. Das geht nur vor Ort.` : weg(state, d);
    const sperre = d.genutzt.includes(a.id)
      ? tr`In diesem Zug schon gemacht.`
      : !a.fern && !a.wenn?.haft && nah ? nah
      : a.wenn?.haft && hasFlag(state, 'inHaft') ? tr`Geht nicht aus der Zelle heraus.`
      : kosten > Math.max(0, state.character.money) ? tr`Dafür reicht dein Geld nicht.` : undefined;
    const c = chanceVon(state, a);
    return { a, kosten, ...(c === undefined ? {} : { chance: percent(c) }), ...(art === 'fies' ? { spur: percent(spurVon(d, a)) } : {}), ...(sperre ? { sperre } : {}) };
  });
}

/** Eine Aktion ausführen. eur nur beim Geldschenken. */
export function tue(state: GameState, content: LifeContent, id: string, eur = 0): Erg {
  const v = [...aktionen(state, 'nett'), ...aktionen(state, 'fies')].find((x) => x.a.id === id);
  if (!v || v.sperre) return { state, text: v?.sperre ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const d = duell(next);
  const { a } = v;
  const b = gegner(d);
  const text = withRng(next, (rng) => {
    d.genutzt.push(a.id);
    next.character.money -= v.kosten;
    const c = chanceVon(state, a);
    let ok = c === undefined || rng.chance(c);
    const entdeckt = a.art === 'fies' && rng.chance(spurVon(d, a) * (ok ? 1 : 1.25));
    if (a.art === 'fies') d.verdacht += 1;
    const post: Post = { art: 'tat', id: a.id, offen: a.art === 'nett' || entdeckt };
    if (a.sonder === 'geld') {
      if (eur <= 0 || eur * kurs(next) > next.character.money) return tr`So viel hast du nicht.`;
      zahle(next, -eur);
      post.eur = eur;
    }
    if (a.sonder === 'klauen' && ok) {
      const beute = Math.round(clamp((Math.max(0, b.geld) * rng.int(3, 9)) / 100, 0, 60_000));
      if (beute < 1) ok = false;
      else {
        zahle(next, beute);
        post.eur = -beute;
      }
    }
    if (a.sonder === 'partner' && ok) post.fx = { ...(rng.chance(0.4) ? { breakUp: true } : { bondAll: { role: 'partner', delta: -35 } }) } as Effects;
    applyEffects(next, ok ? a.ok : a.fail, rng, lifeEffectHandlers(content));
    let t = sag(next, ok ? a.ich : a.ichFail ?? a.ich).replaceAll('{betrag}', euro(next, Math.abs(post.eur ?? 0)));
    if (a.sonder === 'spion') {
      if (ok) d.einblick = true;
      if (entdeckt) {
        schicke(d, { art: 'text', id: a.id, text: tr`🕵️ {name} schnüffelt in deinem Leben herum. Du hast das Fernglas blitzen sehen.` });
        naeher(next, -4);
        t += ` ${tr`${b.firstName} hat dich dabei gesehen.`}`;
      }
      return `${a.emoji} ${t}`;
    }
    if (a.art === 'nett') {
      if (ok) {
        schicke(d, post);
        punkte(d, seite(d), 10);
        merke(next, { von: seite(d), emoji: a.emoji, text: a.name });
      }
      return `${a.emoji} ${t}`;
    }
    merke(next, { von: seite(d), emoji: a.emoji, text: ok ? a.name : tr`${a.name} (misslungen)`, ...(entdeckt ? {} : { geheim: true }) });
    if (ok) {
      schicke(d, post);
      if (!entdeckt) punkte(d, seite(d), 15);
    } else if (entdeckt) {
      schicke(d, { art: 'text', id: a.id, text: tr`${a.emoji} {name} wollte dich ärgern und ist daran gescheitert: ${a.name}. Du hast alles gesehen.`, fx: { stats: { happiness: 3 } } });
      naeher(next, -6);
      punkte(d, drueben(d), 10);
    }
    return `${a.emoji} ${t} ${entdeckt ? tr`Aber ${b.firstName} weiß, dass du es warst.` : tr`Niemand hat dich gesehen.`}`;
  });
  log(next, text);
  return { state: next, text };
}

// ---------------------------------------------------------------------------
// Geld

const STUFEN = [5, 20, 100, 500, 2000, 10_000, 50_000, 250_000, 1e6, 5e6, 25e6, 1e8];
/** Runde Beträge in Euro: beim Schenken und Setzen, was man hat, beim Bitten, was zum Alter passt. */
export function betraege(state: GameState, zweck: 'geben' | 'bitten'): number[] {
  const hat = state.character.money / kurs(state);
  const max = zweck === 'geben' ? hat : state.character.age < 14 ? 20 : state.character.age < 18 ? 500 : 250_000;
  return STUFEN.filter((x) => x <= max).slice(-4);
}

export function bitten(state: GameState, eur: number): Erg {
  const d0 = duell(state);
  if (d0.genutzt.includes('bitten')) return { state, text: tr`In diesem Zug hast du schon gefragt.` };
  const next = clone(state);
  const d = duell(next);
  d.genutzt.push('bitten');
  schicke(d, { art: 'bitte', id: 'bitte', eur });
  const text = tr`🪙 Du fragst ${gegner(d).firstName} nach ${euro(next, eur)}. Die Antwort kommt mit dem Handy zurück.`;
  log(next, text);
  return { state: next, text };
}

export function zurueckzahlen(state: GameState): Erg {
  const next = clone(state);
  const d = duell(next);
  const ich = seite(d);
  const eur = Math.floor(Math.min(d.schuld[ich], next.character.money / kurs(next)));
  if (eur < 1) return { state, text: tr`Dafür reicht dein Geld nicht.` };
  zahle(next, -eur);
  d.schuld[ich] -= eur;
  schicke(d, { art: 'text', id: 'schuld', eur, text: d.schuld[ich] > 0 ? tr`🧾 {name} zahlt dir einen Teil der Schulden zurück.` : tr`🧾 {name} hat alle Schulden bei dir bezahlt. Mit Handschlag.` });
  naeher(next, 5);
  const text = tr`🧾 Du zahlst ${gegner(d).firstName} ${euro(next, eur)} zurück.`;
  log(next, text);
  return { state: next, text };
}

/** Schulden mit Nachdruck eintreiben, einmal im Zug. */
export function eintreiben(state: GameState): Erg {
  if (duell(state).genutzt.includes('eintreiben')) return { state, text: tr`In diesem Zug schon gemacht.` };
  const next = clone(state);
  const d = duell(next);
  const du = drueben(d);
  const b = gegner(d);
  d.genutzt.push('eintreiben');
  const eur = Math.floor(Math.min(d.schuld[du], Math.max(0, b.geld)));
  const text = withRng(next, (rng) => {
    naeher(next, -8);
    if (eur < 1 || !rng.chance(0.6)) {
      schicke(d, { art: 'text', id: 'schuld', text: tr`🧾 {name} stand vor deiner Tür und wollte Geld sehen. Du warst sehr leise im Flur.` });
      return tr`🧾 Bei ${b.firstName} macht niemand auf. Im Flur atmet jemand.`;
    }
    d.schuld[du] -= eur;
    zahle(next, eur);
    schicke(d, { art: 'text', id: 'schuld', eur: -eur, fx: { stats: { happiness: -4 } }, text: tr`🧾 {name} hat die Schulden bei dir eingetrieben. Der Fernseher bleibt da, immerhin.` });
    return tr`🧾 Du treibst ${euro(next, eur)} bei ${b.firstName} ein.`;
  });
  log(next, text);
  return { state: next, text };
}

// ---------------------------------------------------------------------------
// Wettkämpfe

export function wettkaempfe(state: GameState): Wettkampf[] {
  const jung = Math.min(state.character.age, gegner(duell(state)).age);
  return WETTKAEMPFE.filter((w) => jung >= w.ab && jung <= (w.bis ?? 200));
}

export function herausfordern(state: GameState, id: string, taktik: number, eur: number): Erg {
  const w = wettkaempfe(state).find((x) => x.id === id);
  if (!w || duell(state).genutzt.includes('wettkampf')) return { state, text: tr`In diesem Zug hast du schon herausgefordert.` };
  if (eur * kurs(state) > Math.max(0, state.character.money)) return { state, text: tr`So viel hast du nicht.` };
  const next = clone(state);
  const d = duell(next);
  d.genutzt.push('wettkampf');
  schicke(d, { art: 'duell', id, taktik, ...(eur ? { eur } : {}) });
  const n = gegner(d).firstName;
  const text = eur ? tr`${w.emoji} ${w.name}: Du forderst ${n} heraus, um ${euro(next, eur)}. Deine Taktik bleibt geheim.` : tr`${w.emoji} ${w.name}: Du forderst ${n} heraus, um die Ehre. Deine Taktik bleibt geheim.`;
  log(next, text);
  return { state: next, text };
}

/** Taktik a schlägt b? 1 = ja, −1 = umgekehrt, 0 = gleich. */
export const schlaegt = (a: number, b: number): number => ((b - a + 3) % 3 === 1 ? 1 : a === b ? 0 : -1);

function austragen(state: GameState, rng: Rng, f: Frage, taktik: number): string {
  const d = duell(state);
  const w = WETTKAEMPFE.find((x) => x.id === f.id)!;
  const b = gegner(d);
  const mittel = (s: Steckbrief['stats']) => (w.werte.length ? w.werte.reduce((sum, k) => sum + s[k], 0) / w.werte.length : 0);
  const vorteil = schlaegt(taktik, f.taktik ?? 0);
  const abstand = vorteil * 34 + (w.werte.length ? (mittel(state.character.stats) - mittel(b.stats)) * 0.7 + rng.int(-14, 14) : 0);
  // Mehr als vorhanden kann niemand verlieren.
  const eur = Math.min(f.eur ?? 0, Math.max(0, Math.floor(state.character.money / kurs(state))));
  const gespielt = tr`${b.firstName}: „${w.taktik[f.taktik ?? 0]}“, du: „${w.taktik[taktik]}“.`;
  const antwort = tr`{name}: „${w.taktik[taktik]}“, du: „${w.taktik[f.taktik ?? 0]}“.`;
  if (Math.abs(abstand) < 4) {
    naeher(state, 2);
    schicke(d, { art: 'text', id: f.id, text: `${w.emoji} ${antwort} ${w.patt}`, fx: { stats: { happiness: 1 } } });
    return `${w.emoji} ${gespielt} ${sag(state, w.patt)}`;
  }
  const gewonnen = abstand > 0;
  const sieger = gewonnen ? seite(d) : drueben(d);
  d.siege[sieger] += 1;
  punkte(d, sieger, 25);
  zahle(state, gewonnen ? eur : -eur);
  addStat(state, 'happiness', gewonnen ? 6 : -4);
  merke(state, { von: sieger, emoji: w.emoji, text: tr`${w.name} gewonnen` });
  const geld = (x: string, plus: boolean) => (eur ? ` ${plus ? tr`Das bringt dir ${x}.` : tr`Das kostet dich ${x}.`}` : '');
  // Der Betrag steht beim anderen in dessen Währung, deshalb reicht dort die Buchung.
  schicke(d, { art: 'text', id: f.id, eur: gewonnen ? -eur : eur, fx: { stats: { happiness: gewonnen ? -4 : 6 } }, text: `${w.emoji} ${antwort} ${rng.pick(gewonnen ? w.pleite : w.sieg)}${eur ? ` ${gewonnen ? tr`Dein Einsatz ist weg.` : tr`Der Einsatz gehört dir.`}` : ''}` });
  return `${w.emoji} ${gespielt} ${sag(state, rng.pick(gewonnen ? w.sieg : w.pleite))}${geld(euro(state, eur), gewonnen)}`;
}

// ---------------------------------------------------------------------------
// Zu zweit

export interface AntragView { a: Antrag; sperre?: string }

export function antraege(state: GameState): AntragView[] {
  const d = duell(state);
  const b = gegner(d);
  const paar = d.band === 'paar' || d.band === 'ehe';
  const jung = Math.min(state.character.age, b.age);
  if (!b.alive || jung < 16) return [];
  const p = mitspieler(state);
  const da = (id: Antrag['id']): boolean => (id === 'date' ? !paar : id === 'paar' ? !paar : id === 'heirat' ? d.band === 'paar' : paar);
  return ANTRAEGE.filter((a) => jung >= a.ab && da(a.id)).map((a) => {
    const sperre = d.genutzt.includes(a.id) ? tr`In diesem Zug schon gefragt.`
      : hasFlag(state, 'inHaft') || b.haft ? tr`Nicht, solange jemand von euch in Haft sitzt.`
      : a.id === 'paar' && d.naehe < 25 ? tr`Dafür kennt ihr euch noch nicht gut genug.`
      : a.id === 'heirat' && d.naehe < 20 ? tr`Dafür knirscht es gerade zu sehr.`
      : a.id === 'kind' && (jung > 55 || d.kinder >= 6 || !p) ? tr`Dafür ist es zu spät.` : undefined;
    return { a, ...(sperre ? { sperre } : {}) };
  });
}

export function beantragen(state: GameState, id: Antrag['id']): Erg {
  const v = antraege(state).find((x) => x.a.id === id);
  if (!v || v.sperre) return { state, text: v?.sperre ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const d = duell(next);
  d.genutzt.push(id);
  schicke(d, { art: 'antrag', id });
  const text = `${v.a.emoji} ${sag(next, v.a.ich)}`;
  log(next, text);
  return { state: next, text };
}

/** Schluss machen oder scheiden lassen. Der andere erfährt es bei der Übergabe, dort wird auch das Geld geteilt. */
export function verlassen(state: GameState): Erg {
  const next = clone(state);
  const d = duell(next);
  const ehe = d.band === 'ehe';
  const n = gegner(d).firstName;
  setBand(next, 'ex');
  naeher(next, -35);
  return { state: next, text: ehe ? tr`💔 Du reichst die Scheidung ein. ${n} erfährt es gleich, das Geld wird dann geteilt.` : tr`💔 Du machst Schluss. ${n} erfährt es gleich.` };
}

function kind(state: GameState, content: LifeContent, rng: Rng): string {
  const d = duell(state);
  const p = mitspieler(state)!;
  const chance = childChance(state, p);
  const vorher = new Set(people(state).list.map((x) => x.id));
  let text: string;
  if (chance === 0 || state.character.age > 42) {
    const k = addPerson(state, content, rng, { role: 'kind', age: Math.min(state.character.age - 18, rng.int(0, 5)), origin: 'adoption', lastName: state.character.lastName, bond: rng.int(65, 85) });
    setFlag(state, 'elternteil', true);
    addStat(state, 'happiness', 12);
    text = tr`Ihr adoptiert ${k.firstName}. Das Kinderzimmer war schon seit Wochen fertig.`;
  } else {
    if (!rng.chance(Math.min(0.9, chance * 2))) return tr`Diesmal hat es nicht geklappt. Ihr esst Eis und versucht es weiter.`;
    text = haveChild(state, content, rng, p);
  }
  for (const k of people(state).list) {
    if (vorher.has(k.id)) continue;
    k.otherParentId = MITSPIELER;
    k.duell = `k${++d.kinder}`;
    k.kid = structuredClone(kidOf(state, k));
  }
  merke(state, { von: null, emoji: '👶', text: tr`Ein gemeinsames Kind` });
  return text;
}

function annehmen(state: GameState, content: LifeContent, rng: Rng, id: string): string {
  const d = duell(state);
  const p = mitspieler(state)!;
  const n = p.firstName;
  switch (id) {
    case 'date':
      addStat(state, 'happiness', 6);
      naeher(state, 14);
      schicke(d, { art: 'text', id, text: tr`🕯️ {name} hatte Zeit. Der Abend mit {ihr} war länger als geplant.`, fx: { stats: { happiness: 6 } } });
      return tr`Der Abend mit ${n} dauert, bis der Kellner die Stühle hochstellt.`;
    case 'paar':
      setBand(state, 'paar');
      naeher(state, 12);
      addStat(state, 'happiness', 8);
      schicke(d, { art: 'text', id, band: 'paar', text: tr`💞 {name} hat Ja gesagt. Ihr seid jetzt zusammen!`, fx: { stats: { happiness: 8 } } });
      merke(state, { von: null, emoji: '💞', text: tr`Ein Paar geworden` });
      return tr`${n} und du, ihr seid jetzt ein Paar.`;
    case 'heirat':
      setBand(state, 'ehe');
      naeher(state, 15);
      addStat(state, 'happiness', 12);
      schicke(d, { art: 'text', id, band: 'ehe', text: tr`💍 {name} hat Ja gesagt! Ihr seid verheiratet.`, fx: { stats: { happiness: 12 } } });
      merke(state, { von: null, emoji: '💍', text: tr`Geheiratet` });
      openScene(state, content, rng, 'hochzeit', { personId: MITSPIELER });
      return tr`Du heiratest ${n}. Und jetzt wird geplant!`;
    case 'urlaub':
      addStat(state, 'happiness', 8);
      addStat(state, 'health', 3);
      naeher(state, 10);
      schicke(d, { art: 'text', id, text: tr`🏝️ Ihr wart zusammen weg. {name} hat Sand im Koffer und neun Fotos von dir beim Schlafen.`, fx: { stats: { happiness: 8, health: 3 } } });
      return tr`Zwei Wochen mit ${n}, eine Sonnenliege, kein einziger Plan.`;
    case 'kind': {
      const text = kind(state, content, rng);
      naeher(state, 6);
      return text;
    }
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// Post auspacken: aus Taten werden Fragen

const waehle = (state: GameState, key: string, list: DuellAntwort[], n: number, zweig?: (a: DuellAntwort) => string): number[] =>
  pickPool(state, key, list.flatMap((a, i) => ((a.ab ?? 0) > jahr(state) ? [] : [{ i, neu: true, ...(zweig ? { zweig: zweig(a) } : {}) }])), n, 0);

const poolId = (f: Post): string => (f.art === 'bitte' ? 'bitte' : f.offen ? aktion(f.id).art : 'anonym');

registerZustellung({
  handlers: lifeEffectHandlers,
  frage: (state, post) => {
    if (post.art === 'duell') return { ...post, wahl: ['t0', 't1', 't2', 'nein'] };
    if (post.art === 'antrag') return { ...post, wahl: waehle(state, `d:${post.id}`, ANTRAEGE.find((a) => a.id === post.id)!.antworten, SHOWN, (a) => (a.ja ? 'ja' : 'nein')).map((i) => `s${i}`) };
    if (post.art === 'bitte') return { ...post, wahl: waehle(state, 'd:bitte', pool('bitte'), SHOWN, (a) => (a.anteil ? 'ja' : 'nein')).map((i) => `p${i}`) };
    const eigene = waehle(state, `d:${post.id}`, aktion(post.id).antworten, post.offen ? 2 : 1).map((i) => `s${i}`);
    const rest = waehle(state, `d:pool_${poolId(post)}`, pool(poolId(post)), post.offen ? SHOWN - eigene.length : 1).map((i) => `p${i}`);
    return { ...post, wahl: post.offen ? [...eigene, ...rest] : ['schuld', 'forschen', ...eigene, ...rest] };
  },
  // Etwa jeder achte Zug bringt Ärger, mit dem der Mitspieler nichts zu tun hat.
  fremdes: (state, rng) => {
    if (!rng.chance(0.13)) return null;
    const d = duell(state);
    const b = d.brief[d.ich];
    const { age } = state.character;
    const list = DUELL_AKTIONEN.filter((a) => a.zufall && age >= a.ab && age <= (a.bis ?? 200) && jahr(state) >= (a.jahr ?? 0) && passt(d, a, b) && !hasFlag(state, 'inHaft'));
    return list.length ? { art: 'tat', id: rng.pick(list).id, fremd: true } : null;
  },
});

const antwortZu = (f: Frage, key: string): DuellAntwort | undefined => {
  const i = Number(key.slice(1));
  if (key.startsWith('p')) return pool(poolId(f))[i];
  if (!/^s\d/.test(key)) return undefined;
  return f.art === 'antrag' ? ANTRAEGE.find((a) => a.id === f.id)?.antworten[i] : aktion(f.id).antworten[i];
};
const chanceDer = (state: GameState, a: DuellAntwort): number | undefined =>
  a.probe ? clamp(0.5 + (state.character.stats[a.probe.stat] - a.probe.min) / 50, 0.08, 0.92) : a.chance;
const forschChance = (state: GameState) => clamp(0.3 + state.character.stats.smarts / 180, 0.2, 0.85);

export interface DuellPrompt { title: string; text: string; emoji: string; options: { label: string; chance?: number; hint?: string }[] }

/** Die nächste offene Frage vom Mitspieler. */
export function duellFrage(state: GameState): DuellPrompt | null {
  const d = peekDuell(state);
  const f = d?.fragen[0];
  if (!d || !f || d.schirm) return null;
  const n = gegner(d).firstName;
  if (f.art === 'duell') {
    const w = WETTKAEMPFE.find((x) => x.id === f.id)!;
    return {
      title: w.name, emoji: w.emoji,
      text: f.eur ? tr`${n} fordert dich heraus. Es geht um ${euro(state, f.eur)}. Die Taktik steht schon fest, aber ${n} verrät sie nicht.` : tr`${n} fordert dich heraus, um die Ehre. Die Taktik steht schon fest, aber ${n} verrät sie nicht.`,
      options: [...w.taktik.map((t, i) => ({ label: t, hint: tr`schlägt „${w.taktik[(i + 1) % 3]}“` })), { label: tr`🐔 Kneifen` }],
    };
  }
  const options = f.wahl.map((key) => {
    if (key === 'schuld') return { label: tr`📣 ${n} beschuldigen`, hint: tr`Stimmt es nicht, wird es peinlich` };
    if (key === 'forschen') return { label: tr`🔍 Nachforschen, wer es war`, chance: percent(forschChance(state)), hint: tr`Hängt an ${STAT_NAME.smarts}` };
    const a = antwortZu(f, key)!;
    const c = chanceDer(state, a);
    return { label: sag(state, a.label), ...(c === undefined ? {} : { chance: percent(c) }), ...(a.probe ? { hint: tr`Hängt an ${STAT_NAME[a.probe.stat]}` } : {}) };
  });
  if (f.art === 'antrag') {
    const a = ANTRAEGE.find((x) => x.id === f.id)!;
    return { title: tr`${n} fragt dich etwas`, emoji: a.emoji, text: sag(state, a.text), options };
  }
  if (f.art === 'bitte') return { title: tr`${n} braucht Geld`, emoji: '🪙', text: tr`${n} steht vor dir, schaut auf den Boden und fragt nach ${euro(state, f.eur ?? 0)}.`, options };
  const a = aktion(f.id);
  return {
    title: a.art === 'nett' ? tr`Von ${n}` : f.offen ? tr`Das war ${n}` : tr`Wer war das?`,
    emoji: a.emoji,
    text: sag(state, mitWer(a.text, f.offen ? n : undefined)).replaceAll('{betrag}', euro(state, Math.abs(f.eur ?? 0))),
    options,
  };
}

/** {wer} durch den Namen ersetzen, ohne Namen durch „Jemand“, mitten im Satz klein. */
const mitWer = (text: string, name?: string): string =>
  text.replace(/(^|[.!?] )?\{wer\}/g, (_m, davor: string | undefined) => (davor === undefined ? name ?? tr`jemand` : davor + (name ?? tr`Jemand`)));

const ECHO = {
  nett: [tr`{name} hat sich über deine Hilfe gefreut.`, tr`{name} hat Danke gesagt. Zweimal.`, tr`{name} erzählt überall, wie nett du bist.`],
  fies: [tr`{name} hat deine Gemeinheit weggesteckt und lächelt seitdem komisch.`, tr`{name} hat sich deinen Namen notiert.`, tr`{name} nimmt dir das übel, sagt aber nichts. Das ist das Schlimmste.`],
};

function reagieren(state: GameState, content: LifeContent, rng: Rng, a: DuellAntwort): { text: string; ok: boolean } {
  const c = chanceDer(state, a);
  const ok = c === undefined || rng.chance(c);
  applyEffects(state, ok ? a.ich : a.ichFail, rng, lifeEffectHandlers(content));
  if (a.naehe && ok) naeher(state, a.naehe);
  return { text: sag(state, ok ? a.text : a.textFail ?? a.text), ok };
}

function loesen(state: GameState, content: LifeContent, rng: Rng, f: Frage, key: string): string {
  const d = duell(state);
  const b = gegner(d);
  const n = b.firstName;
  if (f.art === 'duell') {
    if (key !== 'nein') return austragen(state, rng, f, Number(key.slice(1)));
    addStat(state, 'happiness', -3);
    punkte(d, drueben(d), 5);
    schicke(d, { art: 'text', id: f.id, text: tr`🐔 {name} hat gekniffen. Das zählt als halber Sieg.`, fx: { stats: { happiness: 2 } } });
    return tr`🐔 Du kneifst. ${n} gackert leise.`;
  }
  const a = antwortZu(f, key);
  if (f.art === 'antrag') {
    const { text } = reagieren(state, content, rng, a!);
    const { emoji } = ANTRAEGE.find((x) => x.id === f.id)!;
    if (a!.ja) return `${emoji} ${text} ${annehmen(state, content, rng, f.id)}`;
    naeher(state, a!.naehe ? 0 : -6);
    schicke(d, { art: 'text', id: f.id, text: `${emoji} ${a!.sag ?? tr`{name} hat Nein gesagt.`}`, fx: a!.du ?? { stats: { happiness: -5 } } });
    return `${emoji} ${text}`;
  }
  if (f.art === 'bitte') {
    const { text } = reagieren(state, content, rng, a!);
    const eur = Math.floor(Math.min((f.eur ?? 0) * (a!.anteil ?? 0), Math.max(0, state.character.money / kurs(state))));
    if (eur >= 1) {
      zahle(state, -eur);
      if (a!.leihe) d.schuld[drueben(d)] += eur;
      else punkte(d, seite(d), 10);
    }
    naeher(state, eur >= 1 ? 8 : -5);
    schicke(d, { art: 'text', id: 'bitte', eur, text: eur >= 1 ? a!.sag ?? tr`🪙 {name} hat dir Geld gegeben.` : (a!.anteil ? tr`🪙 {name} wollte dir helfen, ist aber selbst blank.` : a!.sag ?? tr`🪙 {name} gibt dir nichts.`), ...(a!.du ? { fx: a!.du } : {}) });
    return eur >= 1 ? tr`${text} Das macht ${euro(state, eur)}.` : text;
  }

  // Eine Tat: Sie wirkt jetzt, danach zählt die Antwort.
  const t = aktion(f.id);
  const fx = lifeEffectHandlers(content);
  applyEffects(state, t.wirkung, rng, fx);
  applyEffects(state, f.fx, rng, fx);
  if (f.eur) zahle(state, f.eur);
  if (f.offen) naeher(state, t.art === 'nett' ? 9 : -11);
  if (key === 'schuld' || key === 'forschen') {
    const mich = !f.fremd;
    if (key === 'forschen' && !rng.chance(forschChance(state))) return tr`🔍 Du befragst die halbe Straße. Alle haben etwas gesehen, aber jeder etwas anderes.`;
    if (mich) {
      const eur = Math.max(20, Math.min(2000, Math.round(Math.max(0, b.geld) * 0.04)));
      naeher(state, -9);
      punkte(d, seite(d), 15);
      const c = [...d.chronik].reverse().find((x) => x.geheim && x.emoji === t.emoji);
      if (c) delete c.geheim;
      zahle(state, eur);
      schicke(d, { art: 'text', id: f.id, eur: -eur, fx: { stats: { happiness: -4 } }, text: tr`${t.emoji} Aufgeflogen: {name} hat herausgefunden, dass du es warst (${t.name}). Das kostet dich Schadenersatz.` });
      return key === 'schuld' ? tr`📣 Volltreffer. ${n} wird rot, stottert und zahlt ${euro(state, eur)} Schadenersatz.` : tr`🔍 Alle Spuren führen zu ${n}. Du bekommst ${euro(state, eur)} Schadenersatz.`;
    }
    if (key === 'forschen') {
      addStat(state, 'happiness', 2);
      punkte(d, seite(d), 5);
      return tr`🔍 Fall gelöst: Es war ein Typ aus der Nachbarstraße. ${n} hat ausnahmsweise nichts damit zu tun.`;
    }
    addStat(state, 'happiness', -4);
    naeher(state, -12);
    punkte(d, seite(d), -10);
    punkte(d, drueben(d), 10);
    schicke(d, { art: 'text', id: f.id, text: tr`📣 {name} hat dich vor allen Leuten beschuldigt: ${t.name}. Dabei warst du es diesmal wirklich nicht. Die Entschuldigung war sehr klein.`, fx: { stats: { happiness: 3 } } });
    return tr`📣 ${n} hat ein Alibi und drei Zeugen. Du entschuldigst dich, sehr leise. Es war jemand ganz anderes.`;
  }
  const { text, ok } = reagieren(state, content, rng, a!);
  if (f.offen) {
    const eigen = ok && a!.sag;
    schicke(d, { art: 'text', id: f.id, text: `${t.emoji} ${eigen ? a!.sag : rng.pick(ECHO[t.art])}`, ...(ok && a!.du ? { fx: a!.du } : {}) });
  }
  return `${t.emoji} ${text}`;
}

export function beantworteDuell(state: GameState, content: LifeContent, index: number): Erg {
  const next = clone(state);
  const d = duell(next);
  const f = d.fragen.shift();
  // Wirkungen auf „die beteiligte Person“ meinen hier den eigenen Partner, nicht jemanden aus einem früheren Ereignis.
  const vorher = next.subjectId;
  delete next.subjectId;
  const key = f?.wahl[index];
  if (!f || !key) return { state, text: '' };
  const text = withRng(next, (rng) => loesen(next, content, rng, f, key));
  if (vorher !== undefined) next.subjectId = vorher;
  spiegeln(next);
  log(next, text);
  return { state: next, text };
}

// ---------------------------------------------------------------------------
// Geisterstunde: Wer tot ist, darf alle paar Jahre einmal spuken

const PAUSE = 5;

export function geistWartet(state: GameState): boolean {
  const d = peekDuell(state);
  return !!d && state.character.alive && !gegner(d).alive && d.geistAb !== undefined && state.character.age >= d.geistAb && (d.ende === null || state.character.age < d.ende);
}

export function geistRufen(state: GameState): GameState {
  const next = clone(state);
  const d = duell(next);
  d.geistWahl = pickPool(next, 'd:geist', GEISTER.map((_, i) => ({ i, neu: true })), SHOWN, 0);
  d.geistAb = next.character.age + PAUSE;
  d.schirm = 'geist';
  return next;
}

export const geistTaten = (state: GameState): Geist[] => (duell(state).geistWahl ?? []).map((i) => GEISTER[i]);

export function spuken(state: GameState, content: LifeContent, index: number): GameState {
  const next = clone(state);
  const d = duell(next);
  const g = geistTaten(next)[index];
  if (!g) return state;
  withRng(next, (rng) => applyEffects(next, g.wirkung, rng, lifeEffectHandlers(content)));
  const zeile = `${g.emoji} ${sag(next, g.text)}`;
  log(next, zeile);
  merke(next, { von: drueben(d), emoji: g.emoji, text: sag(next, g.name) });
  punkte(d, drueben(d), 8);
  d.neues = [zeile];
  delete d.geistWahl;
  d.schirm = 'zurueck';
  return next;
}

// ---------------------------------------------------------------------------
// Beiträge zu anderen Modulen

/** Der Mitspieler hat eigene Knöpfe (DuellSection), die üblichen Aktionen gelten für ihn nicht. */
registerInteractions({ only: (_state, p) => !!p.spieler, options: () => [], run: () => ({ success: false, text: '' }) });

/** true = läuft gerade, sonst wie es zwischen den beiden steht. */
registerCheck('duell', (c, was: true | 'ehe' | 'ex' | 'freunde' | 'feinde' | 'kind') => {
  const d = peekDuell(c.state);
  if (!d) return false;
  return was === true ? true : was === 'freunde' ? d.naehe >= 70 : was === 'feinde' ? d.naehe <= -60 : was === 'kind' ? d.kinder > 0 : d.band === was;
});
registerMetric('duellSiege', (c) => { const d = peekDuell(c.state); return d ? d.siege[d.ich] : 0; });
registerMetric('duellStreiche', (c) => { const d = peekDuell(c.state); return d ? d.chronik.filter((x) => x.geheim && x.von === d.ich).length : 0; });
registerMetric('duellPunkte', (c) => { const d = peekDuell(c.state); return d ? d.punkte[d.ich] : 0; });

/** Punkte aus dem Duell selbst, 0 bis 200: Die ersten zählen am meisten. */
export const duellTeil = (p: number): number => Math.round(200 * (1 - Math.exp(-p / 260)));
