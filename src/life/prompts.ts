import { pickPool, type GameState, type Rng } from '../core';
import { buyInto, investmentDef, sellFrom, assets } from './assets';
import { assetOdds, market } from './market';
import { living } from './people';
import type { LifeContent } from './types';
import { addStat, clone, formatMoney, hasFlag, life, log, setFlag, withRng } from './util';
import { world } from './world';
import { advisorTier } from './hooks';
import { tr } from '../i18n';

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

/** Wirkungen, um die es in einem Moment eigentlich geht (verkaufen, annehmen, wechseln …). Je eine Antwort damit bleibt wählbar. */
const TURNS = ['take', 'takeFunds', 'scene', 'resign', 'switchParty', 'exit', 'sellStake', 'sellToTenant', 'evict', 'upgradeTeam', 'double', 'surrender', 'gainOffer', 'unlockBlackMarket', 'returnPiece', 'sequel', 'streaming', 'treasure', 'next', 'close', 'management', 'endDeal'];

/**
 * Sichtbare Antworten eines Moments aus seinem Pool: Die Standardantwort und Antworten mit Berater stehen immer da,
 * der Rest wechselt sich ab. open = gerade mögliche Stellen, das Ergebnis gehört als data.idx in den Prompt.
 */
export function pickOptions(state: GameState, key: string, options: readonly object[], open: readonly number[], defaultIndex: number): number[] {
  return pickPool(state, `m:${key}`, open.map((i) => {
    const o = options[i] as { adv?: unknown; ok?: object };
    const fx = o.ok ?? o;
    return { i, fest: i === defaultIndex || !!o.adv, zweig: TURNS.find((t) => t in fx) };
  }));
}

/** Stelle im Pool zu einer sichtbaren Antwort. Ältere Spielstände ohne idx zeigen den Pool noch unverändert. */
export function poolIndex(p: MarketPrompt, index: number): number {
  if (p.data.idx === undefined) return index;
  return String(p.data.idx).split(',').filter(Boolean).map(Number)[index] ?? -1;
}

/** Sichtbare Stelle einer Antwort aus dem Pool, -1 wenn sie gerade nicht dasteht (Gegenstück zu poolIndex). */
export function visibleIndex(p: MarketPrompt, i: number): number {
  return p.data.idx === undefined ? i : String(p.data.idx).split(',').indexOf(String(i));
}

/** Zusatzantworten für fest programmierte Fenster. fenster.ts meldet sich an, weil es selbst die Ereignis-Wirkungen braucht (Kreisimport). */
interface WindowPools {
  widen: (state: GameState, p: MarketPrompt) => void;
  settle: (state: GameState, content: LifeContent, rng: Rng, p: MarketPrompt, index: number, original: (index: number) => string) => string;
}
let pools: WindowPools | undefined;
export function registerWindowPools(x: WindowPools) {
  pools = x;
}
/** Frisches Fenster um Antworten aus prompts.json erweitern (verändert p). */
export const widenWindow: WindowPools['widen'] = (state, p) => pools?.widen(state, p);
/** Sichtbare Antwort auflösen: ursprüngliche über original, zusätzliche über ihre Wirkungen. */
export const settleWindow: WindowPools['settle'] = (state, content, rng, p, index, original) => (pools ? pools.settle(state, content, rng, p, index, original) : original(index));

interface PromptDef {
  kind: string;
  /** Mindestabstand in Jahren zwischen zwei gleichen Entscheidungen. */
  cooldown: number;
  /** Höchstzahl im Leben (Standard MAX_PROMPT_REPEATS, 0 = unbegrenzt). */
  maxTimes?: number;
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

/** Bei jedem Mal ein anderer Einstieg, ohne den Zufall zu verschieben (alte Seeds bleiben gleich). */
const anders = (s: GameState, kind: string, texte: readonly string[]) => texte[(Math.abs(Math.trunc(s.seed)) + (market(s).promptCounts?.[kind] ?? 0)) % texte.length];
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
    maxTimes: 0,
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
        title: tr`Börsencrash`,
        text: `${anders(s, 'crash', [
          tr`Die Kurse stürzen ab.`,
          tr`Im Radio sagt jemand dreimal hintereinander „historisch“.`,
          tr`Alle Kurven zeigen nach unten. Im Fernsehen lockert jemand live seine Krawatte.`,
          tr`Die Börsen-App begrüßt dich heute mit „Bitte setzen“.`,
          tr`In der Kaffeeküche ist es ganz still. Alle schauen auf ihr Handy, und alle Handys sind rot.`,
        ])} ${tr`Dein Depot ist ${formatMoney(value, s)} wert${invested > 0 ? `, ${diff >= 0 ? 'noch ' + diff + tr` % im Plus` : Math.abs(diff) + tr` % unter dem, was du eingezahlt hast`}` : ''}. Was tust du?`}`,
        options: [
          { label: tr`😱 Alles verkaufen`, hint: tr`Sichert den Rest. Verluste sind dann endgültig.` },
          { label: tr`🧘 Durchhalten`, hint: tr`Nach einem Crash folgt zu 70 % eine Erholung, oft in 2 bis 5 Jahren.` },
          ...(buy > 0 ? [{ label: tr`🛒 Nachkaufen für ${formatMoney(buy, s)}`, hint: tr`Billig einsteigen, wenn alle verkaufen.` }] : []),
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
        return tr`😱 Panikverkauf: ${formatMoney(payout, s)} zurück aufs Konto. Endlich wieder ruhig schlafen.`;
      }
      if (i === 1) {
        addStat(s, 'happiness', -2);
        return tr`🧘 Du schaust nicht mehr ins Depot und wartest ab.`;
      }
      const buy = Math.min(Number(p.data.buy), Math.max(0, s.character.money));
      buyInto(s, investmentDef(c, 'etf')!, buy);
      return tr`🛒 Du kaufst für ${formatMoney(buy, s)} Welt-ETF zum Schnäppchenpreis.`;
    },
  },
  {
    kind: 'hype',
    cooldown: 10,
    weight: (s) => (market(s).phase === 'boom' && s.character.money > local(s, 2000) ? 3 : s.character.money > local(s, 2000) ? 0.4 : 0),
    make: (s, c, rng) => {
      const small = roundNice(s.character.money * 0.05);
      const big = roundNice(s.character.money * 0.3);
      const odds = assetOdds(investmentDef(c, 'memecoin')!);
      return {
        kind: 'hype',
        emoji: '🐸',
        title: tr`Krypto-Hype`,
        text: rng.pick([
          tr`Alle reden von der Froschmünze. Sie hat sich diesen Monat verzehnfacht, und in deinem Gruppenchat posten alle Raketen-Emojis.`,
          tr`Dein Nachbar fährt plötzlich einen Sportwagen. Sein Geheimnis: die Froschmünze. Jetzt willst du auch?`,
          tr`Im Fernsehen erklärt ein Teenager mit Sonnenbrille, warum die Froschmünze „das neue Gold“ ist. Der Kurs steht auf Rekord.`,
          tr`Bei der Familienfeier redet sogar deine Tante von der Froschmünze. Ein schlechtes Zeichen, oder ein gutes?`,
          tr`Die Froschmünze hat ein eigenes Maskottchen und ein Werbebanner im Fußballstadion. Alle kaufen.`,
        ]),
        options: [
          { label: tr`🚀 Groß einsteigen (${formatMoney(big, s)})`, chance: odds.gain1, hint: tr`Chance, nach einem Jahr im Plus zu sein` },
          { label: tr`🤏 Nur ein bisschen (${formatMoney(small, s)})`, chance: odds.gain1, hint: tr`Chance, nach einem Jahr im Plus zu sein` },
          { label: tr`🙅 Finger weg` },
        ],
        defaultIndex: 2,
        data: { small, big },
      };
    },
    resolve: (s, c, _rng, p, i) => {
      if (i === 2) return tr`🙅 Du lässt die Froschmünze links liegen.`;
      const amount = Math.min(Number(i === 0 ? p.data.big : p.data.small), Math.max(0, s.character.money));
      buyInto(s, investmentDef(c, 'memecoin')!, amount);
      addStat(s, 'happiness', 2);
      return tr`🐸 Du kaufst Froschmünzen für ${formatMoney(amount, s)}. To the moon?`;
    },
  },
  {
    kind: 'tipp',
    cooldown: 10,
    weight: (s) => (life(s).job && s.character.money > local(s, 3000) ? 1.5 : 0),
    make: (s, c, rng) => {
      const stocks = c.assets.investments.filter((i) => i.kind === 'stock');
      const stock = rng.pick(stocks);
      const amount = roundNice(Math.min(s.character.money * 0.2, local(s, 8000)));
      return {
        kind: 'tipp',
        emoji: '🤫',
        title: tr`Heißer Tipp`,
        text: rng.pick([
          tr`Ein Kollege flüstert dir in der Kaffeeküche zu: „${stock.emoji} ${stock.name} wird bald übernommen. Kauf jetzt!“`,
          tr`Dein Friseur schwört beim Nachschneiden: „${stock.emoji} ${stock.name} bringt nächsten Monat ein Wunderprodukt raus. Ich bin voll drin.“`,
          tr`Beim Grillen erzählt dir ein Bekannter, sein Schwager arbeite bei ${stock.emoji} ${stock.name}. „Da kommt was Großes. Glaub mir.“`,
          tr`In einem Internetforum schreibt jemand in Großbuchstaben: „${stock.emoji} ${stock.name} VERDOPPELT SICH BIS FREITAG!!!“`,
          tr`Der Taxifahrer dreht sich um: „Wissen Sie, was ich kaufen würde? ${stock.emoji} ${stock.name}. Sagt mein Bauchgefühl.“`,
        ]),
        options: [
          { label: tr`💸 Voll rein (${formatMoney(amount, s)})`, chance: 35, hint: tr`Chance, dass der Tipp stimmt` },
          { label: tr`🤏 Ein bisschen (${formatMoney(roundNice(amount / 4), s)})`, chance: 35, hint: tr`Chance, dass der Tipp stimmt` },
          { label: tr`🙉 Ignorieren` },
        ],
        defaultIndex: 2,
        data: { stock: stock.id, amount },
      };
    },
    resolve: (s, c, rng, p, i) => {
      if (i === 2) return tr`🙉 Du ignorierst den Tipp. Kaffeeküchen-Gerüchte sind dir zu heiß.`;
      const def = investmentDef(c, String(p.data.stock))!;
      const amount = Math.min(i === 0 ? Number(p.data.amount) : roundNice(Number(p.data.amount) / 4), Math.max(0, s.character.money));
      buyInto(s, def, amount);
      const h = assets(s).investments.find((x) => x.id === def.id)!;
      const before = h.value;
      if (rng.chance(0.35)) {
        h.value = Math.round(h.value * (1 + rng.int(40, 110) / 100));
        addStat(s, 'happiness', 4);
        return tr`🤑 Der Tipp stimmte! ${def.name} springt nach oben. Deine Aktien sind jetzt ${formatMoney(h.value, s)} wert.`;
      }
      h.value = Math.round(h.value * (1 - rng.int(15, 50) / 100));
      addStat(s, 'happiness', -3);
      return tr`📉 Nichts dran. ${def.name} fällt, aus ${formatMoney(before, s)} werden ${formatMoney(h.value, s)}.`;
    },
  },
  {
    kind: 'startup_freund',
    cooldown: 8,
    weight: (s) => (s.character.age >= 22 && s.character.age <= 65 && s.character.money > local(s, 10000) && living(s, 'freund').length > 0 ? 1 : 0),
    make: (s, _c, rng) => {
      const name = friendName(s, rng) ?? tr`Ein Freund`;
      const amount = roundNice(Math.min(s.character.money * 0.25, local(s, rng.pick([5000, 10000, 25000]))));
      return {
        kind: 'startup_freund',
        emoji: '🦄',
        title: tr`Startup-Beteiligung`,
        text: tr`${name} gründet ein Startup (${rng.pick([
          tr`eine App für Hundesitter`,
          tr`Insektenburger`,
          tr`KI für Steuererklärungen`,
          tr`Mietroller für Senioren`,
          tr`ein Brettspiel-Café-Franchise`,
          tr`einzelne Socken im Abo`,
          tr`eine Partnerbörse für Zimmerpflanzen`,
          tr`leise Laubbläser`,
          tr`ein Hotel für Koffer`,
          tr`einen Wecker, der sich entschuldigt`,
          tr`Eintopf aus dem Automaten`,
          tr`Leihgroßeltern auf Abruf`,
          tr`Regenschirme mit Heizung`,
          tr`eine Schule für unhöfliche Papageien`,
        ])}) und sucht Geldgeber. ${formatMoney(amount, s)} für einen kleinen Anteil?`,
        options: [
          { label: tr`🤝 Einsteigen (${formatMoney(amount, s)})`, chance: 25, hint: tr`Chance auf Gewinn, sonst ist das Geld weg` },
          { label: tr`🤏 Mit der Hälfte`, chance: 25, hint: tr`Chance auf Gewinn, sonst ist das Geld weg` },
          { label: tr`🙏 Absagen` },
        ],
        defaultIndex: 2,
        data: { name, amount },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const name = String(p.data.name);
      if (i === 2) return tr`🙏 Du sagst ${name} ab. Freundschaft und Geld trennt man besser.`;
      const amount = Math.min(i === 0 ? Number(p.data.amount) : roundNice(Number(p.data.amount) / 2), Math.max(0, s.character.money));
      s.character.money -= amount;
      const roll = rng.next();
      // 5 % großer Exit (10- bis 25-fach), 20 % ordentlicher Verkauf (1,2- bis 2,5-fach), sonst Totalverlust.
      // Erwartungswert etwa das 1,2-Fache: Business Angels verdienen im Schnitt wenig, aber mit großer Streuung.
      const mult = roll < 0.05 ? rng.int(10, 25) : roll < 0.25 ? rng.int(12, 25) / 10 : 0;
      market(s).pending.push({
        atAge: s.character.age + rng.int(3, 7),
        amount: Math.round(amount * mult),
        text: mult >= 10 ? tr`🦄 Das Startup von ${name} wird für viel Geld gekauft! Dein Anteil bringt {money}.` : tr`🦄 Das Startup von ${name} läuft ordentlich. Du verkaufst deinen Anteil für {money}.`,
        lossText: tr`🪦 Das Startup von ${name} ist pleite. Deine ${formatMoney(amount, s)} sind weg.`,
      });
      return tr`🤝 Du steigst bei ${name} ein. In ein paar Jahren weißt du mehr.`;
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
        title: tr`Termin bei der Bank`,
        text: anders(s, 'berater', [
          tr`Dein Bankberater empfiehlt den Fonds „Sicher & Plus Premium“: ${formatMoney(amount, s)}, 5 % Ausgabeaufschlag und 2 % Gebühren im Jahr. „Ein Topprodukt!“`,
          tr`Dein Bankberater hat Kekse hingestellt. Das ist nie ein gutes Zeichen. Es geht um den Fonds „Zukunft Gold Exklusiv“: ${formatMoney(amount, s)}, 5 % Ausgabeaufschlag und 2 % Gebühren im Jahr.`,
          tr`„Nur noch bis Freitag“, sagt dein Bankberater und schiebt dir den Fonds „Weltchancen Komfort“ über den Tisch: ${formatMoney(amount, s)}, 5 % Ausgabeaufschlag und 2 % Gebühren im Jahr.`,
          tr`Die Bank lädt dich zum „Vermögensgespräch“ ein. Es gibt Orangensaft und den Fonds „Ruhe & Rendite Plus“: ${formatMoney(amount, s)}, 5 % Ausgabeaufschlag und 2 % Gebühren im Jahr.`,
        ]),
        options: [
          { label: tr`✍️ Unterschreiben`, hint: tr`Kostet sofort 5 % und dauerhaft Rendite` },
          { label: tr`🌍 Lieber selbst einen ETF kaufen`, hint: tr`0,2 % Gebühr, gleiche Börse` },
          { label: tr`🚪 Nein danke` },
        ],
        defaultIndex: 2,
        data: { amount },
      };
    },
    resolve: (s, c, _rng, p, i) => {
      const amount = Math.min(Number(p.data.amount), Math.max(0, s.character.money));
      if (i === 2) return tr`🚪 Du gehst mit einem Kugelschreiber als Werbegeschenk nach Hause.`;
      const etf = investmentDef(c, 'etf')!;
      buyInto(s, etf, amount);
      if (i === 1) return tr`🌍 Du kaufst den ETF selbst für ${formatMoney(amount, s)}. Der Berater ist etwas beleidigt.`;
      const h = assets(s).investments.find((x) => x.id === 'etf')!;
      const fee = Math.round(amount * 0.05);
      h.value -= fee;
      setFlag(s, 'teurerFonds', true);
      return tr`✍️ Unterschrieben. ${formatMoney(fee, s)} Ausgabeaufschlag sind sofort weg, die Bank freut sich.`;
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
        title: tr`Kaufangebot`,
        text: anders(s, 'kaufangebot_haus', [
          tr`Jemand will unbedingt dein ${home.name} kaufen und bietet ${formatMoney(price, s)}. Das sind ${pct} % über dem Schätzwert, ohne Makler.`,
          tr`Vor der Tür steht ein Paar mit leuchtenden Augen. Für dein ${home.name} bietet es ${formatMoney(price, s)}, das sind ${pct} % über dem Schätzwert.`,
          tr`In deinem Briefkasten liegt ein handgeschriebener Brief: ${formatMoney(price, s)} für dein ${home.name}. Das sind ${pct} % mehr, als es geschätzt wird. Unten ist ein kleines Haus gemalt.`,
          tr`Seit Tagen fotografiert jemand dein ${home.name}. Heute klingelt es endlich: „${formatMoney(price, s)}, sofort.“ Das sind ${pct} % über dem Schätzwert.`,
        ]),
        options: [{ label: tr`🤝 Verkaufen` }, { label: tr`🏡 Behalten` }],
        defaultIndex: 1,
        data: { uid: home.uid, price, haus: home.name },
      };
    },
    resolve: (s, _c, _rng, p, i) => {
      if (i === 1) return tr`🏡 Du behältst dein Zuhause.`;
      const a = assets(s);
      const home = a.homes.find((h) => h.uid === p.data.uid);
      if (!home) return tr`Das Angebot hat sich erledigt.`;
      a.homes = a.homes.filter((h) => h !== home);
      s.character.money += Number(p.data.price) - home.debt;
      return tr`🤝 Verkauft für ${formatMoney(Number(p.data.price), s)}.`;
    },
  },
  {
    kind: 'mieter',
    cooldown: 6,
    weight: (s) => (assets(s).homes.some((h) => h.rentIncome > 0) ? 1 : 0),
    make: (s) => {
      const home = assets(s).homes.find((h) => h.rentIncome > 0)!;
      // Anwalt oder Makler unter Vertrag: kein Extra-Honorar, bessere Chance.
      const hired = Math.max(advisorTier(s, 'anwalt'), advisorTier(s, 'makler'));
      const lawyer = hired > 0 ? 0 : local(s, 3000);
      const lawChance = 70 + 8 * hired;
      return {
        kind: 'mieter',
        emoji: '🏚️',
        title: tr`Ärger mit Mietern`,
        text: anders(s, 'mieter', [
          tr`Die Mieter in deinem ${home.name} zahlen seit Monaten nicht. Es fehlen ${formatMoney(home.rentIncome, s)}.`,
          tr`Von den Mietern in deinem ${home.name} kommen nur noch Ausreden, aber keine Miete. Es fehlen ${formatMoney(home.rentIncome, s)}. Die beste Ausrede war ein Schwan.`,
          tr`Auf dem Mietkonto für dein ${home.name} ist es sehr still geworden. Es fehlen ${formatMoney(home.rentIncome, s)}. Die neue Musikanlage der Mieter ist dagegen nicht still.`,
        ]),
        options: [
          hired > 0
            ? { label: tr`⚖️ Deinen Berater einschalten (im Honorar)`, chance: lawChance, hint: tr`Chance, das Geld zurückzubekommen` }
            : { label: tr`⚖️ Anwalt einschalten (${formatMoney(lawyer, s)})`, chance: lawChance, hint: tr`Chance, das Geld zurückzubekommen` },
          { label: tr`☕ Persönlich reden`, chance: 40, hint: tr`Chance auf eine Einigung` },
          { label: tr`🤷 Abschreiben` },
        ],
        defaultIndex: 2,
        data: { rent: home.rentIncome, lawyer, lawChance, haus: home.name, ...(hired > 0 ? { rat: 0 } : {}) },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const rent = Number(p.data.rent);
      s.character.money -= rent;
      if (i === 0) {
        s.character.money -= Number(p.data.lawyer);
        if (rng.chance(Number(p.data.lawChance ?? 70) / 100)) {
          s.character.money += rent;
          return tr`⚖️ Gewonnen. Die Mieter zahlen nach, ${formatMoney(rent, s)} sind zurück.`;
        }
        return tr`⚖️ Verloren. Die Mieter sind über alle Berge, der Anwalt will trotzdem sein Geld.`;
      }
      if (i === 1) {
        if (rng.chance(0.4)) {
          s.character.money += Math.round(rent * 0.8);
          addStat(s, 'happiness', 2);
          return tr`☕ Ein gutes Gespräch. Sie zahlen in Raten ab.`;
        }
        addStat(s, 'happiness', -3);
        return tr`☕ Sie knallen dir die Tür vor der Nase zu.`;
      }
      addStat(s, 'happiness', -2);
      return tr`🤷 Du schreibst ${formatMoney(rent, s)} ab und suchst neue Mieter.`;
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
        title: tr`Sanierung fällig`,
        text: tr`Im ${home.name} ist ${rng.pick([
          tr`das Dach undicht`,
          tr`die Heizung kaputt`,
          tr`Schimmel im Keller`,
          tr`die Elektrik uralt`,
          tr`ein Rohr geplatzt`,
          tr`der Balkon morsch`,
          tr`der Fußboden so schief, dass Äpfel rollen`,
          tr`eine Wand feucht und niemand weiß, warum`,
        ])}. Die Reparatur kostet ${formatMoney(cost, s)}.`,
        options: [
          { label: tr`🔨 Jetzt sanieren`, hint: tr`Steigert auch den Wert etwas` },
          { label: tr`⏳ Aufschieben`, chance: 40, hint: tr`Chance, dass es noch lange hält. Sonst wird es doppelt so teuer.` },
        ],
        defaultIndex: 1,
        data: { uid: home.uid, cost, haus: home.name },
      };
    },
    resolve: (s, _c, rng, p, i) => {
      const cost = Number(p.data.cost);
      const home = assets(s).homes.find((h) => h.uid === p.data.uid);
      if (i === 0) {
        s.character.money -= cost;
        if (home) {
          home.value += Math.round(cost * 0.7);
          home.condition = Math.min(100, (home.condition ?? 70) + 12);
        }
        return tr`🔨 Saniert für ${formatMoney(cost, s)}. Fühlt sich gut an.`;
      }
      if (!rng.chance(0.4)) {
        market(s).pending.push({ atAge: s.character.age + rng.int(1, 3), amount: -cost * 2, text: tr`🛠️ Der aufgeschobene Schaden wird schlimmer. Die Reparatur kostet jetzt {money}.` });
      }
      return tr`⏳ Wird schon noch halten.`;
    },
  },
];

/** Weitere Geld-Entscheidungen aus anderen Modulen (z. B. Steuerprüfung, Klage in advisors.ts). */
export function registerPrompt(def: PromptDef) {
  if (!PROMPTS.some((p) => p.kind === def.kind)) PROMPTS.push(def);
}
export type { PromptDef };

type AdviceFn = (state: GameState, content: LifeContent, p: MarketPrompt) => void;
const adviceFns: AdviceFn[] = [];
/** Nach dem Erzeugen einer Entscheidung: Berater dürfen Hinweise ergänzen (verändert p direkt). */
export function registerPromptAdvice(fn: AdviceFn) {
  adviceFns.push(fn);
}

/** Offene Geld-Entscheidung, falls es eine gibt. */
export function marketPrompt(state: GameState): MarketPrompt | null {
  return (state.extra.life as { market?: { prompt: MarketPrompt | null } } | undefined)?.market?.prompt ?? null;
}

/** Faktor je bereits erlebter gleicher Geld-Entscheidung. */
export const PROMPT_REPEAT_DAMPING = 0.3;
/** So oft kommt dieselbe Geld-Entscheidung höchstens in einem Leben. */
export const MAX_PROMPT_REPEATS = 3;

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
  const counts = (m.promptCounts ??= {});
  // Jede Entscheidung höchstens MAX_PROMPT_REPEATS-mal im Leben (Pflicht-Momente wie der Crash ausgenommen).
  const ready = PROMPTS.filter((p) => age - (ages[p.kind] ?? -99) >= p.cooldown && (p.maxTimes === 0 || (counts[p.kind] ?? 0) < (p.maxTimes ?? MAX_PROMPT_REPEATS)));
  // Wiederholungsschutz: jede schon erlebte gleiche Entscheidung senkt das Gewicht deutlich.
  const weights = ready.map((p) => {
    const w = p.weight(state, content);
    return w >= 1000 ? w : w * Math.pow(PROMPT_REPEAT_DAMPING, counts[p.kind] ?? (ages[p.kind] !== undefined ? 1 : 0));
  });
  const forced = weights.findIndex((w) => w >= 1000);
  if (forced < 0 && !rng.chance(0.4)) return;
  const idx = forced >= 0 ? forced : rng.weightedIndex(weights);
  if (idx < 0) return;
  const def = ready[idx];
  ages[def.kind] = age;
  counts[def.kind] = (counts[def.kind] ?? 0) + 1;
  m.prompt = def.make(state, content, rng);
  for (const fn of adviceFns) fn(state, content, m.prompt);
  widenWindow(state, m.prompt);
}

function applyPrompt(state: GameState, content: LifeContent, rng: Rng, index: number): string {
  const m = market(state);
  const p = m.prompt;
  if (!p) throw new Error('Gerade steht keine Geld-Entscheidung an.');
  const def = PROMPTS.find((d) => d.kind === p.kind);
  m.prompt = null;
  if (!def || index < 0 || index >= p.options.length) return '';
  const text = settleWindow(state, content, rng, p, index, (i) => def.resolve(state, content, rng, p, i));
  if (text) log(state, text);
  return text;
}

/** Spieler beantwortet die offene Geld-Entscheidung. */
export function answerMarketPrompt(state: GameState, content: LifeContent, index: number) {
  const next = clone(state);
  const text = withRng(next, (rng) => applyPrompt(next, content, rng, index));
  return { state: next, success: true, text };
}

/** Für Tests: eine bestimmte Entscheidung erzwingen. Mit pool auch die Zusatzantworten, sonst nur die festen in fester Reihenfolge. */
export function forcePrompt(state: GameState, content: LifeContent, kind: string, pool = false): GameState {
  const next = clone(state);
  const def = PROMPTS.find((d) => d.kind === kind);
  if (!def) throw new Error(`Unbekannte Entscheidung "${kind}".`);
  withRng(next, (rng) => {
    market(next).prompt = def.make(next, content, rng);
    for (const fn of adviceFns) fn(next, content, market(next).prompt!);
    if (pool) widenWindow(next, market(next).prompt!);
  });
  return next;
}

export const PROMPT_KINDS = PROMPTS.map((p) => p.kind);

