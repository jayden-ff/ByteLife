import type { GameState } from '../core';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, withRng } from './util';
import { world } from './world';
import { justice, justiceRule, paroleOption } from './justice';
import { openScene, type SceneStart } from './scenes';
import { tr } from '../i18n';

/*
 * Haftalltag: Jede Aktion einmal pro Jahr. Führung (vars.fuehrung) entscheidet über vorzeitige Entlassung,
 * Fraktionen geben Schutz, Geld oder Ruhe (Jahreswirkung in justice.ts), Ausbruch braucht Vorbereitung.
 */

export type PrisonActionId = 'training' | 'bibliothek' | 'arbeit' | 'kurs' | 'vorbereiten';

export interface PrisonActionDef {
  id: PrisonActionId;
  label: string;
  emoji: string;
  hint: string;
}

export const PRISON_ACTIONS: PrisonActionDef[] = [
  { id: 'training', label: tr`Im Hof trainieren`, emoji: '🏋️', hint: tr`Fitness und Respekt` },
  { id: 'bibliothek', label: tr`Bibliothek`, emoji: '📚', hint: tr`Klugheit, ruhige Stunden` },
  { id: 'arbeit', label: tr`Werkstatt-Schicht`, emoji: '🧰', hint: tr`Etwas Lohn, gut für die Führungsakte` },
  { id: 'kurs', label: tr`Kurs oder Therapie`, emoji: '🧠', hint: tr`Glück und Führung, hilft bei der Anhörung` },
  { id: 'vorbereiten', label: tr`Ausbruch vorbereiten`, emoji: '🗺️', hint: tr`Erhöht die Fluchtchance. Fliegt es auf, gibt es Ärger.` },
];

export function prisonActions(state: GameState) {
  const l = life(state);
  const inside = hasFlag(state, 'inHaft');
  const prep = l.justice?.prison?.prep ?? 0;
  return PRISON_ACTIONS.map((a) => {
    let reason: string | undefined;
    if (!inside) reason = tr`Nur in Haft.`;
    else if (l.actionsThisYear.includes(`haft:${a.id}`)) reason = tr`Dieses Jahr schon.`;
    else if (a.id === 'vorbereiten' && prep >= 3) reason = tr`Der Plan steht.`;
    return { action: a, eligible: !reason, reason };
  });
}

export function doPrisonAction(state: GameState, id: PrisonActionId): { state: GameState; text: string } {
  const opt = prisonActions(state).find((o) => o.action.id === id);
  if (!opt?.eligible) return { state, text: opt?.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push(`haft:${id}`);
  const vars = (l.vars ??= {});
  const j = justice(next);
  const p = (j.prison ??= { since: next.character.age, prep: 0, respect: 20 });
  const text = withRng(next, (rng) => {
    switch (id) {
      case 'training': {
        addStat(next, 'fitness', rng.int(2, 4));
        p.respect = clamp(p.respect + 4, 0, 100);
        return tr`🏋️ Liegestütze, Klimmzüge, Hantelbank. Man nickt dir im Hof zu.`;
      }
      case 'bibliothek': {
        addStat(next, 'smarts', rng.int(2, 4));
        addStat(next, 'happiness', 1);
        return tr`📚 Du liest dich durch das Regal. Die Bibliothekarin kennt schon deinen Geschmack.`;
      }
      case 'arbeit': {
        const pay = world.localPrice(next, rng.int(1200, 2600));
        next.character.money += pay;
        if (rng.chance(0.5)) vars.fuehrung = (vars.fuehrung ?? 0) + 1;
        return tr`🧰 Ein Jahr in der Werkstatt. Lohn: ${formatMoney(pay, next)}.`;
      }
      case 'kurs': {
        addStat(next, 'happiness', 3);
        if (rng.chance(0.6)) vars.fuehrung = (vars.fuehrung ?? 0) + 1;
        if (rng.chance(0.4)) addStat(next, 'smarts', 1);
        return tr`🧠 Du sprichst über dich, deine Taten und was danach kommen soll. Es tut gut.`;
      }
      case 'vorbereiten': {
        const risk = clamp(0.25 - next.character.stats.smarts / 500 - (p.faction === 'basar' ? 0.05 : 0), 0.05, 0.3);
        if (rng.chance(risk)) {
          p.prep = 0;
          vars.fuehrung = (vars.fuehrung ?? 0) - 2;
          return tr`🗺️ Bei einer Zellenkontrolle finden sie deinen Plan. Alles weg, und ein Eintrag in die Akte.`;
        }
        p.prep = Math.min(3, p.prep + 1);
        return tr`🗺️ Der Plan wächst: ${['', tr`Wachwechsel notiert`, tr`Werkzeug besorgt`, tr`Fluchtweg steht`][p.prep]}.`;
      }
    }
  });
  log(next, text);
  return { state: next, text };
}

export function factionOptions(state: GameState, content: LifeContent) {
  const current = life(state).justice?.prison?.faction;
  return (content.crimeData?.factions ?? []).map((f) => ({ faction: f, joined: current === f.id, eligible: hasFlag(state, 'inHaft') && current !== f.id }));
}

/** Einer Fraktion anschließen (oder mit null verlassen). */
export function chooseFaction(state: GameState, content: LifeContent, id: string | null): { state: GameState; text: string } {
  if (!hasFlag(state, 'inHaft')) return { state, text: tr`Nur in Haft.` };
  if (life(state).actionsThisYear.includes('haft:fraktion')) return { state, text: tr`Dieses Jahr schon entschieden.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('haft:fraktion');
  const j = justice(next);
  const p = (j.prison ??= { since: next.character.age, prep: 0, respect: 20 });
  const f = id ? content.crimeData?.factions.find((x) => x.id === id) : undefined;
  let text: string;
  if (!f) {
    const old = content.crimeData?.factions.find((x) => x.id === p.faction);
    p.faction = undefined;
    text = old ? tr`Du gehst ${old.name} ab jetzt aus dem Weg. Das merken sie sich.` : tr`Du bleibst für dich.`;
    if (old) addStat(next, 'happiness', -3);
  } else {
    p.faction = f.id;
    j.rep = clamp(j.rep + 3, 0, 100);
    text = tr`${f.emoji} Du gehörst jetzt zu ${f.name}.`;
  }
  log(next, text);
  return { state: next, text };
}

/** Anhörung zur vorzeitigen Entlassung (Szene). */
export function startParole(state: GameState, content: LifeContent): SceneStart {
  const o = paroleOption(state);
  if (!o.eligible) return { state, success: false, text: o.reason ?? tr`Nicht möglich.` };
  const next = clone(state);
  const l = life(next);
  l.actionsThisYear.push('haft:anhoerung');
  const j = justice(next);
  const conduct = l.vars?.fuehrung ?? 0;
  withRng(next, (rng) =>
    openScene(next, content, rng, 'anhoerung', {
      conduct,
      faction: j.prison?.faction ? 1 : 0,
      lawyer: j.lawyer ?? 0,
      bonus: (j.lawyer ?? 0) * 0.04,
      prison: justiceRule(next).prison,
    }),
  );
  return { state: next, success: true, text: tr`Die Kommission erwartet dich.` };
}
