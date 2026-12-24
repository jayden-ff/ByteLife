import { choose, pendingChoices, Rng, type EventCatalog, type GameState } from '../core';
import {
  afterSchoolOptions,
  applyToUniversity,
  fieldOptions,
  universityOptions,
  vocationOptions,
  acceptOffer,
  autoScene,
  openRaiseTalk,
  startApplication,
  startDate,
  startParty,
  askForPromotion,
  decideAfterSchool,
  doQuickAction,
  finishYear,
  interact,
  invest,
  withdraw,
  continueAsHeir,
  dynastyView,
  estatePlan,
  heirOptions,
  setSavingsPlan,
  currentBusiness,
  businessOffers,
  foundBusiness,
  businessActions,
  businessAction,
  businessPrompt,
  answerBusinessPrompt,
  roundOffers,
  startPitch,
  bestSheet,
  signSheet,
  marketPrompt,
  answerMarketPrompt,
  visibleIndex,
  lawAction,
  lawCases,
  jobOffers,
  hobbyOptions,
  practiceHobby,
  competeOption,
  competeHobby,
  advisorOptions,
  hireAdvisor,
  startHobby,
  activeIllnesses,
  treat,
  gamble,
  commitCrime,
  netWorth,
  life,
  lifeAgeUp,
  living,
  partnerOf,
  people,
  personAge,
  quickActions,
  sideJobOffers,
  startLife,
  takeSideJob,
  workHard,
  world,
  housing,
  peekHousing,
  chooseRental,
  householdSize,
  propertyOffers,
  buyProperty,
  renovationQuote,
  renovate,
  moveDestinations,
  moveBlocker,
  relocate,
  currentScene,
  licenseOption,
  startLicense,
  carShop,
  buyCarModel,
  hasFlag,
  hasVisibleRecord,
  type LifeContent,
} from '../life';
import { crimeYear } from './crime-bot';

/*
 * Balance-Simulation: spielt viele Leben mit einer einfachen, halbwegs vernünftigen Spielweise
 * und misst Verteilungen (Lebensdauer, Vermögen, Bildung, Karriere, Familie, Ereignisabdeckung).
 * Läuft als Test (src/sim/balance.test.ts) und als Bericht: npm run sim
 */

export interface LifeStats {
  seed: number;
  age: number;
  cause: string;
  money: number;
  peakMoney: number;
  netWorth: number;
  education: string;
  jobs: string[];
  topJob: string | null;
  topLevel: number;
  topSalary: number;
  married: boolean;
  children: number;
  friends: number;
  unemployedYears: number;
  prison: boolean;
  events: string[];
  founded: boolean;
  bankrupt: boolean;
  ipo: boolean;
  exitMillion: boolean;
  /** Kriminalität (src/life/justice.ts). */
  prisonYears: number;
  crimes: number;
  crimeSuccess: number;
  convictions: number;
  acquittals: number;
  orgRank: number;
  recordAtDeath: boolean;
  owner: boolean;
  carOwner: boolean;
  ownsAtDeath: boolean;
  foreclosed: boolean;
  moved: boolean;
  abroad: boolean;
}

/** Wohnen des Bots (verändert s über apply). */
function botHousing(s: GameState, content: LifeContent, bot: Rng, age: number, apply: (fn: () => GameState) => void, again = true) {
  const hd = housing(s);
  const off = (process.env.HOFF ?? '').split(',');
  if (off.includes('all')) return;
  if (!off.includes('eltern') && age === 18 && bot.chance(0.3)) apply(() => chooseRental(s, 'eltern').state);
  if (hd.rental === 'eltern' && !hd.homeUid && age >= 23 && bot.chance(0.4)) {
    apply(() => chooseRental(s, 'klein').state);
    housing(s).auto = true;
  }
  const size = householdSize(s);
  // Kaufen: 28 bis 50 mit Job, passend zur Haushaltsgröße.
  if (!off.includes('buy') && !hd.homeUid && age >= 28 && age <= 50 && life(s).job && bot.chance(0.3)) {
    const wanted = size >= 3 ? ['reihenhaus', 'wohnung_gross', 'wohnung_klein'] : ['wohnung_klein', 'wohnung_gross'];
    const offers = propertyOffers(s, content, bot.chance(0.7) ? 'normal' : bot.pick(['einfach', 'gut']));
    for (const id of wanted) {
      const o = offers.find((x) => x.id === id);
      if (!o) continue;
      // Für das Eigenkapital verkauft der Bot notfalls Anlagen.
      const f20 = o.financing.find((f) => f.def.id === 'f20')!;
      const depot = (life(s).assets?.investments ?? []).reduce((a, i) => a + i.value, 0);
      const need = f20.cash - s.character.money;
      if (again && need > 0 && depot > need * 1.4 && /^(Du brauchst|You need) /.test(f20.reason ?? '')) {
        for (const h of [...(life(s).assets?.investments ?? [])]) if (s.character.money < f20.cash * 1.05) apply(() => withdraw(s, content, h.id, Math.min(h.value, (f20.cash * 1.05 - s.character.money) * 1.35)).state);
        return botHousing(s, content, bot, age, apply, false);
      }
      const fin = o.financing.find((f) => f.eligible && f.def.id !== 'bar' && f.def.id !== 'f10') ?? o.financing.find((f) => f.eligible);
      if (fin) {
        apply(() => buyProperty(s, content, o.id, { lage: o.lage.id, financing: fin.def.id, moveIn: true }).state);
        break;
      }
    }
  }
  // Renovieren, wenn es abgewohnt ist.
  for (const h of life(s).assets?.homes ?? []) {
    if ((h.condition ?? 70) < 50) {
      const who = s.character.stats.smarts > 55 ? 'selbst' : 'normal';
      const q = renovationQuote(s, h.uid, 'maler', who);
      if (q.eligible && s.character.money > q.maxCost * 3) apply(() => renovate(s, h.uid, 'maler', who).state);
      else {
        const b = renovationQuote(s, h.uid, 'bad', 'normal');
        if (b.eligible && s.character.money > b.maxCost * 3) apply(() => renovate(s, h.uid, 'bad', 'normal').state);
      }
    }
  }
  // Umziehen: wer keinen Job findet, zieht manchmal in eine größere Stadt; ganz selten aus Lust.
  const job = !!life(s).job;
  if (!off.includes('move') && age < 60 && !life(s).retired && bot.chance(job ? 0.004 : 0.15)) {
    const abroad = bot.chance(0.12);
    const here = world.countryId(s);
    const dest = moveDestinations().filter((d) => (abroad ? d.country.id !== here : d.country.id === here));
    const d = dest.length ? bot.pick(dest) : undefined;
    const city = d ? bot.pick(d.cities.slice(0, 5)) : undefined;
    if (city && !moveBlocker(s, city)) apply(() => relocate(s, content, city.id).state);
  }
}

/** Nach der Schule: Studium, wenn eine Hochschule zusagt (bevorzugt die beste erreichbare), sonst Ausbildung, sonst arbeiten. */
function decideAfterSchoolBot(s: GameState, content: LifeContent, bot: Rng, preferStudy: boolean): GameState {
  const options = afterSchoolOptions(s, content).filter((o) => o.enabled);
  const study = preferStudy && options.find((o) => o.pick === 'university');
  if (study) {
    const fields = fieldOptions(s, study.id).filter((x) => x.eligible);
    const start = fields.length ? bot.int(0, fields.length - 1) : 0;
    for (const f of [...fields.slice(start), ...fields.slice(0, start)]) {
      // Wie echte Spieler: mal die beste Uni, mal eine beliebige (Heimatnähe, Zufall).
      const open = universityOptions(s, study.id, f.field.id).filter((u) => u.eligible && u.chance > 0);
      const uni = bot.chance(0.5) ? open.sort((a, b) => b.university.prestige * b.chance - a.university.prestige * a.chance)[0] : open.length ? bot.pick(open) : undefined;
      if (!uni) continue;
      const r = applyToUniversity(s, study.id, uni.university.id, f.field.id);
      s = r.state;
      if (r.success) return s;
    }
  }
  const voc = options.find((o) => o.pick === 'vocation');
  const jobs = voc ? vocationOptions(s).filter((v) => v.eligible) : [];
  if (voc && jobs.length) return decideAfterSchool(s, content, voc.id, bot.pick(jobs).vocation.id);
  const plain = options.find((o) => !o.pick && o.id !== 'arbeiten');
  if (plain && bot.chance(0.5)) return decideAfterSchool(s, content, plain.id);
  return decideAfterSchool(s, content, 'arbeiten');
}

/** Höchster Abschluss grob eingeteilt, für den Bericht. */
function educationLabel(s: GameState): string {
  const ids = world.qualifications(s).map((q) => q.id);
  const isced = world.iscedLevel(s);
  if (isced >= 8) return 'doktor';
  if (isced >= 6 && !ids.includes('meister')) return 'hochschule';
  if (ids.includes('ausbildung') || ids.includes('meister')) return 'ausbildung';
  if (ids.includes('hochschulreife') || ids.includes('fachhochschulreife')) return 'abitur';
  return isced >= 2 ? 'schule' : 'ohne';
}

/** Spielweise des Bots. "aktiv" nutzt alle Möglichkeiten, "passiv" altert nur und reagiert. */
export type Policy = 'aktiv' | 'passiv' | 'kriminell';

/** Zusätzliche Spielweise pro Jahr (z. B. Politik), wird vor dem Altern aufgerufen. */
export type BotHook = (s: GameState, bot: Rng) => GameState;

export function playLife(seed: number, catalog: EventCatalog, content: LifeContent, policy: Policy = 'aktiv', start?: GameState, hook?: BotHook): { state: GameState; stats: LifeStats } {
  const bot = new Rng(seed * 7919 + 1);
  let s = start ?? startLife(content, { seed });
  let unemployed = 0;
  let guard = 0;
  // Szenen beantwortet der Bot wie ein durchschnittlicher Spieler: zufällig, aber nie absichtlich schlecht.
  const scene = (st: GameState) => autoScene(st, content, bot.chance(0.5) ? 'best' : 'random', (n) => bot.int(0, n - 1));
  const try_ = (fn: () => GameState) => {
    try {
      s = fn();
    } catch {
      /* Aktion gerade nicht möglich */
    }
  };

  while (s.character.alive) {
    if (guard++ > 130) throw new Error(`Leben ${seed} endet nicht`);
    const l = life(s);
    const age = s.character.age;

    if (l.decision) s = decideAfterSchoolBot(s, content, bot, s.character.stats.smarts > 50 && bot.chance(0.7));

    if (policy === 'kriminell') for (let i = 0; i < 3 && currentScene(s); i++) s = scene(s);
    if (policy !== 'passiv') {
      const qa = quickActions(s).filter((a) => a.enabled);
      const want = l.stage ? 'lernen' : bot.chance(0.5) ? 'sport' : 'entspannen';
      if (qa.some((a) => a.id === want)) try_(() => doQuickAction(s, want).state);

      // Angebote von Freunden annehmen, wenn sie besser bezahlt sind.
      for (const o of life(s).offers ?? []) {
        if (!life(s).retired && (!life(s).job || o.salary > life(s).job!.salary * 1.1)) try_(() => acceptOffer(s, content, o.id).state);
      }

      if (!life(s).job && !life(s).retired && age >= 16) {
        const offers = jobOffers(s, content)
          .filter((o) => o.eligible)
          .sort((a, b) => b.salary * b.chance - a.salary * a.chance)
          .slice(0, 3);
        for (const o of offers) {
          if (life(s).job) break;
          try_(() => scene(startApplication(s, content, o.job.id).state));
        }
        if (!life(s).job && !life(s).sideJob && age >= 13) {
          const side = sideJobOffers(s, content).find((o) => o.eligible);
          if (side && bot.chance(0.4)) try_(() => takeSideJob(s, content, side.job.id).state);
        }
      } else if (life(s).job) {
        if (life(s).job!.performance < 65) try_(() => workHard(s).state);
        try_(() => askForPromotion(s, content).state);
        if (life(s).job && bot.chance(0.25)) try_(() => scene(openRaiseTalk(s, content).state));
        // Gute Leute schauen sich ab und zu nach etwas Besserem um.
        if (life(s).job && life(s).job!.performance >= 65 && bot.chance(0.1)) {
          const better = jobOffers(s, content)
            .filter((o) => o.eligible && (o.switchBonus ?? 0) >= 0.08)
            .sort((a, b) => b.salary * b.chance - a.salary * a.chance)[0];
          if (better) try_(() => scene(startApplication(s, content, better.job.id).state));
        }
      } else if (!life(s).sideJob && age >= 13 && age < 18) {
        const side = sideJobOffers(s, content).find((o) => o.eligible);
        if (side && bot.chance(0.3)) try_(() => takeSideJob(s, content, side.job.id).state);
      }

      if (age >= 18 && !partnerOf(s) && bot.chance(0.6)) try_(() => scene(startDate(s, content, bot.chance(0.5) ? 'app' : 'ausgehen').state));
      if (age >= 16 && age < 40 && bot.chance(0.15)) try_(() => scene(startParty(s, content).state));
      const partner = partnerOf(s);
      if (partner) {
        const kids = living(s, 'kind').length;
        if (partner.role === 'partner' && age >= 25 && partner.bond > 70 && bot.chance(0.4)) try_(() => interact(s, content, partner.id, 'antrag').state);
        else if (age >= 26 && age <= 40 && kids < 2 && partner.bond > 50 && bot.chance(0.5)) try_(() => interact(s, content, partner.id, 'kind').state);
        else try_(() => interact(s, content, partner.id, 'zeit').state);
      }
      for (const p of living(s, 'mutter', 'vater').slice(0, 1)) if (bot.chance(0.5)) try_(() => interact(s, content, p.id, 'zeit').state);

      // Hobbys: mit 8 eins anfangen, jedes Jahr üben.
      if (age >= 6 && (life(s).hobbies ?? []).length < 2 && bot.chance(0.3)) {
        const opts = hobbyOptions(s, content).filter((o) => o.eligible);
        if (opts.length) try_(() => startHobby(s, content, bot.pick(opts).hobby.id).state);
      }
      for (const h of life(s).hobbies ?? []) {
        try_(() => practiceHobby(s, content, h.id).state);
        if (competeOption(s, content, h.id)?.eligible) try_(() => competeHobby(s, content, h.id).state);
      }

      // Berater: Steuerberater ab gutem Einkommen, Finanzberater bei großem Depot, Arzt im Alter (wenn bezahlbar).
      if (!process.env.NOADV && age >= 25 && age % 5 === 0) {
        const income = life(s).lastYear?.income ?? 0;
        const want: [string, number][] = [];
        if (income > 70_000) want.push(['steuer', income > 150_000 ? 3 : 2]);
        if (income > 120_000) want.push(['finanz', 2]);
        if (age >= 60 && s.character.money > 100_000) want.push(['arzt', 1]);
        for (const [id, tier] of want) {
          const t = advisorOptions(s).find((o) => o.def.id === id)?.tiers.find((x) => x.tier === tier);
          if (t?.eligible && t.fee * 8 < s.character.money) try_(() => hireAdvisor(s, content, id, tier).state);
        }
      }

      // Krankheiten behandeln lassen, wenn bezahlbar.
      for (const ill of activeIllnesses(s, content)) if (!ill.treated) try_(() => treat(s, content, ill.id).state);

      // Führerschein und Auto wie die meisten: ein vernünftiger Kleinwagen oder Kompakter, gebraucht, wenn das Geld knapp ist.
      if (age >= 17 && age < 35 && !hasFlag(s, 'fuehrerschein') && licenseOption(s).eligible && bot.chance(0.4)) try_(() => scene(startLicense(s, content).state));
      if (age >= 20 && age < 75 && hasFlag(s, 'fuehrerschein') && life(s).job && (life(s).lastYear?.change ?? 0) > 0 && !(life(s).assets?.cars ?? []).length && bot.chance(0.3)) {
        const money = s.character.money;
        // Wer viel hat, gönnt sich mehr Auto.
        const worth = netWorth(s) / Math.max(0.01, world.localPrice(s, 1) || 1);
        const wanted = worth > 1_500_000 ? ['sport', 'luxus', 'ober'] : worth > 300_000 ? ['mittel', 'suv', 'ober'] : ['klein', 'kompakt'];
        const offer = carShop(s)
          .filter((o) => wanted.includes(o.model.class) && o.used === money < 25_000 * (o.price / Math.max(1, o.model.price)))
          .map((o) => ({ o, fin: o.financing.find((f) => f.eligible && (f.id === 'bar' ? money > o.price * 1.5 : f.id === 'kredit')) }))
          .filter((x) => x.fin);
        const pick = offer.length ? offer[bot.int(0, Math.min(5, offer.length) - 1)] : undefined;
        if (pick) try_(() => buyCarModel(s, pick.o.model.id, { used: pick.o.used, financing: pick.fin!.id, insurance: pick.o.used ? 'haft' : 'voll' }).state);
      }

      // Anlegen wie ein disziplinierter Sparer: Sparplan in den Welt-ETF, Überschuss über drei Monatsgehälter anlegen.
      if (age >= 22 && life(s).job && !life(s).market?.plan) try_(() => setSavingsPlan(s, content, 'etf', Math.round(life(s).job!.salary * 0.08)).state);
      const cushion = world.localPrice(s, 15000);
      if (age >= 25 && s.character.money > cushion * 2 && bot.chance(0.6)) try_(() => invest(s, content, bot.chance(0.8) ? 'etf' : 'etf_em', Math.round((s.character.money - cushion) / 2)).state);
      // Im Alter (oder bei Schulden) Depot abbauen, um davon zu leben.
      if ((life(s).retired && s.character.money < cushion / 3) || s.character.money < 0) {
        const h = life(s).assets?.investments.find((x) => x.value > 0);
        if (h) try_(() => withdraw(s, content, h.id, cushion).state);
      }
      // Manche gründen eine Firma.
      if (age >= 25 && age <= 50 && !currentBusiness(s) && bot.chance(0.03)) {
        const offer = businessOffers(s, content).filter((o) => o.eligible);
        if (offer.length) try_(() => foundBusiness(s, content, bot.pick(offer).def.id).state);
      }
      if (currentBusiness(s)) {
        for (const a of businessActions(s, content).filter((x) => x.enabled && (x.id === 'einsatz' || x.id === 'werbung'))) try_(() => businessAction(s, content, a.id).state);
        // Investoren: wer kann, pitcht ab und zu (Antworten wie ein guter Spieler).
        const round = roundOffers(s, content).find((o) => o.eligible);
        if (round && bot.chance(0.5)) try_(() => autoScene(startPitch(s, content, round.round.id).state, content, 'best'));
        const sheet = bestSheet(currentBusiness(s)!);
        if (sheet) try_(() => signSheet(s, content, sheet.id).state);
      }

      // Wohnen wie ein durchschnittlicher Spieler: bei Enge größer mieten, mit Job und Eigenkapital kaufen,
      // abgewohnte Immobilien renovieren, selten umziehen.
      if (age >= 18) botHousing(s, content, bot, age, (fn) => try_(fn));

      // Gelegentlich Glücksspiel oder eine kleine Tat (realistische Mischung von Spielern).
      if (age >= 18 && bot.chance(0.1)) try_(() => gamble(s, 'roulette_farbe', Math.min(200, Math.max(0, s.character.money))).state);
      if (policy === 'aktiv' && age >= 14 && age < 30 && bot.chance(0.03)) try_(() => commitCrime(s, content, 'ladendiebstahl').state);
    }
    if (policy === 'kriminell') s = crimeYear(s, content, bot, scene);

    // Akte: gute Fälle einklagen, sonst Vergleich oder Anzeige.
    if (policy !== 'passiv') s = lawYear(s, content, bot);

    if (hook) s = hook(s, bot);
    // Ein Auslandseinsatz kann mitten im Jahr tödlich enden, dann gibt es keinen Geburtstag mehr.
    if (!s.character.alive) break;
    if (age >= 18 && !life(s).job && !life(s).stage && !life(s).retired) unemployed++;

    s = lifeAgeUp(s, catalog, content).state;
    const mp = marketPrompt(s);
    // Ein Kaufangebot fürs eigene Zuhause nimmt der Bot selten an; sonst antwortet er zufällig.
    if (mp && policy !== 'passiv') {
      const sell = mp.kind === 'kaufangebot_haus' ? (bot.chance(0.2) ? visibleIndex(mp, 0) : mp.defaultIndex) : -1;
      s = answerMarketPrompt(s, content, sell >= 0 ? sell : bot.int(0, mp.options.length - 1)).state;
    }
    const bp = businessPrompt(s);
    if (bp && policy !== 'passiv') s = answerBusinessPrompt(s, content, bot.int(0, bp.options.length - 1)).state;
    const open = pendingChoices(s, catalog);
    if (open) {
      s = choose(s, catalog, bot.pick(open.choices).index).state;
      finishYear(s);
    }
  }

  const l = life(s);
  const all = [...l.career];
  const top = all.reduce<(typeof all)[number] | null>((b, c) => (!b || c.lastSalary > b.lastSalary ? c : b), null);
  const stats: LifeStats = {
    seed,
    age: s.character.age,
    cause: s.character.causeOfDeath ?? '?',
    money: s.character.money,
    peakMoney: l.peakMoney,
    netWorth: netWorth(s),
    education: educationLabel(s),
    jobs: [...new Set(all.map((c) => c.id))],
    topJob: top?.id ?? null,
    topLevel: Math.max(0, ...all.map((c) => c.level ?? 0)),
    topSalary: top?.lastSalary ?? 0,
    married: s.character.flags.includes('verheiratet') || people(s).list.some((p) => p.role === 'ehepartner'),
    children: people(s).list.filter((p) => p.role === 'kind' && personAge(s, p) >= 0).length,
    friends: living(s, 'freund').length,
    unemployedYears: unemployed,
    prison: (l.vars?.haftGesamt ?? 0) > 0,
    events: [...new Set(s.character.log.filter((e) => e.eventId).map((e) => e.eventId!))],
    founded: s.character.flags.includes('gruender'),
    bankrupt: s.character.flags.includes('firmaPleite'),
    ipo: s.character.flags.includes('boersengang'),
    exitMillion: s.character.flags.includes('firmaVerkauftMillion'),
    owner: s.character.flags.includes('immobilieGekauft'),
    carOwner: s.character.flags.includes('autoGekauft'),
    ownsAtDeath: (l.assets?.homes.length ?? 0) > 0,
    foreclosed: s.character.flags.includes('zwangsversteigert'),
    moved: (peekHousing(s)?.moves ?? 0) > 0 && s.character.flags.includes('umgezogen'),
    abroad: s.character.flags.includes('ausgewandert'),
    prisonYears: l.vars?.haftGesamt ?? 0,
    crimes: l.justice?.stats.committed ?? 0,
    crimeSuccess: l.justice?.stats.success ?? 0,
    convictions: l.justice?.stats.convictions ?? 0,
    acquittals: l.justice?.stats.acquittals ?? 0,
    orgRank: l.justice?.org ? l.justice.org.rank : -1,
    recordAtDeath: hasVisibleRecord(s),
  };
  return { state: s, stats };
}

/** Ein vernünftiger Spieler: Beweise sichern, unbekannte Täter anzeigen, klagen ab guter Chance, sonst Vergleich anbieten. */
function lawYear(state: GameState, content: LifeContent, bot: Rng): GameState {
  let s = state;
  for (const { id } of lawCases(s)) {
    for (const step of ['sichern', 'anzeigen', 'klagen', 'vergleich'] as const) {
      const a = lawCases(s).find((c) => c.id === id)?.actions.find((x) => x.id === step);
      if (!a?.eligible || (step === 'klagen' && (a.chance ?? 0) < 45) || !bot.chance(0.6)) continue;
      s = lawAction(s, content, id, step).state;
      if (step === 'klagen') s = autoScene(s, content, 'best');
    }
  }
  return s;
}

export function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

export function share(values: boolean[]): number {
  return values.filter(Boolean).length / Math.max(1, values.length);
}

function count<T extends string>(values: T[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
}

export interface Report {
  n: number;
  lifespan: { mean: number; p10: number; p50: number; p90: number };
  money: { p10: number; p50: number; p90: number; negativeShare: number };
  peakMoney: { p50: number; p90: number; millionaires: number };
  netWorthAtDeath: { p10: number; p50: number; p90: number };
  topSalary: { p10: number; p50: number; p90: number };
  education: Record<string, number>;
  causes: Record<string, number>;
  topJobs: Record<string, number>;
  levels: Record<string, number>;
  married: number;
  childrenMean: number;
  friendsMean: number;
  unemployedYearsMean: number;
  prison: number;
  eventsSeen: number;
  eventsTotal: number;
  neverSeen: string[];
  founders: number;
  founderBankrupt: number;
  /** Mittleres Vermögen beim Tod: Gründer gegen alle anderen. */
  founderNetWorthP50: number;
  othersNetWorthP50: number;
  ipo: number;
  exitMillion: number;
  housing: { owner: number; ownsAtDeath: number; foreclosed: number; moved: number; abroad: number };
  carOwners: number;
  crime: {
    prisonYearsP50: number;
    prisonYearsP90: number;
    convicted: number;
    crimesMean: number;
    successRate: number;
    acquittals: number;
    inOrg: number;
    bosses: number;
    recordAtDeath: number;
  };
}

export function runSimulation(n: number, catalog: EventCatalog, content: LifeContent, policy: Policy = 'aktiv', firstSeed = 1): Report {
  const lives = Array.from({ length: n }, (_, i) => playLife(firstSeed + i, catalog, content, policy).stats);
  // Die Leben beginnen in Deutschland: Ereignisse anderer Länder zählen bei der Abdeckung nicht mit.
  const local = catalog.list.filter((e) => ((e.conditions as { country?: string[] } | undefined)?.country ?? ['DE']).includes('DE')).map((e) => e.id);
  const lived = new Set(lives.flatMap((l) => l.events));
  const seen = new Set(local.filter((id) => lived.has(id)));
  const ages = lives.map((l) => l.age);
  return {
    n,
    lifespan: { mean: Math.round(ages.reduce((a, b) => a + b, 0) / n), p10: quantile(ages, 0.1), p50: quantile(ages, 0.5), p90: quantile(ages, 0.9) },
    money: { p10: quantile(lives.map((l) => l.money), 0.1), p50: quantile(lives.map((l) => l.money), 0.5), p90: quantile(lives.map((l) => l.money), 0.9), negativeShare: share(lives.map((l) => l.money < 0)) },
    peakMoney: { p50: quantile(lives.map((l) => l.peakMoney), 0.5), p90: quantile(lives.map((l) => l.peakMoney), 0.9), millionaires: share(lives.map((l) => l.peakMoney >= 1_000_000)) },
    netWorthAtDeath: { p10: quantile(lives.map((l) => l.netWorth), 0.1), p50: quantile(lives.map((l) => l.netWorth), 0.5), p90: quantile(lives.map((l) => l.netWorth), 0.9) },
    topSalary: { p10: quantile(lives.map((l) => l.topSalary), 0.1), p50: quantile(lives.map((l) => l.topSalary), 0.5), p90: quantile(lives.map((l) => l.topSalary), 0.9) },
    education: count(lives.map((l) => l.education)),
    causes: count(lives.map((l) => l.cause)),
    topJobs: count(lives.map((l) => l.topJob ?? '—')),
    levels: count(lives.map((l) => String(l.topLevel))),
    married: share(lives.map((l) => l.married)),
    childrenMean: lives.reduce((a, l) => a + l.children, 0) / n,
    friendsMean: lives.reduce((a, l) => a + l.friends, 0) / n,
    unemployedYearsMean: lives.reduce((a, l) => a + l.unemployedYears, 0) / n,
    prison: share(lives.map((l) => l.prison)),
    eventsSeen: seen.size,
    eventsTotal: local.length,
    neverSeen: local.filter((id) => !seen.has(id)),
    founders: share(lives.map((l) => l.founded)),
    founderBankrupt: share(lives.filter((l) => l.founded).map((l) => l.bankrupt)),
    founderNetWorthP50: quantile(lives.filter((l) => l.founded).map((l) => l.netWorth), 0.5),
    othersNetWorthP50: quantile(lives.filter((l) => !l.founded).map((l) => l.netWorth), 0.5),
    ipo: share(lives.map((l) => l.ipo)),
    exitMillion: share(lives.map((l) => l.exitMillion)),
    housing: {
      owner: share(lives.map((l) => l.owner)),
      ownsAtDeath: share(lives.map((l) => l.ownsAtDeath)),
      foreclosed: share(lives.map((l) => l.foreclosed)),
      moved: share(lives.map((l) => l.moved)),
      abroad: share(lives.map((l) => l.abroad)),
    },
    carOwners: share(lives.map((l) => l.carOwner)),
    crime: {
      prisonYearsP50: quantile(lives.map((l) => l.prisonYears), 0.5),
      prisonYearsP90: quantile(lives.map((l) => l.prisonYears), 0.9),
      convicted: share(lives.map((l) => l.convictions > 0)),
      crimesMean: lives.reduce((a, l) => a + l.crimes, 0) / n,
      successRate: lives.reduce((a, l) => a + l.crimeSuccess, 0) / Math.max(1, lives.reduce((a, l) => a + l.crimes, 0)),
      acquittals: lives.reduce((a, l) => a + l.acquittals, 0) / n,
      inOrg: share(lives.map((l) => l.orgRank >= 0)),
      bosses: share(lives.map((l) => l.orgRank >= 4)),
      recordAtDeath: share(lives.map((l) => l.recordAtDeath)),
    },
  };
}

// ---------------------------------------------------------------------------
// Dynastien: mehrere Generationen hintereinander

export interface GenerationStats {
  gen: number;
  age: number;
  /** Alter beim Start der Generation (0 beim Gründer). */
  startAge: number;
  netWorth: number;
  inherited: number;
  tax: number;
  children: number;
  firm: boolean;
  minor: boolean;
}

export interface DynastyStats {
  seed: number;
  generations: GenerationStats[];
  achievements: string[];
  /** Endete, weil es keine Kinder gab (nicht durch das Limit). */
  extinct: boolean;
}

/**
 * Spielt eine Familie über bis zu maxGen Generationen. Der Bot wählt das älteste volljährige Kind
 * (sonst das älteste) und teilt meist gerecht, in 30 % der Fälle macht er es zum Alleinerben.
 */
export function playDynasty(seed: number, catalog: EventCatalog, content: LifeContent, maxGen = 5): DynastyStats {
  const bot = new Rng(seed * 104729 + 7);
  const generations: GenerationStats[] = [];
  let start: GameState | undefined;
  let inherited = 0;
  let tax = 0;
  let minor = false;
  for (let gen = 1; gen <= maxGen; gen++) {
    const startAge = start?.character.age ?? 0;
    const { state, stats } = playLife(seed * 1000 + gen, catalog, content, 'aktiv', start);
    generations.push({ gen, age: stats.age, startAge, netWorth: Math.round(netWorth(state)), inherited, tax, children: stats.children, firm: !!life(state).business, minor });
    const heirs = heirOptions(state);
    if (!heirs.length) return { seed, generations, achievements: dynastyView(state).achievements.map((a) => a.id), extinct: true };
    if (gen === maxGen) return { seed, generations, achievements: dynastyView(state).achievements.map((a) => a.id), extinct: false };
    const heir = heirs.find((h) => !h.minor) ?? heirs[0];
    const will = bot.chance(0.3) ? 'alleinerbe' : 'gerecht';
    const plan = estatePlan(state, heir.person.id, will);
    inherited = Math.max(0, plan.net);
    tax = plan.tax;
    minor = plan.minor;
    start = continueAsHeir(state, content, heir.person.id, will);
  }
  throw new Error('unerreichbar');
}

export interface DynastyReport {
  n: number;
  maxGen: number;
  /** Anteil der Familien, die Generation g erreichen (Index 0 = Generation 1). */
  reached: number[];
  extinct: number;
  /** Median-Vermögen am Lebensende je Generation. */
  worthP50: number[];
  worthP90: number[];
  /** Median-Vermögen aller Erben zusammen (Generation 2 und später). */
  laterP50: number;
  /** Dasselbe ab Generation 3. */
  lateP50: number;
  inheritedP50: number[];
  taxShare: number;
  startAgeP50: number[];
  minorHeirs: number;
  firmsPassed: number;
  achievements: Record<string, number>;
}

export function runDynastySimulation(n: number, catalog: EventCatalog, content: LifeContent, maxGen = 5, firstSeed = 1): DynastyReport {
  const all = Array.from({ length: n }, (_, i) => playDynasty(firstSeed + i, catalog, content, maxGen));
  const byGen = (g: number) => all.map((d) => d.generations[g]).filter(Boolean);
  const gens = Array.from({ length: maxGen }, (_, g) => byGen(g));
  const later = all.flatMap((d) => d.generations.slice(1));
  const inheritedTotal = later.reduce((a, x) => a + x.inherited + x.tax, 0);
  return {
    n,
    maxGen,
    reached: gens.map((g) => g.length / n),
    extinct: share(all.map((d) => d.extinct)),
    worthP50: gens.map((g) => quantile(g.map((x) => x.netWorth), 0.5)),
    worthP90: gens.map((g) => quantile(g.map((x) => x.netWorth), 0.9)),
    laterP50: quantile(later.map((x) => x.netWorth), 0.5),
    lateP50: quantile(gens.slice(2).flat().map((x) => x.netWorth), 0.5),
    inheritedP50: gens.map((g) => quantile(g.map((x) => x.inherited), 0.5)),
    taxShare: inheritedTotal > 0 ? later.reduce((a, x) => a + x.tax, 0) / inheritedTotal : 0,
    startAgeP50: gens.map((g) => quantile(g.map((x) => x.startAge), 0.5)),
    minorHeirs: share(later.map((x) => x.minor)),
    firmsPassed: later.filter((x, i) => x.firm && i >= 0).length,
    achievements: count(all.flatMap((d) => d.achievements)),
  };
}
