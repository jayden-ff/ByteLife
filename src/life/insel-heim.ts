/*
 * Gestrandet, letzter Teil: Rettung, die Heimkehr mit allem, was sich inzwischen getan hat, und der Rückblick (Album, Erfolge).
 * Der Aufenthalt selbst steht in insel.ts, die Spätfolgen in events-insel.json (insel_heim und die insel_n_… Jahre danach).
 */
import { choose, conditionContext, pickChoices, type EventCatalog, type GameState, type Rng } from '../core';
import { tr } from '../i18n';
import { registerAlbum, registerMetric } from '../meta/registry';
import { endJob } from './career';
import { applyFameFx, fame } from './fame-state';
import { book, ownCareer } from './hooks';
import { amFeuer, drueben, inselHandeln, inselOf, inselSicht, inselSichtAntwort, inselTaten, inselTote, inselTyp, INSEL_ENDEN, verbuche, type InselData, type InselEnde } from './insel';
import { breakUp, joinCircle, loseTouch, partnerOf, type Person } from './people';
import type { LifeData } from './types';
import { addStat, clamp, clone, formatMoney, life, log, setFlag, withRng } from './util';
import { world } from './world';

export const inselEnde = (d: InselData): InselEnde => INSEL_ENDEN.find((e) => e.id === d.ende) ?? INSEL_ENDEN[0];

/** Freiwillig bleiben geht nur, wenn man es sich dort schön gemacht hat. */
export const kannBleiben = (d: InselData): boolean => !!d.ende && !d.heim && d.ende !== 'geblieben' && d.lager >= 3 && d.frieden >= 45 && !['allein', 'floss'].includes(d.ende);

/** Wert eines Goldfunds in Euro. */
const GOLD = 14_000;

/** Einsteigen (oder bleiben): rechnet aus, was zu Hause passiert ist, und legt es für die letzte Seite bereit. */
export function inselHeim(state: GameState, bleiben = false): GameState {
  const now = inselOf(state);
  if (!now?.ende || now.heim || (bleiben && !kannBleiben(now))) return state;
  const next = clone(state);
  const d = inselOf(next)!;
  if (bleiben) {
    d.ende = 'geblieben';
    d.tag = 365;
    addStat(next, 'happiness', 12);
  }
  withRng(next, (rng) => heimkehr(next, d, rng));
  verbuche(next, d);
  return next;
}

function heimkehr(state: GameState, d: InselData, rng: Rng) {
  const l = life(state);
  const age = state.character.age;
  const heim: { emoji: string; text: string }[] = (d.heim = []);
  const sag = (emoji: string, text: string) => heim.push({ emoji, text });
  const allein = d.ende === 'allein';
  const later = (eventId: string, inYears: number, subjectId?: string) => (state.scheduled ??= []).push({ eventId, atAge: age + inYears, ...(subjectId ? { subjectId } : {}) });

  log(state, tr`🏝️ Nach ${d.tag} Tagen zurück: ${inselEnde(d).title}.`);
  setFlag(state, 'gestrandet', true);
  if (d.chef === 'ich') setFlag(state, 'insel_chef', true);
  addStat(state, 'happiness', 14);
  addStat(state, 'fitness', 5);
  addStat(state, 'looks', d.tag > 60 ? -3 : 2);

  // Familie und Beziehung
  const dabei = new Set(d.leute.map((m) => m.id));
  for (const p of l.people?.list ?? []) if (p.alive && !dabei.has(p.id) && ['mutter', 'vater', 'geschwister', 'kind', 'freund', 'enkel', 'grosseltern'].includes(p.role)) p.bond = clamp(p.bond + 8, 0, 100);
  const partner = partnerOf(state);
  if (partner && !dabei.has(partner.id)) {
    if (d.tag >= 90 && rng.chance(clamp(0.55 - partner.bond / 200 + (d.ende === 'geblieben' ? 0.3 : 0), 0.1, 0.8))) {
      const name = partner.firstName;
      breakUp(state, partner, tr`${name} hatte dich schon betrauert und jemanden aus der Trauergruppe kennengelernt.`);
      sag('💔', tr`${name} hat inzwischen jemanden kennengelernt. In der Trauergruppe. Wegen dir.`);
    } else {
      partner.bond = clamp(partner.bond + 12, 0, 100);
      sag('💞', d.tag >= 60 ? tr`${partner.firstName} hat jeden Tag dein Handy geladen, falls du anrufst.` : tr`${partner.firstName} lässt dich am Flughafen elf Minuten nicht los.`);
    }
  }
  if (d.tag >= 60) sag('🪦', rng.pick([
    tr`Deine Trauerfeier war schon. Gute Häppchen, sagen alle.`,
    tr`Amtlich bist du tot. Der Widerruf braucht ein Formular, das nur Lebende beantragen dürfen.`,
    tr`Dein Zimmer ist jetzt ein Yogaraum. Es riecht nach Räucherstäbchen und schlechtem Gewissen.`,
  ]));

  // Arbeit
  const job = l.job;
  if (job && !l.retired) {
    if (!ownCareer(job.id) && rng.chance(d.tag >= 200 ? 0.75 : d.tag >= 90 ? 0.5 : d.tag >= 40 ? 0.15 : 0)) {
      endJob(state, 'entlassen');
      sag('📦', tr`Deine Stelle ist neu besetzt. Dein Schreibtisch steht in einem Karton, beschriftet mit „tot?“.`);
    } else {
      job.performance = clamp(job.performance - Math.round(clamp(d.tag / 6, 3, 25)), 0, 100);
      sag('💼', tr`Dein Job wartet noch. Auch 4.312 ungelesene E-Mails, davon 11 wichtig.`);
    }
  }

  // Presse und Geld
  applyFameFx(state, fame(state), { fame: d.ende === 'kulisse' ? 26 : 9 + Math.min(12, d.tag / 25), followersPct: 25, image: allein ? -18 : 6 });
  if (d.ende === 'kulisse') sag('📺', tr`Alles lief im Fernsehen. Staffel eins, 41 Folgen. Es gibt eine Tasse mit deinem Gesicht.`);
  const geld = (eur: number) => {
    const v = world.localPrice(state, eur);
    state.character.money += v;
    book(state, 'sonstiges', v);
    return formatMoney(v, state);
  };
  if (d.gold) sag('🪙', tr`Der Zoll fragt nach deinen Taschen. Du sagst „Souvenirs“. Erlös: ${geld(d.gold * GOLD)}.`);
  if (d.ende === 'milliardaer') sag('🤫', tr`Für dein Schweigen liegen ${geld(60_000)} auf dem Konto. Verwendungszweck: „Nichts“.`);
  if (d.ende === 'schmuggler') {
    setFlag(state, 'gefallen_offen', true);
    sag('🚤', tr`Deine Retter wollen kein Geld. Sie sagen nur: „Du schuldest uns was.“`);
  }

  // Die Gruppe
  const crew = [...amFeuer(state, d), ...drueben(state, d)];
  if (allein) for (const p of crew) p.bond = clamp(p.bond - 45, 0, 100);
  const freunde: Person[] = [];
  for (const p of crew) {
    const fremd = !!inselTyp(d, p.id);
    if (p.bond >= 62 && p.role === 'bekannt') { p.role = 'freund'; freunde.push(p); }
    if (p.bond >= 40) joinCircle(state, p);
    else if (fremd) loseTouch(state, p, p.bond < 20 ? 'bruch' : 'verloren');
  }
  const tote = inselTote(state, d);
  if (allein && crew.length) sag('🫣', crew.length === 1 ? tr`${crew[0].firstName} wurde eine Woche nach dir gefunden. Mit einem Schild: „DANKE FÜR NICHTS“.` : tr`Die anderen ${crew.length} wurden eine Woche nach dir gefunden. Mit einem Schild: „DANKE FÜR NICHTS“.`);
  else if (freunde.length) sag('🤝', freunde.length === 1 ? tr`${freunde[0].firstName} bleibt in deinem Leben. Ihr wisst zu viel voneinander.` : tr`${freunde.map((p) => p.firstName).join(', ')} bleiben in deinem Leben. Ihr wisst zu viel voneinander.`);
  if (tote.length) sag('🕯️', tote.length === 1 ? tr`${tote[0].firstName} ist nicht mit zurückgekommen.` : tr`${tote.map((p) => p.firstName).join(', ')} sind nicht mit zurückgekommen.`);

  // Was Jahre später noch nachkommt
  if (tote.length) setFlag(state, 'insel_tote', true);
  if (allein) { setFlag(state, 'insel_allein', true); if (crew[0]) later('insel_n_verlassen', rng.int(1, 3), crew[0].id); }
  if (d.art === 'flug' && d.ende !== 'geblieben') later('insel_n_klage', 1);
  later('insel_n_buch', rng.int(1, 2));
  later('insel_n_nacht', rng.int(2, 4));
  const treu = freunde.sort((a, b) => b.bond - a.bond)[0];
  if (treu) later('insel_n_treffen', rng.int(3, 7), treu.id);
  if (tote.length || allein) later('insel_n_wahrheit', rng.int(3, 8));
  if (age <= 60) later('insel_n_zurueck', rng.int(9, 16));
  if (age <= 45) later('insel_n_museum', rng.int(18, 28));
}

/** Letzte Seite zu: Das Leben geht weiter, zuerst mit der Presse am Flughafen. */
export function inselWeiter(state: GameState, catalog: EventCatalog): GameState {
  const now = inselOf(state);
  if (!now?.heim) return state;
  const next = clone(state);
  life(next).insel = undefined;
  const e = catalog.byId.get('insel_heim');
  if (e?.choices && !next.pendingEvent) {
    next.subjectId = null;
    next.eventCounts = { ...next.eventCounts, [e.id]: (next.eventCounts?.[e.id] ?? 0) + 1 };
    next.pendingEvent = { eventId: e.id, choiceIndexes: pickChoices(e, next, conditionContext(catalog, next)) };
  }
  return next;
}

/** Spielt den Aufenthalt ohne Spieler zu Ende (Simulation, Tests, Zeitraffer): halbwegs vernünftig, nicht perfekt. */
export function autoInsel(state: GameState, catalog: EventCatalog, pick: (n: number) => number = (n) => (state.seed + (inselOf(state)?.zug ?? 0)) % n): GameState {
  let s = state;
  for (let i = 0; i < 200 && s.character.alive; i++) {
    if (s.pendingEvent) { s = choose(s, catalog, s.pendingEvent.choiceIndexes[pick(s.pendingEvent.choiceIndexes.length)]).state; continue; }
    const d = inselOf(s);
    if (!d) return s;
    if (d.heim) { s = inselWeiter(s, catalog); continue; }
    if (d.ende) { s = inselHeim(s); continue; }
    const sicht = inselSicht(s);
    if (sicht) { s = inselSichtAntwort(s, sicht.options.reduce((b, o, j, a) => (o.chance < 1 && o.chance > a[b].chance ? j : b), 0)); continue; }
    const taten = inselTaten(s).filter((t) => !t.grund && t.id !== 'allein');
    const hat = (id: string) => taten.find((t) => t.id === id);
    const weg = [hat('funken'), hat('ausweg'), hat('ablegen')].filter((t) => t && (t.chance ?? 0) > 0.55)[0];
    const tat = d.wasser < 30 ? hat('wasser') ?? hat('kokos')
      : d.essen < 30 ? hat('bergen') ?? hat('fischen')
      : d.frieden < 25 ? hat('abend')
      : weg ?? taten[pick(taten.length)];
    const danach = inselHandeln(s, catalog, (tat ?? taten[0]).id);
    if (danach === s) return s;
    s = danach;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Rückblick

const aufenthalte = (state: GameState) => (state.extra.life as LifeData | undefined)?.inseln ?? [];
const maxVon = (list: number[]) => list.reduce((a, b) => Math.max(a, b), 0);
registerMetric('inselMal', (c) => aufenthalte(c.state).length);
registerMetric('inselTage', (c) => maxVon(aufenthalte(c.state).filter((x) => x.ende !== 'tot').map((x) => x.tage)));
registerMetric('inselAlle', (c) => maxVon(aufenthalte(c.state).filter((x) => x.ende !== 'tot' && x.ende !== 'allein' && x.tote === 0).map((x) => x.leute)));
registerMetric('inselChef', (c) => aufenthalte(c.state).filter((x) => x.chef && x.ende !== 'tot').length);
for (const e of INSEL_ENDEN) registerMetric(`insel_${e.id}`, (c) => aufenthalte(c.state).filter((x) => x.ende === e.id).length);

registerAlbum({
  id: 'insel', emoji: '🏝️', title: tr`Runter von der Insel`, order: 9,
  items: () => INSEL_ENDEN,
  collect: (c) => [...new Set(aufenthalte(c.state).map((x) => x.ende))].filter((id) => INSEL_ENDEN.some((e) => e.id === id)),
});

