import type { GameState } from '../core';
import parentsRaw from '../content/world/parents.json';
import { tr } from '../i18n';
import { book, registerCostFactor, registerStudyAid, registerYearHook } from './hooks';
import { living, people, personAge, registerInteractions, type FamilyWealth, type Interaction, type Person } from './people';
import { registerLifeCondition, registerLifeEffect } from './rules';
import { clamp, formatMoney, hasFlag, life, log, setFlag } from './util';
import { world } from './world';

/*
 * Rückhalt der Eltern: Taschengeld, Zuschuss zu Studium und Führerschein, größere Bitten.
 *
 * Wie viel kommt, entscheidet das Glück bei der Geburt (Wohlstand der Familie und Art der Eltern), das Land
 * (Preise, Löhne, Sitten in content/world/parents.json), die Bindung und wie viele Geschwister gerade studieren.
 *
 * Annahmen:
 * - Taschengeld nach den üblichen deutschen Richtwerten (mittlere Familie), arm 30 %, wohlhabend das Doppelte, reich das Sechsfache.
 * - Studium: Anteil an Gebühren und Lebenshaltung bis zu einem Höchstbetrag im Jahr. Bis 27, reiche Eltern bis 32.
 * - Die Art der Eltern folgt aus dem Seed und dem Namen, sie zieht keinen Zufall und passt auch zu alten Spielständen.
 */

export type ParentStyle = 'sparsam' | 'normal' | 'grosszuegig' | 'leistung';

/** Zustand in life.eltern. Alles optional, alte Spielstände haben nichts davon. */
export interface ParentAid {
  /** Verhandelte Stufen beim Taschengeld und beim Studium. */
  plus?: number;
  studyPlus?: number;
  /** Bis zu diesem Alter gibt es nichts. */
  stopUntil?: number;
  /** Alter, in dem die Eltern zuletzt Schulden übernommen haben. */
  debtAge?: number;
  /** Zuschuss fürs Eigenheim schon bekommen. */
  home?: boolean;
  /** Schon im Lebenslauf erwähnt. */
  told?: string[];
  /** Alles zusammen, in Landeswährung. */
  total?: number;
}

interface Custom { pocket: number; study: number; duty?: boolean }
const CUSTOMS = parentsRaw.countries as Record<string, Custom>;

/** Monatliches Taschengeld in Deutschland von 6 bis 17. */
const POCKET = [9, 10, 14, 15, 18, 22, 24, 28, 32, 40, 48, 56];
const POCKET_WEALTH: Record<FamilyWealth, number> = { arm: 0.3, mittel: 1, wohlhabend: 2, reich: 6 };
const STUDY_SHARE: Record<FamilyWealth, number> = { arm: 0.2, mittel: 0.6, wohlhabend: 0.95, reich: 1 };
/** Höchstbetrag fürs Studium im Jahr, Euro auf deutschem Niveau. */
const STUDY_CAP: Record<FamilyWealth, number> = { arm: 600, mittel: 5000, wohlhabend: 22000, reich: 120000 };
const LICENSE_SHARE: Record<FamilyWealth, number> = { arm: 0, mittel: 0.5, wohlhabend: 1, reich: 1 };
const DEBT_CAP: Record<FamilyWealth, number> = { arm: 300, mittel: 4000, wohlhabend: 15000, reich: 60000 };
const HOME_GIFT: Record<FamilyWealth, number> = { arm: 0, mittel: 6000, wohlhabend: 30000, reich: 120000 };
const TRAINING_FLAGS = ['inSchool', 'inAusbildung', 'inGapYear'];

const customOf = (state: GameState): Custom => CUSTOMS[world.countryId(state)] ?? CUSTOMS.DE;
export const parents = (state: GameState): Person[] => living(state, 'mutter', 'vater');

function aidOf(state: GameState): ParentAid {
  const l = life(state);
  l.eltern ??= {};
  return l.eltern;
}

/** Runde Beträge mit zwei Ziffern, sonst wirkt Taschengeld wie eine Steuererklärung. */
function nice(v: number): number {
  if (v < 1) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
  return Math.round(v / step) * step;
}

/** Art der Eltern, fest für ein Leben. */
export function parentStyle(state: GameState): ParentStyle {
  const p = people(state).list.find((x) => x.role === 'mutter' || x.role === 'vater');
  let h = state.seed | 0;
  for (const c of `${p?.id ?? ''}${p?.firstName ?? ''}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  const n = (h >>> 0) % 100;
  return n < 20 ? 'sparsam' : n < 65 ? 'normal' : n < 85 ? 'grosszuegig' : 'leistung';
}

/** Wie locker das Geld sitzt: 1 ist normal. Wer auf Leistung achtet, zahlt nach Noten. */
function generosity(state: GameState): number {
  const style = parentStyle(state);
  if (style === 'leistung') return clamp((life(state).grades - 35) / 35, 0.3, 1.5);
  return { sparsam: 0.6, normal: 1, grosszuegig: 1.5 }[style];
}

const bestBond = (state: GameState) => Math.max(0, ...parents(state).map((p) => p.bond));
const bondFactor = (state: GameState) => clamp((bestBond(state) - 10) / 35, 0, 1);
/** Ein Elternteil allein hat weniger übrig, außer bei reichen Familien. */
const pair = (state: GameState) => (parents(state).length > 1 || people(state).wealth === 'reich' ? 1 : 0.8);
const blocked = (state: GameState, age: number) => parents(state).length === 0 || hasFlag(state, 'inHaft') || age < (life(state).eltern?.stopUntil ?? 0);

/** Taschengeld pro Monat in Landeswährung. Bis 17, in Schule und Ausbildung bis 24. */
export function pocketMoney(state: GameState, age = state.character.age): number {
  if (age < 6 || age > 24 || life(state).job || blocked(state, age)) return 0;
  if (age >= 18 && !TRAINING_FLAGS.some((f) => hasFlag(state, f))) return 0;
  const base = POCKET[Math.min(age - 6, POCKET.length - 1)];
  const factor = POCKET_WEALTH[people(state).wealth] * customOf(state).pocket * generosity(state) * bondFactor(state) * pair(state) * (1 + 0.25 * (life(state).eltern?.plus ?? 0));
  // Bezugsgröße 1000, damit kleine Beträge beim Umrechnen nicht auf ganze Euro gerundet werden.
  return nice((base * factor * world.localPrice(state, 1000)) / 1000);
}

/** Was die Eltern von den jährlichen Kosten einer Ausbildung oder eines Studiums übernehmen. */
export function studySupport(state: GameState, cost: number, age = state.character.age): number {
  const wealth = people(state).wealth;
  if (cost <= 0 || age > (wealth === 'reich' ? 32 : 27) || blocked(state, age)) return 0;
  const custom = customOf(state);
  // Unterhaltspflicht: Auch nach einem Streit bleibt die Hälfte.
  const bond = Math.max(bondFactor(state), custom.duty && age <= 25 ? 0.5 : 0);
  const plus = life(state).eltern?.studyPlus ?? 0;
  const share = age < 18 ? 1 : Math.min(1, STUDY_SHARE[wealth] * generosity(state) * (wealth === 'reich' ? 1 : custom.study) + 0.15 * plus);
  const siblings = living(state, 'geschwister').filter((s) => age + s.ageOffset >= 18 && age + s.ageOffset <= 24).length;
  const rich = wealth === 'reich' || wealth === 'wohlhabend';
  const level = rich ? Math.max(world.localWage(state, STUDY_CAP[wealth]), world.localPrice(state, STUDY_CAP[wealth])) : world.localWage(state, STUDY_CAP[wealth]);
  const cap = (level * generosity(state) * custom.study * pair(state) * (1 + 0.25 * plus)) / (1 + 0.5 * siblings);
  return Math.round(Math.min(cost * share, cap) * bond);
}

/** Anteil am Führerschein (0 bis 1) bis 21. */
function licenseShare(state: GameState): number {
  if (!state.extra.life || state.character.age > 21 || blocked(state, state.character.age)) return 0;
  const share = LICENSE_SHARE[people(state).wealth] * generosity(state) * bondFactor(state);
  return Math.min(1, Math.round(share * 4) / 4);
}
registerCostFactor((state, kind) => (kind === 'fuehrerschein' ? 1 - licenseShare(state) : 1));

function receive(state: GameState, amount: number) {
  const a = aidOf(state);
  state.character.money += amount;
  a.total = (a.total ?? 0) + amount;
  book(state, 'eltern', amount);
}

/** true, wenn der Satz zu diesem Thema noch nicht im Lebenslauf steht (und merkt ihn sich). */
function firstTime(state: GameState, topic: string): boolean {
  const a = aidOf(state);
  if (a.told?.includes(topic)) return false;
  a.told = [...(a.told ?? []), topic];
  return true;
}

// ---------------------------------------------------------------------------
// Jahreslauf

registerYearHook((state, _content, _rng, age) => {
  const month = pocketMoney(state, age);
  if (!month) return;
  if (age <= 17 && firstTime(state, 'taschengeld')) {
    log(state, age === 6 ? tr`🪙 Ab jetzt bekommst du Taschengeld: ${formatMoney(month, state)} im Monat.` : tr`🪙 Deine Eltern geben dir ${formatMoney(month, state)} Taschengeld im Monat.`, age);
  }
  receive(state, month * 12);
});

registerStudyAid((state, cost, age) => {
  const pay = studySupport(state, cost, age);
  if (firstTime(state, `kosten:${life(state).stage?.id ?? ''}:${life(state).completedStages.length}`)) {
    if (pay > 0) log(state, tr`👪 Deine Eltern übernehmen ${formatMoney(pay, state)} von ${formatMoney(cost, state)} Studienkosten im Jahr.`, age);
    else if (parents(state).length > 0 && age <= 27) log(state, tr`👪 Zu deinen Studienkosten können oder wollen deine Eltern nichts dazugeben.`, age);
  }
  if (pay > 0) receive(state, pay);
});

// ---------------------------------------------------------------------------
// Bitten an Mutter oder Vater

const isParent = (p: Person) => p.role === 'mutter' || p.role === 'vater';
const askBase: Record<FamilyWealth, number> = { arm: -0.3, mittel: 0, wohlhabend: 0.1, reich: 0.15 };
const styleBase: Record<ParentStyle, number> = { sparsam: -0.15, normal: 0, grosszuegig: 0.15, leistung: 0 };

function askChance(state: GameState, p: Person, extra = 0): number {
  const grades = parentStyle(state) === 'leistung' ? (life(state).grades - 60) / 100 : 0;
  return clamp(p.bond / 130 + askBase[people(state).wealth] + styleBase[parentStyle(state)] + grades + extra, 0.05, 0.9);
}

const studying = (state: GameState) => !!life(state).stage && hasFlag(state, 'inStudium');
const debtHelp = (state: GameState) => Math.min(Math.max(0, -state.character.money), world.localWage(state, DEBT_CAP[people(state).wealth]));
const homeGift = (state: GameState) => nice(world.localWage(state, HOME_GIFT[people(state).wealth]) * generosity(state));

registerInteractions({
  options: (state, p) => {
    const list: Interaction[] = [];
    const age = state.character.age;
    if (!isParent(p) || blocked(state, age)) return list;
    const a = life(state).eltern ?? {};
    if (age >= 7 && age <= 17 && (a.plus ?? 0) < 4) list.push({ id: 'eltern_mehr', label: tr`Mehr Taschengeld`, emoji: '🪙', chance: askChance(state, p, -0.12 * (a.plus ?? 0)) });
    if (studying(state) && age <= 27 && (a.studyPlus ?? 0) < 3) list.push({ id: 'eltern_studium', label: tr`Mehr Geld fürs Studium`, emoji: '🎓', chance: askChance(state, p, -0.12 * (a.studyPlus ?? 0)) });
    if (age >= 18 && debtHelp(state) > 0 && age - (a.debtAge ?? -99) >= 8) list.push({ id: 'eltern_schulden', label: tr`Schulden beichten`, emoji: '😬', chance: askChance(state, p, 0.1) });
    if (age >= 23 && age <= 45 && !a.home && homeGift(state) > 0 && !(life(state).assets?.homes ?? []).length) list.push({ id: 'eltern_haus', label: tr`Hilfe fürs Eigenheim`, emoji: '🏠', chance: askChance(state, p, -0.15) });
    return list;
  },
  run: (state, _content, p, action, rng) => {
    const a = aidOf(state);
    const n = p.firstName;
    const yes = rng.chance(action.chance ?? 0.5);
    if (!yes) {
      p.bond = clamp(p.bond - 3, 0, 100);
      const no: Record<ParentStyle, string[]> = {
        sparsam: [tr`${n} zeigt dir eine Kassenbon-Sammlung aus elf Jahren. Das ist ein Nein.`, tr`„Geld wächst nicht auf Bäumen.“ ${n} hat den Satz gerahmt im Flur hängen.`],
        normal: [tr`${n} sagt, dass es gerade nicht geht.`, tr`${n} vertagt das Thema auf „mal sehen“. Du kennst „mal sehen“.`],
        grosszuegig: [tr`${n} würde gern, aber diesen Monat ist wirklich nichts übrig.`],
        leistung: [tr`${n} fragt nach deinen Noten. Damit ist das Gespräch vorbei.`],
      };
      return { success: false, text: rng.pick(no[parentStyle(state)]) };
    }
    switch (action.id) {
      case 'eltern_mehr': {
        a.plus = (a.plus ?? 0) + 1;
        const month = pocketMoney(state, state.character.age + 1);
        return { success: true, text: month > 0 ? tr`${n} lässt mit sich reden: Ab nächstem Jahr gibt es ${formatMoney(month, state)} im Monat.` : tr`${n} verspricht dir mehr, sobald es geht.` };
      }
      case 'eltern_studium': {
        a.studyPlus = (a.studyPlus ?? 0) + 1;
        return { success: true, text: tr`${n} rechnet noch einmal nach und legt fürs Studium etwas drauf.` };
      }
      case 'eltern_schulden': {
        const pay = Math.round(debtHelp(state));
        a.debtAge = state.character.age;
        p.bond = clamp(p.bond - 6, 0, 100);
        receive(state, pay);
        return { success: true, text: tr`${n} atmet lange aus und überweist ${formatMoney(pay, state)}. Beim nächsten Familienessen wird es erwähnt. Bei jedem.` };
      }
      default: {
        const pay = homeGift(state);
        a.home = true;
        receive(state, pay);
        return { success: true, text: tr`${n} gibt dir ${formatMoney(pay, state)} fürs Eigenheim, als vorgezogenes Erbe. Dafür gibt es ein Mitspracherecht bei den Fliesen.` };
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Ereignisse

const LADDER: FamilyWealth[] = ['arm', 'mittel', 'wohlhabend', 'reich'];

/** Verhandelte Stufe beim Taschengeld (vor 18) oder beim Studium. */
registerLifeEffect('elternPlus', () => (s, v) => {
  if (!s.extra.life) return;
  const a = aidOf(s);
  if (s.character.age < 18) a.plus = clamp((a.plus ?? 0) + Number(v), -2, 4);
  else a.studyPlus = clamp((a.studyPlus ?? 0) + Number(v), -2, 3);
});
/** So viele Jahre kommt von den Eltern nichts mehr. */
registerLifeEffect('elternStop', () => (s, v) => {
  if (s.extra.life) aidOf(s).stopUntil = s.character.age + 1 + Number(v);
});
/** Geschenk der Familie: Euro auf deutschem Niveau für eine mittlere Familie, passend zum Wohlstand. */
registerLifeEffect('elternGeld', () => (s, v) => {
  if (s.extra.life) receive(s, nice(world.localPrice(s, Number(v)) * POCKET_WEALTH[people(s).wealth]));
});
/** Die Familie steigt auf oder ab (+1, -1). */
registerLifeEffect('familyWealthStep', () => (s, v) => {
  if (!s.extra.life) return;
  const pd = people(s);
  pd.wealth = LADDER[clamp(LADDER.indexOf(pd.wealth) + Number(v), 0, LADDER.length - 1)];
  setFlag(s, Number(v) > 0 ? 'eltern_aufstieg' : 'eltern_abstieg', true);
});
registerLifeCondition('elternArt', (s, v) => parents(s).length > 0 && (Array.isArray(v) ? v : [v]).includes(parentStyle(s)));

// ---------------------------------------------------------------------------
// Anzeige

const WEALTH_TEXT: Record<FamilyWealth, string> = {
  arm: tr`Das Geld ist knapp`,
  mittel: tr`Normal verdienend`,
  wohlhabend: tr`Wohlhabend`,
  reich: tr`Reich`,
};
const STYLE_TEXT: Record<ParentStyle, string> = {
  sparsam: tr`Jeder Schein wird zweimal umgedreht`,
  normal: tr`Fair, aber nicht verschwenderisch`,
  grosszuegig: tr`Sehr großzügig`,
  leistung: tr`Gute Noten machen sie großzügig`,
};

export interface ParentView {
  line: string;
  pocket: number;
  study?: { pay: number; cost: number };
  custom?: string;
  stopped: boolean;
  total: number;
}

/** Abschnitt im Thema Menschen: bis 30, solange ein Elternteil lebt. cost sind die laufenden Studienkosten. */
export function parentView(state: GameState, cost = 0): ParentView | null {
  const age = state.character.age;
  if (age < 5 || age > 30 || !parents(state).some((p) => personAge(state, p) > 0)) return null;
  const custom = customOf(state);
  const a = life(state).eltern;
  return {
    line: `${WEALTH_TEXT[people(state).wealth]}. ${STYLE_TEXT[parentStyle(state)]}.`,
    pocket: pocketMoney(state),
    ...(cost > 0 ? { study: { pay: studySupport(state, cost, age + 1), cost } } : {}),
    ...(age >= 14 && age <= 25
      ? { custom: custom.duty ? tr`Hier müssen Eltern die erste Ausbildung mitbezahlen, auch nach einem Streit.` : custom.study >= 1.2 ? tr`Hier stecken Eltern besonders viel Geld in die Bildung ihrer Kinder.` : custom.study <= 0.8 ? tr`Hier zahlen viele ihr Studium selbst oder auf Pump.` : undefined }
      : {}),
    stopped: age < (a?.stopUntil ?? 0),
    total: a?.total ?? 0,
  };
}
