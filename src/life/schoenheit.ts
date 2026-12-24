/*
 * Schönheits-OPs ab 18: Eingriff wählen, Klinik wählen (Hinterhof bis Promi-Klinik), Gespräch als Szene "klinik", Ergebnis
 * von traumhaft bis Pfusch. Inhalte in content/de/schoenheit.json, Zustand in life.schoenheit. Folgen: Aussehen, Gesundheit,
 * Beziehung, Presse, Akte (Pfusch) und Fahndung (neues Gesicht). Zu viel davon macht das Gesicht zur Maske (0 bis 100).
 * Ereignisse in events-schoenheit.json mit Bedingung "schoen" und Effekt "schoen".
 */
import type { GameState, Rng } from '../core';
import raw from '../content/de/schoenheit.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { world as worldState } from '../world';
import type { ActionResult } from './career';
import { changeFollowers, changeImage, peekFame, refreshFame } from './fame-state';
import { book, fameScore, registerTextWords, registerYearHook, travelBlock } from './hooks';
import { justice, wantedLevel } from './justice';
import { openLawCase } from './law';
import { partnerOf } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { openScene, registerSceneKind, registerSceneOpen, type SceneStart, type SceneState } from './scenes';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

export type OpNote = 'traum' | 'gut' | 'schief' | 'pfusch';
export type OpGroup = 'klein' | 'op' | 'extrem' | 'korrektur';
export interface OpDef {
  id: string; gruppe: OpGroup; emoji: string; name: string; desc: string;
  /** Preis in der normalen Praxis, Euro auf deutschem Niveau. */
  preis: number;
  /** Plus beim Aussehen, wenn es klappt (Mitte der Skala). */
  plus: number;
  /** So viel künstlicher wirkt das Gesicht danach. */
  maske: number;
  /** Abzug auf die Erfolgschance. */
  schwer: number;
  /** Hält so viele Jahre, ohne Angabe für immer. */
  haelt?: number;
  minAge?: number;
  gesund?: number;
  /** Nur mit diesem Flag. Klappt es, ist das Flag weg. */
  braucht?: string;
  /** Nur in diesen Kliniken. */
  nur?: string[];
  /** Flag nach einem gelungenen Eingriff. */
  setzt?: string;
  gut: string; schief: string; pfusch: string; ende?: string;
}
export interface ClinicDef {
  id: string; stufe: number; emoji: string; name: string; desc: string; faktor: number; basis: number;
  /** Anteil Pfusch unter den misslungenen Eingriffen. */
  pfusch: number;
  /** Verschwiegenheit 0 bis 1. */
  ruhe: number;
  schilder: string[]; aerzte: string[];
  /** Bewertungen im Netz, eine je Jahr. mod verschiebt die echte Chance, steht aber nirgends. */
  bewertungen: { text: string; mod: number }[];
}
interface Entry { id: string; age: number; klinik: string; note: OpNote; plus: number; maske: number; bis?: number; weg?: boolean }
export interface BeautyData {
  liste: Entry[];
  /** Wie künstlich das Gesicht wirkt, 0 bis 100. */
  maske: number;
  /** Verpfuschter Eingriff, der noch nicht korrigiert ist. */
  pfusch?: { id: string; age: number; minus: number };
  /** Öffentlich bekannt. */
  bekannt?: boolean;
  /** Alter des letzten Vorher-nachher-Bilds. */
  gezeigt?: number;
}
type NoteLines = Record<OpNote, string[]>;
const DATA = localize(raw) as unknown as { eingriffe: OpDef[]; kliniken: ClinicDef[]; partner: NoteLines; presse: NoteLines; maskeWorte: string[]; scenes: unknown[] };
export const CLINIC_SCENES = DATA.scenes;
export const OPS = DATA.eingriffe;
export const CLINICS = DATA.kliniken;
export const BEAUTY_AGE = 18;

const peek = (state: GameState) => (state.extra.life as LifeData | undefined)?.schoenheit;
const data = (state: GameState): BeautyData => (life(state).schoenheit ??= { liste: [], maske: 0 });
const opDef = (id: unknown) => OPS.find((o) => o.id === id);
const clinicDef = (id: unknown) => CLINICS.find((c) => c.id === id);
const last = (state: GameState) => peek(state)?.liste.at(-1);
const hash = (text: string) => { let n = 7; for (const c of text) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0; return n; };
const pickBy = <T,>(list: T[], key: string): T => list[hash(key) % list.length];

/** Name, Arzt und Bewertung stehen je Leben (Bewertung je Jahr) fest, ohne Zufall aus dem Seed zu ziehen. */
const placeKey = (state: GameState, c: ClinicDef) => `${c.id}:${state.character.firstName}:${life(state).city}`;
const clinicSign = (state: GameState, c: ClinicDef) => pickBy(c.schilder, placeKey(state, c));
const clinicDoctor = (state: GameState, c: ClinicDef) => pickBy(c.aerzte, `${placeKey(state, c)}:arzt`);
const review = (state: GameState, c: ClinicDef) => pickBy(c.bewertungen, `${placeKey(state, c)}:${state.character.age}`);

/** Der Korrektur-Eingriff kostet etwas mehr als das, was schiefging. */
const basePrice = (state: GameState, o: OpDef) => (o.gruppe === 'korrektur' ? 1.3 * Math.max(1500, opDef(peek(state)?.pfusch?.id)?.preis ?? 0) : o.preis);
export function opPrice(state: GameState, o: OpDef, c: ClinicDef): number {
  const v = world.localPrice(state, basePrice(state, o) * c.faktor);
  const step = v >= 10_000 ? 500 : v >= 1000 ? 50 : 10;
  return Math.max(step, Math.round(v / step) * step);
}

function baseChance(state: GameState, o: OpDef, c: ClinicDef): number {
  const { health } = state.character.stats;
  const small = o.gruppe === 'klein' ? 0.08 : 0;
  return c.basis + small - o.schwer - (peek(state)?.maske ?? 0) / 400 - (health < 40 ? 0.07 : 0) - (state.character.age >= 70 ? 0.05 : 0);
}

const slot = (o: OpDef) => (o.gruppe === 'klein' ? 'schoen:klein' : 'schoen:op');

/** undefined, wenn es überhaupt losgehen kann. */
export function beautyBlocker(state: GameState): string | undefined {
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (state.character.age < BEAUTY_AGE) return tr`Ab ${BEAUTY_AGE}.`;
  return undefined;
}

export interface OpView { def: OpDef; from: number; active: boolean; reason?: string }
export interface ClinicView { def: ClinicDef; sign: string; doctor: string; price: number; chance: number; review: string; reason?: string }
export interface BeautyView {
  blocker?: string;
  ops: OpView[];
  maske: number;
  maskeText: string;
  count: number;
  pfusch?: OpDef;
  /** Vorher-nachher-Bild möglich. */
  canShow: boolean;
}

function visible(state: GameState, o: OpDef): boolean {
  if (o.gruppe === 'korrektur') return !!peek(state)?.pfusch;
  if (o.braucht && !hasFlag(state, o.braucht)) return false;
  if (o.id === 'gesicht') return wantedLevel(state) > 0 || (life(state).justice?.rep ?? 0) >= 20;
  return state.character.age >= (o.minAge ?? BEAUTY_AGE);
}

export function beautyView(state: GameState): BeautyView {
  const d = peek(state);
  const used = life(state).actionsThisYear;
  const maske = d?.maske ?? 0;
  return {
    blocker: beautyBlocker(state),
    ops: OPS.filter((o) => visible(state, o)).map((o) => {
      const active = !!d?.liste.some((e) => e.id === o.id && !e.weg && e.note !== 'pfusch' && e.note !== 'schief');
      const reason = used.includes(slot(o)) ? tr`Dieses Jahr schon` : active && !['nase', 'fett'].includes(o.id) && o.gruppe !== 'korrektur' ? (o.haelt ? tr`Wirkt noch` : tr`Schon gemacht`) : undefined;
      return { def: o, from: Math.min(...clinicsFor(o).map((c) => opPrice(state, o, c))), active, reason };
    }),
    maske,
    maskeText: DATA.maskeWorte[Math.min(DATA.maskeWorte.length - 1, Math.floor(maske / 20))],
    count: d?.liste.length ?? 0,
    pfusch: opDef(d?.pfusch?.id),
    canShow: canShow(state),
  };
}

const clinicsFor = (o: OpDef) => CLINICS.filter((c) => !o.nur || o.nur.includes(c.id));

export function clinicViews(state: GameState, opId: string): ClinicView[] {
  const o = opDef(opId);
  if (!o) return [];
  return clinicsFor(o).map((def) => {
    const price = opPrice(state, o, def);
    return {
      def, price, sign: clinicSign(state, def), doctor: clinicDoctor(state, def), review: review(state, def).text,
      chance: clamp(baseChance(state, o, def), 0.05, 0.97),
      reason: def.id === 'ausland' && travelBlock(state) ? travelBlock(state) : state.character.money < price ? tr`Zu teuer` : undefined,
    };
  });
}

/** Kleine Eingriffe wirken sofort, Operationen beginnen mit dem Gespräch in der Klinik. */
export function startOp(state: GameState, content: LifeContent, opId: string, clinicId: string): SceneStart {
  const o = opDef(opId);
  const c = o && clinicViews(state, opId).find((x) => x.def.id === clinicId);
  const view = beautyView(state).ops.find((x) => x.def.id === opId);
  const no = beautyBlocker(state) ?? view?.reason ?? c?.reason;
  if (!o || !c || !view || no) return { state, success: false, text: no ?? tr`Das geht gerade nicht.` };
  const next = clone(state);
  life(next).actionsThisYear.push(slot(o));
  next.character.money -= c.price;
  book(next, 'schoenheit', -c.price);
  if (o.gruppe !== 'klein') {
    withRng(next, (rng) => openScene(next, content, rng, 'klinik', { eingriff: o.id, klinik: clinicId, preis: c.price }));
    return { state: next, success: true, text: tr`Du sitzt im Wartezimmer. Die Zeitschriften sind von 2009, die Gesichter darin auch.` };
  }
  const res = withRng(next, (rng) => {
    const ok = rng.chance(clamp(baseChance(next, o, c.def) + review(next, c.def).mod, 0.05, 0.97));
    return operate(next, rng, o, c.def, { ok, perf: 0.5, stil: 0, laut: 0 });
  });
  log(next, `${o.emoji} ${res.text}`);
  return { state: next, success: res.good, text: res.text };
}

// ---------------------------------------------------------------------------
// Das Gespräch in der Klinik. ctx: stil (natürlich − bis auffällig +), sicher (Sorgfalt), laut (Presse), rabatt.

const num = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);

registerSceneOpen((state, sc) => {
  if (sc.kind !== 'klinik') return;
  // Startet ein Ereignis die Szene, fehlen Eingriff oder Klinik vielleicht: Dann steht beides fest, aber ohne Rechnung.
  const pool = OPS.filter((o) => o.gruppe === 'op' && visible(state, o));
  const o = opDef(sc.ctx.eingriff) ?? pickBy(pool.length ? pool : OPS, `${state.character.age}:${state.character.firstName}`);
  const c = clinicDef(sc.ctx.klinik) ?? CLINICS[2];
  Object.assign(sc.ctx, {
    eingriff: o.id, klinik: c.id, stufe: c.stufe, firma: clinicSign(state, c), speaker: clinicDoctor(state, c), sceneTitle: `${o.name}: ${clinicSign(state, c)}`,
    extrem: o.gruppe === 'extrem' ? 1 : 0, maske: peek(state)?.maske ?? 0, ops: peek(state)?.liste.length ?? 0, ruhm: Math.round(fameScore(state)),
  });
});

const sceneOdds = (state: GameState, sc: SceneState, perf: number) => {
  const o = opDef(sc.ctx.eingriff) ?? OPS[0];
  const c = clinicDef(sc.ctx.klinik) ?? CLINICS[2];
  return clamp(baseChance(state, o, c) + (perf - 0.5) * 0.45 + num(sc, 'sicher') * 0.04, 0.05, 0.98);
};

registerSceneKind('klinik', {
  label: tr`Chance auf ein gutes Ergebnis`,
  chance: sceneOdds,
  finish: (state, _content, sc, perf, rng) => {
    const o = opDef(sc.ctx.eingriff) ?? OPS[0];
    const c = clinicDef(sc.ctx.klinik) ?? CLINICS[2];
    const ok = rng.chance(clamp(sceneOdds(state, sc, perf) + review(state, c).mod, 0.04, 0.98));
    const res = operate(state, rng, o, c, { ok, perf, stil: num(sc, 'stil'), laut: num(sc, 'laut') });
    const back = Math.round(num(sc, 'preis') * clamp(num(sc, 'rabatt') * 0.05, 0, 0.4));
    if (back > 0) {
      state.character.money += back;
      book(state, 'schoenheit', back);
      res.text += ` ${tr`Der Rabatt bringt dir ${formatMoney(back, state)} zurück.`}`;
    }
    log(state, `${o.emoji} ${res.text}`);
    return res;
  },
});

const EMOJI: Record<OpNote, string> = { traum: '🤩', gut: '✨', schief: '😬', pfusch: '🩹' };
const PARTNER_BOND: Record<OpNote, [number, number]> = { traum: [2, 6], gut: [0, 4], schief: [-3, 1], pfusch: [-2, 5] };

/** Eingriff ausführen: verändert den Zustand direkt und gibt den ganzen Ergebnistext zurück. */
function operate(state: GameState, rng: Rng, o: OpDef, c: ClinicDef, how: { ok: boolean; perf: number; stil: number; laut: number }): { text: string; emoji: string; good: boolean } {
  const d = data(state);
  const { age, stats } = state.character;
  const big = o.gruppe !== 'klein';
  let note: OpNote = how.ok ? (rng.chance(0.12 + Math.max(0, how.perf - 0.5) * 0.7) ? 'traum' : 'gut') : rng.chance(c.pfusch * (big ? 1 : 0.4)) ? 'pfusch' : 'schief';
  const style = clamp(1 + how.stil * 0.25, 0.4, 2.2);
  const maske = o.gruppe === 'korrektur' ? 0 : Math.round(o.maske * style);
  // Je besser man schon aussieht und je künstlicher es wirkt, desto weniger bringt der nächste Eingriff.
  const room = clamp((105 - stats.looks) / 55, 0.35, 1.25) * (d.maske > 60 ? 0.3 : d.maske > 40 ? 0.7 : 1);
  let plus = how.ok ? Math.max(1, Math.round(o.plus * room * (note === 'traum' ? 1.5 : 1) * (0.85 + style * 0.15))) : note === 'pfusch' ? -Math.round(o.plus * (big ? 1.4 : 1) + 2) : -rng.int(0, 2);
  let text = note === 'pfusch' ? o.pfusch : note === 'schief' ? o.schief : o.gut;
  if (note === 'traum') text += ` ${tr`Selbst ${clinicDoctor(state, c)} macht ein Foto fürs Wohnzimmer.`}`;
  if (how.ok && d.maske + maske > 80 && maske > 0) {
    plus = -rng.int(1, 3);
    note = 'gut';
    text += ` ${tr`Nur ist inzwischen so viel gemacht, dass Leute dich fragen, wer du unter dem Gesicht bist.`}`;
  }
  if (o.gruppe === 'korrektur' && d.pfusch) {
    if (how.ok) { plus = Math.round(d.pfusch.minus * (note === 'traum' ? 1.3 : 0.95)); delete d.pfusch; }
    else plus = -rng.int(1, 4);
  } else if (note === 'pfusch') d.pfusch = { id: o.id, age, minus: Math.abs(plus) };
  const before = stats.looks;
  addStat(state, 'looks', plus);
  plus = state.character.stats.looks - before;
  d.maske = clamp(d.maske + maske, 0, 100);
  d.liste.push({ id: o.id, age, klinik: c.id, note, plus, maske, ...(o.haelt && how.ok ? { bis: age + o.haelt } : {}) });
  addStat(state, 'happiness', { traum: 10, gut: 6, schief: -3, pfusch: -9 }[note]);
  if (big) addStat(state, 'health', -(o.gesund ?? 1) - (note === 'pfusch' ? rng.int(5, 11) : 0));
  setFlag(state, 'op_gemacht', true);
  if (how.ok) {
    if (o.braucht) setFlag(state, o.braucht, false);
    if (o.setzt) setFlag(state, o.setzt, true);
    if (o.id === 'beine') worldState(state).appearance.height += 7;
    if (o.id === 'gesicht') newFace(state);
  }
  if (plus) text += ` (${plus > 0 ? '+' : '−'}${Math.abs(plus)} ${tr`Aussehen`})`;
  if (note === 'pfusch' && big) text += malpractice(state, rng, c);
  const p = partnerOf(state);
  if (p && rng.chance(big ? 0.8 : 0.35)) {
    const [lo, hi] = PARTNER_BOND[note];
    p.bond = clamp(p.bond + rng.int(lo, hi) - (how.ok ? Math.max(0, how.stil) : 0), 0, 100);
    text += ` ${rng.pick(DATA.partner[note]).replaceAll('{name}', p.firstName)}`;
  }
  const f = peekFame(state);
  if (f && big && f.fame >= 15 && rng.chance(clamp(1 - c.ruhe + how.laut * 0.15, 0.03, 0.95))) {
    d.bekannt = true;
    changeFollowers(f, { traum: 12, gut: 6, schief: 7, pfusch: 16 }[note]);
    changeImage(f, { traum: 2, gut: -2, schief: -4, pfusch: -3 }[note]);
    f.fame = clamp(f.fame + 2, 0, 100);
    refreshFame(state, f);
    text += ` ${rng.pick(DATA.presse[note])}`;
  }
  return { text, emoji: EMOJI[note], good: how.ok };
}

/** Pfusch: Fall in die Akte, im Hinterhof meldet sich die Wunde ein Jahr später noch einmal. */
function malpractice(state: GameState, rng: Rng, c: ClinicDef): string {
  const yard = c.stufe === 1;
  const lawCase = openLawCase(state, rng, { kind: yard ? 'hinterhofpfusch' : 'schoenheitspfusch' });
  if (lawCase && !yard) lawCase.opponent = clinicSign(state, c);
  if (yard) (state.scheduled ??= []).push({ eventId: 'schoen_entzuendung', atAge: state.character.age + 1 });
  return lawCase ? ` ${tr`📁 Der Pfusch liegt jetzt als Fall in deiner Akte.`}` : '';
}

/** Neues Gesicht: Die Fahndung sucht jemanden, den es so nicht mehr gibt. */
function newFace(state: GameState) {
  const j = justice(state);
  j.heat = Math.round(j.heat * 0.2);
  for (const c of j.cases) c.evidence = clamp(c.evidence - 25, 0, 100);
  if (j.heat < 30) setFlag(state, 'gesucht', false);
  for (const p of life(state).people?.list ?? []) if (p.alive && !p.temp) p.bond = clamp(p.bond - 6, 0, 100);
}

// ---------------------------------------------------------------------------
// Vorher-nachher-Bild auf Social Media

function canShow(state: GameState): boolean {
  const d = peek(state);
  const e = last(state);
  return !!e && state.character.age - e.age <= 1 && (d!.gezeigt ?? -1) < e.age && Object.keys(peekFame(state)?.accounts ?? {}).length > 0 && !hasFlag(state, 'inHaft');
}

export function showResult(state: GameState): ActionResult {
  if (!canShow(state)) return { state, success: false, text: tr`Gerade gibt es nichts zu zeigen.` };
  const next = clone(state);
  const d = data(next);
  const f = peekFame(next)!;
  const e = last(next)!;
  d.gezeigt = next.character.age;
  d.bekannt = true;
  const res = withRng(next, (rng) => {
    const bad = e.note === 'pfusch' || e.note === 'schief';
    const loved = rng.chance(clamp(0.45 + (next.character.stats.looks - 50) / 150 + (bad ? 0.15 : 0) - d.maske / 300, 0.15, 0.9));
    const pct = loved ? rng.int(8, 20) : rng.int(-6, 5);
    changeFollowers(f, pct);
    changeImage(f, loved ? 4 : -3);
    refreshFame(next, f);
    addStat(next, 'happiness', loved ? 4 : -4);
    const text = loved && bad ? rng.pick([tr`Du zeigst das Ergebnis, wie es ist. Tausende schreiben „Danke“. Drei schreiben „Ist das ein Filter?“`, tr`„Lasst es lieber“, schreibst du unter das Foto. Es wird dein ehrlichster Beitrag und dein bester.`])
      : loved ? rng.pick([tr`Vorher, nachher, 4.000 Flammen. Deine Tante kommentiert: „Bitte melde dich, ich erkenne dich nicht.“`, tr`Das Bild geht rum. Jemand druckt es auf ein Kissen. Du bestellst zwei.`])
      : rng.pick([tr`„Vorher war schöner“, schreibt jemand. Es bekommt mehr Herzen als dein Bild.`, tr`In den Kommentaren diskutieren Leute mit Lineal. Du hast die Fotos vertauscht. Keiner merkt es.`]);
    return { success: loved, text: `${text} (${pct >= 0 ? '+' : '−'}${Math.abs(pct)} % ${tr`Follower`})` };
  });
  log(next, `📸 ${res.text}`);
  return { state: next, ...res };
}

// ---------------------------------------------------------------------------
// Jahreslauf, Ereignisse, Zahlen

registerYearHook((state, _content, _rng, age) => {
  const d = peek(state);
  if (!d) return;
  for (const e of d.liste) {
    if (e.bis === undefined || e.weg || age < e.bis) continue;
    e.weg = true;
    d.maske = clamp(d.maske - e.maske, 0, 100);
    if (e.plus > 0) addStat(state, 'looks', -Math.round(e.plus * 0.8));
    const def = opDef(e.id);
    if (def?.ende) log(state, `${def.emoji} ${def.ende}`, age);
  }
  if (d.pfusch) addStat(state, 'happiness', -1);
});

type Range = { min?: number; max?: number };
const within = (v: number, r: Range | undefined) => !r || (v >= (r.min ?? -Infinity) && v <= (r.max ?? Infinity));
interface BeautyWhen { ops?: Range; maske?: Range; frisch?: boolean; hat?: string[]; note?: OpNote[]; klinik?: string[]; pfusch?: boolean; bekannt?: boolean }
/** { ops, maske, pfusch, bekannt } gelten für das ganze Leben, { frisch, hat, note, klinik } müssen auf denselben Eingriff passen. */
registerLifeCondition('schoen', (s, v) => {
  const w = v as BeautyWhen;
  const d = peek(s);
  if (!within(d?.liste.length ?? 0, w.ops) || !within(d?.maske ?? 0, w.maske)) return false;
  if (w.pfusch !== undefined && !!d?.pfusch !== w.pfusch) return false;
  if (w.bekannt !== undefined && !!d?.bekannt !== w.bekannt) return false;
  if (!w.frisch && !w.hat && !w.note && !w.klinik) return true;
  return !!d?.liste.some((e) => (!w.frisch || s.character.age - e.age <= 1) && (!w.hat || (w.hat.includes(e.id) && !e.weg)) && (!w.note || w.note.includes(e.note)) && (!w.klinik || w.klinik.includes(e.klinik)));
});
/** { maske: -10, pfusch: "weg", bekannt: true } */
registerLifeEffect('schoen', () => (s, v) => {
  if (!s.extra.life) return;
  const o = v as { maske?: number; pfusch?: 'weg'; bekannt?: boolean };
  const d = data(s);
  if (o.maske) d.maske = clamp(d.maske + o.maske, 0, 100);
  if (o.pfusch === 'weg' && d.pfusch) { addStat(s, 'looks', Math.round(d.pfusch.minus * 0.8)); delete d.pfusch; }
  if (o.bekannt !== undefined) d.bekannt = o.bekannt;
});

registerTextWords((s) => {
  const l = s.extra.life as LifeData | undefined;
  const sc = l?.scene?.kind === 'klinik' ? l.scene.ctx : undefined;
  const e = l?.schoenheit?.liste.at(-1);
  const c = clinicDef(sc?.klinik ?? e?.klinik);
  if (!l || !c) return { eingriff: tr`die OP`, klinik: tr`die Klinik`, arzt: tr`der Arzt` };
  return { eingriff: opDef(sc?.eingriff ?? e?.id)?.name ?? tr`die OP`, klinik: clinicSign(s, c), arzt: clinicDoctor(s, c) };
});

/** Was man der Figur ansieht (Face.tsx). */
export function faceWork(state: GameState): { lippen: boolean; brauen: boolean; elfen: boolean; pflaster: boolean } {
  const d = peek(state);
  const has = (id: string) => !!d?.liste.some((e) => e.id === id && !e.weg && e.note !== 'pfusch' && e.note !== 'schief');
  return { lippen: has('lippen'), brauen: has('botox') || has('facelift') || (d?.maske ?? 0) >= 50, elfen: has('elfen'), pflaster: !!d?.pfusch };
}

registerMetric('schoenOps', (c) => peek(c.state)?.liste.length ?? 0);
registerMetric('schoenMaske', (c) => peek(c.state)?.maske ?? 0, 'stat');
registerMetric('schoenKorrigiert', (c) => peek(c.state)?.liste.filter((e) => e.id === 'korrektur' && (e.note === 'gut' || e.note === 'traum')).length ?? 0);
