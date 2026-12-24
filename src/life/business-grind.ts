import type { GameState } from '../core';
import { businessDef, currentBusiness, localFactors, rollFit, type Business } from './business';
import { BASE_WEEK, WEEK_MAX, WEEK_SIDE, weekHours, type Week, type WeekArea } from './business-data';
import { firmMove, runMove, timesDone, type FirmMove } from './business-moves';
import { living } from './people';
import { percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, life } from './util';
import { tr } from '../i18n';

/*
 * Gründeralltag: die Woche einteilen, mit Kundschaft reden, Nächte durcharbeiten, die Idee drehen.
 *
 * - Woche: Blöcke zu zehn Stunden auf Produkt, Kundschaft, Team und Geld. Mehr Stunden bringen mehr, ab 70 leiden Gesundheit,
 *   Glück und die Menschen zu Hause, ab 90 droht ein Burnout (Ereignis burnout_gruender). Neben einem Job gehen drei Blöcke.
 * - Kundenwissen (`insight`): Gespräche verbessern die Idee (fit) ein Stück und zeigen, wie gut sie überhaupt ankommt.
 * - Pivot: Die Idee wird neu gewürfelt. Mit viel Kundenwissen wird das Ergebnis im Schnitt deutlich besser.
 */

export const fitKnown = (b: Business): 'nein' | 'grob' | 'genau' => {
  const i = b.insight ?? 0;
  return i >= 60 || b.years.length > 1 ? 'genau' : i >= 30 ? 'grob' : 'nein';
};

/** Wie viele Blöcke möglich sind: neben einem Job höchstens drei. */
export const weekLimit = (state: GameState): number => (life(state).job ? WEEK_SIDE : WEEK_MAX);
/** Die Woche, wie sie gerade gilt. */
export function weekOf(state: GameState, b: Business): Week {
  if (life(state).job) return b.side && b.week ? b.week : { produkt: 0, kunden: 0, team: 0, geld: 0 };
  return b.week && !b.side ? b.week : BASE_WEEK;
}

export function setWeek(state: GameState, area: WeekArea, blocks: number): GameState {
  const b0 = currentBusiness(state);
  if (!b0) return state;
  const next = clone(state);
  const b = currentBusiness(next)!;
  const w = { ...weekOf(state, b0), [area]: clamp(Math.round(blocks), 0, 6) };
  if (weekHours(w) > weekLimit(state) * 10) return state;
  b.week = w;
  b.side = !!life(state).job;
  return next;
}

/** Was die Woche mit dir macht, je Jahr. */
export function weekToll(state: GameState, b: Business): { health: number; happiness: number; bond: number; burnout: number } {
  const h = weekHours(weekOf(state, b)) + (life(state).job ? 40 : 0);
  const over = Math.max(0, h - 60) / 10;
  return {
    health: -Math.round(over * 1.2),
    happiness: h <= 30 ? 2 : -Math.round(over),
    bond: h <= 40 ? 2 : -Math.round(over * 1.5),
    burnout: h >= 90 ? percent(clamp(0.18 + (h - 90) * 0.014, 0, 0.6)) : 0,
  };
}

/** Jahreswechsel: Folgen der Woche für dich. Verändert state. */
export function yearWeek(state: GameState, b: Business, works: boolean, chance: (p: number) => boolean) {
  b.side = !!life(state).job;
  if (!b.week || (!works && !b.side) || b.ousted) return;
  // Nach einem Jobwechsel passt die alte Woche vielleicht nicht mehr.
  if (weekHours(b.week) > weekLimit(state) * 10) delete b.week;
  const t = weekToll(state, b);
  if (t.health) addStat(state, 'health', t.health);
  if (t.happiness) addStat(state, 'happiness', t.happiness);
  if (t.bond) for (const p of living(state).filter((x) => x.role === 'partner' || x.role === 'ehepartner' || x.role === 'kind')) p.bond = clamp(p.bond + t.bond, 0, 100);
  if (t.burnout && !b.queued && chance(t.burnout / 100)) b.queued = 'burnout_gruender';
}

export function grindMoves(state: GameState, content: LifeContent): FirmMove[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const mk = (x: Parameters<typeof firmMove>[2]) => firmMove(state, b, x);
  const s = state.character.stats;
  const young = b.years.length < 4;
  const digital = !!def.scalable;
  const out = [
    mk({ id: 'gespraeche', emoji: '💬', label: digital ? tr`Mit Nutzern reden` : tr`Der Kundschaft zuhören`, hint: tr`Du lernst, was sie wirklich wollen. Die Idee wird etwas besser.`, load: 7, again: true }),
    mk({ id: 'nacht', emoji: '🌃', label: digital ? tr`Nacht durchbauen` : tr`Nacht durchschuften`, hint: tr`Qualität rauf, deine Augenringe auch`, load: 9, again: true }),
    mk({ id: 'klinken', emoji: '🚪', label: tr`Klinken putzen`, hint: tr`Hundert Absagen, vielleicht ein Großkunde`, load: 8, chance: percent(clamp(0.3 + s.looks / 400 + b.quality / 400 + (b.insight ?? 0) / 400, 0.15, 0.85)), again: true }),
    mk({ id: 'stunt', emoji: '🤹', label: tr`Verrückte Werbeaktion`, hint: tr`Kostet fast nichts. Geht viral oder richtig schief.`, load: 11, cost: Math.max(300 * k, b.lastRevenue * 0.002), chance: percent(clamp(0.3 + s.smarts / 500 + (young ? 0.1 : 0), 0.15, 0.7)), again: true }),
    mk({ id: 'party', emoji: '🍕', label: tr`Pizza fürs Team`, hint: tr`Stimmung rauf, Trubel runter`, load: -8, cost: Math.max(80 * k, (b.staff + b.team.length) * 25 * k), again: true, block: !b.staff && !b.team.length && tr`Allein ist das nur Abendessen.` }),
    mk({ id: 'pivot', emoji: '🔀', label: digital ? tr`Pivot: alles umwerfen` : tr`Konzept komplett umwerfen`, hint: (b.insight ?? 0) >= 50 ? tr`Neue Idee mit viel Kundenwissen. Gute Karten.` : tr`Neue Idee auf gut Glück. Mit mehr Kundenwissen wird sie besser.`, load: 30, cost: Math.max(def.startCost * k * 0.12, b.lastRevenue * 0.08), block: !!b.build && tr`Erst fertig bauen.` || timesDone(state, 'pivot') > 0 && tr`Einmal im Jahr reicht.` }),
  ];
  return b.build ? out.filter((m) => m.id !== 'klinken') : out;
}

export function grindMove(state: GameState, content: LifeContent, id: string) {
  const m = grindMoves(state, content).find((x) => x.id === id);
  if (!m) return { state, success: false, text: tr`Gerade nicht möglich.` };
  return runMove(state, content, m, ({ next, b, def, rng, win, f, bump }) => {
    switch (id) {
      case 'gespraeche': {
        const up = 0.05 * f * (1 + next.character.stats.smarts / 200);
        b.insight = clamp((b.insight ?? 0) + 22 * f, 0, 100);
        b.fit = Math.min(2.2, (b.fit ?? 1) + up);
        return rng.pick([
          tr`💬 Zwanzig Gespräche, neunzehn Beschwerden, ein Geistesblitz.`,
          tr`💬 „Ich benutze das anders herum“, sagt eine Kundin. Und plötzlich ergibt alles Sinn.`,
          tr`💬 Alle loben die Verpackung. Das ist ein Hinweis, wenn auch kein schöner.`,
        ]);
      }
      case 'nacht': {
        const d = Math.max(1, Math.round((3 + next.character.stats.smarts / 25) * f));
        bump('quality', d);
        addStat(next, 'health', -2);
        return tr`🌃 Vier Uhr morgens, sechs Kaffee, Qualität +${d}. Der Schreibtisch hat jetzt einen Abdruck deiner Stirn.`;
      }
      case 'klinken':
        if (win) {
          bump('brand', 5 * f);
          b.cash += Math.round(Math.max(def.startCost * localFactors(next).k * 0.05, b.lastRevenue * 0.03) * f);
          return tr`🚪 Tür 87 geht auf, und dahinter sitzt ein Großkunde mit Vorkasse.`;
        }
        addStat(next, 'happiness', -2);
        return tr`🚪 Hundert Türen, hundertmal Nein. Ein Hund hat dich gemocht.`;
      case 'stunt':
        if (win) {
          bump('brand', 13 * f);
          return rng.pick([
            tr`🤹 Du verkaufst zwei Stunden lang als Hummer verkleidet. Das Video hat drei Millionen Aufrufe.`,
            tr`🤹 Das größte Logo aus Käse der Welt. Alle Zeitungen drucken es.`,
          ]);
        }
        bump('brand', -5);
        return tr`🤹 Die Drohnenshow schreibt versehentlich den Namen der Konkurrenz an den Himmel.`;
      case 'party':
        bump('morale', 7 * f);
        return tr`🍕 Achtzehn Pizzen, eine Ananas-Debatte, alle lachen wieder.`;
      default: {
        // Mit Kundenwissen zählt der beste von mehreren Würfen.
        const old = b.fit ?? 1;
        const tries = 1 + Math.round((b.insight ?? 0) / 40);
        let best = 0;
        for (let i = 0; i < tries; i++) best = Math.max(best, rollFit(def, rng));
        b.fit = best;
        b.pivots = (b.pivots ?? 0) + 1;
        b.insight = Math.round((b.insight ?? 0) * 0.3);
        bump('quality', -8);
        bump('morale', -6);
        for (const p of b.lineup ?? []) p.fresh = 100;
        return best > old
          ? tr`🔀 Alles neu! Die ersten Reaktionen sind deutlich besser als vorher.`
          : tr`🔀 Alles neu! Die ersten Reaktionen: höfliches Nicken. Früher war es wohl besser.`;
      }
    }
  });
}
