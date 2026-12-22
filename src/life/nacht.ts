/*
 * Nachtleben ab 18: die Szene "nacht" (Club, Flirt, der Morgen danach) und intime Aktionen mit erwachsenen Personen.
 * Alles prüft adultOk() aus volljaehrig.ts, neue Bekanntschaften sind immer mindestens 18. Texte frech, nie explizit.
 */
import type { GameState, Rng } from '../core';
import raw from '../content/de/nacht.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { fameScore } from './hooks';
import { addPerson, partnerOf, people, playerGender, registerInteractions, type Interaction, type Person } from './people';
import { openScene, registerSceneKind, type SceneStart, type SceneState } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, hasFlag, life, log, setFlag, withRng } from './util';
import { ADULT_AGE, adultOk, isAdult } from './volljaehrig';
import { world } from './world';

const DATA = localize(raw) as unknown as { scenes: unknown[]; lines: Record<'naehe' | 'spiel' | 'rueckfall' | 'morgen', string[]> };
export const NACHT_SCENES = DATA.scenes;
const NIGHT_COST = 80;

export const nightCost = (state: GameState) => world.localPrice(state, NIGHT_COST);
/** undefined, wenn die Nacht losgehen kann. */
export function nightBlocker(state: GameState): string | undefined {
  if (hasFlag(state, 'inHaft')) return tr`Nicht aus der Haft.`;
  if (!adultOk(state)) return tr`Ab ${ADULT_AGE}.`;
  if (life(state).actionsThisYear.includes('nacht')) return tr`Einmal im Jahr reicht. Frag deinen Rücken.`;
  if (state.character.money < nightCost(state)) return tr`Zu teuer.`;
  return undefined;
}

export function startNight(state: GameState, content: LifeContent): SceneStart {
  const b = nightBlocker(state);
  if (b) return { state, success: false, text: b };
  const next = clone(state);
  life(next).actionsThisYear.push('nacht');
  next.character.money -= nightCost(next);
  const vars = (life(next).vars ??= {});
  vars.naechte = (vars.naechte ?? 0) + 1;
  withRng(next, (rng) => {
    const p = nightPerson(next, content, rng);
    openScene(next, content, rng, 'nacht', { personId: p.id, speaker: p.firstName });
  });
  return { state: next, success: true, text: tr`Samstag, 23 Uhr. Du riechst gut und hast keinen Plan.` };
}

/** Bekanntschaft der Nacht, immer volljährig. */
function nightPerson(state: GameState, content: LifeContent, rng: Rng): Person {
  const age = state.character.age;
  const gender = people(state).partnerGender ?? (playerGender(state) === 'f' ? 'm' : 'f');
  return addPerson(state, content, rng, { role: 'bekannt', gender, ageRange: [Math.max(ADULT_AGE, age - 7), Math.max(ADULT_AGE, age + 7)], origin: 'nachtleben', temp: true, bond: rng.int(35, 60) });
}

const num = (sc: SceneState, k: string) => Number(sc.ctx[k] ?? 0);
const spark = (s: GameState, sc: SceneState, perf: number) => clamp(perf * 0.75 + num(sc, 'funken') * 0.08 + (s.character.stats.looks - 50) / 300 + fameScore(s) / 500, 0.02, 0.95);

/** Seitensprung merken. Ob er auffliegt, entscheiden später Ereignisse (events-nacht.json, Flag affaere). */
function cheat(state: GameState, rng: Rng): string {
  const partner = partnerOf(state);
  if (!partner) return '';
  setFlag(state, 'affaere', true);
  addStat(state, 'happiness', -3);
  if (!rng.chance(0.25)) return '';
  partner.bond = clamp(partner.bond - 30, 0, 100);
  return ` ${tr`${partner.firstName} hat die Nachricht auf deinem Handy gelesen. Es wird ein sehr langes Frühstück.`}`;
}

registerSceneKind('nacht', {
  label: tr`Knistern`,
  chance: spark,
  finish: (state, _content, sc, perf, rng) => {
    const list = people(state);
    const p = list.list.find((x) => x.id === sc.ctx.personId);
    if (num(sc, 'kater') > 0) addStat(state, 'health', -num(sc, 'kater'));
    if (num(sc, 'tattoo') > 0) setFlag(state, 'peinlich_tattoo', true);
    addStat(state, 'happiness', Math.round(perf * 9 - 2));
    const drop = () => { if (p) list.list = list.list.filter((x) => x !== p); };
    let text: string;
    let emoji = '🌙';
    let good = perf >= 0.45;
    if (num(sc, 'heim') > 0) {
      drop();
      text = tr`Du liegst um halb zwei allein im Bett, mit Döner. Ehrlich gesagt: auch eine heiße Nacht.`;
      emoji = '🥙';
    } else if (p && isAdult(state, p) && adultOk(state) && rng.chance(spark(state, sc, perf))) {
      setFlag(state, 'wilde_nacht', true);
      const vars = (life(state).vars ??= {});
      vars.abenteuer = (vars.abenteuer ?? 0) + 1;
      text = rng.pick(DATA.lines.morgen).replaceAll('{name}', p.firstName);
      emoji = '🔥';
      good = true;
      const cheated = cheat(state, rng);
      if (cheated || partnerOf(state)) { drop(); text += cheated; }
      else if (rng.chance(0.3 + perf * 0.25)) {
        p.role = 'partner';
        p.temp = false;
        p.bond = clamp(Math.round(45 + perf * 30), 0, 100);
        setFlag(state, 'inBeziehung', true);
        text += ` ${tr`${p.firstName} bleibt zum Frühstück. Und dann einfach da. Ihr seid zusammen.`}`;
      } else if (rng.chance(0.5)) {
        p.temp = false;
        text += ` ${tr`Ihr tauscht Nummern. Ganz unverbindlich, sagt ihr beide zu schnell.`}`;
      } else drop();
    } else {
      drop();
      text = perf >= 0.45 ? tr`${sc.ctx.speaker ?? ''} gibt dir einen Kuss auf die Wange und steigt ins Taxi. Du stehst noch zehn Minuten da und grinst.`
        : tr`${sc.ctx.speaker ?? ''} musste ganz plötzlich zu einem Zahnarzttermin. Um drei Uhr nachts.`;
      emoji = perf >= 0.45 ? '😘' : '🫠';
    }
    if (num(sc, 'tattoo') > 0) text += ` ${tr`Unter dem Verband an deiner Hüfte: ein Tattoo. Es ist ein Toaster.`}`;
    if (num(sc, 'kater') > 1) text += ` ${tr`Der Kater hat ein eigenes Klingelschild.`}`;
    log(state, text);
    return { text, emoji, good };
  },
});

// ---------------------------------------------------------------------------
// Aktionen mit Personen

registerInteractions({
  options: (state, p) => {
    if (!isAdult(state, p) || !adultOk(state, p) || hasFlag(state, 'inHaft')) return [];
    const out: Interaction[] = [];
    if (p.role === 'partner' || p.role === 'ehepartner') {
      out.push({ id: 'naehe', label: tr`Heiße Nacht`, emoji: '🔥' });
      out.push({ id: 'spiel', label: tr`Etwas Neues ausprobieren`, emoji: '🪶', cost: world.localPrice(state, 60) });
    }
    if (p.role === 'ex') out.push({ id: 'rueckfall', label: tr`Schwach werden`, emoji: '🍷' });
    if (['freund', 'kollege', 'chef', 'bekannt'].includes(p.role)) out.push({ id: 'flirten', label: tr`Flirten`, emoji: '😏' });
    return out;
  },
  run: (state, _content, p, action, rng) => {
    const n = p.firstName;
    const line = (k: keyof typeof DATA.lines) => rng.pick(DATA.lines[k]).replaceAll('{name}', n);
    if (action.id === 'naehe' || action.id === 'spiel') {
      const ok = rng.chance(clamp((action.id === 'naehe' ? 0.45 : 0.3) + p.bond / 160, 0.1, 0.95));
      p.bond = clamp(p.bond + (ok ? rng.int(5, 11) : -2), 0, 100);
      addStat(state, 'happiness', ok ? rng.int(4, 8) : 0);
      if (ok) return { success: true, text: line(action.id as 'naehe' | 'spiel') };
      if (action.id === 'spiel') {
        addStat(state, 'health', -2);
        return { success: false, text: tr`Der Schlüssel für die Handschellen ist weg. Der Schlüsseldienst kennt euch jetzt mit Vornamen.` };
      }
      return { success: false, text: rng.pick([tr`${n} schläft ein, bevor du die Zähne geputzt hast.`, tr`Kerzen, Musik, Krampf im Bein. Ihr schaut stattdessen eine Doku über Ameisen.`]) };
    }
    if (action.id === 'rueckfall') {
      if (!rng.chance(clamp(0.3 + p.bond / 120 + (state.character.stats.looks - 50) / 250, 0.1, 0.8))) {
        addStat(state, 'happiness', -4);
        return { success: false, text: tr`${n} antwortet mit einem Daumen hoch. Nur einem Daumen.` };
      }
      p.bond = clamp(p.bond + 12, 0, 100);
      addStat(state, 'happiness', 4);
      return { success: true, text: line('rueckfall') + cheat(state, rng) };
    }
    // Flirten: aus Spaß kann mehr werden.
    const s = state.character.stats;
    if (!rng.chance(clamp(0.25 + s.looks / 250 + p.bond / 250, 0.1, 0.85))) {
      p.bond = clamp(p.bond - 6, 0, 100);
      if (p.role === 'chef' && life(state).job) life(state).job!.performance = clamp(life(state).job!.performance - 8, 0, 100);
      return { success: false, text: p.role === 'chef' ? tr`${n} schaut dich lange an und lädt dich zum Gespräch mit der Personalabteilung ein.` : tr`Dein Zwinkern wird als Augenleiden gedeutet. ${n} empfiehlt eine gute Praxis.` };
    }
    p.bond = clamp(p.bond + rng.int(5, 10), 0, 100);
    addStat(state, 'happiness', 3);
    if (p.bond < 55 || !rng.chance(0.4)) return { success: true, text: rng.pick([tr`${n} lacht eine Sekunde zu lang. Ihr merkt es beide.`, tr`Eure Hände greifen nach demselben Keks. Niemand lässt los.`, tr`${n} spielt am obersten Knopf. An deinem.`]) };
    const text = tr`Aus „nur ein Glas“ mit ${n} wird eine Nacht, über die ihr im Hellen nicht redet.`;
    setFlag(state, 'wilde_nacht', true);
    return { success: true, text: text + cheat(state, rng) };
  },
});

registerMetric('abenteuer', (c) => (c.state.extra.life as { vars?: Record<string, number> } | undefined)?.vars?.abenteuer ?? 0);
