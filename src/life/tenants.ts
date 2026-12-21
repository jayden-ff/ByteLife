import { Rng } from '../core';
import landlordRaw from '../content/de/landlord.json';
import { localize } from '../i18n';
import { clamp } from './util';

/*
 * Mieter mit Gesicht: Namen und Eigenschaften aus content/de/landlord.json. housing.ts zieht hier neue Mieter,
 * vermieter.ts (Momente, Bewerbungen, Mieterhöhung, Kündigung) liest die Eigenschaften.
 */

const LL = localize(landlordRaw, ['firstNames']);
export type TenantTrait = (typeof LL.traits)[number];
export const LANDLORD_DATA = LL;

export interface TenantPersona {
  name: string;
  trait: string;
  quality: number;
}

export function tenantTrait(id: string | undefined): TenantTrait | undefined {
  return id ? LL.traits.find((t) => t.id === id) : undefined;
}

/** Neuen Mieter ziehen: Grundqualität der Mietstufe ± 15 plus Eigenschaft. */
export function rollTenant(rng: Rng, baseQuality: number): TenantPersona {
  const trait = LL.traits[rng.weightedIndex(LL.traits.map((t) => t.weight))];
  return {
    name: `${rng.pick(LL.firstNames)} ${rng.pick(LL.lastNames)}`,
    trait: trait.id,
    quality: clamp(baseQuality + trait.quality + rng.int(-12, 12), 5, 95),
  };
}

/** Fester Zufall aus einem Text (für Bewerbungen, die sich nicht bei jedem Öffnen ändern). */
export function seededRng(key: string): Rng {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return new Rng(h);
}
