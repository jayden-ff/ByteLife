/*
 * Freunde, Ex und Bekannte leben weiter: Lage (Karriere, Pleite, Haft …), Liebe, Kinder und Neuigkeiten. Wer zu lange
 * nichts hört, verliert den Kontakt (life.frueher). Alle paar Jahre taucht jemand wieder auf, mit einer Bitte, einem
 * Angebot oder einer Rechnung (events-wiedersehen.json). Lagen und Sätze stehen in content/de/schicksal.json.
 * Alles würfelt mit einem eigenen Rng aus Seed und Alter, damit der übrige Seed-Zufall gleich bleibt.
 */
import { checkConditions, clampStat, deathChance, inRange, Rng, type Conditions, type GameState, type Range } from '../core';
import raw from '../content/de/schicksal.json';
import eventsRaw from '../content/de/events-wiedersehen.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { genderTitle } from './gender';
import { registerTextWords, registerYearHook } from './hooks';
import { addPerson, BACK_BOND, formatLifeText, freeFirstNames, isLost, joinCircle, localNames, loseTouch, people, personAge, personById, playerGender, randomOccupation, registerInteractions, remember, type Gender, type Interaction, type Person, type Role } from './people';
import { lifeConditionHandlers, registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, formatMoney, hash, jahre, life, log, setFlag } from './util';
import { world } from './world';

/** Eine Lebenslage. geht: Chance im Jahr, dass sie endet. nach: wohin, mit Gewicht. */
export interface Lage {
  id: string;
  emoji: string;
  name: string;
  geht: number;
  nach: Record<string, number>;
  minAge?: number;
  sector?: string;
  titel?: string[];
  /** Neuigkeit, wenn sie beginnt. */
  news: string[];
  /** Stand der Dinge: beim Nachforschen und am Lebensende. */
  heute: string[];
}
const LAGEN = (localize(raw) as unknown as { lagen: Lage[] }).lagen;
const lageOf = (id: string | undefined): Lage => LAGEN.find((x) => x.id === id) ?? LAGEN[0];

export interface FateData {
  lage?: string;
  /** Beruf, zu dem die Person zurückkehrt, wenn die Lage vorbei ist. */
  beruf?: { occupation?: string; sector?: string };
  liebe?: { firstName: string; gender: Gender; since: number; ehe?: boolean };
  kinder?: number;
  /** Alter der Figur beim letzten Kontakt und die Lage, von der sie weiß. */
  gesehen?: number;
  bekannt?: string;
  /** Alter der Figur beim letzten Wiedersehen. */
  wieder?: number;
  weg?: 'verloren' | 'bruch';
  /** Was offen ist: Dank, Groll, geliehenes Geld in Euro. */
  gut?: number;
  boese?: number;
  schuld?: number;
  schuldSeit?: number;
  news?: { age: number; text: string }[];
}

const CIRCLE: Role[] = ['freund', 'ex', 'bekannt'];
const MAX_LOST = 18;
/** So viele Jahre Funkstille braucht ein Wiedersehen, wenn das Ereignis nichts anderes sagt. */
const SILENCE = 4;

const peek = (state: GameState) => state.extra.life as LifeData | undefined;
const frueher = (state: GameState): Person[] => peek(state)?.frueher ?? [];
const follows = (p: Person) => !p.temp && !p.spieler && CIRCLE.includes(p.role) && p.schule?.platz !== 'lehrer';
const say = (state: GameState, p: Person, text: string) => formatLifeText({ ...state, subjectId: p.id }, text);

/** Jahre seit dem letzten Kontakt. */
function silence(state: GameState, p: Person, age = state.character.age): number {
  const f = p.fate;
  if (!isLost(state, p) && p.role !== 'ex' && p.bond >= BACK_BOND) return 0;
  const last = f?.gesehen ?? p.splitAge ?? Math.max(p.sinceAge, age - 5);
  return Math.max(0, age - Math.max(last, f?.wieder !== undefined && f.wieder < age ? f.wieder : 0));
}

/** Geliehenes Geld mit 4 % Zinsen im Jahr, in der Währung vor Ort. */
export function debtTo(state: GameState, p: Person): number {
  const f = p.fate;
  if (!f?.schuld) return 0;
  return world.localPrice(state, Math.round((f.schuld * 1.04 ** Math.max(0, state.character.age - (f.schuldSeit ?? state.character.age))) / 10) * 10);
}

function setLage(p: Person, id: string, rng: Rng) {
  const f = (p.fate ??= {});
  const lage = lageOf(id);
  if (lageOf(f.lage).id === 'normal') f.beruf = { occupation: p.occupation, sector: p.sector };
  f.lage = lage.id;
  if (lage.id === 'normal') {
    p.occupation = f.beruf?.occupation;
    p.sector = f.beruf?.sector;
  } else if (lage.titel) {
    p.occupation = genderTitle(rng.pick(lage.titel), p.gender);
    if (lage.sector) p.sector = lage.sector;
    else delete p.sector;
  }
  if (!p.occupation) delete p.occupation;
  if (!p.sector) delete p.sector;
}

interface Line { weight: number; text: string }

/** Ein Jahr im Leben einer anderen Person. */
function yearFate(state: GameState, content: LifeContent, rng: Rng, p: Person, age: number, lines: Line[]) {
  const pAge = age + p.ageOffset;
  const f = (p.fate ??= {});
  f.gesehen ??= p.role === 'ex' ? p.splitAge ?? p.sinceAge : Math.max(p.sinceAge, age - 5);
  const lost = isLost(state, p);
  if (!lost && p.bond >= BACK_BOND) f.gesehen = age;
  if (!p.occupation && pAge >= 22 && !p.schule && !f.lage) Object.assign(p, randomJob(content, rng, p, pAge));
  const hears = !lost && (p.bond >= BACK_BOND || (p.role === 'ex' && rng.chance(0.5)));
  const tell = (weight: number, text: string) => {
    if (!hears) return;
    f.news = [...(f.news ?? []), { age, text }].slice(-5);
    f.bekannt = lageOf(f.lage).id;
    lines.push({ weight: weight + (p.role === 'ex' ? 1 : p.bond / 60), text });
  };

  const now = lageOf(f.lage);
  if (rng.chance(now.geht * (pAge > 70 ? 0.4 : 1))) {
    const next = Object.entries(now.nach).filter(([id]) => pAge >= (lageOf(id).minAge ?? 0));
    const id = next[rng.weightedIndex(next.map(([k, w]) => (k === 'krank' && pAge > 50 ? w * 3 : w)))]?.[0];
    if (id) {
      setLage(p, id, rng);
      const lage = lageOf(id);
      tell(2, `${lage.emoji} ${say(state, p, rng.pick(lage.news))}`);
    }
  }

  const n = p.firstName;
  const love = f.liebe;
  if (!love) {
    if (pAge < 20 || pAge > 60 || !rng.chance(pAge < 42 ? 0.13 : 0.06)) return;
    const gender: Gender = rng.chance(0.1) ? p.gender : p.gender === 'f' ? 'm' : 'f';
    const names = localNames(state);
    const pool = gender === 'f' ? names?.female ?? content.names.firstNames.female : names?.male ?? content.names.firstNames.male;
    f.liebe = { firstName: rng.pick(freeFirstNames(state, pool)), gender, since: age };
    tell(p.role === 'ex' ? 1.5 : 0, p.role === 'ex' ? tr`💞 ${n} ist jetzt mit ${f.liebe.firstName} zusammen. Auf dem Foto sehen beide sehr ausgeschlafen aus.` : rng.pick([tr`💞 ${n} hat jemanden kennengelernt: ${f.liebe.firstName}.`, tr`💞 ${n} bringt ${f.liebe.firstName} mit zum Essen. ${f.liebe.firstName} isst deine Portion mit.`, tr`💞 ${n} und ${f.liebe.firstName} sind ein Paar. Sie haben schon eine gemeinsame Pfanne.`]));
    return;
  }
  const m = love.firstName;
  if (rng.chance(love.ehe ? 0.025 : 0.08)) {
    delete f.liebe;
    tell(1, love.ehe ? tr`💔 ${n} und ${m} lassen sich scheiden. Es geht vor allem um den Hund.` : tr`💔 ${n} und ${m} haben sich getrennt.`);
  } else if (!love.ehe && age - love.since >= 2 && rng.chance(0.2)) {
    love.ehe = true;
    tell(1.5, p.role === 'ex' ? tr`💒 ${n} heiratet ${m}. Du erfährst es über drei Ecken und tust, als wüsstest du es längst.` : rng.pick([tr`💒 ${n} und ${m} heiraten. Du darfst die Torte tragen, zwei Meter weit.`, tr`💒 ${n} und ${m} haben geheiratet. Den Brautstrauß fängt der Fotograf.`, tr`💒 Hochzeit von ${n} und ${m}. Dein Tisch ist der mit den Cousins, die Zaubertricks können.`]));
  } else if (pAge >= 23 && pAge <= 43 && (f.kinder ?? 0) < 3 && rng.chance(0.13)) {
    f.kinder = (f.kinder ?? 0) + 1;
    tell(0.5, f.kinder === 1 ? tr`🍼 ${n} und ${m} haben ein Baby bekommen.` : tr`🍼 Bei ${n} und ${m} ist Kind Nummer ${f.kinder} da.`);
  }
}

function randomJob(content: LifeContent, rng: Rng, p: Person, age: number): { sector: string; occupation: string } {
  const job = randomOccupation(content, rng, age);
  return { ...job, occupation: genderTitle(job.occupation, p.gender) };
}

// ---------------------------------------------------------------------------
// Bedingung, Effekt und Platzhalter

export interface FateSpec {
  lage?: string | string[];
  rolle?: Role | Role[];
  /** Jahre seit dem letzten Kontakt. nah: Das Ereignis passt auch ohne Funkstille. */
  jahre?: Range;
  nah?: boolean;
  gut?: Range;
  boese?: Range;
  /** Offene Schulden der Figur bei der Person (Euro ohne Zinsen). */
  schuld?: Range;
  liebe?: boolean | 'ehe';
  kinder?: Range;
  tot?: boolean;
  bond?: Range;
  /** Ex, die nach der Trennung ein Kind der Figur bekommen haben kann, ohne dass die Figur es weiß. */
  ueberraschung?: boolean;
}

function matches(state: GameState, p: Person, s: FateSpec, age = state.character.age): boolean {
  const f = p.fate ?? {};
  if (p.alive === !!s.tot || (s.tot && age - (p.diedAge ?? 0) > 3)) return false;
  if (s.lage && ![s.lage].flat().includes(lageOf(f.lage).id)) return false;
  if (s.rolle && ![s.rolle].flat().includes(p.role)) return false;
  if (!s.nah && !s.tot && !inRange(silence(state, p, age), s.jahre ?? { min: SILENCE })) return false;
  if (!inRange(f.gut ?? 0, s.gut) || !inRange(f.boese ?? 0, s.boese) || !inRange(f.schuld ?? 0, s.schuld) || !inRange(f.kinder ?? 0, s.kinder) || !inRange(p.bond, s.bond)) return false;
  if (s.liebe !== undefined && (s.liebe === 'ehe' ? !f.liebe?.ehe : !!f.liebe !== s.liebe)) return false;
  if (s.ueberraschung) {
    const years = p.splitAge === undefined ? -1 : age - p.splitAge;
    const herAge = age + p.ageOffset - years;
    if (p.role !== 'ex' || playerGender(state) !== 'm' || p.gender !== 'f' || years < 4 || years > 15 || herAge < 18 || herAge > 42 || age - years < 18) return false;
    if (people(state).list.some((k) => k.role === 'kind' && k.otherParentId === p.id)) return false;
  }
  return true;
}

registerLifeCondition('schicksal', (s, v) => {
  const p = personById(s, s.subjectId);
  return !!p && matches(s, p, v as FateSpec);
});

/** Wirkt auf die beteiligte Person: { lage, gut, boese, zahlt: Anteil der Schulden, liebe: "weg" | "ehe", weg: "bruch" | "ganz", kind: true }. */
registerLifeEffect('schicksal', (content) => (s, v, rng) => {
  const p = personById(s, s.subjectId);
  if (!p) return;
  const fx = v as { lage?: string; gut?: number; boese?: number; zahlt?: number; liebe?: 'weg' | 'ehe'; weg?: 'bruch' | 'ganz'; kind?: boolean };
  const f = (p.fate ??= {});
  if (fx.lage) {
    setLage(p, fx.lage, rng);
    f.bekannt = lageOf(fx.lage).id;
  }
  remember(s, p, { gut: fx.gut, boese: fx.boese });
  if (fx.zahlt !== undefined) {
    s.character.money -= Math.round(debtTo(s, p) * fx.zahlt);
    if (fx.zahlt >= 1 && s.character.age - (f.schuldSeit ?? s.character.age) >= 8) setFlag(s, 'alte_schuld', true);
    delete f.schuld;
    delete f.schuldSeit;
  }
  if (fx.liebe === 'ehe' && f.liebe) f.liebe.ehe = true;
  if (fx.liebe === 'weg') delete f.liebe;
  if (fx.kind) lateChild(s, content, rng, p);
  if (fx.weg && isLost(s, p)) f.weg = 'bruch';
  else if (fx.weg) loseTouch(s, p, 'bruch');
  if (fx.weg === 'ganz') life(s).frueher = frueher(s).filter((x) => x !== p);
});

/** Ein Kind, von dem die Figur bisher nichts wusste. Es lebt beim anderen Elternteil. */
function lateChild(state: GameState, content: LifeContent, rng: Rng, other: Person) {
  const age = state.character.age;
  const old = clamp(age - (other.splitAge ?? age), 0, 17);
  const kid = addPerson(state, content, rng, { role: 'kind', age: old, origin: 'familie', lastName: other.lastName, bond: rng.int(30, 50) });
  kid.otherParentId = other.id;
  kid.custody = 'ex';
  setFlag(state, 'elternteil', true);
  setFlag(state, 'spaetes_kind', true);
  log(state, tr`👶 Du hast ein Kind: ${kid.firstName}, ${jahre(old)} alt. ${kid.firstName} mustert dich und fragt, ob du Pfannkuchen kannst.`);
}

/** {jahre} „12 Jahre“, {jahren} „12 Jahren“, {schuld} Schulden mit Zinsen, {neueliebe} Name, {lage} Lebenslage der Person. */
registerTextWords((state): Record<string, string> => {
  const p = peek(state) && personById(state, state.subjectId);
  if (!p) return {};
  const n = Math.max(1, silence(state, p));
  return {
    jahre: jahre(n),
    jahren: n === 1 ? tr`einem Jahr` : tr`${n} Jahren`,
    schuld: formatMoney(debtTo(state, p), state),
    neueliebe: p.fate?.liebe?.firstName ?? tr`jemand Neues`,
    lage: lageOf(p.fate?.lage).name,
  };
});

// ---------------------------------------------------------------------------
// Jahreslauf

interface RawEvent { id: string; conditions?: Conditions & { schicksal?: FateSpec } }
const REUNIONS = (eventsRaw as unknown as { events: RawEvent[] }).events;

/** Alle paar Jahre taucht jemand wieder auf. Ungesehene Ereignisse zuerst, besondere Lagen und offene Rechnungen öfter. */
function planReunion(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const l = life(state);
  const gap = age - Math.max(l.wiedersehen ?? 0, 18);
  if (age < 22 || state.scheduled?.some((x) => x.eventId.startsWith('wied_')) || !rng.chance(clamp((gap - 2) * 0.1, 0, 0.45))) return;
  const handlers = lifeConditionHandlers(content);
  const ch = { ...state.character, age };
  const options: { p: Person; e: RawEvent; w: number }[] = [];
  for (const p of [...people(state).list, ...frueher(state)].filter((x) => follows(x) && age + x.ageOffset >= 18 && age - (x.fate?.wieder ?? -99) >= 5)) {
    const probe: GameState = { ...state, character: ch, subjectId: p.id };
    const f = p.fate ?? {};
    const open = (f.gut ?? 0) + (f.boese ?? 0) + (f.schuld ? 1 : 0);
    for (const e of REUNIONS) {
      const seen = state.eventAges?.[e.id];
      if (seen !== undefined && age - seen < 15) continue;
      if (!checkConditions(e.conditions, ch, { state: probe, handlers })) continue;
      const s = e.conditions?.schicksal ?? {};
      const special = s.lage || s.gut || s.boese || s.schuld || s.tot || s.ueberraschung;
      options.push({ p, e, w: (seen === undefined ? 1 : 0.1) * (special ? 3 : 1) * (p.role === 'ex' ? 1.4 : 1) * (1 + Math.min(2, open)) });
    }
  }
  if (!options.length) return;
  const { p, e } = options[rng.weightedIndex(options.map((x) => x.w))];
  (state.scheduled ??= []).push({ eventId: e.id, atAge: age, subjectId: p.id });
  l.wiedersehen = age;
  if (!p.alive && isLost(state, p)) joinCircle(state, p);
  p.fate = { ...p.fate, wieder: age, bekannt: lageOf(p.fate?.lage).id };
}

registerYearHook((state, content, _rng, age) => {
  const l = life(state);
  const rng = new Rng(hash(`${state.seed}:schicksal:${age}`));
  const lines: Line[] = [];
  for (const p of [...people(state).list, ...frueher(state)]) {
    const pAge = age + p.ageOffset;
    if (!p.alive || !follows(p) || pAge < 18) continue;
    // Wer keinen Kontakt mehr hat, altert und stirbt trotzdem. Man erfährt es oft erst am Ende.
    if (isLost(state, p) && rng.chance(deathChance(pAge, 65) + (p.fate?.lage === 'krank' ? 0.06 : 0))) {
      p.alive = false;
      p.diedAge = age;
      continue;
    }
    yearFate(state, content, rng, p, age, lines);
  }
  // Freundschaften ohne Pflege enden leise.
  if (age >= 16) {
    for (const p of [...people(state).list]) {
      if (!p.alive || !follows(p) || p.role === 'ex' || p.bond > 8 || age - p.sinceAge < 4 || !rng.chance(0.35)) continue;
      if (p.role === 'freund') lines.push({ weight: 1.2, text: rng.pick([tr`🕰️ Von ${p.firstName} hörst du nichts mehr. Kein Streit, nur Alltag.`, tr`🕰️ „Wir müssen uns unbedingt mal wieder sehen“, schreibt ${p.firstName}. Es ist die letzte Nachricht.`, tr`🕰️ Du und ${p.firstName}, ihr gratuliert euch nicht einmal mehr zum Geburtstag.`]) });
      loseTouch(state, p, 'verloren');
      p.fate!.gesehen = age - 1;
    }
  }
  while (frueher(state).length > MAX_LOST) {
    const drop = frueher(state).find((p) => p.role === 'bekannt') ?? frueher(state)[0];
    l.frueher = frueher(state).filter((p) => p !== drop);
  }
  // Höchstens eine Neuigkeit im Jahr, sonst geht das eigene Leben unter.
  const top = lines.sort((a, b) => b.weight - a.weight)[0];
  if (top && rng.chance(0.7)) log(state, top.text, age);
  planReunion(state, content, rng, age);
});

// ---------------------------------------------------------------------------
// Aktionen mit Menschen von früher

const waits = (state: GameState, p: Person) => isLost(state, p) || (p.role === 'ex' && p.bond < BACK_BOND);
/** Wie gern die Person wieder von der Figur hören würde. */
const welcome = (p: Person) => clamp(0.68 + (p.fate?.gut ?? 0) * 0.12 - (p.fate?.boese ?? 0) * 0.18 - (p.fate?.weg === 'bruch' ? 0.1 : 0) - (p.role === 'ex' ? 0.12 : 0), 0.05, 0.95);

registerInteractions({
  only: (state, p) => isLost(state, p),
  options: (state, p) => {
    if (state.character.age < 14 || personAge(state, p) < 6) return [];
    const out: Interaction[] = [];
    const add = (id: string, emoji: string, label: string, extra: Partial<Interaction> = {}) => out.push({ id, emoji, label, ...extra });
    const far = waits(state, p);
    if (far && !life(state).actionsThisYear.includes(`suche:${p.id}`)) add('f_suchen', '🔎', tr`Nachforschen`);
    if (isLost(state, p)) add('f_melden', '✉️', tr`Wieder melden`, { chance: welcome(p) });
    const debt = debtTo(state, p);
    if (debt > 0) add('f_zahlen', '🧾', tr`Schulden zahlen`, { cost: debt });
    if (far && (p.fate?.boese ?? 0) >= 1) add('f_sorry', '🕊️', tr`Um Verzeihung bitten`, { chance: 0.55 });
    if (isLost(state, p)) add('f_loslassen', '🍃', tr`Für immer abhaken`);
    return out;
  },
  run: (state, _content, p, action, rng) => {
    const n = p.firstName;
    const f = (p.fate ??= {});
    const lage = lageOf(f.lage);
    const l = life(state);
    const back = (bond: number) => {
      p.bond = clampStat(Math.max(p.bond, bond));
      f.gesehen = state.character.age;
      f.bekannt = lage.id;
      if (isLost(state, p)) joinCircle(state, p);
    };
    switch (action.id) {
      case 'f_suchen':
        // Nachforschen kostet nicht die gemeinsame Aktion des Jahres.
        l.actionsThisYear = [...l.actionsThisYear.filter((a) => a !== `p:${p.id}`), `suche:${p.id}`];
        if (!p.alive) {
          l.frueher = frueher(state).filter((x) => x !== p);
          people(state).list.push(p);
          addStat(state, 'happiness', -5);
          return { success: false, text: tr`🕯️ Du findest eine Anzeige mit schwarzem Rand. ${n} ist gestorben, und du hast es nicht gewusst.` };
        }
        f.bekannt = lage.id;
        return { success: true, text: tr`🔎 Zwanzig Minuten im Netz, drei falsche Treffer, dann ein Foto. ${say(state, p, rng.pick(lage.heute))}` };
      case 'f_melden':
        if (!p.alive) return { success: false, text: tr`Deine Nachricht an ${n} bekommt keinen zweiten Haken. Auch nach Wochen nicht.` };
        if (!rng.chance(welcome(p))) {
          addStat(state, 'happiness', -2);
          return { success: false, text: (f.boese ?? 0) >= 1 ? tr`${n} liest deine Nachricht um 9:14 Uhr. Um 9:15 Uhr bist du blockiert.` : rng.pick([tr`${n} antwortet mit einem Daumen hoch. Mehr kommt nicht.`, tr`Die Nummer gehört jetzt einer Fahrschule. Sie ist sehr freundlich.`]) };
        }
        back(rng.int(32, 48));
        addStat(state, 'happiness', 4);
        return { success: true, text: tr`${n} ruft nach vier Minuten zurück. Ihr redet, bis der Akku leer ist. ${say(state, p, rng.pick(lage.heute))}` };
      case 'f_zahlen':
        if (state.character.age - (f.schuldSeit ?? state.character.age) >= 8) setFlag(state, 'alte_schuld', true);
        delete f.schuld;
        delete f.schuldSeit;
        remember(state, p, { gut: 0.5 });
        p.bond = clampStat(p.bond + 12);
        if (p.bond >= BACK_BOND) back(p.bond);
        return { success: true, text: tr`Du zahlst ${n} alles zurück, mit Zinsen und einer Karte. ${n} hatte es längst abgeschrieben. Dich zum Glück nicht.` };
      case 'f_sorry':
        if (!rng.chance(0.55)) return { success: false, text: rng.pick([tr`${n} schickt deine Entschuldigung zurück, mit Korrekturen in Rot.`, tr`${n} hört sich alles an und sagt: „Gut. Und jetzt leg bitte auf.“`]) };
        delete f.boese;
        if (f.weg) f.weg = 'verloren';
        p.bond = clampStat(p.bond + 12);
        addStat(state, 'happiness', 5);
        return { success: true, text: tr`Du sagst, was du vor Jahren hättest sagen sollen. ${n} schweigt lange. „War das so schwer?“ Ja. War es.` };
      default:
        l.frueher = frueher(state).filter((x) => x !== p);
        return { success: true, text: tr`Du löschst die Nummer von ${n}, mit Verabschiedung. Manche Türen dürfen zu bleiben.` };
    }
  },
});

// ---------------------------------------------------------------------------
// Anzeige

export interface FateView { emoji: string; lage: string; liebe?: string; news: { age: number; text: string }[]; schuld: number; gesehen?: number; weg?: 'verloren' | 'bruch' }

/** Was die Figur über die Person weiß, nicht unbedingt, was stimmt. */
export function fateView(state: GameState, p: Person): FateView | null {
  const f = p.fate;
  if (!f || !CIRCLE.includes(p.role) || personAge(state, p) < 18) return null;
  const lost = isLost(state, p);
  const lage = lageOf(f.bekannt);
  const parts = lost ? [] : [
    f.liebe ? (f.liebe.ehe ? tr`verheiratet mit ${f.liebe.firstName}` : tr`zusammen mit ${f.liebe.firstName}`) : '',
    f.kinder ? (f.kinder === 1 ? tr`1 Kind` : tr`${f.kinder} Kinder`) : '',
  ].filter(Boolean);
  return { emoji: lage.emoji, lage: lage.name, ...(parts.length ? { liebe: parts.join(' · ') } : {}), news: [...(f.news ?? [])].reverse(), schuld: debtTo(state, p), gesehen: f.gesehen, weg: lost ? f.weg : undefined };
}

/** Menschen von früher ohne Kontakt, zuletzt Verlorene zuerst. Todesfälle zeigt die Liste nicht, die Figur weiß ja nichts davon. */
export const lostPeople = (state: GameState): Person[] => frueher(state).filter((p) => personAge(state, p) >= 0).sort((a, b) => (b.fate?.gesehen ?? 0) - (a.fate?.gesehen ?? 0));

/** Lebensende: was aus jemandem wirklich geworden ist. Fest je Person, ohne Zufall. */
export function fateToday(state: GameState, p: Person): string {
  const lage = lageOf(p.fate?.lage);
  return say(state, p, lage.heute[hash(`${state.seed}:${p.id}`) % lage.heute.length]);
}

registerMetric('wiedersehen', (c) => Object.entries(c.state.eventCounts ?? {}).reduce((sum, [id, n]) => sum + (id.startsWith('wied_') ? n : 0), 0), 'count');
registerMetric('verloren', (c) => frueher(c.state).length, 'count');
