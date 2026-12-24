import { clampStat, inRange, type ConditionHandlers, type EffectHandlers, type GameState, type Range, type Rng } from '../core';
import { endJob, jobDef, makeJobOffer, promote } from './career';
import { sceneEffect } from './scenes';
import { BACK_BOND, addPerson, breakUp, isLost, joinCircle, living, loseTouch, partnerOf, people, personAge, personById, personDies, type Role } from './people';
import type { LifeContent, LifeData } from './types';
import { log, setFlag } from './util';
import { world } from './world';
import { addRecord, arrest, hasVisibleRecord, imprison, justice, openCase, wantedLevel } from './justice';
import { fameScore, schoolFriend } from './hooks';
import { applyFameFx, fame, peekFame } from './fame-state';
import { tr } from '../i18n';

/*
 * Zusatzbedingungen und -effekte für Ereignisse. Alle Schlüssel sind in docs/ereignisse.md beschrieben.
 */

const lifeOf = (state: GameState) => state.extra.life as LifeData | undefined;
const asArr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [String(v)]);
/** Wen `bondAll` mit einer bloßen Zahl meint: Familie, Partner und Freunde, aber nicht Ex, Chefs und Bekannte. */
const NAHESTEHENDE: Role[] = ['mutter', 'vater', 'geschwister', 'partner', 'ehepartner', 'kind', 'grosseltern', 'enkel', 'freund'];

/** Weitere Bedingungen und Effekte aus eigenen Modulen (z. B. sport, militaer). Vor dem Laden der Ereignisse registrieren. */
const extraConditions: Record<string, ConditionHandlers[string]> = {};
const extraEffects: Record<string, (content: LifeContent) => EffectHandlers[string]> = {};
export function registerLifeCondition(key: string, fn: ConditionHandlers[string]) {
  extraConditions[key] = fn;
}
export function registerLifeEffect(key: string, fn: (content: LifeContent) => EffectHandlers[string]) {
  extraEffects[key] = fn;
}

export function lifeConditionHandlers(content: LifeContent): ConditionHandlers {
  return {
    ...extraConditions,
    /** Job-Ids, z. B. ["medizin", "pflege"]. */
    job: (s, v) => !!lifeOf(s)?.job && asArr(v).includes(lifeOf(s)!.job!.id),
    /** Branchen, z. B. ["it", "finanzen"]. */
    sector: (s, v) => {
      const j = lifeOf(s)?.job;
      return !!j && asArr(v).includes(jobDef(content, j.id)?.sector ?? '');
    },
    /** Karrierestufe { min, max } (0 = Einstieg). */
    jobLevel: (s, v) => {
      const j = lifeOf(s)?.job;
      return !!j && inRange(j.level ?? 0, v as Range);
    },
    /** Jahre im aktuellen Job { min, max }. */
    jobYears: (s, v) => {
      const j = lifeOf(s)?.job;
      return !!j && inRange(s.character.age - j.sinceAge, v as Range);
    },
    /** Jobleistung { min, max }. */
    performance: (s, v) => {
      const j = lifeOf(s)?.job;
      return !!j && inRange(j.performance, v as Range);
    },
    /** Hat einen Nebenjob. */
    sideJob: (s, v) => !!lifeOf(s)?.sideJob === Boolean(v),
    retired: (s, v) => !!lifeOf(s)?.retired === Boolean(v),
    /** Jemals in einem dieser Jobs gearbeitet (auch früher). */
    everJob: (s, v) => {
      const l = lifeOf(s);
      const ids = asArr(v);
      return !!l && (ids.includes(l.job?.id ?? '') || l.career.some((c) => ids.includes(c.id)));
    },
    /** Land (Welt-Id), z. B. ["DE", "AT"]. */
    country: (s, v) => asArr(v).includes(world.countryId(s)),
    minIsced: (s, v) => world.iscedLevel(s) >= Number(v),
    /** Hat einen der Abschlüsse. */
    qual: (s, v) => world.qualifications(s).some((q) => asArr(v).includes(q.id)),
    /** Lebt eine Person mit einer dieser Rollen? */
    hasRole: (s, v) => living(s, ...(asArr(v) as Role[])).some((p) => personAge(s, p) >= 0),
    hasPartner: (s, v) => !!partnerOf(s) === Boolean(v),
    married: (s, v) => living(s, 'ehepartner').length > 0 === Boolean(v),
    /** Anzahl lebender Kinder { min, max }. */
    children: (s, v) => inRange(living(s, 'kind').filter((p) => personAge(s, p) >= 0).length, v as Range),
    /** Alter des jüngsten Kindes { min, max }. */
    youngestChild: (s, v) => {
      const ages = living(s, 'kind').map((p) => personAge(s, p)).filter((a) => a >= 0);
      return ages.length > 0 && inRange(Math.min(...ages), v as Range);
    },
    /** Bindung zur beteiligten Person { min, max }. */
    subjectBond: (s, v) => {
      const p = personById(s, s.subjectId);
      return !!p && inRange(p.bond, v as Range);
    },
    /** Lebt die beteiligte Person noch und gibt es noch Kontakt? Für Folgeereignisse mit keepSubject. */
    subjectAlive: (s, v) => {
      const p = personById(s, s.subjectId);
      return (!!p?.alive && !isLost(s, p)) === Boolean(v);
    },
    /** Familienwohlstand, z. B. ["arm"]. */
    familyWealth: (s, v) => asArr(v).includes(people(s).wealth),
    /** Zähler, z. B. { "sucht": { "min": 3 } }. */
    vars: (s, v) => Object.entries(v as Record<string, Range>).every(([k, r]) => inRange(lifeOf(s)?.vars?.[k] ?? 0, r)),
    /** Spieler-Geschlecht "f" oder "m". */
    gender: (s, v) => people(s).playerGender === v,
    /** Ruf in der Unterwelt { min, max }. */
    underworld: (s, v) => inRange(lifeOf(s)?.justice?.rep ?? 0, v as Range),
    /** Fahndungsstufe 0 bis 5 { min, max }. */
    wanted: (s, v) => inRange(lifeOf(s) ? wantedLevel(s) : 0, v as Range),
    /** Laufende Ermittlung gegen die Figur (true/false). */
    openCase: (s, v) => ((lifeOf(s)?.justice?.cases.length ?? 0) > 0) === Boolean(v),
    /** Mitglied einer Organisation (true/false). */
    inOrg: (s, v) => !!lifeOf(s)?.justice?.org === Boolean(v),
    /** Eintrag im Führungszeugnis (true/false). */
    record: (s, v) => (lifeOf(s) ? hasVisibleRecord(s) : false) === Boolean(v),
    /** Bekanntheit 0 bis 100 { min, max } (fame.ts). */
    fame: (s, v) => inRange(fameScore(s), v as Range),
  };
}

function subject(s: GameState) {
  return personById(s, s.subjectId);
}

export function lifeEffectHandlers(content: LifeContent): EffectHandlers {
  const num = (v: unknown, rng: Rng) => (Array.isArray(v) ? rng.int(Number(v[0]), Number(v[1])) : Number(v));
  return {
    ...Object.fromEntries(Object.entries(extraEffects).map(([k, fn]) => [k, fn(content)])),
    grades: (s, v, rng) => {
      const l = lifeOf(s);
      if (l) l.grades = clampStat(l.grades + num(v, rng));
    },
    jobPerformance: (s, v, rng) => {
      const l = lifeOf(s);
      if (l?.job) l.job.performance = clampStat(l.job.performance + num(v, rng));
    },
    salaryPercent: (s, v, rng) => {
      const l = lifeOf(s);
      if (l?.job) l.job.salary = Math.min(l.job.maxSalary ?? Infinity, Math.round(l.job.salary * (1 + num(v, rng) / 100)));
    },
    /** Einmalzahlung in Prozent des Jahresgehalts (Bonus, Abfindung). */
    salaryBonus: (s, v, rng) => {
      const l = lifeOf(s);
      if (l?.job) s.character.money += Math.round((l.job.salary * num(v, rng)) / 100);
    },
    /** Geldbetrag in deutschen Euro, regional umgerechnet. */
    moneyLocal: (s, v, rng) => {
      s.character.money += world.localPrice(s, num(v, rng));
    },
    /** Anteil des Guthabens in Prozent (z. B. -20 bei einem Betrug). Wirkt nur auf positives Guthaben. */
    moneyPercent: (s, v, rng) => {
      if (s.character.money > 0) s.character.money += Math.round((s.character.money * num(v, rng)) / 100);
    },
    promote: (s) => {
      promote(s, content);
    },
    /** Jobverlust. Wert: true oder Grund. */
    fire: (s) => {
      if (lifeOf(s)?.job) endJob(s, 'entlassen');
    },
    /** Bindung zur beteiligten Person ändern. */
    bond: (s, v, rng) => {
      const p = subject(s);
      if (!p) return;
      p.bond = clampStat(p.bond + num(v, rng));
      // Wer nach Jahren wieder auftaucht und bleibt, gehört wieder zum Bekanntenkreis.
      if (p.bond >= BACK_BOND && isLost(s, p)) joinCircle(s, p);
    },
    /** Bindung mehrerer Personen ändern: { "role": "kind", "delta": 5 }, oder nur eine Zahl für alle Nahestehenden. */
    bondAll: (s, v, rng) => {
      const { role, delta } = (typeof v === 'number' ? { delta: v } : v) as { role?: Role; delta: number | [number, number] };
      const roles: Role[] = !role ? NAHESTEHENDE : role === 'partner' ? ['partner', 'ehepartner'] : [role];
      for (const r of roles) for (const p of living(s, r)) p.bond = clampStat(p.bond + num(delta, rng));
    },
    /** Beteiligte Person bekommt eine neue Rolle (z. B. aus "bekannt" wird "freund" oder "partner"). */
    subjectRole: (s, v) => {
      const p = subject(s);
      // Lehrkräfte bleiben Lehrkräfte.
      if (!p || p.schule?.platz === 'lehrer') return;
      const role = v as Role;
      if (role === 'partner') {
        const current = partnerOf(s);
        if (current && current.id !== p.id) breakUp(s, current, tr`Für ${p.firstName} hast du ${current.firstName} verlassen.`);
        setFlag(s, 'inBeziehung', true);
      }
      if (role === 'ehepartner') {
        const current = partnerOf(s);
        if (current && current.id !== p.id) breakUp(s, current, tr`Für ${p.firstName} hast du ${current.firstName} verlassen.`);
        setFlag(s, 'verheiratet', true);
        setFlag(s, 'warVerheiratet', true);
        setFlag(s, 'inBeziehung', true);
      }
      p.role = role;
      if (role === 'ehepartner') p.marriedAge ??= s.character.age;
      p.temp = false;
      joinCircle(s, p);
    },
    /** Beteiligte Person verschwindet aus dem Leben (zieht weg, Kontakt bricht ab). Freunde und Ex können wieder auftauchen. */
    subjectLeaves: (s) => {
      const p = subject(s);
      if (!p) return;
      if (p.role === 'partner' || p.role === 'ehepartner') breakUp(s, p, tr`${p.firstName} ist weg.`);
      loseTouch(s, p, 'verloren');
    },
    /** Beteiligte Person stirbt. Wert: Ursache. */
    subjectDies: (s, v) => {
      const p = subject(s);
      if (p) personDies(s, p, s.character.age, String(v === true ? 'unbekannt' : v));
    },
    /** Trennung von der beteiligten Person (Partner). */
    breakUp: (s) => {
      const p = subject(s) ?? partnerOf(s);
      if (p && (p.role === 'partner' || p.role === 'ehepartner')) breakUp(s, p, tr`Trennung von ${p.firstName}.`);
    },
    /** Neue Person: { "role": "freund", "origin": "hobby:musik", "ageRange": [-3, 3] } (Alter relativ). */
    addPerson: (s, v, rng) => {
      const o = v as { role: Role; origin?: string; ageRange?: [number, number] };
      const age = s.character.age;
      if (o.role === 'freund' && o.origin === 'schule' && schoolFriend(s, rng)) return;
      // Beziehungen Erwachsener beginnen nie mit Minderjährigen.
      const min = age >= 18 && (o.role === 'partner' || o.role === 'ehepartner') ? 18 : 0;
      const range = (o.ageRange ?? [-3, 3]).map((d) => Math.max(min, age + d)) as [number, number];
      addPerson(s, content, rng, { role: o.role, origin: o.origin, ageRange: range });
    },
    /** Zähler ändern: { "sucht": 1, "ruf": -2 }. */
    vars: (s, v, rng) => {
      const l = lifeOf(s);
      if (!l) return;
      l.vars ??= {};
      for (const [k, d] of Object.entries(v as Record<string, number>)) l.vars[k] = (l.vars[k] ?? 0) + num(d, rng);
    },
    /** Interaktive Szene starten: "license", "party", "date" (mit der beteiligten Person) usw. */
    scene: (s, v, rng) => sceneEffect(content)(s, v, rng),
    /**
     * Jobangebot: { "sector": "subject" } (Branche der beteiligten Person), "current" (eigene Branche),
     * eine Branchen-Id oder { "jobs": [...] }. Dazu "levelUp" (Stufen höher) und "salary" (Faktor).
     */
    jobOffer: (s, v, rng) => {
      const o = (v && typeof v === 'object' ? v : {}) as { sector?: string; jobs?: string[]; levelUp?: number; salary?: number };
      const p = subject(s);
      const l = lifeOf(s);
      const sector = o.sector === 'subject' ? p?.sector : o.sector === 'current' ? (l?.job ? jobDef(content, l.job.id)?.sector : undefined) : o.sector;
      const offer = makeJobOffer(s, content, rng, { sector, jobIds: o.jobs, levelUp: o.levelUp, salaryMul: o.salary, from: p ? `${p.firstName} ${p.lastName}` : undefined });
      if (offer) log(s, tr`Jobangebot: ${offer.title}${offer.employer ? tr` bei ${offer.employer}` : ''}. Du findest es unter Arbeit bei „Job“.`);
      else log(s, tr`Leider passt gerade keine Stelle zu dir.`);
    },
    /** Haft in Jahren (Zahl oder [min, max]). */
    jail: (s, v, rng) => {
      sendToPrison(s, num(v, rng));
    },
    /** Ruf in der Unterwelt ändern. */
    underworld: (s, v, rng) => {
      if (!lifeOf(s)) return;
      const j = justice(s);
      j.rep = Math.max(0, Math.min(100, j.rep + num(v, rng)));
    },
    /** Fahndungsdruck ändern. */
    heat: (s, v, rng) => {
      if (!lifeOf(s)) return;
      const j = justice(s);
      j.heat = Math.max(0, Math.min(100, j.heat + num(v, rng)));
    },
    /** Beweislage aller offenen Ermittlungen ändern. */
    evidence: (s, v, rng) => {
      if (!lifeOf(s)) return;
      const d = num(v, rng);
      for (const c of justice(s).cases) c.evidence = Math.max(0, Math.min(100, c.evidence + d));
    },
    /** Ermittlung starten: { "crime": "steuerbetrug", "evidence": 40 } (Titel und Schwere aus crimes.json). */
    investigate: (s, v, rng) => {
      if (!lifeOf(s)) return;
      const o = (typeof v === 'string' ? { crime: v } : v) as { crime: string; evidence?: number | [number, number]; title?: string; severity?: number };
      const def = content.crimes.find((c) => c.id === o.crime);
      openCase(s, content, rng, { crimeId: o.crime, title: o.title ?? def?.name ?? tr`Straftat`, emoji: def?.emoji, severity: o.severity ?? def?.severity ?? 2, evidence: o.evidence === undefined ? 35 : num(o.evidence, rng) });
    },
    /** Festnahme wegen der Akte mit der höchsten Beweislage (Verhör als Szene). */
    arrest: (s, _v, rng) => {
      if (!lifeOf(s)) return;
      const c = [...justice(s).cases].sort((a, b) => b.evidence - a.evidence)[0];
      if (c) arrest(s, content, rng, c);
    },
    /** Alle Ermittlungen einstellen. */
    closeCases: (s) => {
      if (lifeOf(s)) justice(s).cases = [];
    },
    /** Einer Organisation beitreten: Id oder true (zufällig). */
    joinOrg: (s, v, rng) => {
      if (!lifeOf(s)) return;
      const j = justice(s);
      const orgs = content.crimeData?.organizations ?? [];
      const o = orgs.find((x) => x.id === v) ?? (orgs.length ? rng.pick(orgs) : undefined);
      if (!o || j.org) return;
      j.org = { id: o.id, rank: 0, since: s.character.age };
      j.rep = Math.max(j.rep, content.crimeData?.ranks[0]?.minRep ?? 15);
      setFlag(s, 'unterwelt', true);
      log(s, tr`${o.emoji} Du gehörst jetzt zu ${o.name}.`);
    },
    /** Aus der Organisation ausscheiden (ohne Folgen). */
    leaveOrg: (s) => {
      if (lifeOf(s)) justice(s).org = null;
      setFlag(s, 'unterwelt', false);
    },
    /** Bekanntheit ändern (fame.ts), verblasst danach langsam. Legt den Ruhm-Zustand an. */
    fame: (s, v, rng) => {
      if (lifeOf(s)) applyFameFx(s, fame(s), { fame: num(v, rng) });
    },
    /** Follower auf allen Kanälen in Prozent ändern (nur mit Accounts). */
    followersPct: (s, v, rng) => {
      const f = lifeOf(s) && peekFame(s);
      if (f) applyFameFx(s, f, { followersPct: num(v, rng) });
    },
    /** Ansehen in der Öffentlichkeit ändern (nur, wenn die Figur bekannt ist). */
    image: (s, v, rng) => {
      const f = lifeOf(s) && peekFame(s);
      if (f) applyFameFx(s, f, { image: num(v, rng) });
    },
  };
}

/** Haft: Job weg, Eintrag ins Führungszeugnis, Flag inHaft bis zur Entlassung (siehe justice.ts). */
export function sendToPrison(s: GameState, years: number, info?: { crimeId?: string; title?: string; severity?: number }) {
  if (!lifeOf(s)) return;
  addRecord(s, { crimeId: info?.crimeId ?? 'unbekannt', title: info?.title ?? tr`Straftat`, outcome: 'haft', years, severity: info?.severity ?? 3 });
  imprison(s, years);
}

/** Wie oben, aber mit den später registrierten Schlüsseln (sport, militaer …). */
export const lifeEffectKeys = () => Object.keys(lifeEffectHandlers({} as LifeContent));
export const lifeConditionKeys = () => Object.keys(lifeConditionHandlers({} as LifeContent));

