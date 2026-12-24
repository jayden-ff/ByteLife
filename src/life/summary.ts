/* Lebensbilanz am Ende: Eckdaten, Lebenslauf mit Firmen, Kapitel, Menschen, Trauerfeier, Geld. Nur Daten, die Anzeige liegt in ui/components/summary. */
import type { GameState, LogEntry, Stats } from '../core';
import { getCity, hasWorld, qualificationName, WORLD, world as worldState } from '../world';
import { tr } from '../i18n';
import { netWorth } from './assets';
import { businessHistory, businessRecordOf, currentBusiness, type BusinessRecord } from './business';
import { allFirms } from './business-capital';
import { fieldName } from './education';
import { peekFame } from './fame-state';
import { INFO_LINES } from './finance';
import { inselNameOf } from './insel';
import { genderTitle } from './gender';
import { statSeries, worthSeries } from './history';
import { extraWealth } from './hooks';
import { kroneReigns } from './krone';
import { EDUCATION_LABEL, life } from './life';
import { militaryData, rankName } from './military';
import { bahnHistory } from './laufbahn';
import { musicHistory } from './musik';
import { personAge, playerGender, type Person } from './people';
import { fateToday, lostPeople } from './schicksal';
import { sportData } from './sport';
import { staatEndeWort, staatStationen } from './staat';
import type { CareerEntry } from './types';

/* Erfolge eines Lebens liegen im Meta-Modul (src/meta, state.extra.achievements). */

export interface LifeSummary {
  name: string;
  city: string;
  age: number;
  causeOfDeath: string;
  stats: Stats;
  money: number;
  peakMoney: number;
  education: string;
  career: CareerEntry[];
  eventsExperienced: number;
  /** Ein paar markante Momente aus dem Lebenslauf (Ereignisse mit Ausgang). */
  highlights: { age: number; text: string }[];
}

export function summarizeLife(state: GameState): LifeSummary {
  const ch = state.character;
  const l = life(state);
  const eventLog = ch.log.filter((e) => e.eventId);
  const step = Math.max(1, Math.ceil(eventLog.length / 6));
  return {
    name: `${ch.firstName} ${ch.lastName}`,
    city: l.city,
    age: ch.age,
    causeOfDeath: ch.causeOfDeath ?? 'unbekannt',
    stats: { ...ch.stats },
    money: netWorth(state),
    peakMoney: l.peakMoney,
    education: EDUCATION_LABEL[l.education],
    career: [...l.career],
    eventsExperienced: eventLog.length,
    highlights: eventLog.filter((_, i) => i % step === 0).slice(0, 6).map(({ age, text }) => ({ age, text })),
  };
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------------------
// Lebenslauf

export interface FirmReview extends Omit<BusinessRecord, 'outcome'> {
  /** laufend: gehört der Figur bis zuletzt. */
  outcome: BusinessRecord['outcome'] | 'laufend';
  revenueTotal: number;
  profitTotal: number;
  /** [Alter, Gewinn] des besten Jahres. */
  best?: [number, number];
}

/** Alle eigenen Firmen in zeitlicher Reihenfolge, die laufende zuletzt. */
export function firmReviews(state: GameState): FirmReview[] {
  const running = currentBusiness(state);
  const list: Omit<FirmReview, 'revenueTotal' | 'profitTotal'>[] = [...businessHistory(state)];
  if (running) for (const b of allFirms(state)) list.push({ ...businessRecordOf(state, b), outcome: 'laufend' });
  return list.map((r) => {
    const years = r.years ?? [];
    const top = years.reduce<[number, number] | undefined>((b, y) => (!b || y[2] > b[1] ? [y[0], y[2]] : b), undefined);
    return { ...r, revenueTotal: sum(years.map((y) => y[1])), profitTotal: sum(years.map((y) => y[2])), ...(top && top[1] > 0 ? { best: top } : {}) };
  });
}

export type CvKind = 'bildung' | 'arbeit' | 'firma' | 'amt' | 'haft' | 'projekt' | 'ruhestand';

export interface CvEntry {
  kind: CvKind;
  emoji: string;
  title: string;
  sub?: string;
  /** Eigener Satz für das Kapitel, sonst „Eröffnet: Titel“. */
  start?: string;
  from: number;
  to: number;
  steps?: { title: string; from: number; to: number }[];
}

/** Übliche Dauer bis zum Abschluss nach ISCED-Stufe, für den Balken im Lebenslauf. */
const STUDY_YEARS: Record<number, number> = { 2: 6, 3: 3, 5: 2, 6: 3, 7: 2, 8: 3 };

/** Ein Lebenslauf aus allem: Schule, Stellen, eigene Firmen, Ämter, Haft, Projekte, Ruhestand. */
export function cvEntries(state: GameState): CvEntry[] {
  const l = life(state);
  const age = state.character.age;
  const g = playerGender(state);
  const out: CvEntry[] = [];

  if (hasWorld(state)) {
    let last = 6;
    for (const q of [...worldState(state).qualifications].sort((a, b) => a.age - b.age)) {
      const def = WORLD.qualifications.find((x) => x.id === q.id);
      if (!def) continue;
      const uni = WORLD.universities.find((u) => u.id === q.institutionId);
      const sub = [q.field ? genderTitle(fieldName(q.field), g) : '', uni ? (uni.short ?? uni.name) : ''].filter(Boolean).join(' · ');
      const from = Math.min(q.age, Math.max(last, q.age - (STUDY_YEARS[def.isced] ?? 3)));
      out.push({ kind: 'bildung', emoji: def.emoji ?? '🎓', title: qualificationName(q.id, q.countryId), ...(sub ? { sub } : {}), from: last === 6 ? 6 : from, to: q.age });
      last = q.age;
    }
  }

  const ml = militaryData(state);
  const sp = sportData(state);
  for (const c of l.career) {
    const extra: string[] = c.employer ? [c.employer] : [];
    if (c.id === 'militaer' && ml && c.toAge === (ml.endAge ?? age)) {
      const best = rankName(state, { ...ml, ...(ml.best ?? {}) });
      if (best) extra.push(tr`bis ${best}`);
      if (ml.medals.length) extra.push(ml.medals.length === 1 ? tr`1 Orden` : tr`${ml.medals.length} Orden`);
    }
    if (c.id === 'profisport' && sp) {
      const titles = sp.titles.filter((t) => t.kind !== 'aufstieg').length;
      if (titles) extra.push(titles === 1 ? tr`1 Titel` : tr`${titles} Titel`);
      if (sp.caps) extra.push(tr`${sp.caps} Länderspiele`);
    }
    if (c.reason === 'entlassen') extra.push(tr`entlassen`);
    const steps = (c.steps ?? []).map((s, i, all) => ({ title: s.title, from: s.fromAge, to: all[i + 1]?.fromAge ?? c.toAge }));
    out.push({ kind: 'arbeit', emoji: '💼', title: c.title, ...(extra.length ? { sub: extra.join(' · ') } : {}), from: c.fromAge, to: c.toAge, ...(steps.length > 1 ? { steps } : {}) });
  }

  for (const f of firmReviews(state)) {
    const how = f.fromAge < 0 ? tr`von der Familie übernommen` : tr`gegründet mit ${f.fromAge}`;
    out.push({ kind: 'firma', emoji: f.emoji, title: f.name, sub: `${how} · ${firmOutcome(f)}`, from: Math.max(0, f.fromAge), to: f.toAge });
  }

  const p = l.politics;
  for (const o of p?.history ?? []) out.push({ kind: 'amt', emoji: '🏛️', title: genderTitle(o.title, g), sub: o.placeName, from: o.fromAge, to: o.toAge });
  if (p?.office) out.push({ kind: 'amt', emoji: '🏛️', title: genderTitle(p.office.title, g), sub: p.office.placeName, from: p.office.sinceAge, to: age });

  for (const r of kroneReigns(state)) out.push({ kind: 'amt', emoji: '👑', title: r.title, sub: r.end === 'gestuerzt' ? tr`${r.place} · gestürzt` : r.place, from: r.from, to: r.to });

  for (const r of staatStationen(state)) out.push({ kind: 'amt', emoji: '🏳️', title: r.amt, sub: r.ende ? `${r.name} · ${staatEndeWort(r.ende)}` : r.name, start: tr`Ein eigenes Land gegründet: ${r.name}`, from: r.from, to: r.to });

  for (const r of l.justice?.record ?? []) {
    if (r.outcome !== 'haft' && !(r.outcome === 'jugendstrafe' && r.years)) continue;
    // Wer früher wieder eine Stelle antritt, war früher draußen.
    const free = Math.min(age, r.age + Math.max(1, Math.round(r.years ?? 1)), ...l.career.filter((c) => c.fromAge > r.age).map((c) => c.fromAge));
    const sentence = !r.years ? '' : r.years === 1 ? tr`1 Jahr Strafe` : tr`${r.years} Jahre Strafe`;
    out.push({ kind: 'haft', emoji: '🔒', title: tr`Haft`, sub: [r.title, sentence].filter(Boolean).join(' · '), from: r.age, to: free });
  }

  for (const h of bahnHistory(state)) out.push({ kind: 'projekt', emoji: h.emoji, title: h.title, sub: h.sub, start: tr`Zum ersten Mal auf der falschen Seite: ${h.title}`, from: h.from, to: h.to });

  // Projekte mit Namen und Gründungsjahr, soweit sie bis zuletzt liefen.
  const x = l as unknown as Record<string, { name?: string; since?: number; museum?: { name: string; since: number } | null } | undefined>;
  const project = (emoji: string, d: { name?: string; since?: number } | null | undefined) => {
    if (d?.name && d.since !== undefined) out.push({ kind: 'projekt', emoji, title: d.name, sub: tr`dein eigenes Projekt`, from: Math.max(0, d.since), to: age });
  };
  project('🦁', x.zoo);
  project('🎰', x.casino);
  project('🕯️', x.bewegung);
  project('🏺', x.sammlung?.museum);
  for (const b of musicHistory(state)) {
    const done = [b.albums === 1 ? tr`1 Album` : b.albums ? tr`${b.albums} Alben` : '', b.best ? tr`bester Platz ${b.best}` : ''].filter(Boolean).join(' · ');
    out.push({ kind: 'projekt', emoji: b.emoji, title: b.name, sub: done || tr`laut, aber glücklich`, start: tr`Zum ersten Mal auf der Bühne: „${b.name}“`, from: b.from, to: b.to });
  }

  if (l.retired) {
    const from = [...l.career].reverse().find((c) => c.reason === 'rente')?.toAge;
    if (from !== undefined && from < age) out.push({ kind: 'ruhestand', emoji: '🌅', title: tr`Ruhestand`, sub: age - from === 1 ? tr`ein Jahr ohne Wecker` : tr`${age - from} Jahre ohne Wecker`, from, to: age });
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

export function firmOutcome(f: Pick<FirmReview, 'outcome' | 'toAge'>): string {
  switch (f.outcome) {
    case 'laufend': return tr`bis zuletzt geführt`;
    case 'verkauft': return tr`verkauft mit ${f.toAge}`;
    case 'pleite': return tr`pleite mit ${f.toAge}`;
    case 'geschlossen': return tr`geschlossen mit ${f.toAge}`;
    case 'vererbt': return tr`vererbt`;
    default: return tr`übergeben mit ${f.toAge}`;
  }
}

// ---------------------------------------------------------------------------
// Kapitel

export interface Moment { age: number; emoji: string; text: string }

export interface Chapter {
  from: number;
  to: number;
  /** Mittleres Glück, falls der Verlauf bekannt ist. */
  mood: number | null;
  /** Veränderung des Vermögens. */
  worth: number;
  moments: Moment[];
  /** Alle Einträge der Phase. */
  log: LogEntry[];
}

/** Feste Wegmarken aus dem Spielstand (nicht aus Anzeigetexten), jede mit einem Gewicht für die Auswahl. */
function landmarks(state: GameState): (Moment & { weight: number })[] {
  const out: (Moment & { weight: number })[] = [];
  const add = (age: number | undefined, emoji: string, text: string, weight: number) => {
    if (age !== undefined && age >= 0 && age <= state.character.age) out.push({ age, emoji, text, weight });
  };
  let jobs = 0;
  for (const e of cvEntries(state)) {
    if (e.kind === 'bildung') add(e.to, '🎓', tr`Abschluss: ${e.title}`, 3);
    else if (e.kind === 'arbeit') {
      add(e.from, '💼', jobs++ ? tr`Neue Stelle: ${e.steps?.[0].title ?? e.title}` : tr`Erste Stelle: ${e.steps?.[0].title ?? e.title}`, jobs === 1 ? 4 : 3);
      const top = e.steps?.[e.steps.length - 1];
      if (top) add(top.from, '📈', tr`Aufgestiegen: ${top.title}`, 3);
    } else if (e.kind === 'amt') add(e.from, e.start ? e.emoji : '🏛️', e.start ?? tr`Im Amt: ${e.title}`, e.start ? 7 : 5);
    else if (e.kind === 'haft') add(e.from, '🔒', tr`Verurteilt zu Haft: ${e.sub ?? ''}`, 5);
    else if (e.kind === 'projekt') add(e.from, e.emoji, e.start ?? tr`Eröffnet: ${e.title}`, 5);
    else if (e.kind === 'ruhestand') add(e.from, '🌅', tr`Der letzte Arbeitstag`, 3);
  }
  for (const f of firmReviews(state)) {
    if (f.fromAge >= 0) add(f.fromAge, f.emoji, tr`Gegründet: ${f.name}`, 5);
    add(f.ipoAge, '🔔', tr`An die Börse: ${f.name}`, 6);
    if (f.outcome === 'verkauft') add(f.toAge, '🤝', tr`Verkauft: ${f.name}`, 5);
    if (f.outcome === 'pleite') add(f.toAge, '💸', tr`Pleite: ${f.name}`, 5);
  }
  for (const x of life(state).inseln ?? []) add(x.age, '🏝️', x.ende === 'tot' ? tr`Gestrandet und nicht zurückgekommen` : tr`${x.tage} Tage gestrandet auf ${inselNameOf(x.name)}`, 7);
  for (const p of life(state).people?.list ?? []) {
    if (p.temp) continue;
    if (p.role === 'kind') add(p.sinceAge, '👶', p.origin === 'adoption' || p.sinceAge + p.ageOffset > 0 ? tr`${p.firstName} wird Teil der Familie` : tr`${p.firstName} kommt zur Welt`, 6);
    if (p.role === 'enkel') add(p.sinceAge, '🍼', tr`Enkelkind ${p.firstName}`, 4);
    if (p.marriedAge !== undefined) add(p.marriedAge, '💍', tr`Hochzeit mit ${p.firstName}`, 6);
    if (p.splitAge !== undefined) add(p.splitAge, '💔', p.marriedAge !== undefined ? tr`Scheidung von ${p.firstName}` : tr`Trennung von ${p.firstName}`, 4);
    if (p.diedAge !== undefined && ['mutter', 'vater', 'ehepartner', 'partner', 'kind'].includes(p.role)) add(p.diedAge, '🕊️', tr`Abschied von ${p.firstName}`, 5);
  }
  return out;
}

/**
 * Teilt das Leben in Kapitel (Anfangsalter in starts). rare bewertet Ereignisse: höher = seltener und erzählenswerter.
 * Jedes Kapitel zeigt höchstens max Momente, feste Wegmarken zuerst.
 */
export function lifeChapters(state: GameState, starts: number[], rare: (eventId: string) => number = () => 0, max = 5): Chapter[] {
  const age = state.character.age;
  const mood = statSeries(state, 'happiness');
  const worth = worthSeries(state);
  const marks = landmarks(state);
  const seen = new Set<string>();
  const at = (a: number) => {
    let v = 0;
    worth.ages.forEach((x, i) => { if (x <= a) v = worth.values[i]; });
    return v;
  };
  return starts.filter((from) => from <= age).map((from, i, list) => {
    const to = Math.min(age, (list[i + 1] ?? age + 1) - 1);
    const inside = (a: number) => a >= from && a <= to;
    const moods = mood.values.filter((_, j) => inside(mood.ages[j]));
    const log = state.character.log.filter((e) => inside(e.age));
    const events = log
      .filter((e) => e.eventId && !seen.has(e.eventId))
      .map((e, j) => ({ e, w: rare(e.eventId!) - j / 1000 }))
      .sort((a, b) => b.w - a.w);
    const fixed = marks.filter((m) => inside(m.age)).sort((a, b) => b.weight - a.weight).slice(0, max - 1);
    const own = new Set<string>();
    const picked: Moment[] = [];
    for (const { e } of events) {
      if (picked.length >= Math.max(1, max - fixed.length)) break;
      if (own.has(e.eventId!)) continue;
      own.add(e.eventId!);
      seen.add(e.eventId!);
      picked.push({ age: e.age, emoji: '', text: e.text });
    }
    return {
      from, to, log,
      mood: moods.length ? Math.round(sum(moods) / moods.length) : null,
      worth: Math.round(at(to) - (from === 0 ? 0 : at(from - 1))),
      moments: [...fixed.map(({ age: a, emoji, text }) => ({ age: a, emoji, text })), ...picked].sort((a, b) => a.age - b.age),
    };
  });
}

/** Das Jahr mit dem größten Sprung nach oben und nach unten beim Glück, jeweils mit einem Eintrag dazu. */
export function turningPoints(state: GameState): { best?: { age: number; delta: number; text?: string }; worst?: { age: number; delta: number; text?: string } } {
  const s = statSeries(state, 'happiness');
  let best: { age: number; delta: number } | undefined;
  let worst: { age: number; delta: number } | undefined;
  for (let i = 1; i < s.values.length; i++) {
    if (s.ages[i] < 6) continue;
    const delta = s.values[i] - s.values[i - 1];
    if (delta >= 8 && (!best || delta > best.delta)) best = { age: s.ages[i], delta };
    if (delta <= -8 && (!worst || delta < worst.delta)) worst = { age: s.ages[i], delta };
  }
  const marks = landmarks(state);
  const why = (p: { age: number; delta: number } | undefined) => {
    if (!p) return undefined;
    const text = marks.filter((m) => m.age === p.age).sort((a, b) => b.weight - a.weight)[0]?.text ?? state.character.log.find((e) => e.age === p.age && e.eventId)?.text;
    return { ...p, ...(text ? { text } : {}) };
  };
  return { best: why(best), worst: why(worst) };
}

// ---------------------------------------------------------------------------
// Menschen

export interface PersonStory { p: Person; line: string }
export interface PeopleGroups { love: PersonStory[]; kids: PersonStory[]; family: PersonStory[]; friends: PersonStory[]; lost: number; frueher: PersonStory[] }

export function peopleGroups(state: GameState): PeopleGroups {
  const age = state.character.age;
  const list = (life(state).people?.list ?? []).filter((p) => !p.temp);
  const end = (p: Person) => (p.alive ? '' : p.diedAge !== undefined ? tr`, gestorben mit ${personAge(state, p) - (age - p.diedAge)}` : tr`, verstorben`);
  const love = list
    .filter((p) => ['partner', 'ehepartner', 'ex'].includes(p.role))
    .sort((a, b) => a.sinceAge - b.sinceAge)
    .map((p) => {
      const until = p.splitAge ?? (p.alive ? undefined : p.diedAge);
      if (p.role === 'ex' && p.alive && p.fate?.lage) return { p, line: [until !== undefined ? tr`zusammen von ${p.sinceAge} bis ${until}` : tr`kennengelernt mit ${p.sinceAge}`, fateToday(state, p)].join(' · ') };
      const parts = [until !== undefined ? tr`zusammen von ${p.sinceAge} bis ${until}` : p.role === 'ex' ? tr`kennengelernt mit ${p.sinceAge}` : tr`zusammen seit ${p.sinceAge}`];
      if (p.marriedAge !== undefined) parts.push(tr`Hochzeit mit ${p.marriedAge}`);
      else if (p.role === 'ehepartner') parts.push(tr`verheiratet`);
      if (p.wedding) parts.push(tr`${p.wedding.guests} Gäste`);
      if (p.role === 'ex') parts.push(tr`getrennt`);
      else if (p.alive) parts.push(tr`bis zuletzt`);
      else parts.push(tr`vor dir gegangen`);
      return { p, line: parts.join(' · ') };
    });
  const kids = list
    .filter((p) => p.role === 'kind' && personAge(state, p) >= 0)
    .sort((a, b) => a.sinceAge - b.sinceAge)
    .map((p) => ({ p, line: `${p.origin === 'adoption' ? tr`adoptiert, als du ${p.sinceAge} warst` : tr`geboren, als du ${-p.ageOffset} warst`}${p.alive ? tr`, heute ${personAge(state, p)}` : end(p)}${p.occupation ? ` · ${p.occupation}` : ''}` }));
  const roleName = { mutter: tr`Mutter`, vater: tr`Vater`, grosseltern: tr`Großeltern` } as Record<string, string>;
  const family = list
    .filter((p) => ['mutter', 'vater', 'geschwister', 'grosseltern', 'enkel'].includes(p.role) && personAge(state, p) >= 0)
    .sort((a, b) => ['mutter', 'vater', 'geschwister', 'grosseltern', 'enkel'].indexOf(a.role) - ['mutter', 'vater', 'geschwister', 'grosseltern', 'enkel'].indexOf(b.role))
    .map((p) => ({ p, line: `${roleName[p.role] ?? (p.role === 'enkel' ? (p.gender === 'f' ? tr`Enkelin` : tr`Enkel`) : p.gender === 'f' ? tr`Schwester` : tr`Bruder`)}${p.alive ? tr`, ${personAge(state, p)} Jahre` : end(p)}` }));
  const known = list.filter((p) => p.role === 'freund' || p.role === 'bekannt');
  // Wer verloren ging: was wirklich aus ihnen wurde. Bewegte Leben und alte Bekannte zuerst.
  const gone = lostPeople(state).filter((p) => personAge(state, p) >= 18)
    .sort((a, b) => Number(!!b.fate?.lage && b.fate.lage !== 'normal') - Number(!!a.fate?.lage && a.fate.lage !== 'normal') || a.sinceAge - b.sinceAge);
  const close = known.filter((p) => p.bond >= 25).sort((a, b) => b.bond - a.bond);
  return {
    love, kids, family,
    friends: close.map((p) => {
      const years = (p.alive ? age : (p.diedAge ?? age)) - p.sinceAge;
      return { p, line: `${years <= 1 ? tr`noch ganz frisch befreundet` : tr`Freundschaft über ${years} Jahre`}${end(p)}` };
    }),
    lost: known.length - close.length + Math.max(0, gone.length - 6),
    frueher: gone.slice(0, 6).map((p) => ({ p, line: `${tr`zuletzt gehört mit ${p.fate?.gesehen ?? p.sinceAge}`} · ${p.alive ? fateToday(state, p) : tr`gestorben. Du hast es nie erfahren.`}` })),
  };
}

const SPEAKER_BONUS: Record<string, number> = { ehepartner: 25, partner: 18, kind: 14, freund: 8, mutter: 10, vater: 10, geschwister: 6, grosseltern: 0, enkel: 6, chef: -20, kollege: -8, bekannt: -5, ex: -15 };

/** Wer die Grabrede hält: die lebende Person, die der Figur am nächsten stand. */
export function eulogist(state: GameState): Person | undefined {
  const score = (p: Person) => p.bond + (SPEAKER_BONUS[p.role] ?? 0);
  return (life(state).people?.list ?? [])
    .filter((p) => p.alive && !p.temp && personAge(state, p) >= 8 && p.bond >= 15)
    .sort((a, b) => score(b) - score(a))[0];
}

export interface Funeral { guests: number; notes: string[] }

/** Wie viele Leute kommen und wer auffällt. Fest aus dem Spielstand gerechnet, kein Zufall. */
export function funeral(state: GameState): Funeral {
  const l = life(state);
  const list = (l.people?.list ?? []).filter((p) => p.alive && !p.temp);
  const close = list.filter((p) => p.bond >= 25 && p.role !== 'ex').length;
  const notes: string[] = [];
  let guests = close * 2;
  const crowd = (n: number, text: string) => { if (n >= 1) { guests += n; notes.push(text); } };

  const firm = firmReviews(state).filter((f) => f.outcome === 'laufend' || state.character.age - f.toAge < 10).at(-1);
  if (firm && firm.peakStaff >= 5) crowd(Math.min(400, Math.round(firm.peakStaff * 0.5)), firm.outcome === 'pleite' ? tr`${firm.name}: Die alte Belegschaft kam auch. Ein paar fragten nach dem letzten Gehalt.` : tr`${firm.name} blieb heute geschlossen. Die Belegschaft steht hinten und flüstert über die Nachfolge.`);
  const fame = peekFame(state)?.fame ?? 0;
  if (fame >= 35) crowd(Math.round((fame - 25) ** 2), tr`Fans hinter der Absperrung filmen alles. Jemand verkauft Kerzen mit deinem Gesicht.`);
  const office = l.politics?.office ?? l.politics?.history.at(-1);
  if (office) crowd(40, tr`Zwei aus der Politik halten sich an den Händen, solange die Kameras laufen.`);
  if (l.justice?.org || (l.justice?.stats.convictions ?? 0) >= 2) crowd(8, tr`In der letzten Reihe sitzen Leute mit Sonnenbrillen. Es regnet.`);
  if (l.job || (l.career.at(-1) && state.character.age - l.career.at(-1)!.toAge <= 6)) crowd(6, tr`Aus der Arbeit kam eine Karte, auf der alle unterschrieben haben. Einer mit „Alles Gute zum Geburtstag“.`);
  const pet = l.pets?.find((x) => x.alive);
  if (pet) notes.push(tr`${pet.name} durfte mit hinein, hat nicht geweint und den Kuchen keine Sekunde aus den Augen gelassen.`);
  const ex = list.filter((p) => p.role === 'ex');
  if (ex.length >= 3) notes.push(tr`Die Ex-Beziehungen kamen in einer Fahrgemeinschaft.`);
  else if (ex.length) notes.push(tr`${ex[0].firstName} schickte nur einen Kranz. Der Name darauf war falsch geschrieben.`);
  const lost = list.filter((p) => p.role === 'freund' && p.bond < 10).length + lostPeople(state).filter((p) => p.role === 'freund' && p.alive).length;
  if (lost >= 2) notes.push(tr`${lost} alte Freunde lasen erst Wochen später davon.`);
  if (guests === 0) notes.unshift(tr`Der Mann vom Friedhof ist fünf Minuten länger geblieben, als er musste.`);
  return { guests, notes: notes.slice(0, 4) };
}

// ---------------------------------------------------------------------------
// Geld

/** Bilanz des ganzen Lebens je Zeile (finance.ts), mit dem laufenden Jahr. from: ab welchem Alter mitgeschrieben wurde. */
export function lifeLedger(state: GameState): { from: number; lines: Record<string, number> } {
  const l = life(state);
  const lines: Record<string, number> = { ...(l.lifeLedger ?? {}) };
  if (l.lastYear?.lines && !l.lastYear.folded) for (const [k, v] of Object.entries(l.lastYear.lines)) lines[k] = (lines[k] ?? 0) + v;
  for (const k of INFO_LINES) delete lines[k];
  return { from: l.lifeLedgerFrom ?? state.character.age, lines };
}

export interface EstateItem { emoji: string; label: string; value: number }

/** Was übrig bleibt, einzeln aufgeführt. Die Summe ist das Vermögen am Ende. */
export function estateItems(state: GameState): EstateItem[] {
  const a = life(state).assets;
  const out: EstateItem[] = [{ emoji: '💶', label: state.character.money < 0 ? tr`Schulden auf dem Konto` : tr`Konto`, value: state.character.money }];
  for (const h of a?.homes ?? []) out.push({ emoji: '🏠', label: h.cityId ? `${h.name} · ${getCity(h.cityId).name}` : h.name, value: h.value - h.debt });
  const depot = sum((a?.investments ?? []).map((i) => i.value));
  if (depot) out.push({ emoji: '📈', label: tr`Depot`, value: depot });
  for (const c of a?.cars ?? []) if (!c.lease) out.push({ emoji: '🚗', label: c.name, value: c.value - c.loan });
  const extra = extraWealth(state);
  if (extra) out.push({ emoji: '✨', label: tr`Projekte, Luxus und Sammlung`, value: extra });
  const rest = netWorth(state) - sum(out.map((x) => x.value));
  const firm = currentBusiness(state);
  const more = (life(state).firms ?? []).length;
  if (firm && Math.abs(rest) >= 1) out.push({ emoji: firm.emoji, label: more ? tr`${firm.name} und ${more} weitere` : firm.name, value: rest });
  return out.map((x) => ({ ...x, value: Math.round(x.value) })).sort((x, y) => y.value - x.value);
}
