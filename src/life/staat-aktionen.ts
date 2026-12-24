import type { GameState, Rng } from '../core';
import { openScene, registerSceneKind, type SceneStart, type SceneState } from './scenes';
import { peekLuxury } from './luxus';
import { niceAmount, openProjectMoment, projects, spend } from './projects';
import {
  ALLE_STAATEN, bewerberDef, eur, gebietOf, gesetzName, gesetzText, gruenderZahl, heimatName, imAmt, kriegsChance, LOEHNE, minister, nachbarDef, nachbarnFuer, neueGaeste, peekStaat,
  STAAT, STAAT_MIN_AGE, staatHaus, staatPlatz, staatsAmt, STEUERN, zahl, zoffName, zufallsFlagge,
  type Bau, type BewerberFx, type Flagge, type Gebiet, type Gesetz, type Nachbar, type StaatData, type StaatEnde,
} from './staat';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, log, setFlag, withRng } from './util';
import { tr } from '../i18n';

/*
 * Eigener Staat, Handlungen: gründen, umziehen, Gesetze, Steuern, Kabinett, Bauten, Leute am Steg, Nachbarn, Gipfel, Rücktritt.
 * Es gibt kein Limit pro Jahr. Stattdessen macht jede Änderung Unruhe (siehe unruheDazu), und Wiederholungen bei
 * demselben Nachbarn wirken im selben Jahr immer schwächer.
 */

export type StaatRes = { state: GameState; success: boolean; text: string };
const no = (state: GameState, text: string): StaatRes => ({ state, success: false, text });
const cap = (v: number) => clamp(v, 0, 100);

/** Handlung am laufenden Staat: Kopie anlegen, ausführen, ins Lebensprotokoll schreiben. */
function tun(state: GameState, fn: (next: GameState, st: StaatData, rng: Rng) => string, unruhe = 0): StaatRes {
  if (!peekStaat(state)) return no(state, '');
  if (hasFlag(state, 'inHaft')) return no(state, tr`Aus der Zelle regiert es sich schlecht. Erst musst du raus.`);
  const next = clone(state);
  const st = peekStaat(next)!;
  const text = withRng(next, (rng) => {
    const t = fn(next, st, rng);
    if (unruhe) unruheDazu(next, st, unruhe, rng);
    return t;
  });
  log(next, text);
  return { state: next, success: true, text };
}

/** Unruhe wächst mit jeder Änderung. Ab 30 kann sofort eine Menge vor der Tür stehen (Moment protest). */
export function unruheDazu(state: GameState, st: StaatData, v: number, rng: Rng) {
  st.unruhe = cap(st.unruhe + Math.round(v * (st.form === 'allein' ? 0.5 : 1)));
  if (st.unruhe >= 30 && rng.chance((st.unruhe - 20) / 110)) openProjectMoment(state, rng, 'staat', 'protest');
}

/** Bezahlen: erst aus der Staatskasse, den Rest aus dem eigenen Ersparten. */
export function kannZahlen(state: GameState, st: StaatData, preis: number): { kasse: number; selbst: number; ok: boolean } {
  const kasse = Math.min(Math.max(0, st.kasse), preis);
  return { kasse, selbst: preis - kasse, ok: state.character.money >= preis - kasse };
}
function zahle(state: GameState, st: StaatData, preis: number) {
  const z = kannZahlen(state, st, preis);
  st.kasse -= z.kasse;
  if (z.selbst > 0) spend(state, 'staat', z.selbst, true);
}
const mal = (st: StaatData, key: string) => {
  const n = st.heuer[key] ?? 0;
  st.heuer[key] = n + 1;
  return n;
};

// ---------------------------------------------------------------------------
// Gründen

export function gebietOptionen(state: GameState): { gebiet: Gebiet; preis: number; reason?: string }[] {
  const st = peekStaat(state);
  const rang = (id: string) => STAAT.gebiete.findIndex((g) => g.id === id);
  const insel = !!peekLuxury(state)?.items.some((i) => i.id === 'insel');
  return STAAT.gebiete.map((gebiet) => {
    const preis = niceAmount(eur(state, gebiet.preis));
    let reason: string | undefined;
    if (st && gebiet.id === st.land) reason = tr`hier seid ihr`;
    else if (st && rang(gebiet.id) < rang(st.land)) reason = tr`zu klein für euch`;
    else if (gebiet.id === 'insel' && !insel) reason = tr`Erst die Privatinsel kaufen, unter Luxus und Stiftung.`;
    else if (st ? !kannZahlen(state, st, preis).ok : state.character.money < preis) reason = tr`zu teuer`;
    return { gebiet, preis, ...(reason ? { reason } : {}) };
  });
}

/** Die Privatinsel wechselt aus dem Privatbesitz in den Staatsbesitz. */
function nimmInsel(state: GameState, st: StaatData) {
  const lux = peekLuxury(state);
  const insel = lux?.items.find((i) => i.id === 'insel');
  if (!lux || !insel) return;
  st.inselWert = insel.value;
  lux.items = lux.items.filter((i) => i !== insel);
}
function gibInsel(state: GameState, st: StaatData) {
  const lux = peekLuxury(state);
  if (!st.inselWert || !lux) return;
  lux.items.push({ uid: `x${lux.nextId++}`, id: 'insel', value: st.inselWert, boughtAge: state.character.age, paid: st.inselWert });
}

export interface StaatPlan { name: string; land: string; form: string; flag: Flagge; motto: string }

/** Legt den Staat an, ohne zu prüfen oder zu bezahlen (auch für den Zufallsfund im Garten). */
export function legeStaatAn(state: GameState, plan: StaatPlan, rng: Rng): StaatData {
  const age = state.character.age;
  const start = Math.min(gruenderZahl(state), 8);
  const st: StaatData = {
    name: plan.name, since: age, form: plan.form, land: plan.land, flag: plan.flag, motto: plan.motto,
    pop: start, startPop: start, mood: 62, recog: 0, kasse: 0, tax: 'wenig', lohn: 'nix', laws: [], own: [], nr: 1, builds: {}, cabinet: {},
    nb: nachbarnFuer(state), heimat: 5, unruhe: 0, abwehr: 0, steg: [], haken: [], years: [], tourSchub: 0, ruhm: 0,
    ...(plan.form === 'republik' ? { nextWahl: age + 4 } : {}), nextId: 1, faellig: [], heuer: {}, siege: 0, news: [],
  };
  if (plan.land === 'insel') nimmInsel(state, st);
  st.steg = neueGaeste(state, st, rng);
  const h = staatHaus(state);
  h.jetzt = st;
  setFlag(state, 'staat', true);
  return st;
}

export function gruendeStaat(state: GameState, plan: StaatPlan): StaatRes {
  if (peekStaat(state)) return no(state, tr`Ein Land reicht erst mal.`);
  if (state.character.age < STAAT_MIN_AGE) return no(state, tr`ab ${STAAT_MIN_AGE}`);
  if (hasFlag(state, 'inHaft')) return no(state, tr`Die Zelle hat schon eine Verwaltung.`);
  const name = plan.name.trim().slice(0, 28);
  if (!name) return no(state, tr`Dein Land braucht einen Namen.`);
  const o = gebietOptionen(state).find((x) => x.gebiet.id === plan.land);
  if (!o || o.reason) return no(state, o?.reason ?? '');
  const next = clone(state);
  if (o.preis > 0) spend(next, 'staat', o.preis);
  const st = withRng(next, (rng) => legeStaatAn(next, { ...plan, name }, rng));
  addStat(next, 'happiness', 6);
  const text = {
    garten: tr`🚩 ${name} ist unabhängig. Zur Feier kommen ${zahl(st.pop)} Leute und ein Igel. Er wird sofort eingebürgert.`,
    festung: tr`🚩 ${name} ist unabhängig. Beim Hissen der Flagge fällt der Mast ins Meer. Beim zweiten Mal hält er.`,
    insel: tr`🚩 ${name} ist unabhängig. Ein Kreuzfahrtschiff tutet aus Versehen genau im richtigen Moment.`,
  }[plan.land] ?? '';
  log(next, text);
  return { state: next, success: true, text };
}

export function zieheUm(state: GameState, land: string): StaatRes {
  const o = gebietOptionen(state).find((x) => x.gebiet.id === land);
  if (!o || o.reason) return no(state, o?.reason ?? '');
  return tun(state, (next, st) => {
    zahle(next, st, o.preis);
    if (land === 'insel') nimmInsel(next, st);
    st.land = land;
    st.mood = cap(st.mood + 6);
    return tr`🚚 ${st.name} zieht um: ${o.gebiet.name}. Die Grenze passt in zwei Kisten.`;
  }, 6);
}

export function beendeStaat(state: GameState, ende: StaatEnde) {
  const h = staatHaus(state);
  const st = h.jetzt;
  if (!st) return;
  h.chronik.push({ name: st.name, from: st.since, to: state.character.age, ende, form: st.form, land: st.land, flag: st.flag, pop: Math.round(st.pop), recog: Math.floor(st.recog), ...(st.uno ? { uno: true } : {}) });
  if (ende === 'aufgeloest') {
    gibInsel(state, st);
    delete h.alt;
  } else h.alt = { ...st, steg: [], faellig: [], news: [], heuer: {} };
  h.jetzt = null;
  setFlag(state, 'staat', false);
  if (ende === 'gestuerzt') setFlag(state, 'staat_gestuerzt', true);
  const pd = projects(state);
  if (pd.prompt?.kind.startsWith('projekt:staat:')) pd.prompt = null;
}

export function trittZurueck(state: GameState): StaatRes {
  return tun(state, (next, st) => {
    beendeStaat(next, 'abgedankt');
    addStat(next, 'happiness', 3);
    return tr`🧳 Du trittst zurück. ${st.name} macht ohne dich weiter und verabschiedet dich mit der langen Fassung der Hymne.`;
  });
}
export function loeseAuf(state: GameState): StaatRes {
  return tun(state, (next, st) => {
    beendeStaat(next, 'aufgeloest');
    addStat(next, 'happiness', -5);
    return st.inselWert
      ? tr`🏳️ ${st.name} löst sich auf. Die Kasse wird unter allen verteilt, die Insel gehört wieder dir. Es ist sehr still dort.`
      : tr`🏳️ ${st.name} löst sich auf. Die Kasse wird unter allen verteilt, die Flagge nimmst du mit nach Hause.`;
  });
}

/** Das Land von früher holt dich zurück (Ereignis staat_rueckruf). */
export function holeZurueck(state: GameState): boolean {
  const h = staatHaus(state);
  if (!h.alt || h.jetzt) return false;
  const st = h.alt;
  h.jetzt = { ...st, mood: 58, unruhe: 0, lohn: 'nix', cabinet: {}, ...(st.form === 'republik' ? { nextWahl: state.character.age + 4 } : {}) };
  delete h.alt;
  setFlag(state, 'staat', true);
  setFlag(state, 'staat_comeback', true);
  return true;
}

// ---------------------------------------------------------------------------
// Regieren

export function setzeStaat(state: GameState, key: 'tax' | 'lohn', id: string): StaatRes {
  const st0 = peekStaat(state);
  if (!st0 || st0[key] === id) return no(state, '');
  const list = key === 'tax' ? STEUERN : LOEHNE;
  const at = (x: string) => list.findIndex((l) => l.id === x);
  const hoch = at(id) - at(st0[key]);
  return tun(state, (_next, st) => {
    st[key] = id;
    if (key === 'tax') return hoch > 0 ? tr`💰 Die Steuern in ${st.name} steigen. Im Hafen wird plötzlich viel gegrüßt und wenig gezahlt.` : tr`💰 Die Steuern in ${st.name} sinken. Jemand malt dir ein Herz an die Tür.`;
    return hoch > 0 ? tr`💼 Du bewilligst dir mehr Gehalt. Die Abstimmung war kurz, du warst allein im Raum.` : tr`💼 Du kürzt dir selbst das Gehalt. Das hat es hier noch nie gegeben.`;
  }, hoch > 0 ? 8 * hoch : 2);
}

export function setzeWohnsitz(state: GameState): StaatRes {
  return tun(state, (next, st) => {
    st.wohnsitz = !st.wohnsitz;
    if (st.wohnsitz) st.heimat = clamp(st.heimat - 12, -100, 100);
    return st.wohnsitz ? tr`🏠 Du wohnst jetzt offiziell in ${st.name}. ${heimatName(next)} sieht das anders und schickt ein Formular.` : tr`🏠 Du meldest dich wieder in ${heimatName(next)} an. Dort hat man dich gar nicht vermisst.`;
  });
}

export interface GesetzOption { g: Gesetz; on: boolean; reason?: string; chance?: number }
/** Im Volksrat wird abgestimmt: Beliebte Gesetze und gute Stimmung helfen. */
const ratChance = (st: StaatData, mood: number) => clamp(0.55 + (st.mood - 50) / 200 + mood / 24, 0.12, 0.95);

export function gesetzOptionen(state: GameState): GesetzOption[] {
  const st = peekStaat(state);
  if (!st) return [];
  return STAAT.gesetze.map((g) => {
    const on = st.laws.includes(g.id);
    let reason: string | undefined;
    if (!on && g.nicht?.includes(st.land)) reason = tr`geht im Garten nicht`;
    else if (!on && g.abStaaten && st.recog < g.abStaaten) reason = tr`erst mit ${g.abStaaten} Anerkennungen`;
    else if (!on && st.heuer[`nein:${g.id}`]) reason = tr`dieses Jahr abgelehnt`;
    return { g, on, ...(reason ? { reason } : {}), ...(st.form === 'rat' && !on ? { chance: ratChance(st, g.mood ?? 0) } : {}) };
  });
}

function stimmtDagegen(st: StaatData, rng: Rng, id: string, mood: number): boolean {
  if (st.form !== 'rat' || rng.chance(ratChance(st, mood))) return false;
  mal(st, `nein:${id}`);
  return true;
}

export function schalteGesetz(state: GameState, id: string): StaatRes {
  const o = gesetzOptionen(state).find((x) => x.g.id === id);
  if (!o) return no(state, '');
  if (o.reason) return no(state, o.reason);
  return tun(state, (next, st, rng) => {
    const name = gesetzName(next, o.g);
    if (o.on) {
      st.laws = st.laws.filter((x) => x !== id);
      return tr`📜 Abgeschafft in ${st.name}: ${name}.`;
    }
    if (stimmtDagegen(st, rng, id, o.g.mood ?? 0)) return tr`🙋 Der Volksrat lehnt ab: ${name}. Danach gibt es trotzdem Suppe.`;
    st.laws.push(id);
    for (const n of st.nb) {
      const d = nachbarDef(n.id);
      if (d.mag.includes(id)) n.rel = clamp(n.rel + 8, -100, 100);
      if (d.hasst.includes(id)) n.rel = clamp(n.rel - 10, -100, 100);
    }
    return tr`📜 Neu in ${st.name}: ${name}. ${o.g.desc}`;
  }, (o.g.mood ?? 0) < 0 ? 12 : 9);
}

/** Selbst geschriebenes Gesetz aus Wer, Tat und Folge. */
export function schreibeGesetz(state: GameState, w: string, t: string, f: string): StaatRes {
  const st0 = peekStaat(state);
  if (!st0) return no(state, '');
  if (st0.own.some((g) => g.w === w && g.t === t && g.f === f)) return no(state, tr`Das steht schon genau so im Gesetzbuch.`);
  return tun(state, (next, st, rng) => {
    const text = gesetzText(next, { w, t, f });
    const nr = st.nr;
    if (stimmtDagegen(st, rng, `${w}${t}${f}`, 1)) return tr`🙋 Der Volksrat liest „${text}“ und braucht erst mal eine Pause. Abgelehnt.`;
    st.nr += 1;
    st.own.push({ w, t, f, nr });
    setFlag(next, 'staat_paragraf', true);
    return tr`📜 Paragraf ${nr} von ${st.name}: ${text}`;
  }, 10);
}
export function streicheGesetz(state: GameState, nr: number): StaatRes {
  const g = peekStaat(state)?.own.find((x) => x.nr === nr);
  if (!g) return no(state, '');
  return tun(state, (_next, st) => {
    st.own = st.own.filter((x) => x.nr !== nr);
    return tr`📜 Paragraf ${nr} ist gestrichen. Einige halten sich aus Gewohnheit weiter daran.`;
  }, 6);
}

export function wechsleForm(state: GameState, id: string): StaatRes {
  const f = STAAT.formen.find((x) => x.id === id);
  const st0 = peekStaat(state);
  if (!f || !st0 || st0.form === id) return no(state, '');
  return tun(state, (next, st) => {
    setzeForm(next, st, id);
    return tr`${f.emoji} ${st.name} ist jetzt: ${f.name}. Auf deinem Schreibtisch steht ein neues Schild: ${staatsAmt(next, st)}.`;
  }, id === 'allein' ? 40 : 18);
}
export function setzeForm(state: GameState, st: StaatData, id: string) {
  st.form = id;
  if (id === 'republik') st.nextWahl = state.character.age + 4;
  else delete st.nextWahl;
}

export function berufe(state: GameState, ministerium: string, key: string | null): StaatRes {
  const st0 = peekStaat(state);
  const m = STAAT.ministerien.find((x) => x.id === ministerium);
  if (!st0 || !m) return no(state, '');
  const alt = minister(state, st0, ministerium);
  if (!key) {
    if (!alt) return no(state, '');
    return tun(state, (next, st) => {
      delete st.cabinet[ministerium];
      kraenke(next, alt.key, -10);
      return tr`${m.emoji} Du entlässt ${alt.name}. Der Abschied dauert sehr lang, weil ihr denselben Heimweg habt.`;
    }, 3);
  }
  return tun(state, (next, st) => {
    for (const [k, v] of Object.entries(st.cabinet)) if (v === key) delete st.cabinet[k];
    if (alt && alt.key !== key) kraenke(next, alt.key, -10);
    st.cabinet[ministerium] = key;
    kraenke(next, key, 4);
    const neu = minister(next, st, ministerium)!;
    const amt = m.amt[(neu.person?.gender ?? 'm') === 'f' ? 0 : 1];
    if (key.startsWith('pet:')) {
      setFlag(next, 'staat_tierminister', true);
      return tr`${m.emoji} ${neu.name} übernimmt ein Ministerium: ${m.name}. Der Eid wird gebellt, gemaunzt oder geschwiegen, er gilt.`;
    }
    return tr`${m.emoji} Neu im Kabinett: ${neu.name}, ${amt}. ${neu.talent >= 4 ? tr`Das könnte richtig gut werden.` : neu.talent <= 1 ? tr`Man hört nervöses Lachen.` : tr`Alle klatschen höflich.`}`;
  }, 3);
}
/** Bindung zu einem Menschen oder Tier im Kabinett ändern. */
export function kraenke(state: GameState, key: string, v: number) {
  const l = state.extra.life as { people?: { list: { id: string; bond: number }[] }; pets?: { id: number; bond: number }[] };
  const p = key.startsWith('pet:') ? l.pets?.find((x) => `pet:${x.id}` === key) : l.people?.list.find((x) => x.id === key);
  if (p) p.bond = cap(p.bond + v);
}

// ---------------------------------------------------------------------------
// Bauen und Geld

export interface BauOption { b: Bau; n: number; preis: number; selbst: number; reason?: string }
export function bauOptionen(state: GameState): BauOption[] {
  const st = peekStaat(state);
  if (!st) return [];
  return STAAT.bauten
    .filter((b) => !b.gebiete || b.gebiete.includes(st.land) || st.builds[b.id])
    .map((b) => {
      const n = st.builds[b.id] ?? 0;
      const preis = niceAmount(eur(state, b.preis * (b.max > 1 ? 1 + n * 0.25 : 1)));
      const z = kannZahlen(state, st, preis);
      const reason = n >= b.max ? tr`steht` : !z.ok ? tr`zu teuer` : undefined;
      return { b, n, preis, selbst: z.selbst, ...(reason ? { reason } : {}) };
    });
}

export function baue(state: GameState, id: string): StaatRes {
  const o = bauOptionen(state).find((x) => x.b.id === id);
  if (!o) return no(state, '');
  if (o.reason) return no(state, o.reason);
  return tun(state, (next, st) => {
    zahle(next, st, o.preis);
    st.builds[id] = o.n + 1;
    if (o.b.relEinmal) for (const n of st.nb) n.rel = clamp(n.rel + o.b.relEinmal, -100, 100);
    return tr`${o.b.emoji} Fertig in ${st.name}: ${o.b.name} für ${formatMoney(o.preis, next)}${o.selbst > 0 ? tr`, davon ${formatMoney(o.selbst, next)} von dir` : ''}. ${o.b.desc}`;
  }, 3);
}

/** Eigenes Geld in die Staatskasse legen. */
export function zahleEin(state: GameState, betrag: number): StaatRes {
  if (betrag <= 0 || state.character.money < betrag) return no(state, tr`Dafür fehlt das Geld.`);
  return tun(state, (next, st) => {
    spend(next, 'staat', betrag);
    st.kasse += betrag;
    return tr`🪙 Du legst ${formatMoney(betrag, next)} in die Staatskasse von ${st.name}. Quittieren musst du dir das selbst.`;
  });
}
/** Griff in die Kasse: die Hälfte, bar, ohne Steuer. Das spricht sich herum. */
export function greifInDieKasse(state: GameState): StaatRes {
  const st0 = peekStaat(state);
  if (!st0 || st0.kasse < 2) return no(state, tr`Da liegt nur ein Knopf.`);
  return tun(state, (next, st) => {
    const v = Math.round(st.kasse / 2);
    st.kasse -= v;
    spend(next, 'staat', -v, true);
    st.mood = cap(st.mood - 9);
    setFlag(next, 'staat_griff', true);
    return tr`🧤 Nachts holst du ${formatMoney(v, next)} aus der Kasse von ${st.name}. Morgens fragt jemand, warum die Kasse so leicht ist.`;
  }, 18);
}

// ---------------------------------------------------------------------------
// Leute am Steg

export function wendeAn(state: GameState, st: StaatData, fx: BewerberFx, nb?: Nachbar) {
  st.mood = cap(st.mood + (fx.mood ?? 0));
  st.pop = Math.max(1, st.pop + (fx.leute ?? 0));
  st.recog = clamp(st.recog + (fx.recog ?? 0), 0, Math.min(ALLE_STAATEN, gebietOf(st).max));
  st.tourSchub = clamp(st.tourSchub + (fx.tour ?? 0), -0.6, 1.5);
  st.abwehr = clamp(st.abwehr + (fx.abwehr ?? 0), -3, 8);
  st.heimat = clamp(st.heimat + (fx.heimat ?? 0), -100, 100);
  st.unruhe = cap(st.unruhe + (fx.unruhe ?? 0));
  if (fx.kasse) st.kasse = Math.max(0, st.kasse + eur(state, fx.kasse));
  if (fx.rel && nb) nb.rel = clamp(nb.rel + fx.rel, -100, 100);
}

/** Wer etwas mitbringt oder mitnimmt, richtet sich nach der Größe des Landes. */
export const gastFx = (st: StaatData, fx: BewerberFx): BewerberFx => (fx.kasse ? { ...fx, kasse: fx.kasse * ({ garten: 0.05, festung: 0.4 }[st.land] ?? 1) } : fx);

export function nimmAuf(state: GameState, uid: number, ja: boolean): StaatRes {
  const st0 = peekStaat(state);
  const gast = st0?.steg.find((x) => x.uid === uid);
  if (!st0 || !gast) return no(state, '');
  if (ja && st0.pop >= staatPlatz(st0)) return no(state, tr`Kein Bett mehr frei. Erst mehr Häuser bauen.`);
  const d = bewerberDef(gast.id);
  return tun(state, (next, st, rng) => {
    st.steg = st.steg.filter((x) => x.uid !== uid);
    if (!ja) return tr`🛶 ${gast.name} fährt weiter. ${rng.pick([tr`Das Boot wird langsam kleiner.`, tr`Zum Abschied gibt es ein Brot.`, tr`Am Horizont winkt noch jemand.`])}`;
    wendeAn(next, st, { ...gastFx(st, d.fx), leute: Math.max(1, d.fx.leute ?? 1) });
    st.haken.push({ id: gast.id, name: gast.name, ab: next.character.age + rng.int(1, 3) });
    return tr`${d.emoji} ${gast.name} wohnt jetzt in ${st.name}: ${d.beruf[gast.g === 'f' ? 0 : 1]}.`;
  });
}

// ---------------------------------------------------------------------------
// Nachbarn

const nbOf = (st: StaatData, id: string) => st.nb.find((n) => n.id === id);
export const geschenkPreis = (state: GameState, st: StaatData, id: string) => niceAmount(eur(state, (id === 'heimat' ? 6000 : nachbarDef(id).macht * 2500) * (st.land === 'garten' ? 0.05 : st.land === 'festung' ? 0.4 : 1) * Math.pow(2, st.heuer[`geschenk:${id}`] ?? 0)));

export type NachbarZug = 'geschenk' | 'sorry' | 'beleidigen' | 'flagge' | 'handel' | 'kapern';
export interface ZugOption { id: NachbarZug; emoji: string; label: string; hint: string; chance?: number; reason?: string }

export function nachbarZuege(state: GameState, id: string): ZugOption[] {
  const st = peekStaat(state);
  const n = st && nbOf(st, id);
  if (!st || !n) return [];
  const preis = geschenkPreis(state, st, id);
  const oft = (k: string) => st.heuer[`${k}:${id}`] ?? 0;
  const out: ZugOption[] = [
    { id: 'geschenk', emoji: '🎁', label: tr`Korb schicken`, hint: tr`${formatMoney(preis, state)}, hebt die Laune`, ...(kannZahlen(state, st, preis).ok ? {} : { reason: tr`zu teuer` }) },
    ...(n.zoff > 0 || n.rel < 0 ? [{ id: 'sorry' as const, emoji: '🙇', label: tr`Um Verzeihung bitten`, hint: tr`Drüben freut man sich, bei euch weniger`, chance: clamp(0.75 - oft('sorry') * 0.25 - n.zoff * 0.08, 0.1, 0.9) }] : []),
    { id: 'handel', emoji: '📦', label: n.handel ? tr`Handel kündigen` : tr`Handel vereinbaren`, hint: n.handel ? tr`bringt jedes Jahr Geld` : tr`Geld für beide, ab guter Beziehung`, ...(!n.handel && (n.rel < 25 || n.zoff > 1) ? { reason: tr`erst besser vertragen` } : {}) },
    { id: 'flagge', emoji: '🏴', label: tr`Die Flagge klauen`, hint: tr`Volksfest bei euch, Alarm drüben`, chance: clamp(0.6 - nachbarDef(id).macht * 0.05 - oft('flagge') * 0.2 + (state.character.stats.fitness - 50) / 200, 0.05, 0.9) },
    { id: 'beleidigen', emoji: '📢', label: tr`Öffentlich beleidigen`, hint: tr`gut für die Stimmung, schlecht für den Frieden` },
    ...(n.zoff >= 3 ? [{ id: 'kapern' as const, emoji: '🏴‍☠️', label: tr`Einen Frachter kapern`, hint: tr`Beute für die Staatskasse`, chance: clamp(kriegsChance(state, st, nachbarDef(id).macht) - oft('kapern') * 0.15, 0.05, 0.9) }] : []),
  ];
  return out;
}

const zoffPlus = (n: Nachbar, v: number) => {
  n.zoff = clamp(n.zoff + v, 0, 4);
  if (n.zoff >= 2) delete n.handel;
};

export function nachbarZug(state: GameState, id: string, zug: NachbarZug): StaatRes {
  const o = nachbarZuege(state, id).find((x) => x.id === zug);
  if (!o) return no(state, '');
  if (o.reason) return no(state, o.reason);
  const d = nachbarDef(id);
  const preis = zug === 'geschenk' ? geschenkPreis(state, peekStaat(state)!, id) : 0;
  return tun(state, (next, st, rng) => {
    const n = nbOf(st, id)!;
    const oft = mal(st, `${zug}:${id}`);
    const rel = (v: number) => { n.rel = clamp(n.rel + Math.round(v / (v > 0 ? 1 + oft : 1)), -100, 100); };
    const ok = o.chance === undefined || rng.chance(o.chance);
    switch (zug) {
      case 'geschenk':
        zahle(next, st, preis);
        rel(14);
        if (n.zoff === 1) n.zoff = 0;
        return rng.pick([
          tr`🎁 Ihr schickt einen Korb nach ${d.name}: Käse, Honig, ein Foto von dir. Das Foto kommt zurück.`,
          tr`🎁 Drei Kisten Marmelade für ${d.name}. ${d.chef} schreibt eine Karte mit nur einem Rechtschreibfehler.`,
          tr`🎁 ${d.name} bekommt eine Bank mit Meerblick. Seitdem sitzt dort immer jemand und schaut zu euch rüber.`,
        ]);
      case 'sorry':
        st.mood = cap(st.mood - 3);
        if (!ok) {
          rel(-2);
          return tr`🙇 ${d.name} lässt deinen Brief verbessern und zurückschicken. In Rot.`;
        }
        rel(12);
        zoffPlus(n, -1);
        return tr`🙇 ${d.chef} liest deine Entschuldigung im Radio vor, zweimal, und verzeiht. Lage: ${zoffName(n.zoff)}.`;
      case 'beleidigen':
        rel(-16);
        st.mood = cap(st.mood + Math.round(6 / (1 + oft)));
        st.ruhm = clamp(st.ruhm + 3, 0, 40);
        if (rng.chance(0.25 + d.laune * 0.5)) zoffPlus(n, 1);
        setFlag(next, 'staat_beleidigt', true);
        return tr`📢 Du nennst ${d.name} „eine Pfütze mit Briefkasten“. Zu Hause Applaus, drüben: ${zoffName(n.zoff)}.`;
      case 'flagge':
        if (!ok) {
          rel(-22);
          zoffPlus(n, 1);
          st.recog = Math.max(0, st.recog - 1);
          return tr`🏴 Du hängst am Mast von ${d.name}, als das Licht angeht. ${d.chef} macht ein Foto. Lage: ${zoffName(n.zoff)}.`;
        }
        rel(-12);
        st.mood = cap(st.mood + 8);
        st.tourSchub = clamp(st.tourSchub + 0.08, -0.6, 1.5);
        setFlag(next, 'staat_flaggendieb', true);
        return tr`🏴 Die Flagge von ${d.name} hängt jetzt in eurer Kneipe. Drüben weht seit dem Morgen ein Geschirrtuch.`;
      case 'handel':
        n.handel = !n.handel;
        if (!n.handel) {
          delete n.handel;
          rel(-10);
          return tr`📦 Der Handel mit ${d.name} endet. Auf dem Steg stehen noch vierzig Kisten.`;
        }
        rel(4);
        return tr`📦 Handel mit ${d.name}: Sie nehmen eure Postkarten, ihr nehmt alles andere.`;
      case 'kapern': {
        if (!ok) {
          st.mood = cap(st.mood - 7);
          rel(-10);
          st.pop = Math.max(1, st.pop - 1);
          return tr`🏴‍☠️ Der Frachter von ${d.name} ist viel schneller als dein Tretboot. Einer von euch bleibt aus Scham drüben.`;
        }
        const beute = eur(next, d.macht * 45_000 * (0.7 + rng.next() * 0.8));
        st.kasse += beute;
        rel(-20);
        st.mood = cap(st.mood + 5);
        zoffPlus(n, 1);
        setFlag(next, 'staat_kaper', true);
        return tr`🏴‍☠️ Ihr entert einen Frachter aus ${d.name}. Beute: ${formatMoney(beute, next)} und elftausend Gummienten.`;
      }
    }
  }, zug === 'beleidigen' || zug === 'kapern' ? 6 : 0);
}

/** Die alte Heimat: beschenken oder um Anerkennung bitten. Wer dort regiert, unterschreibt auf beiden Seiten. */
export function heimatZug(state: GameState, zug: 'geschenk' | 'anerkennen'): StaatRes {
  const st0 = peekStaat(state);
  if (!st0) return no(state, '');
  const land = heimatName(state);
  if (zug === 'geschenk') {
    const preis = geschenkPreis(state, st0, 'heimat');
    if (!kannZahlen(state, st0, preis).ok) return no(state, tr`zu teuer`);
    return tun(state, (next, st) => {
      zahle(next, st, preis);
      st.heimat = clamp(st.heimat + Math.round(14 / (1 + mal(st, 'geschenk:heimat'))), -100, 100);
      return tr`🎁 Ein Korb geht an die Behörden: ${land}. Er wird geprüft, gestempelt und gegessen.`;
    });
  }
  if (st0.heimatAnerkannt) return no(state, tr`Schon unterschrieben.`);
  const chance = heimatChance(state, st0);
  return tun(state, (next, st, rng) => {
    if (rng.chance(chance)) {
      st.heimatAnerkannt = true;
      st.recog = clamp(st.recog + (imAmt(next) ? 12 : 6), 0, gebietOf(st).max);
      st.mood = cap(st.mood + 6);
      setFlag(next, 'staat_heimat', true);
      return imAmt(next)
        ? tr`🖋️ Du unterschreibst auf beiden Seiten des Tisches und schüttelst dir selbst die Hand. Euer Land ist jetzt offiziell, auch in den Akten von ${land}.`
        : tr`🖋️ Die alte Heimat unterschreibt. In den Akten von ${land} steht jetzt: ${st.name}, eigenes Land, bitte klopfen.`;
    }
    mal(st, 'heimatfrage');
    st.heimat = clamp(st.heimat - 6, -100, 100);
    return tr`🖋️ Die alte Heimat lehnt ab. Begründung: Sie halte ${st.name} weiterhin für ein Grundstück.`;
  });
}
export const heimatChance = (state: GameState, st: StaatData) => (imAmt(state) ? 1 : clamp(0.1 + st.heimat / 110 + st.recog / 120 - (st.heuer.heimatfrage ?? 0) * 0.2, 0.02, 0.95));

// ---------------------------------------------------------------------------
// Gipfeltreffen (Szene)

export function starteGipfel(state: GameState, content: LifeContent, id: string): SceneStart {
  const st0 = peekStaat(state);
  const n = st0 && nbOf(st0, id);
  if (!st0 || !n || hasFlag(state, 'inHaft')) return { state, success: false, text: '' };
  if (st0.heuer[`gipfel:${id}`]) return { state, success: false, text: tr`Ihr habt euch dieses Jahr schon gesehen. Beide brauchen Abstand.` };
  const d = nachbarDef(id);
  const next = clone(state);
  mal(peekStaat(next)!, `gipfel:${id}`);
  withRng(next, (rng) => openScene(next, content, rng, 'gipfel', { nb: id, sceneTitle: tr`Gipfel mit ${d.name}`, speaker: d.chef, rel: n.rel }));
  return { state: next, success: true, text: tr`🤝 Du triffst ${d.chef}.` };
}

const ctx = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);
registerSceneKind('gipfel', {
  label: tr`Einigung`,
  chance: (_s, sc, perf) => clamp(0.12 + perf * 0.8 + ctx(sc, 'rel') / 400 + ctx(sc, 'weich') * 0.03, 0.03, 0.97),
  finish: (state, _content, sc, perf, rng) => {
    const st = peekStaat(state);
    const n = st && nbOf(st, String(sc.ctx.nb));
    if (!st || !n) return { text: '', emoji: '🤝', good: true };
    const d = nachbarDef(n.id);
    const hart = ctx(sc, 'hart');
    const weich = ctx(sc, 'weich');
    const p = clamp(0.12 + perf * 0.8 + ctx(sc, 'rel') / 400 + weich * 0.03, 0.03, 0.97);
    if (!rng.chance(p)) {
      n.rel = clamp(n.rel - 10 - hart * 3, -100, 100);
      if (rng.chance(d.laune * 0.6)) zoffPlus(n, 1);
      return { text: tr`${d.chef} steht auf und nimmt den Kuchen mit. Lage: ${zoffName(n.zoff)}.`, emoji: '🚪', good: false };
    }
    n.rel = clamp(n.rel + Math.round(14 + perf * 22 + weich * 4 - hart * 3), -100, 100);
    n.zoff = n.zoff >= 3 ? 1 : 0;
    const teile = [tr`Ihr seid euch einig. Lage: ${zoffName(n.zoff)}.`];
    if (hart > 0) {
      const v = eur(state, hart * d.macht * 7000);
      st.kasse += v;
      teile.push(tr`${d.name} zahlt ${formatMoney(v, state)} für den lieben Frieden.`);
    }
    if (weich > hart) {
      const v = Math.min(Math.max(0, st.kasse), eur(state, weich * 2500));
      st.kasse -= v;
      if (v > 0) teile.push(tr`Dafür hast du ${formatMoney(v, state)} versprochen.`);
    }
    if (!n.anerkannt && n.rel >= 30) {
      n.anerkannt = true;
      st.recog = clamp(st.recog + 2, 0, gebietOf(st).max);
      teile.push(tr`Außerdem erkennt ${d.name} euch jetzt an und nimmt gleich einen Freund mit.`);
    }
    setFlag(state, 'staat_gipfel', true);
    return { text: teile.join(' '), emoji: '🤝', good: true };
  },
});

/** Für den Zufallsfund beim Bauamt: ein kleiner Gartenstaat ohne Kosten. */
export function gruendeAusVersehen(state: GameState, name: string, rng: Rng) {
  if (peekStaat(state)) return;
  legeStaatAn(state, { name, land: 'garten', form: 'republik', flag: zufallsFlagge(rng), motto: rng.pick(STAAT.sprueche).id }, rng);
}
