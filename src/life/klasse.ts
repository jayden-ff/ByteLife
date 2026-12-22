/*
 * Feste Schulklasse: acht Kinder aus vier Cliquen und ihre Lehrkräfte, von der Einschulung bis zum Abschluss.
 * Ein Kind mit wenig Bindung wird zur Rivalin oder zum Rivalen, eins zum Schwarm. Wer sich anfreundet, wandert in den Bekanntenkreis,
 * alle anderen bleiben hier und tauchen später mit eigenem Beruf wieder auf. Die Figur bekommt aus ihren Antworten eine Rolle
 * (Klassenclown, Streber …). Schwärmereien sind harmlos: Alle sind minderjährig, Lehrkräfte bleiben immer Lehrkräfte.
 */
import { clampStat, deathChance, type GameState, type Rng } from '../core';
import raw from '../content/de/klasse.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { genderTitle } from './gender';
import { registerClass, registerMoveHook, registerYearHook } from './hooks';
import { addPerson, joinCircle, partnerOf, people, personAge, personDies, playerGender, registerInteractions, type Interaction, type Person, type SubjectSpec } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, hasFlag, life, log, setFlag } from './util';

export interface SchoolTie {
  typ: string;
  platz?: 'rivale' | 'schwarm' | 'lehrer';
  /** Hat die Klasse verlassen (Schulwechsel, Umzug, anderes Schuljahr der Lehrkraft). */
  weg?: boolean;
}

export interface SchoolClass {
  /** Alle, die nur aus der Klasse bekannt sind. Freunde und Partner stehen in people.list und behalten `schule`. */
  list: Person[];
  seit: number;
  /** Alter beim Verlassen der Schule. */
  ende?: number;
  /** Bildungsstufe, bei der zuletzt durchgemischt wurde. */
  stufe?: string;
  /** Punkte je Rolle. */
  rolle: Record<string, number>;
  /** Zuletzt gemeldete Rolle. */
  alsRolle?: string;
  siege?: number;
}

export interface ClassRole { id: string; emoji: string; name: string; desc: string; grades?: number; happiness?: number; bond?: number }
interface Clique { id: string; emoji: string; name: string }
interface Kid { id: string; emoji: string; clique: string; name: string; line: string; spaeter: { beruf: string; sector: string }[] }
interface Teacher { id: string; emoji: string; name: string; line: string }
const DATA = localize(raw) as unknown as { cliquen: Clique[]; rollen: ClassRole[]; typen: Kid[]; lehrer: Teacher[] };
export const CLASS_ROLES = DATA.rollen;

const SIZE_PER_CLIQUE = 2;
/** Ab so vielen Punkten steht die Rolle fest. */
const ROLE_AT = 3;
/** So viele Leute kann man je Jahr in der Pause ansprechen. */
export const BREAKS = 3;
const TEACHERS = 2;

const peek = (state: GameState) => (state.extra.life as LifeData | undefined)?.klasse;
export const inClass = (state: GameState): boolean => !!peek(state) && peek(state)!.ende === undefined;
const isTeacher = (p: Person) => p.schule?.platz === 'lehrer';
const kidOf = (p: Person) => DATA.typen.find((t) => t.id === p.schule?.typ);
const cliqueOf = (p: Person) => DATA.cliquen.find((c) => c.id === kidOf(p)?.clique);

/** Alle aus der Klasse, auch wer inzwischen befreundet ist. Während der Schulzeit ohne Weggezogene. */
export function classmates(state: GameState): Person[] {
  const k = peek(state);
  if (!k) return [];
  return [...k.list, ...people(state).list.filter((p) => p.schule)].filter((p) => p.alive && (k.ende !== undefined || !p.schule!.weg));
}

export function classRole(state: GameState): ClassRole | undefined {
  const pts = peek(state)?.rolle ?? {};
  const best = DATA.rollen.filter((r) => (pts[r.id] ?? 0) >= ROLE_AT).sort((a, b) => pts[b.id] - pts[a.id])[0];
  return best;
}

/** Die Clique, in der man die meisten Freunde hat: im Schnitt mindestens 50 Bindung. */
export function classClique(state: GameState): Clique | undefined {
  const kids = classmates(state).filter((p) => !isTeacher(p));
  const avg = (c: Clique) => {
    const own = kids.filter((p) => kidOf(p)?.clique === c.id);
    return own.length ? own.reduce((s, p) => s + p.bond, 0) / own.length : 0;
  };
  const best = [...DATA.cliquen].sort((a, b) => avg(b) - avg(a))[0];
  return best && avg(best) >= 50 ? best : undefined;
}

export const breaksLeft = (state: GameState): number => Math.max(0, BREAKS - life(state).actionsThisYear.filter((a) => a === 'pause').length);

/** Zeile unter dem Namen: Typ, Clique und Platz in der Geschichte. */
export function classLine(state: GameState, p: Person): string {
  if (isTeacher(p)) return `${p.schule!.weg && inClass(state) ? tr`Frühere Lehrkraft` : tr`Lehrkraft`} · ${DATA.lehrer.find((t) => t.id === p.schule!.typ)?.name ?? ''}`;
  const parts = [kidOf(p)?.name ?? '', inClass(state) ? cliqueOf(p)?.name ?? '' : p.occupation ?? ''];
  return parts.filter(Boolean).join(' · ');
}

export function classTag(state: GameState, p: Person): string | undefined {
  if (p.role === 'partner' || p.role === 'ehepartner') return tr`💞 Mit dir zusammen`;
  if (p.role === 'freund') return tr`🤝 Befreundet`;
  if (p.schule?.platz === 'rivale') return p.gender === 'f' ? tr`⚔️ Deine Rivalin` : tr`⚔️ Dein Rivale`;
  if (p.schule?.platz === 'schwarm') return inClass(state) ? tr`💘 Dein Schwarm` : tr`💘 Dein Jugendschwarm`;
  return undefined;
}

export const classQuote = (p: Person): string => (isTeacher(p) ? DATA.lehrer.find((t) => t.id === p.schule!.typ)?.line : kidOf(p)?.line) ?? '';
export const schoolEmoji = (p: Person): string => (isTeacher(p) ? DATA.lehrer.find((t) => t.id === p.schule!.typ)?.emoji : kidOf(p)?.emoji) ?? '🎒';

/** Rolle, die eine Antwort freischaltet, für den Hinweis unter der Antwort. */
export function classRoleForChoice(conditions: unknown): ClassRole | undefined {
  const w = (conditions as { klassenrolle?: string } | undefined)?.klassenrolle;
  return w ? DATA.rollen.find((r) => r.id === w) : undefined;
}

// ---------------------------------------------------------------------------
// Aufbau und Jahreslauf

function join(state: GameState, content: LifeContent, rng: Rng, tie: SchoolTie, age: number): Person {
  const teacher = tie.platz === 'lehrer';
  const p = addPerson(state, content, rng, { role: 'bekannt', origin: 'schule', bond: teacher ? rng.int(35, 55) : rng.int(20, 50), age: teacher ? age + rng.int(22, 45) : age });
  p.ageOffset = teacher ? p.ageOffset : 0;
  p.schule = tie;
  const pd = people(state);
  pd.list = pd.list.filter((x) => x !== p);
  life(state).klasse!.list.push(p);
  return p;
}

function drawKids(state: GameState, content: LifeContent, rng: Rng, age: number, clique: string, count: number) {
  const used = new Set([...life(state).klasse!.list, ...people(state).list].filter((p) => !p.schule?.weg).map((p) => p.schule?.typ));
  const pool = DATA.typen.filter((t) => t.clique === clique && !used.has(t.id));
  for (let i = 0; i < count && pool.length; i++) join(state, content, rng, { typ: pool.splice(rng.int(0, pool.length - 1), 1)[0].id }, age);
}

function drawTeachers(state: GameState, content: LifeContent, rng: Rng, age: number, count: number) {
  const used = new Set(life(state).klasse!.list.filter((p) => !p.schule?.weg).map((p) => p.schule?.typ));
  const pool = DATA.lehrer.filter((t) => !used.has(t.id));
  for (let i = 0; i < count && pool.length; i++) join(state, content, rng, { typ: pool.splice(rng.int(0, pool.length - 1), 1)[0].id, platz: 'lehrer' }, age);
}

function found(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const l = life(state);
  const old = l.klasse;
  l.klasse = { list: old?.list ?? [], seit: old?.seit ?? age, stufe: l.stage?.id, rolle: old?.rolle ?? {}, ...(old?.alsRolle ? { alsRolle: old.alsRolle } : {}), ...(old?.siege ? { siege: old.siege } : {}) };
  for (const c of DATA.cliquen) drawKids(state, content, rng, age, c.id, SIZE_PER_CLIQUE);
  drawTeachers(state, content, rng, age, age >= 10 ? TEACHERS : 1);
  const t = [...l.klasse.list].reverse().find(isTeacher);
  if (t) log(state, tr`🎒 Deine Klasse steht fest. Vorne steht ${t.firstName} ${t.lastName}, neben dir sitzt ${l.klasse.list.find((p) => !p.schule?.weg && !isTeacher(p))?.firstName ?? '?'}.`, age);
}

/** Neue Schulform: andere Lehrkräfte, zwei gehen, zwei kommen. */
function shuffle(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const k = life(state).klasse!;
  for (const p of k.list) if (isTeacher(p)) p.schule!.weg = true;
  drawTeachers(state, content, rng, age, TEACHERS);
  const leaving = k.list.filter((p) => !p.schule!.platz && !p.schule!.weg).sort((a, b) => a.bond - b.bond).slice(0, 2);
  const names: string[] = [];
  for (const p of leaving) {
    p.schule!.weg = true;
    drawKids(state, content, rng, age, kidOf(p)?.clique ?? DATA.cliquen[0].id, 1);
    names.push(p.firstName);
  }
  if (names.length === 2) log(state, tr`🎒 Neue Schule, gemischte Klasse: ${names[0]} und ${names[1]} gehen woandershin, zwei Neue kommen dazu.`, age);
}

function cast(state: GameState, age: number) {
  const k = life(state).klasse!;
  const here = classmates(state).filter((p) => !isTeacher(p));
  // Aus Feindschaft wird manchmal Freundschaft, dann ist der Platz wieder frei.
  for (const p of here) if (p.schule!.platz === 'rivale' && p.bond >= 65) delete p.schule!.platz;
  if (age >= 8 && !here.some((p) => p.schule!.platz === 'rivale')) {
    const p = k.list.filter((x) => !x.schule!.platz && !x.schule!.weg && x.bond < 45).sort((a, b) => a.bond - b.bond)[0];
    if (p) {
      p.schule!.platz = 'rivale';
      p.bond = Math.min(p.bond, 25);
      log(state, tr`⚔️ ${p.firstName} und du, das wird nichts mehr. Ab jetzt seid ihr offiziell verfeindet.`, age);
    }
  }
  if (age >= 12 && !here.some((p) => p.schule!.platz === 'schwarm')) {
    const wanted = people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f');
    const p = k.list.filter((x) => !x.schule!.platz && !x.schule!.weg && x.gender === wanted).sort((a, b) => b.bond - a.bond)[0];
    if (p) {
      p.schule!.platz = 'schwarm';
      log(state, tr`💘 ${p.firstName} saß schon immer in deiner Klasse. Seit heute fällt es dir auf.`, age);
    }
  }
}

function finish(state: GameState, rng: Rng, age: number) {
  const k = life(state).klasse!;
  k.ende = age;
  const all = [...k.list, ...people(state).list.filter((p) => p.schule)].filter((p) => !isTeacher(p));
  for (const p of all) {
    const fate = kidOf(p)?.spaeter;
    if (!fate?.length || p.occupation) continue;
    const f = rng.pick(fate);
    p.occupation = genderTitle(f.beruf, p.gender);
    p.sector = f.sector;
  }
  const role = classRole(state);
  if (role) {
    setFlag(state, `rolle_${role.id}`, true);
    log(state, tr`🎓 Die Schulzeit ist vorbei. In Erinnerung bleibst du als: ${role.name}.`, age);
  }
}

registerYearHook((state, content, rng, age) => {
  const l = life(state);
  const school = hasFlag(state, 'inSchool') && age >= 5 && age <= 20;
  if (school && age <= 17 && (!l.klasse || l.klasse.ende !== undefined)) found(state, content, rng, age);
  const k = l.klasse;
  if (!k) return;
  for (const p of k.list) {
    if (!p.alive) continue;
    const pAge = age + p.ageOffset;
    if (rng.chance(deathChance(pAge, 65))) {
      if (p.bond >= 40) personDies(state, p, age, tr`Altersgründe`);
      else { p.alive = false; p.diedAge = age; }
      continue;
    }
    if (p.bond > 15 && !(school && isTeacher(p))) p.bond = clampStat(p.bond - rng.int(0, 2));
  }
  if (k.ende !== undefined) return;
  if (!school) return finish(state, rng, age);
  if (l.stage && l.stage.id !== k.stufe) {
    if (k.stufe && age >= 9) shuffle(state, content, rng, age);
    k.stufe = l.stage.id;
  }
  cast(state, age);
  const role = classRole(state);
  if (!role) return;
  if (role.id !== k.alsRolle) {
    k.alsRolle = role.id;
    log(state, tr`${role.emoji} In der Klasse hast du jetzt einen Ruf: ${role.name}.`, age);
  }
  if (role.grades) l.grades = clampStat(l.grades + role.grades);
  if (role.happiness) addStat(state, 'happiness', role.happiness);
  if (role.bond) for (const p of k.list) if (!p.schule!.weg) p.bond = clampStat(p.bond + role.bond);
});

// Umzug in der Schulzeit: neue Klasse, die alte bleibt eine Erinnerung.
registerMoveHook((state, move) => {
  const k = peek(state);
  if (!k || k.ende !== undefined || (move.fromCity === move.toCity && move.fromCountry === move.toCountry)) return;
  for (const p of [...k.list, ...people(state).list]) if (p.schule) { p.schule.weg = true; if (!isTeacher(p)) delete p.schule.platz; }
  k.ende = move.age;
});

// ---------------------------------------------------------------------------
// Ereignisse

registerClass({
  friend(state, rng) {
    const pool = classmates(state).filter((p) => p.role === 'bekannt' && !p.schule!.platz && peek(state)!.list.includes(p));
    const i = rng.weightedIndex(pool.map((p) => 5 + p.bond));
    const p = pool[i];
    if (!p) return undefined;
    p.role = 'freund';
    p.bond = Math.max(p.bond, rng.int(50, 70));
    joinCircle(state, p);
    return p;
  },
  subject(state, spec: SubjectSpec, rng) {
    const want = [spec.klasse!].flat();
    const list = classmates(state).filter((p) => {
      if (['ehepartner', 'partner', 'kind'].includes(p.role)) return false;
      if (spec.minBond !== undefined && p.bond < spec.minBond) return false;
      if (spec.maxBond !== undefined && p.bond > spec.maxBond) return false;
      const pAge = personAge(state, p);
      if ((spec.minAge !== undefined && pAge < spec.minAge) || (spec.maxAge !== undefined && pAge > spec.maxAge)) return false;
      return want.some((w) => (w === 'schueler' ? !isTeacher(p) : w === 'freund' ? p.role === 'freund' : w === p.schule!.platz || w === p.schule!.typ));
    });
    return list.length ? rng.pick(list).id : undefined;
  },
});

/** Punkte für eine Rolle in der Klasse: { "clown": 1 }. Zählt nur während der Schulzeit. */
registerLifeEffect('klassenrolle', () => (s, v) => {
  const k = peek(s);
  if (!k || k.ende !== undefined) return;
  for (const [id, n] of Object.entries(v as Record<string, number>)) k.rolle[id] = Math.max(0, (k.rolle[id] ?? 0) + n);
});
/** Ruf in der Klasse, auch Jahre später: Id oder Liste. */
registerLifeCondition('klassenrolle', (s, v) => [v].flat().includes(classRole(s)?.id));
/** true: gerade in der Schulklasse, "frueher": Schule vorbei. */
registerLifeCondition('klasse', (s, v) => (v === 'frueher' ? !!peek(s) && !inClass(s) : inClass(s) === Boolean(v)));
registerLifeCondition('clique', (s, v) => [v].flat().includes(classClique(s)?.id));

// ---------------------------------------------------------------------------
// Aktionen in der Pause und später

const inList = (state: GameState, p: Person) => !!p.schule && !!peek(state)?.list.some((x) => x.id === p.id);

function duelChance(state: GameState): number {
  const st = state.character.stats;
  return clamp(0.2 + (st.smarts + st.fitness) / 300, 0.15, 0.85);
}

function options(state: GameState, p: Person): Interaction[] {
  if (!inList(state, p)) return [];
  const age = state.character.age;
  if (!inClass(state)) {
    if (isTeacher(p)) return [{ id: 'k_besuch', label: tr`Besuchen`, emoji: '🍎' }];
    return [{ id: 'k_melden', label: tr`Mal wieder melden`, emoji: '📞', chance: clamp(0.25 + p.bond / 100, 0.1, 0.9) }];
  }
  if (p.schule!.weg || breaksLeft(state) === 0) return [];
  if (isTeacher(p)) {
    return [
      { id: 'k_melde', label: tr`Mitarbeiten`, emoji: '🙋' },
      { id: 'k_frech', label: tr`Widersprechen`, emoji: '🙄' },
      { id: 'k_furz', label: tr`Furzkissen auslegen`, emoji: '💨', chance: 0.6 },
    ];
  }
  const out: Interaction[] = [
    { id: 'k_pause', label: tr`Pause zusammen`, emoji: '🥪' },
    { id: 'k_witz', label: tr`Zum Lachen bringen`, emoji: '🤡', chance: 0.65 },
    { id: 'k_helfen', label: tr`Hausaufgaben erklären`, emoji: '📖' },
  ];
  if (p.schule!.platz === 'rivale') out.push({ id: 'k_duell', label: tr`Herausfordern`, emoji: '⚔️', chance: duelChance(state) });
  else out.push({ id: 'k_freund', label: tr`Freundschaft anbieten`, emoji: '🤝', chance: clamp((p.bond - 15) / 60, 0.05, 0.95) });
  if (p.schule!.platz === 'schwarm' && age >= 13 && !partnerOf(state)) out.push({ id: 'k_frage', label: tr`Zettel: ja, nein, vielleicht`, emoji: '💌', chance: clamp((p.bond - 20) / 70, 0.05, 0.9) });
  return out;
}

registerInteractions({
  only: inList,
  options,
  run(state, _content, p, action, rng) {
    const n = p.firstName;
    const k = peek(state)!;
    const points = (id: string, by = 1) => { k.rolle[id] = (k.rolle[id] ?? 0) + by; };
    const bond = (d: number) => { p.bond = clampStat(p.bond + d); };
    const hit = action.chance === undefined || rng.chance(action.chance);
    if (inClass(state)) life(state).actionsThisYear.push('pause');
    switch (action.id) {
      case 'k_pause':
        bond(rng.int(8, 14));
        addStat(state, 'happiness', 1);
        return { success: true, text: tr`Pause mit ${n}. Ihr tauscht Käsebrot gegen Geheimnisse.` };
      case 'k_witz':
        points('clown');
        bond(hit ? rng.int(10, 16) : -3);
        addStat(state, 'happiness', hit ? 3 : -1);
        return hit ? { success: true, text: tr`${n} lacht so sehr, dass Kakao aus der Nase kommt.` } : { success: false, text: tr`${n} schaut dich an. Der Witz stirbt langsam und vor Publikum.` };
      case 'k_helfen':
        points('kummer');
        bond(rng.int(7, 12));
        life(state).grades = clampStat(life(state).grades + 1);
        return { success: true, text: tr`Du erklärst ${n} die Hausaufgaben. Beim Erklären verstehst du sie selbst.` };
      case 'k_duell':
        points('sport');
        if (hit) {
          k.siege = (k.siege ?? 0) + 1;
          addStat(state, 'happiness', 5);
          bond(rng.int(2, 8));
          return { success: true, text: tr`⚔️ Du gewinnst das Duell gegen ${n}. Es ging um Kirschkerne, aber gewonnen ist gewonnen.` };
        }
        addStat(state, 'happiness', -4);
        bond(-3);
        return { success: false, text: tr`⚔️ ${n} gewinnt und lässt es sich auf ein T-Shirt drucken.` };
      case 'k_freund':
        if (!hit) { bond(-2); return { success: false, text: tr`${n} überlegt es sich noch. Seit Montag.` }; }
        p.role = 'freund';
        bond(12);
        joinCircle(state, p);
        addStat(state, 'happiness', 4);
        return { success: true, text: tr`🤝 ${n} und du, ihr seid jetzt befreundet. Es gibt einen geheimen Handschlag mit neun Schritten.` };
      case 'k_frage':
        if (!hit) { bond(-6); addStat(state, 'happiness', -6); return { success: false, text: tr`${n} kreuzt „vielleicht“ an und malt eine Schildkröte dazu. Du rätselst wochenlang.` }; }
        p.role = 'partner';
        bond(15);
        joinCircle(state, p);
        setFlag(state, 'inBeziehung', true);
        setFlag(state, 'hatte_erste_liebe', true);
        addStat(state, 'happiness', 10);
        return { success: true, text: tr`💌 ${n} kreuzt „ja“ an. Ihr geht jetzt miteinander, vor allem zur Bushaltestelle.` };
      case 'k_melde':
        points('streber');
        bond(6);
        life(state).grades = clampStat(life(state).grades + 3);
        return { success: true, text: tr`Du meldest dich, bis der Arm einschläft. ${n} ${p.lastName} ist beeindruckt.` };
      case 'k_frech':
        points('rebell');
        bond(-8);
        addStat(state, 'happiness', 3);
        return { success: true, text: tr`Du widersprichst ${n} ${p.lastName} vor der ganzen Klasse. Du hattest sogar fast recht.` };
      case 'k_furz':
        points('clown');
        bond(hit ? 2 : -8);
        addStat(state, 'happiness', hit ? 6 : -2);
        if (!hit) life(state).grades = clampStat(life(state).grades - 2);
        return hit ? { success: true, text: tr`💨 Das Furzkissen sitzt. ${n} ${p.lastName} sagt nur: „Entschuldigung.“ Die Klasse liegt am Boden.` } : { success: false, text: tr`💨 ${n} ${p.lastName} hebt das Kissen auf und lässt dich eine Stunde lang darauf sitzen.` };
      case 'k_besuch':
        bond(rng.int(8, 15));
        addStat(state, 'happiness', 5);
        return { success: true, text: tr`🍎 Du besuchst ${n} ${p.lastName}. Es gibt Tee, und deine Rechtschreibung wird noch einmal besprochen.` };
      default: // k_melden
        if (!hit) { bond(-3); return { success: false, text: tr`${n} schreibt: „Wer ist da?“ Das Gespräch endet dort.` }; }
        p.role = 'freund';
        p.bond = Math.max(50, p.bond + 10);
        joinCircle(state, p);
        addStat(state, 'happiness', 5);
        return { success: true, text: tr`📞 ${n} geht sofort ran: „Ich habe gerade an dich gedacht!“ Gelogen, aber schön.` };
    }
  },
});

registerMetric('klassenfreunde', (c) => (peek(c.state) ? people(c.state).list.filter((p) => p.schule && p.role === 'freund').length : 0), 'count');
registerMetric('klassenduelle', (c) => peek(c.state)?.siege ?? 0, 'count');
