import type { GameState, Rng } from '../core';
import { buyInto, investmentDef, sellFrom, assets } from './assets';
import { businessDef, currentBusiness, type Business } from './business';
import { assetOdds, market } from './market';
import { living } from './people';
import { percent } from './random';
import type { LifeContent } from './types';
import { addStat, clamp, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';

/*
 * Geld-Entscheidungen, die im Jahreslauf auftauchen: Crash, Hype, heiße Tipps, Startup-Beteiligung,
 * Bankberater, Immobilien-Ärger und Firmen-Momente. Sie liegen hier im Code statt in events.json,
 * weil sie mit echten Beträgen aus dem Depot, der Firma und dem Markt rechnen.
 *
 * Jede Antwort mit Zufall zeigt ihre Erfolgschance (chance in Prozent) an. Die Chance ist echt:
 * Genau diese Wahrscheinlichkeit wird beim Auflösen gewürfelt.
 * Höchstens eine Entscheidung pro Jahr. Wird sie nicht beantwortet, gilt beim nächsten Altern defaultIndex.
 */

export interface PromptOption {
  label: string;
  hint?: string;
  /** Erfolgschance in Prozent, falls Zufall im Spiel ist. */
  chance?: number;
}

export interface MarketPrompt {
  kind: string;
  emoji: string;
  title: string;
  text: string;
  options: PromptOption[];
  defaultIndex: number;
  data: Record<string, number | string>;
}

interface PromptDef {
  kind: string;
  /** Mindestabstand in Jahren zwischen zwei gleichen Entscheidungen. */
  cooldown: number;
  /** Gewicht, 0 = gerade nicht möglich. */
  weight: (state: GameState, content: LifeContent) => number;
  make: (state: GameState, content: LifeContent, rng: Rng) => MarketPrompt;
  resolve: (state: GameState, content: LifeContent, rng: Rng, p: MarketPrompt, index: number) => string;
}

const RISKY = new Set(['fund', 'stock', 'crypto']);

function riskyValue(state: GameState, content: LifeContent): number {
  const a = (state.extra.life as { assets?: { investments: { id: string; value: number }[] } }).assets;
  return (a?.investments ?? []).filter((h) => RISKY.has(investmentDef(content, h.id)?.kind ?? 'fund')).reduce((s, h) => s + h.value, 0);
}

function depotInvested(state: GameState, content: LifeContent): number {
  const a = (state.extra.life as { assets?: { investments: { id: string; value: number; invested?: number }[] } }).assets;
  return (a?.investments ?? []).filter((h) => RISKY.has(investmentDef(content, h.id)?.kind ?? 'fund')).reduce((s, h) => s + (h.invested ?? h.value), 0);
}

const local = (state: GameState, eur: number) => world.localPrice(state, eur);
const roundNice = (v: number) => {
  if (v <= 0) return 0;
  const mag = Math.pow(10, Math.max(1, Math.floor(Math.log10(v)) - 1));
  return Math.round(v / mag) * mag;
};

function friendName(state: GameState, rng: Rng): string | undefined {
  const friends = living(state, 'freund');
  return friends.length ? rng.pick(friends).firstName : undefined;
}

const PROMPTS: PromptDef[] = [
  {
    kind: 'crash',
    cooldown: 0,
    weight: (s, c) => {
      const m = market(s);
      return m.phase === 'crash' && m.phaseYears === 0 && riskyValue(s, c) >= local(s, 2000) ? 1000 : 0;
    },
    make: (s, c) => {
      const value = riskyValue(s, c);
      const invested = depotInvested(s, c);
      const diff = invested > 0 ? Math.round((value / invested - 1) * 100) : 0;
      const buy = roundNice(Math.min(Math.max(0, s.character.money) * 0.5, value * 0.5));
      return {
        kind: 'crash',
        emoji: '💥',
        title: 'Börsencrash',
        text: `Die Kurse stürzen ab. Dein Depot ist ${formatMoney(value, s)} wert${invested > 0 ? `, ${diff >= 0 ? 'noch ' + diff + ' % im Plus' : Math.abs(diff) + ' % unter dem, was du eingezahlt hast'}` : ''}. Was tust du?`,
        options: [
          { label: '😱 Alles verkaufen', hint: 'Sichert den Rest. Verluste sind dann endgültig.' },
          { label: '🧘 Durchhalten', hint: 'Nach einem Crash folgt zu 70 % eine Erholung, oft in 2 bis 5 Jahren.' },
          ...(buy > 0 ? [{ label: `🛒 Nachkaufen für ${formatMoney(buy, s)}`, hint: 'Billig einsteigen, wenn alle verkaufen.' }] : []),
        ],
        defaultIndex: 1,
        data: { buy },
      };
    },
    resolve: (s, c, _rng, p, i) => {
      if (i === 0) {
        let payout = 0;
        for (const h of [...assets(s).investments]) {
          if (RISKY.has(investmentDef(c, h.id)?.kind ?? 'fund')) payout += sellFrom(s, h.id).payout;
        }
        addStat(s, 'happiness', 2);
        return `😱 Panikverkauf: ${formatMoney(payout, s)} zurück aufs Konto. Endlich wieder ruhig schlafen.`;
      }
      if (i === 1) {
        addStat(s, 'happiness', -2);
        return '🧘 Du schaust nicht mehr ins Depot und wartest ab.';
      }
      const buy = Math.min(Number(p.data.buy), Math.max(0, s.character.money));
      buyInto(s, investmentDef(c, 'etf')!, buy);
      return `🛒 Du kaufst für ${formatMoney(buy, s)} Welt-ETF zum Schnäppchenpreis.`;
    },
  },
  {
    kind: 'hype',
    cooldown: 6,
    weight: (s) => (market(s).phase === 'boom' && s.character.money > local(s, 2000) ? 3 : s.character.money > local(s, 2000) ? 0.4 : 0),
    make: (s, c) => {
      const small = roundNice(s.character.money * 0.05);
      const big = roundNice(s.character.money * 0.3);
      const odds = assetOdds(investmentDef(c, 'memecoin')!);
      return {
        kind: 'hype',
        emoji: '🐸',
        title: 'Krypto-Hype',
        text: 'Alle reden von der Froschmünze. Sie hat sich diesen Monat verzehnfacht, und in deinem Gruppenchat posten alle Raketen-Emojis.',
        options: [
          { label: `🚀 Groß einsteigen (${formatMoney(big, s)})`, chance: odds.gain1, hint: 'Chance, nach einem Jahr im Plus zu sein' },
          { label: `🤏 Nur ein bisschen (${formatMoney(small, s)})`, chance: odds.gain1, hint: 'Chance, nach einem Jahr im Plus zu sein' },
          { label: '🙅 Finger weg' },
        ],
        defaultIndex: 2,
        data: { small, big },
      };
    },
    resolve: (s, c, _rng, p, i) => {
      if (i === 2) return '🙅 Du lässt die Froschmünze links liegen.';
      const amount = Math.min(Number(i === 0 ? p.data.big : p.data.small), Math.max(0, s.character.money));
      buyInto(s, investmentDef(c, 'memecoin')!, amount);
      addStat(s, 'happiness', 2);
      return `🐸 Du kaufst Froschmünzen für ${formatMoney(amount, s)}. To the moon?`;
    },
  },
  {
    kind: 'tipp',
    cooldown: 5,
    weight: (s) => (life(s).job && s.character.money > local(s, 3000) ? 1.5 : 0),
    make: (s, c, rng) => {
      const stocks = c.assets.investments.filter((i) => i.kind === 'stock');
      const stock = rng.pick(stocks);
      const amount = roundNice(Math.min(s.character.money * 0.2, local(s, 8000)));
      return {
        kind: 'tipp',
        emoji: '🤫',
        title: 'Heißer Tipp',
        text: `Ein Kollege flüstert dir in der Kaffeeküche zu: „${stock.emoji} ${stock.name} wird bald übernommen. Kauf jetzt!“`,
        options: [
          { label: `💸 Voll rein (${formatMoney(amount, s)})`, chance: 35, hint: 'Chance, dass der Tipp stimmt' },
          { label: `🤏 Ein bisschen (${formatMoney(roundNice(amount / 4), s)})`, chance: 35, hint: 'Chance, dass der Tipp stimmt' },
          { label: '🙉 Ignorieren' },
        ],
        defaultIndex: 2,
        data: { stock: stock.id, amount },
      };
    },
    resolve: (s, c, rng, p, i) => {
      if (i === 2) return '🙉 Du ignorierst den Tipp. Kaffeeküchen-Gerüchte sind dir zu heiß.';
      const def = investmentDef(c, String(p.data.stock))!;
      const amount = Math.min(i === 0 ? Number(p.data.amount) : roundNice(Number(p.data.amount) / 4), Math.max(0, s.character.money));
      buyInto(s, def, amount);
      const h = assets(s).investments.find((x) => x.id === def.id)!;
      const before = h.value;
      if (rng.chance(0.35)) {
        h.value = Math.round(h.value * (1 + rng.int(40, 110) / 100));
        addStat(s, 'happiness', 4);
        return `🤑 Der Tipp stimmte! ${def.name} springt nach oben. Deine Aktien sind jetzt ${formatMoney(h.value, s)} wert.`;
      }
      h.value = Math.round(h.value * (1 - rng.int(15, 50) / 100));
      addStat(s, 'happiness', -3);
      return `📉 Nichts dran. ${def.name} fällt, aus ${formatMoney(before, s)} werden ${formatMoney(h.value, s)}.`;
    },
  },
  {
    kind: 'startup_freund',
    cooldown: 8,
    weight: (s) => (s.character.age >= 22 && s.character.age <= 65 && s.character.money > local(s, 10000) && living(s, 'freund').length > 0 ? 1 : 0),
    make: (s, _c, rng) => {
      const name = friendName(s, rng) ?? 'Ein Freund';
      const amount = roundNice(Math.min(s.character.money * 0.25, local(s, rng.pick([5000, 10000, 25000]))));
      return {
        kind: 'startup_freund',
        emoji: '🦄',
        title: 'Startup-Beteiligung',
        text: `${name} gründet ein Startup (${rng.pick(['eine App für Hundesitter', 'Insektenburger', 'KI für Steuererklärungen', 'Mietroller für Senioren', 'ein Brettspiel-Café-Franchise'])}) und sucht Geldgeber. ${formatMoney(amount, s)} für einen kleinen Anteil?`,
        options: [
          { label: `🤝 Einsteigen (${formatMoney(amount, s)})`, chance: 25, hint: 'Chance auf Gewinn, sonst ist das Geld weg' },
          { label: `🤏 Mit der Hälfte`, chance: 25, hint: 'Chance auf Gewinn, sonst ist das Geld weg' },
          { label: '🙏 Absagen' },
        ],
        defaultIndex: 2,
        data: { name, amount },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const name = String(p.data.name);
      if (i === 2) return `🙏 Du sagst ${name} ab. Freundschaft und Geld trennt man besser.`;
      const amount = Math.min(i === 0 ? Number(p.data.amount) : roundNice(Number(p.data.amount) / 2), Math.max(0, s.character.money));
      s.character.money -= amount;
      const roll = rng.next();
      // 5 % großer Exit (10- bis 25-fach), 20 % ordentlicher Verkauf (1,2- bis 2,5-fach), sonst Totalverlust.
      // Erwartungswert etwa das 1,2-Fache: Business Angels verdienen im Schnitt wenig, aber mit großer Streuung.
      const mult = roll < 0.05 ? rng.int(10, 25) : roll < 0.25 ? rng.int(12, 25) / 10 : 0;
      market(s).pending.push({
        atAge: s.character.age + rng.int(3, 7),
        amount: Math.round(amount * mult),
        text: mult >= 10 ? `🦄 Das Startup von ${name} wird für viel Geld gekauft! Dein Anteil bringt {money}.` : `🦄 Das Startup von ${name} läuft ordentlich. Du verkaufst deinen Anteil für {money}.`,
        lossText: `🪦 Das Startup von ${name} ist pleite. Deine ${formatMoney(amount, s)} sind weg.`,
      });
      return `🤝 Du steigst bei ${name} ein. In ein paar Jahren weißt du mehr.`;
    },
  },
  {
    kind: 'berater',
    cooldown: 12,
    weight: (s) => (s.character.age >= 25 && s.character.money > local(s, 20000) ? 0.8 : 0),
    make: (s) => {
      const amount = roundNice(s.character.money * 0.3);
      return {
        kind: 'berater',
        emoji: '👔',
        title: 'Termin bei der Bank',
        text: `Dein Bankberater empfiehlt den Fonds „Sicher & Plus Premium“: ${formatMoney(amount, s)}, 5 % Ausgabeaufschlag und 2 % Gebühren im Jahr. „Ein Topprodukt!“`,
        options: [
          { label: '✍️ Unterschreiben', hint: 'Kostet sofort 5 % und dauerhaft Rendite' },
          { label: '🌍 Lieber selbst einen ETF kaufen', hint: '0,2 % Gebühr, gleiche Börse' },
          { label: '🚪 Nein danke' },
        ],
        defaultIndex: 2,
        data: { amount },
      };
    },
    resolve: (s, c, _rng, p, i) => {
      const amount = Math.min(Number(p.data.amount), Math.max(0, s.character.money));
      if (i === 2) return '🚪 Du gehst mit einem Kugelschreiber als Werbegeschenk nach Hause.';
      const etf = investmentDef(c, 'etf')!;
      buyInto(s, etf, amount);
      if (i === 1) return `🌍 Du kaufst den ETF selbst für ${formatMoney(amount, s)}. Der Berater ist etwas beleidigt.`;
      const h = assets(s).investments.find((x) => x.id === 'etf')!;
      const fee = Math.round(amount * 0.05);
      h.value -= fee;
      setFlag(s, 'teurerFonds', true);
      return `✍️ Unterschrieben. ${formatMoney(fee, s)} Ausgabeaufschlag sind sofort weg, die Bank freut sich.`;
    },
  },
  {
    kind: 'kaufangebot_haus',
    cooldown: 6,
    weight: (s) => (assets(s).homes.length > 0 && s.character.age >= 25 ? 0.8 : 0),
    make: (s, _c, rng) => {
      const home = rng.pick(assets(s).homes);
      const pct = rng.int(8, 22);
      const price = roundNice(home.value * (1 + pct / 100));
      return {
        kind: 'kaufangebot_haus',
        emoji: '🏷️',
        title: 'Kaufangebot',
        text: `Jemand will unbedingt dein ${home.name} kaufen und bietet ${formatMoney(price, s)}. Das sind ${pct} % über dem Schätzwert, ohne Makler.`,
        options: [{ label: '🤝 Verkaufen' }, { label: '🏡 Behalten' }],
        defaultIndex: 1,
        data: { uid: home.uid, price },
      };
    },
    resolve: (s, _c, _rng, p, i) => {
      if (i === 1) return '🏡 Du behältst dein Zuhause.';
      const a = assets(s);
      const home = a.homes.find((h) => h.uid === p.data.uid);
      if (!home) return 'Das Angebot hat sich erledigt.';
      a.homes = a.homes.filter((h) => h !== home);
      s.character.money += Number(p.data.price) - home.debt;
      return `🤝 Verkauft für ${formatMoney(Number(p.data.price), s)}.`;
    },
  },
  {
    kind: 'mieter',
    cooldown: 6,
    weight: (s) => (assets(s).homes.some((h) => h.rentIncome > 0) ? 1 : 0),
    make: (s) => {
      const home = assets(s).homes.find((h) => h.rentIncome > 0)!;
      const lawyer = local(s, 3000);
      return {
        kind: 'mieter',
        emoji: '🏚️',
        title: 'Ärger mit Mietern',
        text: `Die Mieter in deinem ${home.name} zahlen seit Monaten nicht. Es fehlen ${formatMoney(home.rentIncome, s)}.`,
        options: [
          { label: `⚖️ Anwalt einschalten (${formatMoney(lawyer, s)})`, chance: 70, hint: 'Chance, das Geld zurückzubekommen' },
          { label: '☕ Persönlich reden', chance: 40, hint: 'Chance auf eine Einigung' },
          { label: '🤷 Abschreiben' },
        ],
        defaultIndex: 2,
        data: { rent: home.rentIncome, lawyer },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const rent = Number(p.data.rent);
      s.character.money -= rent;
      if (i === 0) {
        s.character.money -= Number(p.data.lawyer);
        if (rng.chance(0.7)) {
          s.character.money += rent;
          return `⚖️ Gewonnen. Die Mieter zahlen nach, ${formatMoney(rent, s)} sind zurück.`;
        }
        return '⚖️ Verloren. Die Mieter sind über alle Berge, der Anwalt will trotzdem sein Geld.';
      }
      if (i === 1) {
        if (rng.chance(0.4)) {
          s.character.money += Math.round(rent * 0.8);
          addStat(s, 'happiness', 2);
          return '☕ Ein gutes Gespräch. Sie zahlen in Raten ab.';
        }
        addStat(s, 'happiness', -3);
        return '☕ Sie knallen dir die Tür vor der Nase zu.';
      }
      addStat(s, 'happiness', -2);
      return `🤷 Du schreibst ${formatMoney(rent, s)} ab und suchst neue Mieter.`;
    },
  },
  {
    kind: 'sanierung',
    cooldown: 10,
    weight: (s) => (assets(s).homes.length > 0 ? 0.7 : 0),
    make: (s, _c, rng) => {
      const home = rng.pick(assets(s).homes);
      const cost = roundNice(home.value * rng.int(2, 5) / 100);
      return {
        kind: 'sanierung',
        emoji: '🛠️',
        title: 'Sanierung fällig',
        text: `Im ${home.name} ist ${rng.pick(['das Dach undicht', 'die Heizung kaputt', 'Schimmel im Keller', 'die Elektrik uralt'])}. Die Reparatur kostet ${formatMoney(cost, s)}.`,
        options: [
          { label: '🔨 Jetzt sanieren', hint: 'Steigert auch den Wert etwas' },
          { label: '⏳ Aufschieben', chance: 40, hint: 'Chance, dass es noch lange hält. Sonst wird es doppelt so teuer.' },
        ],
        defaultIndex: 1,
        data: { uid: home.uid, cost },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const cost = Number(p.data.cost);
      const home = assets(s).homes.find((h) => h.uid === p.data.uid);
      if (i === 0) {
        s.character.money -= cost;
        if (home) home.value += Math.round(cost * 0.7);
        return `🔨 Saniert für ${formatMoney(cost, s)}. Fühlt sich gut an.`;
      }
      if (!rng.chance(0.4)) {
        market(s).pending.push({ atAge: s.character.age + rng.int(1, 3), amount: -cost * 2, text: `🛠️ Der aufgeschobene Schaden wird schlimmer. Die Reparatur kostet jetzt {money}.` });
      }
      return '⏳ Wird schon noch halten.';
    },
  },
  {
    kind: 'grossauftrag',
    cooldown: 3,
    weight: (s, c) => {
      const b = currentBusiness(s);
      return b && !businessDef(c, b.id)?.startup ? 1.5 : 0;
    },
    make: (s, c) => {
      const b = currentBusiness(s)!;
      const def = businessDef(c, b.id)!;
      const chance = percent(clamp(0.25 + b.quality / 120, 0.2, 0.9));
      const reward = roundNice(Math.abs(local(s, def.profit)) * b.scale * 0.8);
      return {
        kind: 'grossauftrag',
        emoji: '📋',
        title: 'Großauftrag',
        text: `${b.emoji} ${b.name}: Ein Großkunde will einen riesigen Auftrag vergeben. Bringt ${formatMoney(reward, s)}, wenn alles klappt. Wenn nicht, ist der Ruf angekratzt.`,
        options: [
          { label: '💪 Annehmen', chance, hint: 'Chance, dass ihr es schafft (hängt an der Qualität)' },
          { label: '🙅 Ablehnen' },
        ],
        defaultIndex: 1,
        data: { chance, reward },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const b = currentBusiness(s);
      if (!b || i === 1) return '🙅 Du lehnst ab. Lieber klein und gut.';
      if (rng.chance(Number(p.data.chance) / 100)) {
        s.character.money += Number(p.data.reward);
        b.quality = clamp(b.quality + 5, 0, 100);
        addStat(s, 'happiness', 5);
        return `🎉 Auftrag geschafft! ${formatMoney(Number(p.data.reward), s)} mehr in der Kasse.`;
      }
      b.quality = clamp(b.quality - 15, 0, 100);
      addStat(s, 'happiness', -5);
      return '😬 Der Auftrag geht schief. Der Kunde schimpft überall über euch.';
    },
  },
  {
    kind: 'bewertung',
    cooldown: 4,
    weight: (s) => {
      const b = currentBusiness(s);
      return b && ['cafe', 'restaurant', 'foodtruck', 'onlineshop'].includes(b.id) ? 1.2 : 0;
    },
    make: (s) => {
      const b = currentBusiness(s)!;
      return {
        kind: 'bewertung',
        emoji: '⭐',
        title: 'Ein-Stern-Bewertung',
        text: `${b.emoji} Jemand schreibt über ${b.name}: „Schlimmster Laden der Stadt. ${b.id === 'onlineshop' ? 'Paket kam zerdrückt an.' : 'Kaffee kalt, Bedienung frech.'}“ Die Bewertung geht viral.`,
        options: [
          { label: '😊 Freundlich antworten', chance: 75, hint: 'Chance, dass es gut ankommt' },
          { label: '😤 Zurückschießen', chance: 25, hint: 'Chance, dass das Internet auf deiner Seite ist' },
          { label: '🙈 Ignorieren' },
        ],
        defaultIndex: 2,
        data: {},
      };
    },
    resolve: (s, _c, rng, _p, i) => {
      const b = currentBusiness(s);
      if (!b) return '';
      if (i === 2) {
        b.quality = clamp(b.quality - 4, 0, 100);
        return '🙈 Du ignorierst es. Ein paar Kunden bleiben weg.';
      }
      const ok = rng.chance(i === 0 ? 0.75 : 0.25);
      b.quality = clamp(b.quality + (ok ? (i === 0 ? 4 : 10) : i === 0 ? -2 : -12), 0, 100);
      if (i === 1 && ok) return '😤 Deine bissige Antwort wird zum Meme. Plötzlich kommen alle, um den frechen Laden zu sehen!';
      if (i === 1) return '😤 Shitstorm. Das ging nach hinten los.';
      return ok ? '😊 Deine Antwort kommt super an. Neue Stammkunden!' : '😊 Hat leider niemanden interessiert.';
    },
  },
  {
    kind: 'uebernahme',
    cooldown: 3,
    weight: (s) => ((currentBusiness(s)?.traction ?? 0) >= 50 ? 3 : 0),
    make: (s, _c, rng) => {
      const b = currentBusiness(s)!;
      const price = roundNice(b.invested * ((b.traction ?? 50) / 10) * (0.7 + rng.next() * 0.8));
      return {
        kind: 'uebernahme',
        emoji: '🏢',
        title: 'Übernahmeangebot',
        text: `Ein großer Konzern will ${b.name} kaufen und bietet ${formatMoney(price, s)}. Du könntest auch weitermachen und auf mehr hoffen.`,
        options: [
          { label: '🤝 Verkaufen' },
          { label: '🚀 Weitermachen', chance: percent(clamp(((b.traction ?? 50) - 20) / 100, 0.15, 0.8)), hint: 'Chance, dass die Firma weiter wächst' },
        ],
        defaultIndex: 1,
        data: { price },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const b = currentBusiness(s);
      if (!b) return '';
      if (i === 0) {
        const price = Number(p.data.price);
        const tax = Math.round(Math.max(0, price - b.invested) * 0.25);
        s.character.money += price - tax;
        (life(s) as { business?: Business | null }).business = null;
        addStat(s, 'happiness', 12);
        if (price >= local(s, 1_000_000)) setFlag(s, 'firmaVerkauftMillion', true);
        return `🏢 Exit! ${b.name} gehört jetzt dem Konzern. Nach Steuern bleiben dir ${formatMoney(price - tax, s)}.`;
      }
      const ok = rng.chance(((b.traction ?? 50) - 20) / 100);
      b.traction = clamp((b.traction ?? 50) + (ok ? 12 : -20), 0, 100);
      return ok ? '🚀 Du machst weiter, und die Zahlen geben dir recht.' : '📉 Kurz nach deiner Absage verliert ihr den größten Kunden.';
    },
  },
];

/** Offene Geld-Entscheidung, falls es eine gibt. */
export function marketPrompt(state: GameState): MarketPrompt | null {
  return (state.extra.life as { market?: { prompt: MarketPrompt | null } } | undefined)?.market?.prompt ?? null;
}

/** Im Jahreslauf: alte Entscheidung mit Standard auflösen, fällige Auszahlungen, neue Entscheidung würfeln. */
export function yearPrompts(state: GameState, content: LifeContent, rng: Rng, age: number) {
  const m = market(state);
  if (m.prompt) applyPrompt(state, content, rng, m.prompt.defaultIndex);

  for (const p of m.pending.filter((x) => x.atAge <= age)) {
    state.character.money += p.amount;
    const text = p.amount === 0 && p.lossText ? p.lossText : p.text.replace('{money}', formatMoney(Math.abs(p.amount), state));
    log(state, text, age);
    if (p.amount > 0) addStat(state, 'happiness', 6);
  }
  m.pending = m.pending.filter((x) => x.atAge > age);

  if (age < 18 || hasFlag(state, 'inHaft') || !state.character.alive) return;
  const ages = (m.promptAges ??= {});
  const ready = PROMPTS.filter((p) => age - (ages[p.kind] ?? -99) >= p.cooldown);
  const weights = ready.map((p) => p.weight(state, content));
  const forced = weights.findIndex((w) => w >= 1000);
  if (forced < 0 && !rng.chance(0.4)) return;
  const idx = forced >= 0 ? forced : rng.weightedIndex(weights);
  if (idx < 0) return;
  const def = ready[idx];
  ages[def.kind] = age;
  m.prompt = def.make(state, content, rng);
}

function applyPrompt(state: GameState, content: LifeContent, rng: Rng, index: number): string {
  const m = market(state);
  const p = m.prompt;
  if (!p) throw new Error('Gerade steht keine Geld-Entscheidung an.');
  const def = PROMPTS.find((d) => d.kind === p.kind);
  m.prompt = null;
  if (!def || index < 0 || index >= p.options.length) return '';
  const text = def.resolve(state, content, rng, p, index);
  if (text) log(state, text);
  return text;
}

/** Spieler beantwortet die offene Geld-Entscheidung. */
export function answerMarketPrompt(state: GameState, content: LifeContent, index: number) {
  const next = clone(state);
  const text = withRng(next, (rng) => applyPrompt(next, content, rng, index));
  return { state: next, success: true, text };
}

/** Für Tests: eine bestimmte Entscheidung erzwingen. */
export function forcePrompt(state: GameState, content: LifeContent, kind: string): GameState {
  const next = clone(state);
  const def = PROMPTS.find((d) => d.kind === kind);
  if (!def) throw new Error(`Unbekannte Entscheidung "${kind}".`);
  withRng(next, (rng) => {
    market(next).prompt = def.make(next, content, rng);
  });
  return next;
}

export const PROMPT_KINDS = PROMPTS.map((p) => p.kind);

