import { describe, expect, it } from 'vitest';
import { langsam } from '../sim/langsam';
import { ageUp, choose, drawEvent, isEligible, conditionContext, Rng, validateEvents, type FollowUp, type GameEvent, type GameState, type Outcome } from '../core';
import { addPerson, createLifeCatalog, life, lifeAgeUp, lifeConditionKeys, lifeEffectKeys, people, personById, startLife } from '../life';
import { playLife } from '../sim/simulate';
import { world } from '../world';
import { catalog, lifeContent } from './index';
import chainsRaw from './de/events-chains.json';
import germanyRaw from './de/events-germany.json';

/*
 * Event-Ketten (events-chains.json) und Deutschland-Alltag (events-germany.json).
 * Regeln für Ketten: genau ein Auslöser, Folgeschritte nur per followUp mit derselben Person, kein Schritt doppelt,
 * und nach dem letzten Schritt ist die Kette sauber beendet (Flag weg, nichts mehr geplant).
 */
const all = chainsRaw.events as unknown as GameEvent[];
const germany = germanyRaw.events as unknown as GameEvent[];
const CHAINS = [
  { prefix: 'geheimnis_', flag: 'kette_geheimnis', start: 'geheimnis_nacht' },
  { prefix: 'rivale_', flag: 'kette_rivale', start: 'rivale_sportfest' },
  { prefix: 'erbe_', flag: 'kette_erbe', start: 'erbe_zettel' },
];
const eventsOf = (prefix: string) => all.filter((e) => e.id.startsWith(prefix));
const outcomesOf = (e: GameEvent): Outcome[] => [...(e.outcomes ?? []), ...(e.choices ?? []).flatMap((c) => c.outcomes)];
const followUps = (o: Outcome): FollowUp[] => (o.effects?.followUp ? [o.effects.followUp].flat() : []);

/** Figur in Deutschland, für die der Auslöser der Kette passt. */
function ready(start: string, seed: number): GameState {
  const s = startLife(lifeContent, { seed, countryId: 'DE', cityId: 'hannover' });
  const rng = new Rng(seed);
  const age = start === 'erbe_zettel' ? 45 : start === 'geheimnis_nacht' ? 15 : 11;
  s.character.age = age - 1;
  s.character.stats.health = 100;
  s.character.money = 5000;
  life(s).decision = null;
  if (start === 'erbe_zettel') {
    people(s).wealth = 'mittel';
    s.character.flags.push('geerbt');
    addPerson(s, lifeContent, rng, { role: 'geschwister', age: 40, origin: 'familie' });
  } else {
    s.character.flags.push('inSchool');
    if (start === 'geheimnis_nacht') addPerson(s, lifeContent, rng, { role: 'freund', age: 15, origin: 'schule' });
  }
  return s;
}

describe('Event-Ketten: Aufbau', () => {
  it('alle Ereignisse sind gültig', () => {
    const options = { extraEffectKeys: lifeEffectKeys(), extraConditionKeys: lifeConditionKeys(), allowSubject: true };
    expect(validateEvents(all, options)).toEqual([]);
    expect(validateEvents(germany, options)).toEqual([]);
  });

  it('jedes Ereignis gehört zu genau einer Kette', () => {
    expect(CHAINS.reduce((n, c) => n + eventsOf(c.prefix).length, 0)).toBe(all.length);
  });

  it.each(CHAINS)('$prefix: ein Auslöser, 3 bis 5 Schritte, jeder Schritt erreichbar', ({ prefix, start }) => {
    const events = eventsOf(prefix);
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(events.length).toBeLessThanOrEqual(5);
    expect(events.filter((e) => (e.weight ?? 1) > 0).map((e) => e.id)).toEqual([start]);
    expect(events.every((e) => e.once)).toBe(true);

    const reached = new Set([start]);
    for (const id of reached) for (const o of outcomesOf(events.find((e) => e.id === id)!)) for (const f of followUps(o)) reached.add(f.event);
    expect([...reached].sort()).toEqual(events.map((e) => e.id).sort());
  });

  it.each(CHAINS)('$prefix: Folgeschritte brauchen den Auslöser und behalten die Person', ({ prefix, flag, start }) => {
    for (const e of eventsOf(prefix)) {
      if (e.id !== start) {
        expect(e.conditions?.flagsAll, e.id).toContain(flag);
        expect(e.conditions?.subjectAlive, e.id).toBe(true);
        expect(e.conditions?.flagsNone, e.id).toContain('inHaft');
      }
      for (const o of outcomesOf(e)) {
        const next = followUps(o);
        const sets = o.effects?.setFlags?.includes(flag) ?? false;
        const clears = o.effects?.clearFlags?.includes(flag) ?? false;
        expect(next.length, `${e.id}: ${o.text}`).toBeLessThanOrEqual(1);
        expect(next.every((f) => f.keepSubject), `${e.id}: ${o.text}`).toBe(true);
        // Auslöser: Flag genau dann, wenn es weitergeht. Folgeschritt: entweder weiter oder Kette beenden.
        if (e.id === start) expect(sets, `${e.id}: ${o.text}`).toBe(next.length === 1);
        else expect(clears, `${e.id}: ${o.text}`).toBe(next.length === 0);
      }
    }
  });

  it('jedes Auswahl-Ereignis hat mindestens drei Antworten ohne Zusatzbedingung', () => {
    for (const e of [...all, ...germany]) expect((e.choices ?? []).filter((c) => !c.conditions).length, e.id).toBeGreaterThanOrEqual(3);
  });
});

describe('Event-Ketten: Ablauf', () => {
  it.each(CHAINS)('$prefix: kein Schritt doppelt, gleiche Person bis zum Schluss, sauberes Ende', ({ prefix, flag, start }) => {
    // Katalog nur mit dieser Kette: Jedes gezogene Ereignis stammt dann sicher aus ihr.
    const only = createLifeCatalog(eventsOf(prefix), lifeContent);
    const seenAnywhere = new Set<string>();
    let longest = 0;
    for (let seed = 1; seed <= 150; seed++) {
      let s = ready(start, seed);
      const bot = new Rng(seed * 31);
      const steps: { id: string; age: number }[] = [];
      let subject: string | null | undefined;
      for (let year = 0; year < 60 && s.character.alive; year++) {
        s.character.stats.health = 100;
        const turn = ageUp(s, only);
        s = turn.state;
        if (!turn.event) continue;
        steps.push({ id: turn.event.id, age: s.character.age });
        subject ??= s.subjectId;
        expect(s.subjectId, `${turn.event.id} (Seed ${seed})`).toBe(subject);
        s = choose(s, only, bot.pick(s.pendingEvent!.choiceIndexes)).state;
      }
      const ids = steps.map((x) => x.id);
      expect(ids[0]).toBe(start);
      expect(new Set(ids).size, ids.join(' → ')).toBe(ids.length);
      if (s.character.alive) {
        expect(s.scheduled ?? []).toEqual([]);
        expect(s.character.flags).not.toContain(flag);
      }
      ids.forEach((id) => seenAnywhere.add(id));
      longest = Math.max(longest, ids.length);
      if (ids.length >= 3) expect(steps.at(-1)!.age - steps[0].age).toBeGreaterThanOrEqual(2);
    }
    expect(longest).toBeGreaterThanOrEqual(4);
    expect([...seenAnywhere].sort()).toEqual(eventsOf(prefix).map((e) => e.id).sort());
  });

  it.each(CHAINS)('$prefix: Folgeschritte werden nie zufällig gezogen, auch nicht mit gesetztem Flag', ({ prefix, flag, start }) => {
    const later = createLifeCatalog(eventsOf(prefix).map((e) => (e.id === start ? { ...e, weight: 0 } : e)), lifeContent);
    const s = ready(start, 3);
    s.character.flags.push(flag);
    for (let i = 1; i <= 20; i++) expect(drawEvent(later, s.character, [], new Rng(i), s)).toBeNull();
  });

  it.each(CHAINS)('$prefix: ohne Flag, ohne Person oder in Haft fällt der Folgeschritt aus', ({ prefix, flag, start }) => {
    const only = createLifeCatalog(eventsOf(prefix), lifeContent);
    const next = eventsOf(prefix).find((e) => e.id !== start)!;
    const base = ready(start, 5);
    const friend = addPerson(base, lifeContent, new Rng(1), { role: 'bekannt', origin: 'schule' });
    base.character.flags.push(flag);
    base.seenEvents.push(start);
    base.scheduled = [{ eventId: next.id, atAge: base.character.age + 1, subjectId: friend.id }];
    const run = (change: (s: GameState) => void) => {
      const s = structuredClone(base);
      change(s);
      return ageUp(s, only);
    };
    expect(run(() => {}).event?.id).toBe(next.id);
    const blocked: Record<string, (s: GameState) => void> = {
      'ohne Auslöser': (s) => { s.character.flags = s.character.flags.filter((f) => f !== flag); },
      'Person verstorben': (s) => { personById(s, friend.id)!.alive = false; },
      'Kontakt abgebrochen': (s) => { people(s).list = people(s).list.filter((p) => p.id !== friend.id); },
      'in Haft': (s) => { s.character.flags.push('inHaft'); },
      'schon erlebt': (s) => { s.seenEvents.push(next.id); },
    };
    for (const [why, change] of Object.entries(blocked)) {
      const r = run(change);
      expect(r.event, why).toBeNull();
      expect(r.state.scheduled, why).toEqual([]);
    }
  });

  it('die Rivalin oder der Rivale bleibt nach dem Jahreswechsel im Leben', () => {
    const only = createLifeCatalog(eventsOf('rivale_'), lifeContent);
    const first = ageUp(ready('rivale_sportfest', 8), only).state;
    const id = first.subjectId!;
    expect(personById(first, id)?.temp).toBe(true);
    const after = lifeAgeUp(choose(first, only, Math.min(...first.pendingEvent!.choiceIndexes)).state, createLifeCatalog([], lifeContent), lifeContent).state;
    expect(personById(after, id)).toMatchObject({ role: 'bekannt', temp: false });
  });

  langsam('in ganzen Leben kommt jeder Schritt höchstens einmal und nie vor seinem Auslöser', () => {
    const started = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const log = playLife(seed, catalog, lifeContent, seed % 2 ? 'aktiv' : 'passiv').state.character.log;
      for (const { prefix, start } of CHAINS) {
        const ids = log.flatMap((e) => (e.eventId && all.some((x) => x.id === e.eventId) && e.eventId.startsWith(prefix) ? [e.eventId] : []));
        if (!ids.length) continue;
        started.add(prefix);
        expect(ids[0], `Seed ${seed}`).toBe(start);
        expect(new Set(ids).size, `Seed ${seed}: ${ids.join(' → ')}`).toBe(ids.length);
      }
    }
    expect([...started].sort()).toEqual(CHAINS.map((c) => c.prefix).sort());
  }, 120_000);
});

describe('Erbschaftsstreit', () => {
  const eligible = (id: string, change: (s: GameState) => void = () => {}) => {
    const s = ready('erbe_zettel', 4);
    s.character.age = 45;
    change(s);
    return isEligible(catalog.byId.get(id)!, s.character, s.seenEvents, conditionContext(catalog, s));
  };

  it('startet erst nach einer Erbschaft und nicht in der Dynastie (dort gibt es eigene Ereignisse)', () => {
    expect(eligible('erbe_zettel')).toBe(true);
    expect(eligible('erbe_zettel', (s) => { s.character.flags = []; })).toBe(false);
    expect(eligible('erbe_zettel', (s) => { s.character.flags.push('dynastie'); })).toBe(false);
  });

  it('Kette und Einzel-Ereignis „Streit ums Erbe“ schließen sich aus', () => {
    expect(eligible('erbe_streit')).toBe(true);
    expect(eligible('erbe_streit', (s) => { s.character.flags = []; })).toBe(false);
    expect(eligible('erbe_streit', (s) => { s.character.flags.push('kette_erbe'); })).toBe(false);
    for (const id of ['erbe_streit', 'erbe_zettel']) expect(eligible(id, (s) => { s.character.flags.push('erbe_geklaert'); }), id).toBe(false);
    for (const o of outcomesOf(catalog.byId.get('erbe_streit')!)) expect(o.effects?.setFlags).toContain('erbe_geklaert');
  });
});

describe('Deutschland-Alltag', () => {
  it('deckt Bahn, Festival, Fußballverein und Urlaub mit Freunden ab', () => {
    for (const p of ['de_bahn_', 'de_festival_', 'de_verein_', 'de_urlaub_']) expect(germany.filter((e) => e.id.startsWith(p)).length, p).toBeGreaterThanOrEqual(2);
  });

  it('kommt nur in Deutschland und nicht jedes Jahr', () => {
    for (const e of germany) {
      expect(e.conditions?.country, e.id).toEqual(['DE']);
      expect(e.once || (e.cooldown ?? 0) >= 5, e.id).toBe(true);
    }
    const s = startLife(lifeContent, { seed: 2, countryId: 'DE', cityId: 'hannover' });
    s.character.age = 30;
    const bus = catalog.byId.get('de_bahn_ersatzbus')!;
    expect(isEligible(bus, s.character, [], conditionContext(catalog, s))).toBe(true);
    world(s).countryId = 'US';
    expect(isEligible(bus, s.character, [], conditionContext(catalog, s))).toBe(false);
  });
});
