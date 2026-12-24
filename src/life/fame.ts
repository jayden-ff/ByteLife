import type { GameState, Rng } from '../core';
import type { ActionResult } from './career';
import { advisorTier, book, registerContactBonus, registerHouseholdCost } from './hooks';
import { hobbyLevel } from './hobbies';
import { musicSkill } from './musik';
import { living, partnerOf } from './people';
import { gauss, percent } from './random';
import { registerSceneExtras, type SceneChoiceDef } from './scenes';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { jahr } from './zeit';
import { openMoment, resolvePendingFamePrompt, rollFameMoment } from './fame-moments';
import {
  accountFollowers,
  brandDef,
  careerFame,
  changeImage,
  compactNumber,
  endDeals,
  FAME,
  fame,
  fakeFollowers,
  fameTarget,
  fameTier,
  followerFame,
  followersForFame,
  isCreatorJob,
  jobFame,
  peekFame,
  platformDef,
  PLATFORMS,
  postDef,
  refreshFame,
  roundNice,
  fameTierOf,
  totalFollowers,
  type Account,
  type BrandDef,
  type DealOffer,
  type FameData,
  type PlatformDef,
  type PostDef,
} from './fame-state';
import { tr } from '../i18n';
import { registerMetric } from '../meta/registry';

export * from './fame-state';
export * from './fame-moments';

/*
 * Ruhm und Social Media: Accounts, Posten, Werbeverträge, Aktionen und der Jahreslauf.
 *
 * Posten: pro Lebensjahr ein Kontingent (3, +1 mit dem Hobby Social Media, +2 als Creator im Beruf, +1 mit bekanntem Beruf).
 * Jede Post-Art passt unterschiedlich gut zu den Plattformen (fit) und lebt von anderen Werten (skills).
 * Qualität = gewichtete Werte × 0,85 + Erfahrung (bis 15) + Hobby Social Media (bis 8) + Creator-Beruf.
 * Neue Follower = Entdeckung (fit × Qualität²) + bisherige Follower × 5 % × fit × Qualität² × Bindung, ab „market“ zäher.
 * Viral (Chance wird angezeigt): ein Vielfaches davon. Riskante Posts können einen Shitstorm auslösen (Chance wird angezeigt).
 *
 * Geld: Werbeverträge (Jahresgage, 1 bis 3 Jahre) und Werbegeld je Follower auf Streamhaus und Klipp. Beides zählt als
 * Bruttoeinkommen wie der Lohn (versteuert, Lebensstil). Wer ein Jahr nichts postet und keinen bekannten Beruf hat,
 * verliert seine Verträge. Ein Management nimmt 20 %, holt aber mehr heraus (+25 % Gage, ein Vertrag mehr).
 */

export const ACCOUNT_MIN_AGE = 13;
export const SPONSOR_MIN_AGE = 16;
export const MANAGEMENT_CUT = 0.2;
const SECURITY_COST = [0, 60_000, 180_000];

// ---------------------------------------------------------------------------
// Posts pro Jahr

export function postBudget(state: GameState): number {
  const l = life(state);
  let n = 3;
  const social = l.hobbies?.find((h) => h.id === 'social_media');
  if (social?.practiced || (social && hobbyLevel(social.skill) >= 2)) n += 1;
  if (isCreatorJob(state)) n += 2;
  else if (jobFame(state) >= 20) n += 1;
  return n;
}

function ensureBudget(state: GameState, f: FameData) {
  const age = state.character.age;
  if (f.postsAge === age) return;
  f.postsAge = age;
  f.postsLeft = f.detox === age ? 0 : postBudget(state);
}

/** Posts, die dieses Lebensjahr noch gehen (ohne den Zustand zu ändern). */
export function postsLeft(state: GameState): number {
  const f = peekFame(state);
  if (!f) return postBudget(state);
  if (f.detox === state.character.age) return 0;
  return f.postsAge === state.character.age ? f.postsLeft : postBudget(state);
}

// ---------------------------------------------------------------------------
// Plattformen und Accounts

export interface PlatformView {
  def: PlatformDef;
  account?: Account;
  followers: number;
  /** Veränderung beim letzten Jahreswechsel und durch Posts in diesem Jahr. */
  change: number;
  canOpen: boolean;
  reason?: string;
}

function blockReason(state: GameState): string | undefined {
  if (state.character.age < ACCOUNT_MIN_AGE) return tr`Accounts gibt es ab ${ACCOUNT_MIN_AGE}.`;
  if (hasFlag(state, 'inHaft')) return tr`In Haft gibt es kein Handy.`;
  if (jahr(state) < 2005) return tr`Es ist ${jahr(state)}. Soziale Medien hat noch niemand erfunden.`;
  return undefined;
}

export function platformViews(state: GameState): PlatformView[] {
  const f = peekFame(state);
  const reason = blockReason(state);
  return PLATFORMS.map((def) => {
    const account = f?.accounts[def.id];
    return { def, account, followers: account ? accountFollowers(account) : 0, change: account?.lastChange ?? 0, canOpen: !account && !reason, reason };
  });
}

export function openAccount(state: GameState, platformId: string): ActionResult {
  const def = platformDef(platformId);
  const reason = blockReason(state);
  if (reason) return { state, success: false, text: reason };
  if (peekFame(state)?.accounts[platformId]) return { state, success: false, text: tr`Den Account gibt es schon.` };
  const next = clone(state);
  const f = fame(next);
  // Startpublikum: Familie und Freunde; Bekannte bringen ihr Publikum mit, andere Kanäle werben mit.
  const circle = 5 + living(next, 'freund').length * 4 + living(next, 'mutter', 'vater', 'geschwister', 'grosseltern').length * 2 + (partnerOf(next) ? 2 : 0);
  const biggest = Math.max(0, ...Object.values(f.accounts).map((a) => a.followers));
  const known = Math.max(0, careerFame(next), f.legacy);
  const start = Math.round(Math.max(circle, followersForFame(known) * 0.3, biggest * 0.05));
  f.accounts[platformId] = { followers: start, fake: 0, engagement: 55, since: next.character.age, posts: 0, peak: start, mark: start };
  setFlag(next, 'creator', true);
  refreshFame(next, f);
  const text = start > 1000
    ? tr`${def.emoji} Dein ${def.name}-Account ist online. ${compactNumber(start)} Leute folgen dir sofort.`
    : tr`${def.emoji} Dein ${def.name}-Account ist online. Die ersten ${start} Follower: Familie und Freunde.`;
  log(next, text);
  return { state: next, success: true, text };
}

export function closeAccount(state: GameState, platformId: string): ActionResult {
  const f = peekFame(state);
  const a = f?.accounts[platformId];
  if (!a) return { state, success: false, text: tr`Diesen Account hast du nicht.` };
  const def = platformDef(platformId);
  const next = clone(state);
  const nf = fame(next);
  delete nf.accounts[platformId];
  const text = tr`${def.emoji} Du löschst deinen ${def.name}-Account mit ${compactNumber(accountFollowers(a))} Followern.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Posten

function bestHobbySkill(state: GameState): number {
  return Math.max(0, ...(life(state).hobbies ?? []).map((h) => h.skill));
}

/** Erfahrung, Hobby Social Media und Creator-Beruf als Bonus auf die Qualität. */
export function creatorBonus(state: GameState, f: FameData | undefined): number {
  let b = Math.min(10, 2.5 * Math.log2(1 + (f?.posts ?? 0)));
  const social = life(state).hobbies?.find((h) => h.id === 'social_media');
  if (social) b += hobbyLevel(social.skill) * 2;
  const j = life(state).job;
  if (j && FAME.creatorJobs.includes(j.id)) b += 6 + (j.level ?? 0) * 2;
  else if (jobFame(state) >= 20) b += 3;
  return b;
}

/** Erwartete Qualität eines Posts 0 bis 100. */
export function postQuality(state: GameState, f: FameData | undefined, plat: PlatformDef, post: PostDef): number {
  const st = state.character.stats;
  const w: Record<string, number> = {};
  for (const [k, v] of Object.entries(plat.skills)) w[k] = (w[k] ?? 0) + 0.4 * (v ?? 0);
  for (const [k, v] of Object.entries(post.skills ?? plat.skills)) w[k] = (w[k] ?? 0) + 0.6 * (v ?? 0);
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  let base = Object.entries(w).reduce((s, [k, v]) => s + v * st[k as keyof typeof st], 0) / total;
  if (post.needs === 'hobby') base = 0.5 * base + 0.5 * bestHobbySkill(state);
  if (post.needs === 'musik') base = 0.6 * base + 0.4 * Math.max(musicSkill(state), musicJobSkill(state));
  return clamp(base * 0.85 + creatorBonus(state, f), 0, 100);
}

function musicJobSkill(state: GameState): number {
  const j = life(state).job;
  return j?.id === 'dj' ? 40 + (j.level ?? 0) * 18 : 0;
}

function viralChance(state: GameState, plat: PlatformDef, post: PostDef, q: number): number {
  const trend = peekFame(state)?.trend?.[plat.id] ?? 1;
  return clamp(plat.virality * post.virality * (0.004 + 0.025 * Math.pow(q / 100, 2)) * (isCreatorJob(state) ? 1.3 : 1) * Math.sqrt(trend), 0.005, 0.2);
}

/** Sättigung: Ab „market“ Followern wächst ein Kanal nur noch zäh. */
function saturation(plat: PlatformDef, followers: number): number {
  return 1 / (1 + Math.pow(Math.max(0, followers) / plat.market, 0.85));
}

function stormChance(state: GameState, f: FameData | undefined, plat: PlatformDef, post: PostDef, followers: number): number {
  const smarts = state.character.stats.smarts;
  const img = (f?.image ?? 60) < 40 ? 1.4 : 1;
  const big = followers > 50_000 ? 1.3 : 1;
  return clamp(plat.risk * post.risk * 0.035 * (1.4 - smarts / 125) * img * big, 0, 0.5);
}

function needMet(state: GameState, post: PostDef, account: Account | undefined): string | undefined {
  if (post.minFollowers && accountFollowers(account ?? { followers: 0, fake: 0 } as Account) < post.minFollowers) return tr`Ab ${compactNumber(post.minFollowers)} Followern auf dieser Plattform.`;
  switch (post.needs) {
    case 'partner':
      return partnerOf(state) ? undefined : tr`Nur mit Partner/in.`;
    case 'kids':
      return living(state, 'kind').length ? undefined : tr`Nur mit Kindern.`;
    case 'hobby':
      return (life(state).hobbies ?? []).length ? undefined : tr`Erst ein Hobby anfangen.`;
    case 'famousJob':
      return jobFame(state) >= 15 ? undefined : tr`Nur mit einem bekannten Beruf (Bühne, Film, Sport …).`;
    case 'musik':
      return musicSkill(state) > 0 || musicJobSkill(state) > 0 ? undefined : tr`Nur mit Musik als Hobby oder Beruf.`;
    default:
      return undefined;
  }
}

export function postCost(state: GameState, post: PostDef): number {
  const fixed = post.cost ? world.localPrice(state, post.cost) : 0;
  const pct = post.costPct ? Math.max(0, state.character.money) * post.costPct : 0;
  return roundNice(Math.max(fixed, pct));
}

export interface PostOption {
  def: PostDef;
  eligible: boolean;
  reason?: string;
  /** Passt gerade grundsätzlich nicht (kein Partner, keine Kinder, kein Hobby …). */
  locked: boolean;
  /** Viral-Chance in Prozent. */
  viral: number;
  /** Shitstorm-Risiko in Prozent (0 = keins). */
  risk: number;
  cost: number;
  quality: number;
}

export function postOptions(state: GameState, platformId: string): PostOption[] {
  const plat = platformDef(platformId);
  const f = peekFame(state);
  const account = f?.accounts[platformId];
  const left = postsLeft(state);
  const block = blockReason(state);
  return FAME.posts.map((def) => {
    const q = postQuality(state, f, plat, def);
    const cost = postCost(state, def);
    const need = needMet(state, def, account);
    let reason = block ?? (!account ? tr`Erst einen Account anlegen.` : undefined) ?? need;
    if (!reason && left <= 0) reason = f?.detox === state.character.age ? tr`Social-Media-Pause in diesem Jahr.` : tr`Für dieses Jahr hast du genug gepostet.`;
    if (!reason && cost > 0 && state.character.money < cost) reason = tr`Zu teuer.`;
    const storm = stormChance(state, f, plat, def, account ? accountFollowers(account) : 0);
    return { def, eligible: !reason, reason, locked: !!need, viral: percent(viralChance(state, plat, def, q)), risk: storm >= 0.005 ? percent(storm) : 0, cost, quality: Math.round(q) };
  });
}

function fillPost(state: GameState, text: string, likes: number): string {
  return text.replace(/\{likes\}/g, compactNumber(likes)).replace(/\{partner\}/g, partnerOf(state)?.firstName ?? tr`Dein Schatz`);
}

/** Einen Beitrag posten. Kann viral gehen oder einen Shitstorm auslösen. */
export function postContent(state: GameState, platformId: string, postId: string): ActionResult {
  const opt = postOptions(state, platformId).find((o) => o.def.id === postId);
  if (!opt) throw new Error(`Unbekannte Post-Art "${postId}".`);
  if (!opt.eligible) return { state, success: false, text: opt.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const f = fame(next);
  ensureBudget(next, f);
  const plat = platformDef(platformId);
  const post = postDef(postId);
  const a = f.accounts[platformId];
  const age = next.character.age;

  const text = withRng(next, (rng) => {
    if (opt.cost > 0) {
      next.character.money -= opt.cost;
      book(next, 'ruhm', -opt.cost);
    }
    const q = postQuality(next, f, plat, post);
    const F = a.followers + 0.2 * a.fake;
    const fit = post.fit[platformId] ?? 1;
    const qf = clamp(Math.pow(q / 55, 1.2), 0.2, 1.8);
    const eng = 0.5 + a.engagement / 100;
    const sat = saturation(plat, F);
    const growth = post.growth ?? 1;
    const trend = f.trend?.[platformId] ?? 1;
    const noise = Math.exp(0.35 * gauss(rng) - 0.06) * trend;
    let gain = (plat.discovery * fit * qf + F * 0.018 * fit * qf * eng * sat) * noise * growth;

    const viral = rng.chance(viralChance(next, plat, post, q));
    const flop = !viral && q < 45 && rng.chance((45 - q) / 90);
    const storm = rng.chance(stormChance(next, f, plat, post, accountFollowers(a)));
    if (viral) {
      // Wie weit ein viraler Post trägt, ist sehr ungleich verteilt: meist ordentlich, selten gewaltig.
      const x = Math.min(60, Math.pow(1 - rng.next(), -1 / 1.1));
      gain += (plat.discovery * fit * 15 * x + F * sat * 0.1 * x) * Math.sqrt(growth);
    }
    if (flop) gain *= 0.15;
    if (storm) gain *= 0.5;
    gain = Math.max(0, Math.round(gain));
    const likes = Math.round((F + gain) * (0.04 + rng.next() * 0.08) * (viral ? 4 : 1) * (flop ? 0.3 : 1)) + rng.int(1, 9);

    a.followers += gain;
    a.posts += 1;
    a.lastPost = age;
    a.lastChange = (a.lastChange ?? 0) + gain;
    a.peak = Math.max(a.peak, accountFollowers(a));
    a.engagement = clamp(a.engagement + (post.engagement ?? 0) + (viral ? 3 : 0) - (flop ? 4 : 0), 0, 100);
    f.posts += 1;
    f.postsThisYear += 1;
    f.postsLeft = Math.max(0, f.postsLeft - 1);
    if (post.image) changeImage(f, post.image);
    for (const [k, v] of Object.entries(post.stats ?? {})) addStat(next, k as keyof typeof next.character.stats, v ?? 0);
    if (post.health) addStat(next, 'health', post.health);
    const partner = partnerOf(next);
    if (post.bond && partner) partner.bond = clamp(partner.bond + rng.int(post.bond[0], post.bond[1]), 0, 100);
    if (viral) {
      f.viral += 1;
      setFlag(next, 'viral', true);
      const j = life(next).job;
      if (j && (isCreatorJob(next) || jobFame(next) >= 15)) j.performance = clamp(j.performance + 4, 0, 100);
    }

    const line = fillPost(next, rng.pick(viral ? post.viral : flop ? post.flop : post.texts), likes);
    const head = `${plat.emoji} ${post.emoji}`;
    let out = viral
      ? tr`${head} 🚀 Viral! ${line} (+${compactNumber(gain)} Follower)`
      : tr`${head} ${line} (+${compactNumber(gain)} Follower)`;
    if (storm) {
      // Kleine Accounts bekommen nur ein paar fiese Kommentare, große einen echten Shitstorm.
      if (accountFollowers(a) >= 500 && openMoment(next, rng, 'shitstorm', { platform: platformId })) out += ' ' + tr`🔥 Doch dann kippt die Stimmung …`;
      else {
        changeImage(f, -3);
        out += ' ' + tr`🔥 Ein paar fiese Kommentare. Du löschst sie.`;
      }
    }
    f.feed.unshift({ age, platform: platformId, post: postId, likes, gained: gain, text: line, viral: viral || undefined, flop: flop || undefined, storm: storm || undefined });
    f.feed = f.feed.slice(0, 8);
    refreshFame(next, f);
    return out;
  });
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Werbeverträge

export function dealSlots(state: GameState, f: FameData | undefined = peekFame(state)): number {
  if (!f || state.character.age < SPONSOR_MIN_AGE) return 0;
  let n = totalFollowers(f) >= 2000 || f.fame >= 20 ? 1 : 0;
  if (!n) return 0;
  if (f.fame >= 35) n++;
  if (f.fame >= 55) n++;
  if (f.fame >= 75) n++;
  if (f.management) n++;
  return n;
}

function avgEngagement(f: FameData): number {
  const list = Object.values(f.accounts);
  if (!list.length) return 50;
  const w = list.reduce((s, a) => s + accountFollowers(a) + 1, 0);
  return list.reduce((s, a) => s + a.engagement * (accountFollowers(a) + 1), 0) / w;
}

/** Reichweite aus Sicht der Werbekunden: Follower nach Plattform gewichtet, Bekannte auch ohne Kanäle. */
function sponsorReach(state: GameState, f: FameData): number {
  let r = 0;
  for (const [id, a] of Object.entries(f.accounts)) r += (a.followers + 0.6 * a.fake) * platformDef(id).sponsor;
  return Math.max(r, followersForFame(Math.max(careerFame(state), f.legacy)) * 0.5);
}

/** Jahresgage einer Marke in Landeswährung. 100.000 Follower ≈ 5.000 €, 1 Mio. ≈ 40.000 €, 10 Mio. ≈ 300.000 €. */
export function dealValue(state: GameState, f: FameData, brand: BrandDef): number {
  const reach = sponsorReach(state, f);
  const eng = 0.5 + avgEngagement(f) / 100;
  const img = brand.dubious ? 1 : clamp(0.4 + f.image / 100, 0.5, 1.4);
  const eur = brand.pay * 0.12 * Math.pow(Math.max(1, reach), 0.9) * eng * img * (f.management ? 1.25 : 1);
  return roundNice(world.localPrice(state, eur));
}

function brandFits(state: GameState, f: FameData, b: BrandDef): boolean {
  if (f.deals.some((d) => d.brandId === b.id)) return false;
  if ((f.brandBlock?.[b.id] ?? -1) > state.character.age) return false;
  if (b.minFame !== undefined && f.fame < b.minFame) return false;
  if (!b.dubious && b.minImage !== undefined && f.image < b.minImage) return false;
  if ((b.minAge ?? SPONSOR_MIN_AGE) > state.character.age) return false;
  return true;
}

function rollOffers(state: GameState, f: FameData, rng: Rng, age: number) {
  f.offers = [];
  f.offersAge = age;
  if (!dealSlots(state, f) || hasFlag(state, 'inHaft')) return;
  if (!rng.chance(clamp(0.25 + f.fame / 80 + (f.management ? 0.15 : 0), 0, 0.92))) return;
  const n = 1 + (rng.chance(f.fame / 100) ? 1 : 0) + (f.management ? 1 : 0);
  const pool = FAME.brands.filter((b) => brandFits(state, f, b));
  for (let i = 0; i < n && pool.length; i++) {
    const weights = pool.map((b) => (b.dubious ? (f.image < 40 ? 2 : 0.5) : 1) * b.pay);
    const b = pool.splice(rng.weightedIndex(weights), 1)[0];
    const pay = roundNice(dealValue(state, f, b) * (0.85 + rng.next() * 0.3));
    if (pay > 0) f.offers.push({ brandId: b.id, pay, years: rng.int(b.years[0], b.years[1]) });
  }
}

export interface OfferView {
  offer: DealOffer;
  brand: BrandDef;
  eligible: boolean;
  reason?: string;
}

export function sponsorOffers(state: GameState): OfferView[] {
  const f = peekFame(state);
  if (!f || f.offersAge !== state.character.age) return [];
  const slots = dealSlots(state, f);
  return f.offers.flatMap((offer) => {
    const brand = brandDef(offer.brandId);
    if (!brand) return [];
    let reason: string | undefined;
    if (f.deals.length >= slots) reason = tr`Kein Platz für einen weiteren Vertrag (${slots}).`;
    else if (f.deals.some((d) => brandDef(d.brandId)?.category === brand.category)) reason = tr`Du wirbst schon für eine Marke aus dieser Branche.`;
    return [{ offer, brand, eligible: !reason, reason }];
  });
}

export function acceptSponsor(state: GameState, brandId: string): ActionResult {
  const view = sponsorOffers(state).find((o) => o.brand.id === brandId);
  if (!view) return { state, success: false, text: tr`Dieses Angebot gibt es nicht mehr.` };
  if (!view.eligible) return { state, success: false, text: view.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const f = fame(next);
  f.offers = f.offers.filter((o) => o.brandId !== brandId);
  f.deals.push({ brandId, pay: view.offer.pay, yearsLeft: view.offer.years, since: next.character.age });
  f.dealsTotal += 1;
  setFlag(next, 'sponsor', true);
  const b = view.brand;
  const text = view.offer.years > 1
    ? tr`${b.emoji} Vertrag mit ${b.name}: ${formatMoney(view.offer.pay, next)} im Jahr für ${view.offer.years} Jahre.`
    : tr`${b.emoji} Vertrag mit ${b.name}: ${formatMoney(view.offer.pay, next)} für ein Jahr.`;
  log(next, text + (b.dubious ? ' ' + tr`Ganz wohl ist dir dabei nicht.` : ''));
  return { state: next, success: true, text };
}

export function declineSponsor(state: GameState, brandId: string): ActionResult {
  const f = peekFame(state);
  if (!f?.offers.some((o) => o.brandId === brandId)) return { state, success: false, text: tr`Dieses Angebot gibt es nicht mehr.` };
  const next = clone(state);
  const nf = fame(next);
  nf.offers = nf.offers.filter((o) => o.brandId !== brandId);
  (nf.brandBlock ??= {})[brandId] = next.character.age + 3;
  const b = brandDef(brandId);
  return { state: next, success: true, text: tr`${b?.emoji ?? '🤝'} Du sagst ${b?.name ?? ''} ab.` };
}

export function cancelSponsor(state: GameState, brandId: string): ActionResult {
  const f = peekFame(state);
  const d = f?.deals.find((x) => x.brandId === brandId);
  if (!d) return { state, success: false, text: tr`Diesen Vertrag hast du nicht.` };
  const next = clone(state);
  const nf = fame(next);
  nf.deals = nf.deals.filter((x) => x.brandId !== brandId);
  (nf.brandBlock ??= {})[brandId] = next.character.age + 6;
  const b = brandDef(brandId);
  if (b?.dubious) changeImage(nf, 3);
  const text = tr`${b?.emoji ?? '🤝'} Du kündigst den Vertrag mit ${b?.name ?? ''}.`;
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Aktionen

export interface FameAction {
  id: string;
  emoji: string;
  label: string;
  hint: string;
  enabled: boolean;
  reason?: string;
  cost?: number;
  /** Erfolgschance in Prozent, falls Zufall im Spiel ist. */
  chance?: number;
}

function used(f: FameData | undefined, id: string, age: number): boolean {
  return f?.usedAge?.[id] === age;
}

function fakeOffer(state: GameState, f: FameData | undefined): { count: number; cost: number } {
  const real = f ? Math.max(0, ...Object.values(f.accounts).map((a) => a.followers)) : 0;
  const count = roundNice(Math.max(20_000, real * 0.5));
  return { count, cost: roundNice(world.localPrice(state, count * 0.012)) };
}

function securityCost(state: GameState, tier: number): number {
  return tier > 0 ? world.localPrice(state, SECURITY_COST[tier]) : 0;
}

function giveawayCost(state: GameState, f: FameData | undefined): number {
  return roundNice(world.localPrice(state, 100 + Math.min(20_000, totalFollowers(f) * 0.002)));
}

function galaCost(state: GameState): number {
  return roundNice(Math.max(world.localPrice(state, 5000), Math.max(0, state.character.money) * 0.05));
}

export function fameActions(state: GameState): FameAction[] {
  const f = peekFame(state);
  const age = state.character.age;
  const accounts = f ? Object.keys(f.accounts).length : 0;
  const block = blockReason(state);
  const out: FameAction[] = [];
  if (!accounts && !(f && f.fame >= 30)) return out;
  const money = state.character.money;

  const gc = giveawayCost(state, f);
  out.push({
    id: 'gewinnspiel', emoji: '🎁', label: tr`Gewinnspiel für die Community`, hint: tr`Bindung +10, ein paar neue Follower. Kostet ${formatMoney(gc, state)}.`, cost: gc,
    enabled: !block && accounts > 0 && !used(f, 'gewinnspiel', age) && money >= gc,
    reason: block ?? (!accounts ? tr`Erst einen Account anlegen.` : used(f, 'gewinnspiel', age) ? tr`Dieses Jahr schon gemacht.` : money < gc ? tr`Zu teuer.` : undefined),
  });

  const fo = fakeOffer(state, f);
  out.push({
    id: 'fake', emoji: '🤖', label: tr`${compactNumber(fo.count)} Follower kaufen`, hint: tr`Bots für ${formatMoney(fo.cost, state)}. Mehr Reichweite und Gage, weniger Bindung. Fliegt es auf, wird es teuer.`, cost: fo.cost,
    enabled: !block && accounts > 0 && age >= SPONSOR_MIN_AGE && !used(f, 'fake', age) && money >= fo.cost,
    reason: block ?? (!accounts ? tr`Erst einen Account anlegen.` : age < SPONSOR_MIN_AGE ? tr`Ab ${SPONSOR_MIN_AGE}.` : used(f, 'fake', age) ? tr`Dieses Jahr schon gemacht.` : money < fo.cost ? tr`Zu teuer.` : undefined),
  });

  const detox = f?.detox === age;
  out.push({
    id: 'pause', emoji: '🧘', label: tr`Social-Media-Pause`, hint: tr`Ein Jahr offline: Glück +6. Follower schrumpfen, Verträge ohne Posts enden.`,
    enabled: accounts > 0 && !detox, reason: detox ? tr`Du machst gerade Pause.` : !accounts ? tr`Erst einen Account anlegen.` : undefined,
  });

  if (f && f.fame >= 30 && age >= SPONSOR_MIN_AGE) {
    out.push(f.management
      ? { id: 'management_ende', emoji: '📇', label: tr`Management kündigen`, hint: tr`Du behältst wieder alles, bekommst aber weniger Angebote.`, enabled: true }
      : { id: 'management', emoji: '📇', label: tr`Management unter Vertrag nehmen`, hint: tr`Nimmt ${Math.round(MANAGEMENT_CUT * 100)} % der Einnahmen, holt 25 % mehr Gage und einen Vertrag mehr heraus.`, enabled: true });
  }

  if (f && (f.fame >= 45 || f.security > 0) && age >= 18) {
    for (const tier of [1, 2]) {
      const cost = securityCost(state, tier);
      const name = tier === 1 ? tr`Bodyguard` : tr`Sicherheitsteam`;
      if (f.security === tier) out.push({ id: 'security_0', emoji: '🕶️', label: tr`${name} entlassen`, hint: tr`Spart ${formatMoney(cost, state)} im Jahr.`, enabled: true });
      else out.push({ id: `security_${tier}`, emoji: tier === 1 ? '🕶️' : '🛡️', label: name, hint: tr`${formatMoney(cost, state)} im Jahr. Schützt vor Stalkern und Paparazzi, macht das Promi-Leben leichter.`, cost, enabled: money >= cost / 4, reason: money < cost / 4 ? tr`Zu teuer.` : undefined });
    }
  }

  if (f && f.fame >= 40 && age >= 18) {
    const cost = galaCost(state);
    out.push({
      id: 'gala', emoji: '💚', label: tr`Spendengala veranstalten`, hint: tr`Du spendest ${formatMoney(cost, state)}. Ansehen +10, Bekanntheit +2.`, cost,
      enabled: !block && !used(f, 'gala', age) && money >= cost,
      reason: block ?? (used(f, 'gala', age) ? tr`Dieses Jahr schon gemacht.` : money < cost ? tr`Zu teuer.` : undefined),
    });
  }
  return out;
}

export function fameAction(state: GameState, id: string): ActionResult {
  const a = fameActions(state).find((x) => x.id === id);
  if (!a) throw new Error(`Aktion "${id}" gibt es gerade nicht.`);
  if (!a.enabled) return { state, success: false, text: a.reason ?? tr`Gerade nicht möglich.` };
  const next = clone(state);
  const f = fame(next);
  const age = next.character.age;
  const mark = () => ((f.usedAge ??= {})[id] = age);
  const pay = (v: number) => {
    next.character.money -= v;
    book(next, 'ruhm', -v);
  };
  let text = '';
  switch (id) {
    case 'gewinnspiel': {
      pay(a.cost ?? 0);
      mark();
      for (const acc of Object.values(f.accounts)) {
        acc.engagement = clamp(acc.engagement + 10, 0, 100);
        acc.followers = Math.round(acc.followers * 1.03) + 20;
      }
      addStat(next, 'happiness', 2);
      text = tr`🎁 Dein Gewinnspiel ist ein Erfolg. Die Kommentare sind voller Herzen.`;
      break;
    }
    case 'fake': {
      const fo = fakeOffer(next, f);
      pay(fo.cost);
      mark();
      const main = Object.values(f.accounts).sort((x, y) => y.followers - x.followers)[0];
      main.fake += fo.count;
      main.engagement = clamp(main.engagement - 12, 0, 100);
      f.fakeBought = (f.fakeBought ?? 0) + fo.count;
      text = tr`🤖 Über Nacht hast du ${compactNumber(fo.count)} neue Follower. Seltsam, dass keiner kommentiert.`;
      break;
    }
    case 'pause': {
      f.detox = age;
      f.postsLeft = 0;
      f.postsAge = age;
      addStat(next, 'happiness', 6);
      addStat(next, 'health', 1);
      text = tr`🧘 Handy aus. Du gehst spazieren, liest Bücher und schläfst wieder richtig.`;
      break;
    }
    case 'management':
      f.management = true;
      text = tr`📇 Ab jetzt verhandelt ein Management für dich.`;
      break;
    case 'management_ende':
      f.management = false;
      text = tr`📇 Du trennst dich von deinem Management.`;
      break;
    case 'security_0':
      f.security = 0;
      text = tr`🕶️ Du bewegst dich wieder ohne Begleitung.`;
      break;
    case 'security_1':
    case 'security_2': {
      const tier = id === 'security_1' ? 1 : 2;
      f.security = tier;
      text = tier === 1 ? tr`🕶️ Ein Bodyguard begleitet dich ab jetzt.` : tr`🛡️ Ein ganzes Sicherheitsteam kümmert sich um dich.`;
      break;
    }
    case 'gala': {
      pay(a.cost ?? 0);
      mark();
      changeImage(f, 10);
      f.fame = clamp(f.fame + 2, 0, 100);
      addStat(next, 'happiness', 5);
      text = tr`💚 Deine Gala sammelt ein Vielfaches deiner Spende. Alle reden darüber, im Guten.`;
      break;
    }
    default:
      throw new Error(`Unbekannte Aktion "${id}".`);
  }
  refreshFame(next, f);
  log(next, text);
  return { state: next, success: true, text };
}

// ---------------------------------------------------------------------------
// Jahreslauf

/** Werbeverträge und Werbegeld des vergangenen Jahres, als Bruttoeinkommen (wie Lohn versteuert). */
export function fameIncome(state: GameState, _content: LifeContent, _rng: Rng, age: number): number {
  const f = peekFame(state);
  if (!f) return 0;
  f.lastIncome = 0;
  if (hasFlag(state, 'inHaft')) {
    const ended = endDeals(state, f, 'all');
    if (ended.length) log(state, tr`📉 Deine Werbepartner kündigen: ${ended.map((b) => b.name).join(', ')}.`, age);
    return 0;
  }
  const active = f.postsThisYear > 0 || jobFame(state) >= 25;
  let deals = 0;
  const lost = active ? [] : [...f.deals];
  const done: string[] = [];
  for (const d of f.deals) {
    if (!active) continue;
    deals += d.pay;
    d.yearsLeft -= 1;
    if (d.yearsLeft <= 0) done.push(brandDef(d.brandId)?.name ?? d.brandId);
  }
  if (lost.length) {
    const block = (f.brandBlock ??= {});
    for (const d of lost) block[d.brandId] = age + 6;
    log(state, tr`📉 Ein Jahr ohne Beiträge: ${lost.map((d) => brandDef(d.brandId)?.name ?? d.brandId).join(', ')} beendet die Zusammenarbeit.`, age);
  }
  f.deals = f.deals.filter((d) => !lost.includes(d) && d.yearsLeft > 0);
  if (done.length) log(state, tr`🤝 Vertrag ausgelaufen: ${done.join(', ')}.`, age);

  let ads = 0;
  for (const [id, a] of Object.entries(f.accounts)) {
    const posted = a.lastPost !== undefined && a.lastPost >= age - 1;
    ads += a.followers * platformDef(id).ads * (posted ? 1 : 0.25);
  }
  ads = world.localPrice(state, ads);
  let sum = deals + ads;
  if (f.management) sum *= 1 - MANAGEMENT_CUT;
  sum = Math.round(sum);
  if (sum < 1) return 0;
  f.lastIncome = sum;
  f.earned += sum;
  log(state, tr`💶 Einnahmen aus Werbung und Social Media: ${formatMoney(sum, state)} (brutto).`, age);
  return sum;
}

/** Im Jahreslauf (nach Job und Geld): Follower, Bekanntheit, Ansehen, Angebote und Momente. */
export function yearFame(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const existing = peekFame(state);
  const career = careerFame(state);
  // Ohne Accounts und ohne bekannten Beruf passiert nichts (und es wird kein Zufall gezogen).
  if (!existing && career <= 0) return;
  const f = fame(state);
  resolvePendingFamePrompt(state, rng, age);
  const inPrison = hasFlag(state, 'inHaft');

  // Follower: ohne Posts schrumpfen Kanäle, Bots werden nach und nach gelöscht.
  const before: Record<string, number> = {};
  for (const [id, a] of Object.entries(f.accounts)) {
    const plat = platformDef(id);
    before[id] = accountFollowers(a);
    const posted = a.lastPost !== undefined && a.lastPost >= age - 1;
    const F = accountFollowers(a);
    const churn = ((posted ? 0.05 : plat.decay) + 0.08 * (F / (F + plat.market))) * (inPrison ? 2 : 1);
    a.followers = Math.round(a.followers * (1 - churn));
    a.fake = Math.round(a.fake * 0.85);
    a.engagement = clamp(a.engagement + (posted ? 1 : -8), 0, 100);
  }
  // Jede Plattform hat gute und schlechte Jahre: Mal liebt der Algorithmus neue Gesichter, mal nicht.
  if (Object.keys(f.accounts).length) f.trend = Object.fromEntries(PLATFORMS.map((p) => [p.id, Math.round(Math.exp(0.5 * gauss(rng) - 0.125) * 100) / 100]));
  // Wer durch den Beruf bekannt ist, bekommt von selbst Follower auf dem größten Kanal.
  const main = Object.values(f.accounts).sort((x, y) => y.followers - x.followers)[0];
  const eq = followersForFame(career) * 0.7;
  if (main && eq > totalFollowers(f)) main.followers += Math.round((eq - totalFollowers(f)) * 0.25);
  for (const [id, a] of Object.entries(f.accounts)) {
    a.lastChange = accountFollowers(a) - (a.mark ?? before[id]);
    a.mark = accountFollowers(a);
    a.peak = Math.max(a.peak, accountFollowers(a));
  }

  // Bekanntheit: steigt sofort, verblasst langsam. Frühere Berufe hallen nach.
  f.legacy = Math.max(f.legacy * 0.9, career * 0.85);
  const target = fameTarget(state, f);
  f.fame = target >= f.fame ? target : f.fame - (f.fame - target) * 0.15;
  const tierBefore = fameTierOf(f.peakFame).min;
  refreshFame(state, f);
  const tier = fameTier(state);
  if (tier.min > tierBefore && tier.min >= 25) log(state, tr`${tier.emoji} Du bist jetzt ${tier.name}. Bekanntheit ${Math.round(f.fame)}.`, age);

  // Ansehen kehrt langsam zu 60 zurück; PR-Beratung hilft. Unseriöse Werbung kostet jedes Jahr.
  const pr = advisorTier(state, 'pr');
  f.image = clamp(f.image + (60 - f.image) * (f.image < 60 ? 0.12 : 0.05) + (f.image < 60 ? pr : 0), 0, 100);
  for (const d of f.deals) if (brandDef(d.brandId)?.dubious) f.image = clamp(f.image - 3, 0, 100);
  f.image = Math.round(f.image);

  // Promi-Leben: Bewunderung und fehlende Privatsphäre.
  if (f.fame >= 60 && !inPrison) {
    addStat(state, 'happiness', -2 + f.security + (f.image >= 60 ? 1 : 0));
  }

  // Creator im Beruf: Leistung hängt am Posten.
  const j = life(state).job;
  if (j && isCreatorJob(state)) j.performance = clamp(j.performance + (f.postsThisYear >= 3 ? 3 : f.postsThisYear >= 1 ? 0 : -6), 0, 100);

  // Prominenz hilft in der Politik.
  const pol = life(state).politics;
  if (pol && f.fame >= 40) pol.fame = Math.max(pol.fame, Math.round(f.fame * 0.6));

  if (f.detox !== undefined && f.detox === age - 1 && Object.keys(f.accounts).length) log(state, tr`📱 Die Pause ist vorbei. Deine Community freut sich, dass du wieder da bist.`, age);
  f.postsThisYear = 0;
  f.postsAge = age;
  f.postsLeft = f.detox === age ? 0 : postBudget(state);

  // Verurteilung eines bekannten Menschen: Schlagzeile.
  const conv = life(state).justice?.stats.convictions ?? 0;
  if (conv > (f.seenConvictions ?? 0)) {
    f.seenConvictions = conv;
    if (f.fame >= 20) openMoment(state, rng, 'schlagzeile');
  }
  // Gekaufte Follower fliegen irgendwann auf.
  if (fakeFollowers(f) > 0 && f.fame >= 15 && rng.chance(0.12 + f.fame / 400)) openMoment(state, rng, 'fake_aufgeflogen');

  rollOffers(state, f, rng, age);
  rollFameMoment(state, rng, age);
}

// ---------------------------------------------------------------------------
// Anzeige

export interface FameView {
  fame: number;
  image: number;
  tier: ReturnType<typeof fameTier>;
  nextTier?: ReturnType<typeof fameTier>;
  followers: number;
  followerFame: number;
  careerFame: number;
  postsLeft: number;
  postBudget: number;
  dealSlots: number;
  lastIncome: number;
  earned: number;
  management: boolean;
  security: number;
  verified: boolean;
}

export function fameView(state: GameState): FameView {
  const f = peekFame(state);
  const value = f?.fame ?? 0;
  const tier = fameTier(state, value);
  const next = FAME.tiers.find((t) => t.min > value);
  return {
    fame: value,
    image: f?.image ?? 60,
    tier,
    nextTier: next ? fameTier(state, next.min) : undefined,
    followers: totalFollowers(f),
    followerFame: followerFame(totalFollowers(f)),
    careerFame: careerFame(state),
    postsLeft: postsLeft(state),
    postBudget: postBudget(state),
    dealSlots: dealSlots(state, f),
    lastIncome: f?.lastIncome ?? 0,
    earned: f?.earned ?? 0,
    management: !!f?.management,
    security: f?.security ?? 0,
    verified: hasFlag(state, 'verifiziert'),
  };
}

/** Ansehen als Wort mit Emoji. */
export function imageLabel(image: number): string {
  if (image >= 80) return tr`😇 Vorbild`;
  if (image >= 60) return tr`🙂 Beliebt`;
  if (image >= 40) return tr`😐 Umstritten`;
  if (image >= 20) return tr`😬 Skandalumwittert`;
  return tr`😈 Persona non grata`;
}

// ---------------------------------------------------------------------------
// Verbindungen zu anderen Modulen

registerHouseholdCost((state) => {
  const f = peekFame(state);
  return f?.security ? securityCost(state, f.security) : 0;
}, 'sicherheit');

// Bekannte Gesichter haben es in Medien, Kultur und Unterhaltung leichter.
registerContactBonus((state, sector) => {
  const v = peekFame(state)?.fame ?? 0;
  return v >= 25 && ['medien', 'kultur', 'unterhaltung'].includes(sector) ? 1 + v / 300 : 1;
});

// Beim Date und im Vorstellungsgespräch kann die Bekanntheit eine eigene Antwort sein.
registerSceneExtras((state, sc): SceneChoiceDef[] => {
  const f = peekFame(state);
  if (!f) return [];
  const used = { fameUsed: { max: 0 } };
  if (sc.kind === 'date' && f.fame >= 30) {
    return [{
      label: tr`🤳 Nebenbei erwähnen, wer du bist`,
      chance: Math.round(clamp(0.35 + f.fame / 200 + (f.image - 60) / 300, 0.15, 0.85) * 100) / 100,
      pass: 4,
      fail: -2,
      reply: tr`{name} hat dich schon mal gesehen und ist sichtlich beeindruckt.`,
      replyFail: tr`{name} verdreht die Augen. „Ah, so jemand bist du.“`,
      ctx: { fameUsed: 1 },
      ctxFail: { fameUsed: 1 },
      when: { ctx: used },
    }];
  }
  if (sc.kind === 'interview' && totalFollowers(f) >= 10_000) {
    return [{
      label: tr`📈 Auf deine ${compactNumber(totalFollowers(f))} Follower verweisen`,
      chance: 0.5,
      pass: 3,
      fail: -1,
      reply: tr`„Reichweite können wir gut gebrauchen.“ Die Stimmung steigt.`,
      replyFail: tr`„Wir suchen eher jemanden, der arbeitet.“`,
      ctx: { fameUsed: 1 },
      ctxFail: { fameUsed: 1 },
      when: { ctx: used, sectors: ['medien', 'kultur', 'unterhaltung', 'handel', 'sport'] },
    }];
  }
  return [];
});

// Zahlen für Erfolge und Challenges (src/content/de/achievements-ruhm.json).
registerMetric('famePosts', (c) => peekFame(c.state)?.posts ?? 0);
registerMetric('fameViral', (c) => peekFame(c.state)?.viral ?? 0);
registerMetric('fameScandals', (c) => peekFame(c.state)?.scandals ?? 0);
registerMetric('fameDeals', (c) => peekFame(c.state)?.dealsTotal ?? 0);
registerMetric('fameAccounts', (c) => Object.keys(peekFame(c.state)?.accounts ?? {}).length);
registerMetric('fameFakeBought', (c) => peekFame(c.state)?.fakeBought ?? 0);
registerMetric('famePeak', (c) => Math.round(peekFame(c.state)?.peakFame ?? 0), 'stat');
registerMetric('fameNow', (c) => Math.round(peekFame(c.state)?.fame ?? 0), 'stat');

