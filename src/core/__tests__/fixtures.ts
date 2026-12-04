import type { GameEvent } from '../types';

/** Kleine Testdaten, unabhängig von den echten Inhalten unter content/. */
export const testEvents: GameEvent[] = [
  {
    id: 'kita-freund',
    title: 'Neuer Freund in der Kita',
    text: 'Ein Kind teilt seine Bauklötze mit dir.',
    conditions: { minAge: 2, maxAge: 5 },
    once: true,
    outcomes: [{ text: 'Ihr spielt den ganzen Tag.', effects: { stats: { happiness: 5 } } }],
  },
  {
    id: 'lotto',
    title: 'Lottoschein',
    text: 'Am Kiosk liegt ein Lottoschein. Kaufst du einen?',
    conditions: { minAge: 18, money: { min: 5 } },
    choices: [
      {
        id: 'kaufen',
        label: 'Kaufen',
        outcomes: [
          { chance: 99, text: 'Leider nichts.', effects: { money: -5 } },
          { chance: 1, text: 'Hauptgewinn!', effects: { money: 100000, stats: { happiness: 30 } } },
        ],
      },
      { id: 'lassen', label: 'Lieber nicht', outcomes: [{ text: 'Du gehst weiter.' }] },
      {
        id: 'mehrere',
        label: 'Gleich zehn kaufen',
        conditions: { money: { min: 50 } },
        outcomes: [{ text: 'Zehn Nieten.', effects: { money: -50, stats: { happiness: [-5, -1] } } }],
      },
    ],
  },
];
