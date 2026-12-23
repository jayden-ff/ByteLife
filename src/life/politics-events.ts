import type { GameState, Rng, StatKey } from '../core';
import { citySize, getCity, getCountry, world as worldState } from '../world';
import { sentence } from './crime';
import { formatLifeText, partnerOf } from './people';
import { pickOptions, poolIndex, settleWindow, widenWindow, type MarketPrompt, type PromptOption } from './prompts';
import { percent } from './random';
import { openCase } from './justice';
import { registerLifeEffect } from './rules';
import { advisorTier } from './hooks';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, life, setFlag, withRng } from './util';
import { world } from './world';
import {
  allOffices,
  countryPolitics,
  endOffice,
  ensureIndicators,
  experience,
  highestRank,
  IND_KEYS,
  officeDef,
  officeTitle,
  openPress,
  partyDef,
  now,
  politics,
  polContent,
  recomputePolicy,
  resolveCoalition,
  takeOffice,
  type IssueDef,
  type OfficeDef,
  type PolEffects,
  type PolOption,
} from './politics';
import { tr } from '../i18n';

/*
 * Entscheidungen im politischen Leben: Gesetzesvorhaben und Abstimmungen im Amt, Skandale,
 * Bestechungsangebote, Ermittlungen, Ernennungen (Ministerposten) und Koalitionsverhandlungen.
 * Höchstens eine Entscheidung pro Jahr. Unbeantwortet gilt beim nächsten Altern defaultIndex.
 *
 * Wirkung einer Antwort:
 * - Beliebtheit, Bekanntheit, Rückhalt direkt aus den Daten.
 * - Passt die Richtung (lean) zur eigenen Partei, steigt der Rückhalt (Skalarprodukt × 3), sonst sinkt er.
 * - Kennzahlen (Wirtschaft, Soziales, Umwelt, Sicherheit, Haushalt) gelten am Ort des Amts.
 * - Gesetze mit policy wirken auf das Spiel am Wohnort (Miete, Grundsteuer, Bauen, Steuern, Polizei).
 */

const ISSUE_COOLDOWN = 6;

type Source = 'issue' | 'scandal' | 'offer';

function placeText(state: GameState, text: string, amount = 0): string {
  const w = worldState(state);
  const country = getCountry(w.countryId);
  const region = country.regions.find((r) => r.id === w.regionId)?.name ?? '';
  const t = text
    .replace(/\{stadt\}/g, getCity(w.cityId).name)
    .replace(/\{land\}/g, region)
    .replace(/\{staat\}/g, country.name)
    .replace(/\{betrag\}/g, formatMoney(amount, state));
  return formatLifeText(state, t);
}

function currentDef(state: GameState, content: LifeContent): OfficeDef | null {
  const o = politics(state)?.office;
  return o ? officeDef(state, content, o.id) : null;
}

function statChance(state: GameState, stat: StatKey, min: number): number {
  return clamp(0.5 + (state.character.stats[stat] - min) / 50, 0.08, 0.92);
}

function inGov(state: GameState): boolean {
  const p = politics(state);
  return !!p?.party && !!p.gov?.parties.includes(p.party);
}

function voteChance(state: GameState): number {
  const p = politics(state)!;
  return clamp((inGov(state) ? 0.7 : 0.3) + (p.partyRank - 50) / 200, 0.1, 0.9);
}

/** Erfolgschance einer Antwort, null ohne Zufall. */
export function polOptionChance(state: GameState, o: PolOption): number | null {
  if (o.chance !== undefined) return o.chance;
  if (o.check) return statChance(state, o.check, o.min ?? 50);
  if (o.vote) return voteChance(state);
  return null;
}

function partyShift(state: GameState, content: LifeContent, o: PolOption): number {
  const p = politics(state);
  const party = partyDef(content, p?.party);
  const lean = o.lean ? Math.round((o.lean[0] * party!.lean[0] + o.lean[1] * party!.lean[1]) * 3) : 0;
  return party ? lean : 0;
}

function signed(v: number): string {
  return v > 0 ? `+${v}` : `${v}`;
}

function optionHint(state: GameState, content: LifeContent, o: PolOption): string {
  const parts: string[] = [];
  if (o.approval) parts.push(`👍 ${signed(o.approval)}`);
  const pr = (o.partyRank ?? 0) + partyShift(state, content, o);
  if (pr && politics(state)?.party) parts.push(`🏛️ ${signed(pr)}`);
  if (o.fame) parts.push(`📣 ${signed(o.fame)}`);
  const inds = polContent(content).indicators;
  for (const [k, v] of Object.entries(o.ind ?? {}).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2)) parts.push(`${inds.find((i) => i.id === k)?.emoji ?? ''} ${signed(v)}`);
  if (o.take || o.takeFunds || o.heat && o.heat > 0) parts.push(tr`⚠️ Risiko`);
  if (o.resign) parts.push(tr`🚪 Rücktritt`);
  return parts.join(' · ');
}

function issuePrompt(state: GameState, content: LifeContent, issue: IssueDef, src: Source, amount = 0): MarketPrompt {
  const safe = Math.max(0, issue.options.findIndex((o) => polOptionChance(state, o) === null && !o.take && !o.takeFunds && !o.resign && !o.scene && !o.switchParty));
  const idx = pickOptions(state, `pol/${issue.id}`, issue.options, issue.options.map((_, i) => i), safe);
  const options: PromptOption[] = idx.map((i) => {
    const o = issue.options[i];
    const c = polOptionChance(state, o);
    return { label: placeText(state, o.label, amount), hint: o.hint ?? optionHint(state, content, o), ...(c !== null ? { chance: percent(c) } : {}) };
  });
  return {
    kind: `${src}:${issue.id}`,
    emoji: issue.emoji,
    title: issue.title,
    text: placeText(state, issue.text, amount),
    options,
    defaultIndex: Math.max(0, idx.indexOf(safe)),
    data: { amount, idx: idx.join(',') },
  };
}

// ---------------------------------------------------------------------------
// Passende Inhalte

function fits(state: GameState, content: LifeContent, issue: IssueDef, def: OfficeDef | null): boolean {
  const p = politics(state)!;
  const w = issue.when ?? {};
  if (w.minFame !== undefined && p.fame < w.minFame) return false;
  if (w.minHeat !== undefined && p.heat < w.minHeat) return false;
  if (w.minRank !== undefined && (def?.rank ?? 0) < w.minRank) return false;
  if (w.hasPartner !== undefined && !!partnerOf(state) !== w.hasPartner) return false;
  if (w.qual && !world.qualifications(state).some((q) => w.qual!.includes(q.id))) return false;
  if (w.citysize && !w.citysize.includes(citySize(getCity(worldState(state).cityId).population))) return false;
  if (w.indicatorBelow || w.indicatorAbove) {
    if (!p.office) return false;
    const ind = p.indicators[p.office.placeKey] ?? {};
    for (const [k, v] of Object.entries(w.indicatorBelow ?? {})) if ((ind[k] ?? 50) >= v) return false;
    for (const [k, v] of Object.entries(w.indicatorAbove ?? {})) if ((ind[k] ?? 50) <= v) return false;
  }
  void content;
  return true;
}

function roleFits(issue: IssueDef, def: OfficeDef, presidential: boolean): boolean {
  const levels = issue.levels ?? [def.level];
  const level = def.id === 'praesident' && presidential ? ['staat', 'bund'] : [def.level];
  if (!levels.some((l) => level.includes(l))) return false;
  const role = issue.role ?? 'any';
  if (role === 'any') return true;
  if (role === 'ceremonial') return !!def.ceremonial;
  if (role === 'exec') return !!def.exec && !def.ceremonial;
  return !def.exec;
}

function pickIssue(state: GameState, content: LifeContent, rng: Rng, age: number): IssueDef | null {
  const p = politics(state)!;
  const def = currentDef(state, content);
  if (!def) return null;
  const presidential = countryPolitics(state, content)?.executive === 'president';
  const pool = polContent(content).issues.filter((i) => (i.weight ?? 1) > 0 && roleFits(i, def, presidential) && fits(state, content, i, def) && age - (p.promptAges[`issue:${i.id}`] ?? -99) >= ISSUE_COOLDOWN && !(i.once && p.promptAges[`issue:${i.id}`] !== undefined));
  if (!pool.length) return null;
  const ministry = p.office?.ministry;
  const weights = pool.map((i) => (i.weight ?? 1) * (ministry ? (i.ministry === ministry ? 4 : i.ministry ? 0.3 : 1) : 1));
  return pool[rng.weightedIndex(weights)];
}

function pickFrom(list: IssueDef[], state: GameState, content: LifeContent, rng: Rng, age: number, src: Source): IssueDef | null {
  const p = politics(state)!;
  const def = currentDef(state, content);
  const pool = list.filter((i) => fits(state, content, i, def) && (i.minRank === undefined || (def?.rank ?? 0) >= i.minRank) && age - (p.promptAges[`${src}:${i.id}`] ?? -99) >= ISSUE_COOLDOWN && !(i.once && p.promptAges[`${src}:${i.id}`] !== undefined));
  return pool.length ? pool[rng.weightedIndex(pool.map((i) => i.weight ?? 1))] : null;
}

// ---------------------------------------------------------------------------
// Ermittlungen und Ernennungen

function investigationPrompt(state: GameState): MarketPrompt {
  const p = politics(state)!;
  const lawyer = world.localPrice(state, 40_000);
  // PR-Berater und Anwalt unter Vertrag (advisors.ts) verbessern die Chancen.
  const deny = clamp(0.65 - p.heat / 180 + 0.05 * advisorTier(state, 'pr') + 0.04 * advisorTier(state, 'anwalt'), 0.15, 0.8);
  const options: PromptOption[] = [{ label: tr`Alles abstreiten`, hint: tr`Klappt es nicht, kommt es zum Prozess`, chance: percent(deny) }];
  if (state.character.money >= lawyer) options.push({ label: tr`Top-Kanzlei engagieren (${formatMoney(lawyer, state)})`, hint: tr`Teuer, aber die Chancen steigen`, chance: percent(deny + 0.2) });
  options.push({ label: tr`Gestehen und zurücktreten`, hint: tr`Mildes Urteil, aber die Karriere ist vorbei` });
  return {
    kind: 'ermittlung',
    emoji: '🚔',
    title: tr`Ermittlungen gegen dich`,
    text: tr`Die Staatsanwaltschaft ermittelt wegen Bestechlichkeit. Hausdurchsuchung im Büro, Reporter vor der Tür.`,
    options,
    defaultIndex: 0,
    data: { deny, lawyer: options.length === 3 ? lawyer : 0, ids: options.length === 3 ? 'abstreiten,kanzlei,gestehen' : 'abstreiten,gestehen' },
  };
}

/**
 * Strafverfahren wegen Korruption: eröffnet eine Akte im Justizmodul (Vorteilsnahme, Schwere 3).
 * Die Beweislage ist nach der Anklage hoch, Festnahme, Verhör und Prozess laufen über justice.ts.
 */
function corruptionCase(state: GameState, content: LifeContent, rng: Rng, evidence: number) {
  openCase(state, content, rng, { crimeId: 'vorteilsnahme', title: tr`Bestechlichkeit im Amt`, emoji: '🏛️', severity: 3, evidence });
}

function resolveInvestigation(state: GameState, content: LifeContent, rng: Rng, prompt: MarketPrompt, index: number): string {
  const p = politics(state)!;
  const hasLawyer = Number(prompt.data.lawyer) > 0;
  const confessIndex = hasLawyer ? 2 : 1;
  if (index === confessIndex) {
    endOffice(state, content, tr`Rücktritt`);
    p.partyRank = clamp(p.partyRank - 30, 0, 100);
    p.approval = clamp(p.approval - 10, 0, 100);
    p.heat = 0;
    return tr`🧾 Du gestehst und trittst zurück. ${sentence(state, 2, rng, 0.7)}`;
  }
  if (index === 1 && hasLawyer) state.character.money -= Number(prompt.data.lawyer);
  const chance = Number(prompt.data.deny) + (index === 1 && hasLawyer ? 0.2 : 0);
  if (rng.chance(chance)) {
    p.heat = 10;
    p.approval = clamp(p.approval - 6, 0, 100);
    p.fame = clamp(p.fame + 4, 0, 100);
    return tr`⚖️ Das Verfahren wird mangels Beweisen eingestellt. Ein Schatten bleibt.`;
  }
  const had = p.office?.title;
  endOffice(state, content, tr`Anklage`);
  p.partyRank = clamp(p.partyRank - 30, 0, 100);
  p.approval = clamp(p.approval - 20, 0, 100);
  p.heat = 0;
  corruptionCase(state, content, rng, 60 + Math.min(30, p.bribes * 8));
  return tr`🚨 Anklage wegen Bestechlichkeit!${had ? tr` Du verlierst dein Amt als ${had}.` : ''} Die Staatsanwaltschaft führt jetzt eine Akte gegen dich.`;
}

function appointmentPrompt(state: GameState, content: LifeContent, def: OfficeDef, rng: Rng): MarketPrompt {
  const title = officeTitle(state, def);
  if (def.id === 'minister') {
    const ms = [...polContent(content).ministries];
    const picks: typeof ms = [];
    while (picks.length < 3 && ms.length) picks.push(ms.splice(rng.int(0, ms.length - 1), 1)[0]);
    const data: Record<string, string | number> = { officeId: def.id, amt: title, ids: 'm0,m1,m2,nein' };
    picks.forEach((m, i) => (data[`m${i}`] = m.id));
    return {
      kind: 'ernennung',
      emoji: '💼',
      title: tr`Ein Anruf aus der Regierungszentrale`,
      text: tr`Die Regierung bildet ihr Kabinett um. Du sollst ${title} werden. Welches Ressort willst du?`,
      options: [...picks.map((m) => ({ label: `${m.emoji} ${m.name}`, hint: tr`Vollzeit, dein bisheriges Amt endet` })), { label: tr`Ablehnen`, hint: tr`Du bleibst, wo du bist` }],
      defaultIndex: picks.length,
      data,
    };
  }
  return {
    kind: 'ernennung',
    emoji: def.emoji,
    title: tr`Eine Ernennung`,
    text: tr`Du wirst gefragt, ob du ${title} werden willst.`,
    options: [{ label: tr`Annehmen`, hint: tr`Vollzeit, dein bisheriges Amt endet` }, { label: tr`Ablehnen` }],
    defaultIndex: 1,
    data: { officeId: def.id, amt: title, ids: 'ja,nein' },
  };
}

function resolveAppointment(state: GameState, content: LifeContent, prompt: MarketPrompt, index: number): string {
  const def = officeDef(state, content, String(prompt.data.officeId));
  if (!def) return '';
  const p = politics(state)!;
  const ministry = prompt.data[`m${index}`];
  const accepted = def.id === 'minister' ? typeof ministry === 'string' : index === 0;
  if (!accepted) {
    p.partyRank = clamp(p.partyRank - 2, 0, 100);
    return tr`🙅 Du lehnst ab. In der Partei wird das registriert.`;
  }
  takeOffice(state, content, def, typeof ministry === 'string' ? { ministry } : {});
  if (typeof ministry === 'string' && p.office) {
    const m = polContent(content).ministries.find((x) => x.id === ministry);
    p.office.title = `${officeTitle(state, def)} (${m?.name ?? ministry})`;
  }
  return tr`🎉 Vereidigt! Du bist jetzt ${p.office?.title ?? officeTitle(state, def)}.`;
}

function appointmentCandidate(state: GameState, content: LifeContent): OfficeDef | null {
  const p = politics(state)!;
  if (!p.party) return null;
  const curRank = currentDef(state, content)?.rank ?? 0;
  const exp = experience(state, content);
  const options = allOffices(state, content)
    .filter((d) => d.kind === 'appointed' && d.rank > curRank && state.character.age >= d.minAge)
    .filter((d) => (d.need.partyRank ?? 0) <= p.partyRank && (d.need.experience ?? 0) <= exp && (d.need.fame ?? 0) <= p.fame)
    .filter((d) => (d.scope === 'country' ? inGov(state) : true))
    .filter((d) => (d.need.prior ?? 0) <= highestRank(state, content))
    .filter((d) => d.id !== 'minister' || ['parlament', 'senat', 'landeschef'].includes(politics(state)?.office?.id ?? '') || p.fame >= 60)
    .sort((a, b) => b.rank - a.rank);
  return options[0] ?? null;
}

// ---------------------------------------------------------------------------
// Würfeln und Auflösen

function setPrompt(state: GameState, prompt: MarketPrompt, key: string, age: number) {
  const p = politics(state)!;
  widenWindow(state, prompt);
  p.prompt = prompt;
  p.promptAges[key] = age;
}

function roll(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const p = politics(state);
  if (!p || p.prompt) return;
  const def = currentDef(state, content);

  // 1. Ermittlungen bei hohem Verdacht
  if (p.heat > 15 && rng.chance(Math.min(0.6, (p.heat / 150) * (1 + p.fame / 200)))) {
    setPrompt(state, investigationPrompt(state), 'ermittlung', age);
    return;
  }
  // 2. Folgeereignisse
  const due = p.queue.findIndex((q) => q.age <= age);
  if (due >= 0) {
    const q = p.queue.splice(due, 1)[0];
    const issue = polContent(content).issues.find((i) => i.id === q.issue);
    if (issue && p.office) {
      setPrompt(state, issuePrompt(state, content, issue, 'issue'), `issue:${issue.id}`, age);
      return;
    }
  }
  // 3. Ernennung
  const appoint = appointmentCandidate(state, content);
  if (appoint && age - (p.promptAges.ernennung ?? -99) >= 2 && rng.chance(appoint.id === 'minister' ? 0.035 : 0.08)) {
    setPrompt(state, appointmentPrompt(state, content, appoint, rng), 'ernennung', age);
    return;
  }
  // 4. Skandale
  if ((p.office || p.fame >= 15) && rng.chance(0.05 + p.fame / 1200 + p.heat / 400)) {
    const s = pickFrom(polContent(content).scandals, state, content, rng, age, 'scandal');
    if (s) {
      setPrompt(state, issuePrompt(state, content, s, 'scandal'), `scandal:${s.id}`, age);
      return;
    }
  }
  if (!def) return;
  // 5. Bestechungsangebote
  if (rng.chance(0.09 + def.rank * 0.01)) {
    const o = pickFrom(polContent(content).offers, state, content, rng, age, 'offer');
    if (o) {
      const amount = world.localPrice(state, Math.round((o.amount ?? 10000) * (0.5 + def.rank * 0.3) * (0.8 + rng.next() * 0.4)));
      setPrompt(state, issuePrompt(state, content, o, 'offer', amount), `offer:${o.id}`, age);
      return;
    }
  }
  // 6. Gesetzesvorhaben und Abstimmungen
  if (rng.chance(def.exec ? 0.75 : 0.55)) {
    const issue = pickIssue(state, content, rng, age);
    if (issue) setPrompt(state, issuePrompt(state, content, issue, 'issue'), `issue:${issue.id}`, age);
  }
}

function applyEffects(state: GameState, content: LifeContent, rng: Rng, e: PolEffects, opts: { worldOk: boolean; amount: number; src: Source; issue: IssueDef }) {
  const p = politics(state)!;
  // Entscheidungen wirken auf die Beliebtheit gedämpft (Wähler vergessen schnell).
  if (e.approval) p.approval = clamp(p.approval + e.approval * (opts.src === 'issue' ? 0.6 : 1), 0, 100);
  if (e.fame) p.fame = clamp(p.fame + e.fame, 0, 100);
  if (e.partyRank && p.party) p.partyRank = clamp(p.partyRank + e.partyRank, 0, 100);
  if (e.heat) p.heat = clamp(p.heat + e.heat, 0, 100);
  for (const [k, v] of Object.entries(e.stats ?? {}) as [StatKey, number][]) addStat(state, k, v);
  if (e.money) state.character.money += world.localPrice(state, e.money);
  if (opts.src === 'scandal' && (e.approval ?? 0) < 0) p.scandalPenalty = Math.min(0.1, p.scandalPenalty - (e.approval ?? 0) / 400);
  if (opts.worldOk && p.office) {
    const ind = ensureIndicators(p, p.office.placeKey, rng);
    for (const [k, v] of Object.entries(e.ind ?? {})) if ((IND_KEYS as readonly string[]).includes(k)) ind[k] = clamp(Math.round((ind[k] ?? 50) + v), 0, 100);
    if (e.law || e.policy) {
      p.laws.push({ title: e.law ?? opts.issue.title, emoji: opts.issue.emoji, age: now(state), placeKey: p.office.placeKey, placeName: p.office.placeName, ...(e.policy ? { policy: e.policy } : {}) });
      if (p.laws.length > 60) p.laws.splice(0, p.laws.length - 60);
      recomputePolicy(state);
    }
  }
  if (e.follow) p.queue.push({ issue: e.follow.issue, age: now(state) + e.follow.inYears });
  if (e.take) {
    state.character.money += opts.amount;
    p.bribes += 1;
    setFlag(state, 'bestechlich', true);
  }
  if (e.takeFunds) p.funds += opts.amount;
  if (e.fundsShare) p.funds += Math.round(opts.amount * e.fundsShare);
  if (e.partnerBond) {
    const partner = partnerOf(state);
    if (partner) partner.bond = clamp(partner.bond + e.partnerBond, 0, 100);
  }
  if (e.loseDoctor) {
    const w = state.extra.world as { qualifications?: { id: string }[] } | undefined;
    if (w?.qualifications) w.qualifications = w.qualifications.filter((q) => q.id !== 'doktor');
  }
  if (e.switchParty) {
    const here = Object.keys(countryPolitics(state, content)?.parties ?? {}).filter((id) => id !== p.party);
    if (here.length) {
      p.party = rng.pick(here);
      p.partyRank = 40;
      p.leader = false;
      setFlag(state, 'parteichef', false);
    }
  }
  if (e.scene === 'presse') openPress(state, content, rng, 'scandal');
  if (e.resign) endOffice(state, content, tr`Rücktritt`);
}

function resolveIssue(state: GameState, content: LifeContent, rng: Rng, prompt: MarketPrompt, index: number): string {
  const [src, id] = prompt.kind.split(':') as [Source, string];
  const list = src === 'issue' ? polContent(content).issues : src === 'scandal' ? polContent(content).scandals : polContent(content).offers;
  const issue = list.find((i) => i.id === id);
  const o = issue?.options[poolIndex(prompt, index)];
  if (!issue || !o) return '';
  const p = politics(state)!;
  const c = polOptionChance(state, o);
  const ok = c === null ? true : rng.chance(c);
  const e: PolEffects = ok ? o : { ...(o.fail ?? {}), reply: o.fail?.reply ?? tr`Es klappt nicht.` };
  const def = currentDef(state, content);
  const legislative = !!def && !def.exec;
  if (p.party) p.partyRank = clamp(p.partyRank + partyShift(state, content, o), 0, 100);
  const worldOk = legislative ? !!o.vote && ok : true;
  applyEffects(state, content, rng, e, { worldOk, amount: Number(prompt.data.amount) || 0, src, issue });
  return `${issue.emoji} ${placeText(state, e.reply ?? '', Number(prompt.data.amount) || 0)}`;
}

/** Löst die offene Entscheidung auf. Verändert state. */
function resolve(state: GameState, content: LifeContent, rng: Rng, index: number): string {
  const p = politics(state);
  const prompt = p?.prompt;
  if (!p || !prompt) return '';
  p.prompt = null;
  const own: Record<string, (i: number) => string> = {
    wahl: () => '',
    koalition: (i) => resolveCoalition(state, content, rng, prompt, i),
    ermittlung: (i) => resolveInvestigation(state, content, rng, prompt, i),
    ernennung: (i) => resolveAppointment(state, content, prompt, i),
  };
  if (own[prompt.kind]) return settleWindow(state, content, rng, prompt, index, own[prompt.kind]);
  return resolveIssue(state, content, rng, prompt, index);
}

/** Politische Folgen für Zusatzantworten (prompts.json): { "approval": 3, "partyRank": -2, "fame": 4, "heat": 5 }. */
registerLifeEffect('politik', () => (s, v) => {
  const p = politics(s);
  if (p) for (const [k, d] of Object.entries(v as Partial<Record<'approval' | 'partyRank' | 'fame' | 'heat', number>>) as ['approval', number][]) p[k] = clamp(p[k] + d, 0, 100);
});

export const politicsEvents = { roll, resolve };

export function politicsPrompt(state: GameState): MarketPrompt | null {
  return politics(state)?.prompt ?? null;
}

/** Spieler beantwortet die offene politische Entscheidung. */
export function answerPoliticsPrompt(state: GameState, content: LifeContent, index: number) {
  const next = clone(state);
  const p = politics(next);
  if (!p?.prompt) throw new Error('Gerade steht keine politische Entscheidung an.');
  const text = withRng(next, (rng) => resolve(next, content, rng, index));
  if (text) life(next).actionsThisYear.push('pol:prompt');
  if (text) next.character.log.push({ age: next.character.age, text });
  return { state: next, success: true, text };
}

/** Für Tests: eine bestimmte Entscheidung erzwingen (issue, scandal oder offer). */
export function forcePoliticsPrompt(state: GameState, content: LifeContent, src: Source | 'ermittlung' | 'ernennung', id = ''): GameState {
  const next = clone(state);
  const p = politics(next);
  if (!p) throw new Error('Keine Politik im Spielstand.');
  withRng(next, (rng) => {
    if (src === 'ermittlung') p.prompt = investigationPrompt(next);
    else if (src === 'ernennung') {
      const def = officeDef(next, content, id);
      if (!def) throw new Error(`Amt "${id}" gibt es hier nicht.`);
      p.prompt = appointmentPrompt(next, content, def, rng);
    } else {
      const list = src === 'issue' ? polContent(content).issues : src === 'scandal' ? polContent(content).scandals : polContent(content).offers;
      const issue = list.find((i) => i.id === id);
      if (!issue) throw new Error(`"${id}" gibt es nicht.`);
      p.prompt = issuePrompt(next, content, issue, src, src === 'offer' ? world.localPrice(next, issue.amount ?? 10000) : 0);
    }
  });
  return next;
}

/** Kurzinfo für die Anzeige: Ort des Amts mit Kennzahlen. */
export function officeIndicators(state: GameState, content: LifeContent) {
  const p = politics(state);
  if (!p?.office) return null;
  const ind = p.indicators[p.office.placeKey];
  return {
    placeName: p.office.placeName,
    values: polContent(content).indicators.map((i) => ({ ...i, value: ind?.[i.id] ?? 50 })),
  };
}

