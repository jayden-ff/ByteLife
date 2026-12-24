/* Aussehen der Menschen aus dem Spielstand: die eigene Figur und jede Person aus people.ts. */
import type { GameState } from '../../core';
import { bodyAge, gegner, hasFlag, kroneRank, life, peekDuell, personAge, personById, type Person, type Role } from '../../life';
import { world } from '../../world';
import { berufsOutfit, HAUT, lookOf, misch, variantOf, type Look, type LookAngaben } from './look';
import type { OutfitId } from './outfits';

const FAMILIE: Role[] = ['mutter', 'vater', 'geschwister', 'kind', 'grosseltern', 'enkel'];
const LIEBE: Role[] = ['partner', 'ehepartner', 'ex'];
const HAAR = ['schwarz', 'braun', 'blond', 'rot', 'braun', 'schwarz'] as const;
const AUGEN = ['braun', 'blau', 'grün', 'braun', 'grau'] as const;

export type Anlass = Pick<LookAngaben, 'outfit' | 'hut'>;

const verwandt = (p: Person) => FAMILIE.includes(p.role) && p.origin !== 'adoption';
/** Hautton in der Familie: dem der Figur ähnlich, aber nicht bei allen gleich. */
const familienton = (ton: string, v: number) => misch(ton, v % 2 ? '#fbdcc4' : '#6d4327', (v % 5) * 0.045);

function hautVon(state: GameState, p: Person): string | undefined {
  const eigen = world(state).appearance;
  if (!verwandt(p) || !eigen) return undefined;
  const ton = HAUT[eigen.skinTone] ?? HAUT[0];
  const v = variantOf(p.id + p.firstName);
  // Eigene Kinder liegen zwischen beiden Eltern.
  const anderer = p.role === 'kind' ? personById(state, p.otherParentId) : undefined;
  if (anderer) return misch(ton, personLook(state, anderer).haut, 0.3 + (v % 5) * 0.1);
  return familienton(ton, v);
}

/** Aussehen einer Person. Familie ähnelt der Figur, alle anderen haben ein festes eigenes Aussehen. */
export function personLook(state: GameState, p: Person, anlass: Anlass = {}): Look {
  const v = variantOf(p.id + p.firstName);
  // Im Duell ist diese Person die Figur von gegenüber und sieht auch hier so aus.
  const duell = p.spieler ? peekDuell(state) : undefined;
  const drueben = duell && gegner(duell).look;
  if (drueben) return lookOf({ n: drueben.stil?.n ?? v, gender: drueben.gender, age: personAge(state, p), haut: drueben.skinTone, haar: drueben.hair, augen: drueben.eyes, stil: drueben.stil, ...anlass });
  const eigen = world(state).appearance;
  const familie = verwandt(p) && eigen;
  const age = personAge(state, p);
  // Kollegen kommen in Arbeitskleidung, bei allen anderen sieht man den Beruf nur manchmal.
  const beruf = age >= 16 && age < 68 && (p.role === 'kollege' || p.role === 'chef' || v % 3 === 0) ? berufsOutfit(p.occupation, p.role === 'chef' ? undefined : p.sector) ?? (p.role === 'chef' ? 'blazer' : undefined) : undefined;
  return lookOf({
    n: v,
    gender: p.gender === 'f' ? 'female' : 'male',
    age,
    haut: hautVon(state, p),
    haar: familie ? (v % 3 !== 0 ? eigen.hair : HAAR[v % HAAR.length]) : undefined,
    augen: familie ? (v % 2 ? eigen.eyes : AUGEN[v % AUGEN.length]) : undefined,
    tuch: !familie && !LIEBE.includes(p.role) && p.origin !== 'dating',
    ...(p.origin === 'insel' && life(state).insel ? { outfit: 'lumpen' as const } : beruf ? { outfit: beruf, hut: '' as const } : {}),
    ...anlass,
  });
}

/** Was die eigene Figur gerade ohnehin trägt: Haft, Militär, Krone, Beruf. */
export function eigenesOutfit(state: GameState): Anlass {
  const l = life(state);
  const age = state.character.age;
  if (hasFlag(state, 'inHaft')) return { outfit: 'haft' };
  if (l.insel) return { outfit: 'lumpen' };
  const rang = kroneRank(state);
  if (rang === 'herrscher' || rang === 'kindkoenig') return { outfit: age < 3 ? 'strampler' : 'koenig', hut: age < 3 ? '' : 'krone' };
  if (rang === 'erbe' || rang === 'prinz' || rang === 'gemahl' || rang === 'regent') return age >= 14 ? { outfit: 'schaerpe', hut: world(state).appearance?.gender === 'female' ? 'diadem' : '' } : {};
  if (age >= 16 && l.job) {
    const o = berufsOutfit(l.job.title);
    return o ? { outfit: o, hut: '' } : {};
  }
  return {};
}

/** Aussehen der eigenen Figur. Selbst gewählte Kleidung geht vor Beruf und Rang, nur Haft und Insel setzen sich durch. */
export function playerLook(state: GameState, anlass: Anlass = {}): Look {
  const a = world(state).appearance;
  const wahl = a?.stil;
  const trag = eigenesOutfit(state);
  const zwang = trag.outfit === 'haft' || trag.outfit === 'lumpen';
  const eigenes = zwang || !wahl?.outfit ? trag : {};
  const mix: Anlass = { ...eigenes, ...anlass };
  if (wahl?.hut !== undefined && !anlass.hut && !zwang) delete mix.hut;
  return lookOf({ n: wahl?.n ?? state.seed, gender: a?.gender ?? 'diverse', age: bodyAge(state, state.character.age), haut: a?.skinTone ?? 0, haar: a?.hair, augen: a?.eyes, stil: wahl, ...mix });
}

/** Erfundene Nebenfigur: Aussehen allein aus einem Schlüssel, z. B. für Berater oder eine Polizistin im Ereignis. */
export function fremderLook(schluessel: string, gender: 'f' | 'm', age: number, outfit?: OutfitId, hut?: LookAngaben['hut'], tuch = true): Look {
  return lookOf({ n: variantOf(schluessel), gender: gender === 'f' ? 'female' : 'male', age, tuch, ...(outfit ? { outfit } : {}), ...(hut !== undefined ? { hut } : {}) });
}
