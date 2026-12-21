import type { GameState } from '../core';
import { book } from './hooks';
import { homeSaleQuote, marketRent, peekHousing, tenantLevel, type Tenant } from './housing';
import type { OwnedHome } from './assets';
import { registerProjectKind, type ProjectMomentDef } from './projects';
import { LANDLORD_DATA, rollTenant, seededRng, tenantTrait } from './tenants';
import { addStat, clamp, clone, formatMoney, life, log, setFlag } from './util';
import { tr } from '../i18n';

/*
 * Vermieten mit Gesicht (Reiter 🏡 Wohnen, Kachel ✨ Projekte → 🔑 Vermieten springt dorthin).
 * Daten: content/de/landlord.json. Die Jahresmiete rechnet housing.ts (yearTenant), hier liegen:
 * - Bewerbungen: Steht eine Wohnung leer und ist zur Miete ausgeschrieben, gibt es drei Bewerbungen (fester Zufall je
 *   Wohnung und Jahr). Wer eine auswählt, hat sofort einen Mieter; sonst sucht housing.ts wie bisher zufällig.
 * - Mieterhöhung um 5 % höchstens alle drei Jahre; jede Erhöhung macht einen Auszug wahrscheinlicher.
 * - Kündigung: Mieter ziehen aus, langjährige gute Mieter zu kündigen kostet eine Abfindung und schlägt aufs Gemüt.
 * - Momente (vm_…): Haustiere, Rohrbruch, Mietrückstand, Lärm, Kaufangebot, eigenmächtige Renovierung, Heizung, Dank.
 */

function homes(state: GameState): OwnedHome[] {
  return (life(state) as { assets?: { homes: OwnedHome[] } }).assets?.homes ?? [];
}

function letHomes(state: GameState): OwnedHome[] {
  const self = peekHousing(state)?.homeUid;
  return homes(state).filter((h) => h.uid !== self && !!h.letting);
}

export interface Applicant {
  index: number;
  name: string;
  trait: string;
  emoji: string;
  traitName: string;
  quality: number;
  /** Hinweis für die Anzeige: Wie verlässlich wirkt die Bewerbung? */
  hint: string;
}

/** Drei Bewerbungen für eine leere, ausgeschriebene Wohnung (ändert sich jedes Jahr). */
export function tenantApplicants(state: GameState, uid: string): Applicant[] {
  const h = homes(state).find((x) => x.uid === uid);
  if (!h || h.tenant || !h.letting || h.letting === 'ferien' || peekHousing(state)?.homeUid === uid) return [];
  const rng = seededRng(`${uid}:${state.character.age}:${state.seed ?? 0}`);
  const base = tenantLevel(h.letting).quality;
  return [0, 1, 2].map((index) => {
    const p = rollTenant(rng, base);
    const t = tenantTrait(p.trait)!;
    // Die Unterlagen verraten nicht alles: ± 10 Punkte Unschärfe.
    const seen = clamp(p.quality + rng.int(-10, 10), 0, 100);
    const hint = seen >= 75 ? tr`Top-Unterlagen` : seen >= 55 ? tr`solide Unterlagen` : seen >= 40 ? tr`Lücken im Lebenslauf` : tr`schlechte Bonität`;
    return { index, name: p.name, trait: p.trait, emoji: t.emoji, traitName: t.name, quality: p.quality, hint };
  });
}

export function pickApplicant(state: GameState, uid: string, index: number) {
  const a = tenantApplicants(state, uid).find((x) => x.index === index);
  if (!a) return { state, success: false, text: tr`Die Bewerbung ist nicht mehr da.` };
  const next = clone(state);
  const h = homes(next).find((x) => x.uid === uid)!;
  const tenant: Tenant = { quality: a.quality, sinceAge: next.character.age, name: a.name, trait: a.trait };
  h.tenant = tenant;
  h.rentIncome = Math.round(marketRent(next, h) * tenantLevel(h.letting ?? 'markt').factor);
  setFlag(next, 'vermieter', true);
  const text = tr`🔑 ${a.name} (${a.emoji} ${a.traitName}) unterschreibt den Mietvertrag für dein ${h.name}.`;
  log(next, text);
  return { state: next, success: true, text };
}

export const RENT_RAISE = 0.05;
export const RENT_RAISE_YEARS = 3;

export function canRaiseRent(state: GameState, h: OwnedHome): boolean {
  return !!h.tenant && h.letting !== 'ferien' && state.character.age - (h.tenant.bumpAge ?? h.tenant.sinceAge) >= RENT_RAISE_YEARS;
}

export function raiseRent(state: GameState, uid: string) {
  const h0 = homes(state).find((x) => x.uid === uid);
  if (!h0 || !canRaiseRent(state, h0)) return { state, success: false, text: tr`Eine Erhöhung geht frühestens drei Jahre nach der letzten.` };
  const next = clone(state);
  const h = homes(next).find((x) => x.uid === uid)!;
  const t = h.tenant!;
  t.bump = Math.round(((t.bump ?? 0) + RENT_RAISE) * 100) / 100;
  t.bumpAge = next.character.age;
  t.quality = clamp(t.quality - 4, 0, 100);
  h.rentIncome = Math.round(marketRent(next, h) * tenantLevel(h.letting ?? 'markt').factor * (1 + t.bump));
  const text = tr`📈 Mieterhöhung im ${h.name} um ${Math.round(RENT_RAISE * 100)} %: jetzt ${formatMoney(h.rentIncome, next)} im Jahr.${t.name ? tr` ${t.name} ist nicht begeistert.` : ''}`;
  log(next, text);
  return { state: next, success: true, text };
}

export function evictionCost(state: GameState, h: OwnedHome): number {
  const t = h.tenant;
  if (!t) return 0;
  const years = state.character.age - t.sinceAge;
  // Abfindung: drei Monatsmieten, bei langjährigen Mietern mehr.
  return Math.round((h.rentIncome / 12) * (3 + Math.min(9, Math.floor(years / 3))));
}

export function evictTenant(state: GameState, uid: string) {
  const h0 = homes(state).find((x) => x.uid === uid);
  if (!h0?.tenant) return { state, success: false, text: tr`Hier wohnt niemand.` };
  const cost = evictionCost(state, h0);
  if (state.character.money < cost) return { state, success: false, text: tr`Für die Abfindung fehlt das Geld.` };
  const next = clone(state);
  const h = homes(next).find((x) => x.uid === uid)!;
  const t = h.tenant!;
  next.character.money -= cost;
  book(next, 'reparaturen', -cost);
  if (t.quality >= 65 && next.character.age - t.sinceAge >= 5) addStat(next, 'happiness', -4);
  h.tenant = null;
  h.rentIncome = 0;
  const text = tr`📦 Du kündigst ${t.name ?? tr`den Mietern`}. Abfindung ${formatMoney(cost, next)}.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Momente

function momentHome(state: GameState, data: Record<string, number | string>): OwnedHome | undefined {
  return homes(state).find((h) => h.uid === data.uid) ?? letHomes(state).find((h) => !!h.tenant?.name);
}

registerProjectKind({
  id: 'vermieter',
  emoji: '🔑',
  name: tr`Vermietung`,
  pitch: tr`Mieter mit Gesicht, besondere Häuser.`,
  minAge: 18,
  order: 80,
  jump: 'wohnen',
  status: (s) => {
    const list = letHomes(s);
    if (!list.length) return null;
    const lived = list.filter((h) => h.tenant).length;
    return tr`${lived} von ${list.length} vermietet`;
  },
  active: (s) => letHomes(s).some((h) => !!h.tenant?.name),
  amount: (s) => {
    const h = letHomes(s).find((x) => !!x.tenant?.name);
    return h ? Math.max(1_000, h.rentIncome) : 0;
  },
  context: (s, _def, rng): Record<string, string> => {
    const list = letHomes(s).filter((h) => !!h.tenant?.name);
    const h = list.length ? rng.pick(list) : undefined;
    return h ? { uid: h.uid, mieter: h.tenant!.name!, objekt: h.name } : {};
  },
  when: (s, key, v) => {
    // Bedingungen gelten für irgendeinen benannten Mieter; context wählt danach einen passenden aus.
    const list = letHomes(s).filter((h) => !!h.tenant?.name);
    if (!list.length) return false;
    const age = s.character.age;
    switch (key) {
      case 'maxQuality': return list.some((h) => h.tenant!.quality <= Number(v));
      case 'minQuality': return list.some((h) => h.tenant!.quality >= Number(v));
      case 'minYears': return list.some((h) => age - h.tenant!.sinceAge >= Number(v));
      case 'trait': return list.some((h) => (v as string[]).includes(h.tenant!.trait ?? ''));
      case 'maxCondition': return list.some((h) => (h.condition ?? 70) <= Number(v));
      default: return undefined;
    }
  },
  fill: (s, text, data) => {
    const h = momentHome(s, data);
    return text.replace(/\{mieter\}/g, String(data.mieter ?? h?.tenant?.name ?? tr`Die Mietpartei`)).replace(/\{objekt\}/g, String(data.objekt ?? h?.name ?? tr`Haus`));
  },
  fx: (s, key, v, rng, _amount, data) => {
    const h = momentHome(s, data);
    if (!h) return;
    const n = Number(v);
    switch (key) {
      case 'tenantQuality': if (h.tenant) h.tenant.quality = clamp(h.tenant.quality + n, 0, 100); return;
      case 'condition': h.condition = clamp((h.condition ?? 70) + n, 0, 100); return;
      case 'conditionRisk': if (rng.chance(n)) h.condition = clamp((h.condition ?? 70) - 4, 0, 100); return;
      case 'rentLoss': {
        const loss = Math.round(h.rentIncome * n);
        s.character.money -= loss;
        book(s, 'mieteinnahmen', -loss);
        return tr`Ausfall: ${formatMoney(loss, s)}.`;
      }
      case 'leaveRisk':
        if (h.tenant && rng.chance(n)) {
          const name = h.tenant.name;
          h.tenant = null;
          h.rentIncome = 0;
          return tr`📦 ${name ?? tr`Die Mieter`} kündigt und zieht aus.`;
        }
        return;
      case 'evict':
        h.tenant = null;
        h.rentIncome = 0;
        return;
      case 'sellToTenant': {
        const quote = homeSaleQuote(s, h);
        // Ohne Makler: Die Maklergebühr bleibt dir, dazu der Aufschlag.
        const payout = Math.round(quote.payout + quote.fees + h.value * (n - 1));
        const a = (life(s) as { assets?: { homes: OwnedHome[] } }).assets!;
        s.character.money += payout;
        a.homes = a.homes.filter((x) => x.uid !== h.uid);
        return tr`🤝 Verkauft für ${formatMoney(payout, s)} (nach Kredit und Steuer).`;
      }
      default:
    }
  },
  moments: LANDLORD_DATA.moments as unknown as ProjectMomentDef[],
});
