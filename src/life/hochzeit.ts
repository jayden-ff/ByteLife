/*
 * Hochzeit als Szene: Budget, Gästeliste, Jawort, Katastrophe, Rede, Finale. Texte in content/de/hochzeit.json.
 * Verheiratet ist man schon mit dem Antrag, die Szene entscheidet über Stimmung, Kosten, Geschenke und Bindung.
 * Geht wirklich alles schief und die Bindung ist schwach, platzt die Hochzeit.
 * Start: Heiratsantrag (people.ts) oder Effekt { "scene": "hochzeit" }.
 */
import { clampStat } from '../core';
import raw from '../content/de/hochzeit.json';
import { localize, tr } from '../i18n';
import { registerMetric } from '../meta/registry';
import { breakUp, living, partnerOf, people, personById } from './people';
import { registerSceneKind, registerSceneOpen } from './scenes';
import { addStat, clamp, formatMoney, log, setFlag } from './util';
import { world } from './world';

export const WEDDING_SCENES = (localize(raw) as unknown as { scenes: unknown[] }).scenes;
export interface WeddingRecord { guests: number; mood: 'traum' | 'schoen' | 'chaos' }

registerSceneOpen((state, sc) => {
  if (sc.kind !== 'hochzeit') return;
  const p = personById(state, String(sc.ctx.personId ?? '')) ?? partnerOf(state);
  if (p) sc.ctx.personId = p.id;
  const best = living(state, 'freund', 'geschwister').filter((x) => state.character.age + x.ageOffset >= 16).sort((a, b) => b.bond - a.bond)[0];
  if (best) sc.ctx.speaker = best.firstName;
  const ex = living(state, 'ex')[0];
  if (ex) { sc.ctx.ex = 1; sc.ctx.opponent = ex.firstName; }
  sc.ctx.eltern = living(state, 'mutter', 'vater').length;
  sc.ctx.kinder = living(state, 'kind').length;
  sc.ctx.gaeste = 0;
});

registerSceneKind('hochzeit', {
  label: tr`Stimmung`,
  chance: (_s, _sc, perf) => clamp(perf, 0.02, 0.98),
  finish: (state, _content, sc, perf, rng) => {
    const p = personById(state, String(sc.ctx.personId ?? ''));
    if (!p || p.role !== 'ehepartner') return { text: tr`Das Fest fällt aus.`, emoji: '🪑', good: false };
    const n = p.firstName;
    if (perf < 0.2 && p.bond < 65 && !p.spieler && rng.chance(0.5)) {
      p.role = 'partner'; // Die Ehe wurde nie gültig, also keine Scheidung.
      delete p.marriedAge;
      breakUp(state, p, tr`💔 ${n} steigt vor dem Jawort durchs Toilettenfenster. Die Hochzeit ist geplatzt.`);
      setFlag(state, 'warVerheiratet', people(state).list.some((x) => x.marriedAge !== undefined));
      setFlag(state, 'hochzeit_geplatzt', true);
      return { text: tr`${n} ist durchs Toilettenfenster geflohen. Die Gäste bleiben und essen dein Buffet.`, emoji: '🪟', good: false };
    }
    const guests = Math.max(2, Math.round(Number(sc.ctx.gaeste) || 0));
    const mood: WeddingRecord['mood'] = perf >= 0.66 ? 'traum' : perf >= 0.36 ? 'schoen' : 'chaos';
    p.wedding = { guests, mood };
    p.bond = clampStat(p.bond + { traum: 12, schoen: 5, chaos: -6 }[mood]);
    addStat(state, 'happiness', { traum: 10, schoen: 5, chaos: -3 }[mood]);
    const gifts = world.localPrice(state, guests * 45);
    state.character.money += gifts;
    setFlag(state, `hochzeit_${mood}`, true);
    const text = {
      traum: tr`Eine Traumhochzeit mit ${n} und ${guests} Gästen. Noch in Jahren wird davon erzählt, auch von Leuten, die nicht da waren.`,
      schoen: tr`Eine schöne Hochzeit mit ${n} und ${guests} Gästen. Nur zwei haben geweint, und einer davon war der Koch.`,
      chaos: tr`Verheiratet mit ${n}, vor ${guests} Zeugen, die alle etwas anderes aussagen werden.`,
    }[mood];
    log(state, `💒 ${text}`);
    return { text: `${text} ${tr`Im Umschlag stecken ${formatMoney(gifts, state)}.`}`, emoji: { traum: '🥳', schoen: '💒', chaos: '🔥' }[mood], good: mood !== 'chaos' };
  },
});

registerMetric('weddingGuests', (c) => Math.max(0, ...people(c.state).list.map((p) => p.wedding?.guests ?? 0)));
