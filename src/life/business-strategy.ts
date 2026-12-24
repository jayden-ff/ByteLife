import type { GameState } from '../core';
import { businessDef, currentBusiness, localFactors, type Business } from './business';
import { projectCost } from './business-build';
import { BIG_PROJECTS, CROSSROADS, FOREIGN, fxTags, openCrossroads, STAGES, stageOf, worksChance, worksCost, type BigProject, type BuildMode, type Crossroad, type ForeignMarket } from './business-data';
import { firmMove, runMove, vetoBlock, type FirmMove } from './business-moves';
import { percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, niceMoney } from './util';
import { world } from './world';
import { tr } from '../i18n';

/*
 * Ausbau: Mit der Größe der Firma öffnen sich Weichen (eine Richtung wählen, dauerhafte Wirkung), Auslandsmärkte und
 * Großprojekte über mehrere Jahre. Was davon wirkt, steht in firma.json und wird in business-data.ts (modsOf) addiert.
 */

export interface PathView { id: string; emoji: string; name: string; text: string; tags: ReturnType<typeof fxTags>; chosen: boolean; move: FirmMove }
export interface CrossroadView { road: Crossroad; open: boolean; locked?: string; paths: PathView[] }

/** Alle Weichen mit ihren Wegen. Erste Wahl ist frei, ein Kurswechsel kostet. */
export function crossroads(state: GameState): CrossroadView[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const { k } = localFactors(state);
  const stage = stageOf(b, k);
  return CROSSROADS.map((road) => {
    const chosen = b.choices?.[road.id];
    const locked = road.stufe > stage ? tr`Ab Größe „${STAGES[road.stufe].name}“` : undefined;
    return {
      road, open: !locked && !chosen, locked,
      paths: road.wege.map((w) => ({
        id: w.id, emoji: w.emoji, name: w.name, text: w.text, tags: fxTags(w.fx), chosen: chosen === w.id,
        move: firmMove(state, b, {
          id: 'weiche', target: `${road.id}/${w.id}`, emoji: w.emoji, label: w.name,
          hint: chosen ? tr`Kurswechsel: teuer und unruhig` : w.text,
          load: chosen ? 35 : 4,
          cost: chosen ? Math.max(3000 * k, b.lastRevenue * 0.04) : 0,
          block: locked ?? (chosen === w.id && tr`So läuft es schon.`),
        }),
      })),
    };
  });
}

export function choosePath(state: GameState, content: LifeContent, roadId: string, pathId: string) {
  const v = crossroads(state).find((x) => x.road.id === roadId);
  const p = v?.paths.find((x) => x.id === pathId);
  if (!v || !p) return { state, success: false, text: tr`Gerade nicht möglich.` };
  const again = !!currentBusiness(state)!.choices?.[roadId];
  return runMove(state, content, p.move, ({ b, bump }) => {
    (b.choices ??= {})[roadId] = pathId;
    if (again) bump('morale', -10);
    return again ? tr`${p.emoji} Kurswechsel bei {firma}: ab jetzt „${p.name}“. Die alten Poster müssen runter.` : tr`${p.emoji} ${v.road.name}: {firma} setzt auf „${p.name}“.`;
  });
}

// ---------------------------------------------------------------------------
// Ausland

export interface MarketView { market: ForeignMarket; done: boolean; tags: ReturnType<typeof fxTags>; move: FirmMove }

export function foreignMarkets(state: GameState, content: LifeContent): MarketView[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const home = world.countryId(state);
  const stage = stageOf(b, k);
  const cost = Math.max(def.startCost * k * 0.6, b.lastRevenue * 0.16, 40_000 * k);
  return FOREIGN.filter((m) => !m.heim.includes(home)).map((m) => {
    const done = !!b.regions?.includes(m.id);
    return {
      market: m, done, tags: fxTags({ demand: m.groesse, ...m.fx }),
      move: firmMove(state, b, {
        id: 'ausland', target: m.id, emoji: m.emoji, label: m.name, hint: m.text, load: 24,
        cost: niceMoney(cost * (0.5 + m.groesse * 3)),
        chance: percent(clamp(0.45 + b.quality / 260 + b.brand / 450 - m.huerde - (b.strain ?? 0) / 260, 0.06, 0.9)),
        block: done ? tr`Schon vor Ort.` : b.build ? tr`Erst fertig bauen.` : stage < 2 ? tr`Ab Größe „${STAGES[2].name}“` : vetoBlock(b),
      }),
    };
  });
}

export function enterMarket(state: GameState, content: LifeContent, id: string) {
  const v = foreignMarkets(state, content).find((x) => x.market.id === id);
  if (!v) return { state, success: false, text: tr`Gerade nicht möglich.` };
  const m = v.market;
  return runMove(state, content, v.move, ({ next, b, win, bump }) => {
    if (!win) {
      bump('morale', -5);
      return tr`${m.emoji} ${m.name}: Das Werbeplakat bedeutet dort leider etwas ganz anderes. Rückzug.`;
    }
    (b.regions ??= []).push(id);
    addStat(next, 'happiness', 4);
    bump('brand', 4);
    return tr`${m.emoji} {firma} ist jetzt auch dort: ${m.name}. Die erste Kundin macht ein Selfie mit dir.`;
  });
}

// ---------------------------------------------------------------------------
// Großprojekte

export interface ProjectView { project: BigProject; tags: ReturnType<typeof fxTags>; cost: number; chance: number; move: FirmMove }

export function bigProjects(state: GameState, content: LifeContent): ProjectView[] {
  const b = currentBusiness(state);
  if (!b) return [];
  const def = businessDef(content, b.id)!;
  const { k } = localFactors(state);
  const stage = stageOf(b, k);
  const kind = def.scalable ? 'digital' : 'lokal';
  return BIG_PROJECTS.filter((p) => (!p.nur || p.nur === kind) && !b.done?.includes(p.id) && b.project?.id !== p.id && p.stufe <= stage + 1).map((p) => {
    const cost = projectCost(b, p.id, k);
    return {
      project: p, tags: fxTags(p.fx), cost,
      chance: percent(worksChance(p.chance, b, { step: 0, mode: 'normal', slips: 0 })),
      move: firmMove(state, b, {
        id: 'projekt', target: p.id, emoji: p.emoji, label: p.name, hint: p.text, load: 12,
        block: b.build ? tr`Erst fertig bauen.` : !b.years.length ? tr`Nach dem ersten vollen Jahr` : p.stufe > stage ? tr`Ab Größe „${STAGES[p.stufe].name}“` : b.project ? tr`Ein Großprojekt nach dem anderen.` : b.cash < cost ? tr`Kasse reicht nicht (${formatMoney(cost, state)}).` : vetoBlock(b),
      }),
    };
  });
}

export function startProject(state: GameState, content: LifeContent, id: string) {
  const v = bigProjects(state, content).find((x) => x.project.id === id);
  if (!v) return { state, success: false, text: tr`Gerade nicht möglich.` };
  return runMove(state, content, v.move, ({ b }) => {
    b.project = { id, step: 0, mode: 'normal', slips: 0 };
    return tr`${v.project.emoji} Großprojekt gestartet: ${v.project.name}. Der erste Spatenstich trifft eine Leitung, aber eine kleine.`;
  });
}

/** Aufhören: Das bisherige Geld ist weg. */
export function stopProject(state: GameState) {
  const b0 = currentBusiness(state);
  if (!b0?.project) return { state, success: false, text: tr`Gerade nicht möglich.` };
  const next = clone(state);
  const b = currentBusiness(next)!;
  const p = BIG_PROJECTS.find((x) => x.id === b.project!.id);
  delete b.project;
  b.morale = clamp(b.morale - 5, 0, 100);
  return { state: next, success: true, text: tr`🧯 ${p?.name ?? ''} ist abgeblasen. Es bleibt eine sehr teure Grube.` };
}

/** Bauweise für Bauphase oder Großprojekt. */
export function setBuildMode(state: GameState, mode: BuildMode): GameState {
  const next = clone(state);
  const b = currentBusiness(next);
  const w = b?.build ?? b?.project;
  if (w) w.mode = mode;
  return next;
}

export interface SiteView { emoji: string; name: string; steps: string[]; step: number; mode: BuildMode; cost: number; chance: number; slips: number; short: boolean; opening: boolean }

/** Laufende Baustelle (Bauphase der Firma oder Großprojekt). */
export function siteView(state: GameState, content: LifeContent, mode?: BuildMode): SiteView | undefined {
  const b = currentBusiness(state);
  if (!b) return undefined;
  const { k } = localFactors(state);
  const def = businessDef(content, b.id)!;
  if (b.build && def.build) {
    const w = { ...b.build, mode: mode ?? b.build.mode };
    const st = def.build[w.step];
    const cost = worksCost(st.cost * k, w);
    return { emoji: st.emoji, name: st.name, steps: def.build.map((x) => x.name), step: w.step, mode: w.mode, cost, chance: percent(worksChance(st.chance, b, w)), slips: w.slips, short: b.cash < cost, opening: true };
  }
  const p = b.project && BIG_PROJECTS.find((x) => x.id === b.project!.id);
  if (!b.project || !p) return undefined;
  const w = { ...b.project, mode: mode ?? b.project.mode };
  const cost = worksCost(projectCost(b, p.id, k), w);
  return { emoji: p.emoji, name: p.name, steps: p.etappen, step: w.step, mode: w.mode, cost, chance: percent(worksChance(p.chance, b, w)), slips: w.slips, short: b.cash < cost, opening: false };
}

// ---------------------------------------------------------------------------
// Größe

/** Größenstufe fortschreiben. Gibt eine Zeile zurück, wenn es eine neue ist. Verändert state und b. */
export function yearStage(state: GameState, b: Business): string | undefined {
  const { k } = localFactors(state);
  const now = stageOf(b, k);
  if (now <= (b.stage ?? 0)) return undefined;
  b.stage = now;
  addStat(state, 'happiness', 4);
  const s = STAGES[now];
  const open = openCrossroads(b, k).find((c) => c.stufe === now);
  void life;
  return open ? tr`${s.emoji} {firma} ist jetzt: ${s.name}. ${s.text} Eine neue Weiche wartet: ${open.name}.` : tr`${s.emoji} {firma} ist jetzt: ${s.name}. ${s.text}`;
}
