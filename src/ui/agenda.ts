import type { GameState } from '../core';
import { gegner, peekDuell, activeBahn, activeIllnesses, activeMusic, canRetire, copName, crossroads, currentBusiness, decreeUsed, dutiesLeft, goalHint, hasFlag, kroneView, lawCases, life, licenseOption, MAX_DUTIES, promotionReady, samtly, samtlyVisible, siteView, weltlage, willCost, type LifeContent } from '../life';
import { tr } from '../i18n';
import { peekStaat, staatBereit, sturzRisiko } from '../life/staat';
import { AREAS, type TopicId } from './areas';
import type { ShapeId } from './symbols/shapes';

/**
 * „Was ansteht“: höchstens drei Hinweise unter dem aktuellen Jahr, jeder führt direkt an die richtige Stelle.
 * Dringendes zuerst, danach Gelegenheiten. So muss niemand alle Bereiche nach Neuem absuchen.
 */
export interface AgendaItem {
  id: string;
  shape: ShapeId;
  text: string;
  topic: TopicId;
  /** Höher = wichtiger. Ab 50 gilt der Hinweis als dringend und der Bereich bekommt einen Punkt. */
  weight: number;
}

type Source = (state: GameState, content: LifeContent) => AgendaItem[];

const SOURCES: Source[] = [
  (s) => (hasFlag(s, 'inHaft') ? [{ id: 'haft', shape: 'lock', text: tr`Du sitzt in Haft`, topic: 'risiko', weight: 100 }] : []),
  // Duell zu zweit: wie lange der Zug noch dauert und was man dem Mitspieler in diesem Zug antun könnte.
  (s) => {
    const d = peekDuell(s);
    if (!d || !gegner(d).alive || s.character.age < 3) return [];
    const n = gegner(d).firstName;
    const jahre = d.bis - s.character.age;
    const text = !d.genutzt.length ? tr`Was hast du mit ${n} vor?` : jahre <= 0 ? tr`Dein Zug ist vorbei, ${n} ist dran` : jahre === 1 ? tr`Noch ein Jahr, dann ist ${n} dran` : tr`Noch ${jahre} Jahre, dann ist ${n} dran`;
    return [{ id: 'duell', shape: 'people', text, topic: 'menschen', weight: d.genutzt.length ? 21 : 48 }];
  },
  (s) => (s.character.money < 0 ? [{ id: 'minus', shape: 'warn', text: tr`Dein Konto ist im Minus`, topic: 'besitz', weight: 90 }] : []),
  (s, c) =>
    activeIllnesses(s, c)
      .filter((i) => !i.treated && i.def.treat)
      .map((i) => ({ id: `krank-${i.id}`, shape: 'medic' as const, text: tr`${i.def.name} behandeln`, topic: 'du' as const, weight: 80 })),
  (s) => {
    const n = hasFlag(s, 'inHaft') ? 0 : life(s).offers?.length ?? 0;
    return n ? [{ id: 'angebote', shape: 'mail', text: n === 1 ? tr`Ein Jobangebot wartet` : tr`${n} Jobangebote warten`, topic: 'karriere', weight: 70 }] : [];
  },
  // Akte: ein einziger Hinweis, dringend nur im letzten Jahr der Frist.
  (s) => {
    const open = lawCases(s).filter((c) => c.actions.some((a) => a.eligible && a.id !== 'ablegen' && a.id !== 'vergeben'));
    if (!open.length) return [];
    const last = open[0].yearsLeft === 0;
    const text = last ? tr`Letzte Chance: ${open[0].title}` : open.length === 1 ? tr`Akte: ${open[0].title}` : tr`${open.length} offene Fälle in deiner Akte`;
    return [{ id: 'akte', shape: 'folder', text, topic: 'du', weight: last ? 60 : 35 }];
  },
  (s, c) => (life(s).job && !life(s).actionsThisYear.includes('job:befoerderung') && promotionReady(s, c).ok ? [{ id: 'aufstieg', shape: 'chartup', text: tr`Du bist bereit für eine Beförderung`, topic: 'karriere', weight: 45 }] : []),
  (s) => {
    const l = life(s);
    const age = s.character.age;
    return age >= 18 && !l.job && !l.stage && !l.retired && !l.business && !hasFlag(s, 'inHaft')
      ? [{ id: 'joblos', shape: 'briefcase', text: tr`Du hast gerade keinen Job`, topic: 'karriere', weight: 55 }]
      : [];
  },
  // Lebensziele: ab 18 wählen, danach der nächste Schritt.
  (s, c) => {
    const h = goalHint(s, c);
    const topic = h && AREAS.flatMap((a) => a.topics).find((t) => t.id === h.topic);
    return h && topic && s.character.age >= topic.minAge ? [{ id: 'ziel', shape: 'target', text: h.text, topic: topic.id, weight: h.choose ? 42 : 22 }] : [];
  },
  (s) => (s.character.age >= 55 && willCost(s) !== undefined && !life(s).testament && !hasFlag(s, 'inHaft') ? [{ id: 'testament', shape: 'scroll', text: tr`Zeit für ein Testament`, topic: 'menschen', weight: 24 }] : []),
  // Weltlage: solange sie läuft, im ersten Jahr weiter oben.
  (s) => {
    const w = weltlage(s);
    const topic = w && AREAS.flatMap((a) => a.topics).find((t) => t.id === w.topic);
    if (!w || !topic || s.character.age < topic.minAge || hasFlag(s, 'inHaft')) return [];
    return [{ id: 'weltlage', shape: 'globe', text: w.short, topic: topic.id, weight: w.since === s.character.age ? 40 : 28 }];
  },
  (s) => {
    const d = samtlyVisible(s) && !hasFlag(s, 'inHaft') ? samtly(s) : undefined;
    return d && (d.shootsLeft || d.wishes.length) ? [{ id: 'samtly', shape: 'star', text: d.wishes.length ? tr`Samtly: Ein Fan hat einen Wunsch` : tr`Samtly: Deine Fans warten`, topic: 'ruhm', weight: 26 }] : [];
  },
  // Musik: Plattenvertrag oder ein Streit, der sich ankündigt.
  (s) => {
    const m = hasFlag(s, 'inHaft') ? undefined : activeMusic(s);
    if (!m) return [];
    if (m.offers.length) return [{ id: 'musik', shape: 'scroll', text: tr`Ein Label will „${m.name}“`, topic: 'projekte', weight: 43 }];
    return m.stress >= 65 && !m.solo ? [{ id: 'musik', shape: 'bolt', text: tr`Bei „${m.name}“ knistert es`, topic: 'projekte', weight: 34 }] : [];
  },
  // Kriminelle Laufbahn: der Ermittler ist nah, oder es liegen Aufträge aus.
  (s) => {
    const a = hasFlag(s, 'inHaft') ? null : activeBahn(s);
    if (!a) return [];
    if (a.b.spur >= 75) return [{ id: 'bahn', shape: 'warn', text: tr`${copName(a.b)} ist dir auf den Fersen`, topic: 'risiko', weight: 51 }];
    return a.b.done || a.b.ruhe ? [] : [{ id: 'bahn', shape: 'key', text: tr`Neue Aufträge für dich`, topic: 'risiko', weight: 38 }];
  },
  // Firma: Preiskampf und leere Kasse sind dringend, sonst erinnert ein Hinweis an den offenen Jahresplan.
  (s, content) => {
    const b = currentBusiness(s);
    if (!b || b.ousted || hasFlag(s, 'inHaft')) return [];
    const war = b.market?.rivals.find((r) => r.war);
    if (b.cash < 0) return [{ id: 'firma', shape: 'warn', text: tr`Die Kasse von ${b.name} ist leer`, topic: 'firma', weight: 62 }];
    if (b.talks) return [{ id: 'firma', shape: 'scroll', text: tr`Angebote für ${b.name} liegen auf dem Tisch`, topic: 'firma', weight: 58 }];
    if (siteView(s, content)?.short) return [{ id: 'firma', shape: 'crane', text: tr`Baustopp bei ${b.name}: Es fehlt Geld`, topic: 'firma', weight: 57 }];
    if (b.board && b.board.trust < 25 && b.ownership < 0.5) return [{ id: 'firma', shape: 'warn', text: tr`Der Beirat von ${b.name} zweifelt an dir`, topic: 'firma', weight: 54 }];
    if (war) return [{ id: 'firma', shape: 'fist', text: tr`${war.name} plant einen Preiskampf`, topic: 'firma', weight: 52 }];
    if (b.build) return [];
    if (crossroads(s).some((r) => r.open)) return [{ id: 'firma', shape: 'compass', text: tr`${b.name} steht vor einer Weiche`, topic: 'firma', weight: 45 }];
    return b.planned ? [] : [{ id: 'firma', shape: 'chartup', text: tr`Jahresplan für ${b.name} machen`, topic: 'firma', weight: 44 }];
  },
  // Königshaus: ein wütendes Volk ist dringend, sonst erinnert ein Hinweis an Erlass und Termine.
  (s) => {
    const v = hasFlag(s, 'inHaft') ? null : kroneView(s);
    if (!v?.active || s.character.age < 18) return [];
    if (v.rules && v.risk >= 0.05) return [{ id: 'krone', shape: 'crown', text: tr`Im Volk brodelt es`, topic: 'menschen', weight: 61 }];
    if (v.rules && !decreeUsed(s)) return [{ id: 'krone', shape: 'crown', text: tr`Ein Erlass wartet auf dich`, topic: 'menschen', weight: 43 }];
    return dutiesLeft(s) === MAX_DUTIES ? [{ id: 'krone', shape: 'crown', text: tr`Der Palast erwartet dich`, topic: 'menschen', weight: 41 }] : [];
  },
  // Eigener Staat: Schiffe vor dem Steg und eine leere Kasse sind dringend. Wer eine Insel hat, erfährt, was daraus werden kann.
  (s) => {
    if (hasFlag(s, 'inHaft')) return [];
    const hint = (shape: ShapeId, text: string, weight: number): AgendaItem[] => [{ id: 'staat', shape, text, topic: 'projekte', weight }];
    const st = peekStaat(s);
    if (!st) return staatBereit(s) ? hint('flag', tr`Deine Insel könnte ein Land sein`, 33) : [];
    const zoff = Math.max(0, ...st.nb.map((n) => n.zoff));
    if (zoff >= 4) return hint('warn', tr`${st.name} ist im Krieg`, 63);
    if (zoff === 3) return hint('anchor', tr`Fremde Schiffe liegen vor ${st.name}`, 56);
    if (sturzRisiko(st) >= 0.05) return hint('fist', tr`In ${st.name} wird dein Sturz geplant`, 59);
    if (st.kasse <= 0 && st.years.length) return hint('warn', tr`Die Staatskasse von ${st.name} ist leer`, 55);
    if (st.form === 'republik' && st.nextWahl !== undefined && st.nextWahl - s.character.age <= 1) return hint('chartup', tr`In ${st.name} wird bald gewählt`, 42);
    return st.steg.length ? hint('flag', st.steg.length === 1 ? tr`Am Steg von ${st.name} wartet jemand` : tr`Am Steg von ${st.name} warten ${st.steg.length} Leute`, 36) : [];
  },
  (s) => (canRetire(s) && s.character.age >= 63 ? [{ id: 'rente', shape: 'sunset', text: tr`Du kannst in Rente gehen`, topic: 'karriere', weight: 30 }] : []),
  (s) => (licenseOption(s).eligible && s.character.age <= 25 ? [{ id: 'fuehrerschein', shape: 'car', text: tr`Zeit für den Führerschein`, topic: 'du', weight: 25 }] : []),
  // Neu freigeschaltete Themen im Jahr der Freischaltung.
  (s) =>
    s.character.age === 0
      ? []
      : AREAS.flatMap((a) => a.topics)
          .filter((t) => t.minAge === s.character.age)
          .map((t) => ({ id: `neu-${t.id}`, shape: 'unlock' as const, text: tr`Neu: ${t.label}`, topic: t.id, weight: 20 })),
];

/** Weitere Quellen anmelden, z. B. offene Rechtsfälle. */
export function registerAgendaSource(source: Source) {
  SOURCES.push(source);
}

export function agendaAll(state: GameState, content: LifeContent): AgendaItem[] {
  if (!state.character.alive) return [];
  return SOURCES.flatMap((f) => f(state, content)).sort((a, b) => b.weight - a.weight);
}
