import type { GameState, Rng } from '../core';
import { registerMetric } from '../meta/registry';
import { registerFameSource, registerHeirHook, registerMoveHook, registerTaxRelief, registerTextWords, registerYearHook } from './hooks';
import { personById } from './people';
import { payProject, registerProjectKind, spend, type ProjectMomentDef } from './projects';
import { gauss } from './random';
import { registerLifeCondition, registerLifeEffect } from './rules';
import {
  bewerberDef, eigenesWirkung, eur, gebietOf, gesetzText, imAmt, minister, nachbarDef, neueGaeste, peekStaat, STAAT, STAAT_MIN_AGE, staatAlt, staatChronik, staatHaus, staatNamen, staatOdds, staatsAmt, staatVorschau,
  sturzRisiko, umfrage, UNO_AB, zahl, ALLE_STAATEN, type Nachbar, type StaatData, type StaatEnde,
} from './staat';
import { beendeStaat, gastFx, gruendeAusVersehen, holeZurueck, kraenke, setzeForm, wendeAn } from './staat-aktionen';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, formatMoney, hasFlag, life, log, setFlag } from './util';
import { tr } from '../i18n';

/*
 * Eigener Staat, Jahreslauf und Anmeldungen: Einwohner, Kasse, Nachbarn, Wahlen, Umsturz, Krieg, Erbe, Bedingungen und Erfolge.
 * Krisen (Wahl, Blockade, Krieg, Umsturz, erste Anerkennung, UNO) stehen in faellig und kommen über due sicher dran.
 */

const cap = (v: number) => clamp(v, 0, 100);
const rund = (v: number) => Math.round(v * 10) / 10;

/** Zahlung aus der Staatskasse. Fehlt etwas, geht Erspartes drauf, aber nie ins Minus. false = der Staat ist pleite. */
function ausKasse(state: GameState, st: StaatData, betrag: number): boolean {
  st.kasse -= Math.round(betrag);
  if (st.kasse >= 0) return true;
  const fehlt = -st.kasse;
  const selbst = Math.min(Math.max(0, state.character.money), fehlt);
  if (selbst > 0) spend(state, 'staat', selbst, true);
  st.kasse = 0;
  return selbst >= fehlt;
}

function nachbarJahr(st: StaatData, plus: number, rng: Rng, news: string[]) {
  for (const n of st.nb) {
    const d = nachbarDef(n.id);
    const gern = d.mag.filter((g) => st.laws.includes(g)).length;
    const ungern = d.hasst.filter((g) => st.laws.includes(g)).length;
    n.rel = clamp(Math.round(n.rel * 0.92 + plus + gern * 4 - ungern * 5 + (n.handel ? 4 : 0) - d.laune * rng.next() * 9), -100, 100);
    const vorher = n.zoff;
    if (n.rel >= 0) n.zoff = Math.max(0, n.zoff - 1);
    else {
      const max = n.rel < -78 ? 4 : n.rel < -52 ? 3 : n.rel < -24 ? 2 : 1;
      if (n.zoff < max && rng.chance(0.15 + d.laune * 0.5)) n.zoff += 1;
      else if (n.zoff > max) n.zoff -= 1;
    }
    if (n.zoff >= 2) delete n.handel;
    if (n.zoff > vorher) {
      news.push(
        [
          '',
          tr`${d.name} ist beleidigt und grüßt eure Boote nicht mehr.`,
          tr`${d.name} boykottiert euch. Es kommen weniger Gäste.`,
          tr`${d.name} hat Schiffe vor euren Steg gelegt.`,
          tr`${d.name} erklärt euch den Krieg, per Einschreiben.`,
        ][n.zoff],
      );
      if (n.zoff === 3) st.faellig.push('blockade');
      if (n.zoff === 4) st.faellig.push('krieg');
    } else if (n.zoff === 4 && rng.chance(0.4)) st.faellig.push('krieg');
    else if (n.zoff < vorher && n.zoff === 0) news.push(tr`Mit ${d.name} ist alles wieder gut. ${d.warm}`);
  }
}

export function yearStaat(state: GameState, _content: LifeContent, rng: Rng, age: number) {
  const st = peekStaat(state);
  if (!st || !state.character.alive) return;
  const news: string[] = [];
  // Wer gestorben, verschwunden oder schwer beleidigt ist, verlässt das Kabinett.
  for (const m of STAAT.ministerien) {
    const key = st.cabinet[m.id];
    if (!key) continue;
    const wer = minister(state, st, m.id);
    if (!wer) delete st.cabinet[m.id];
    else if (wer.bond < 15) {
      delete st.cabinet[m.id];
      st.mood = cap(st.mood - 4);
      news.push(tr`${wer.name} tritt zurück und lässt den Schlüssel im Schloss stecken.`);
    } else if (rng.chance(0.5)) kraenke(state, key, 1);
  }
  const haft = hasFlag(state, 'inHaft');
  const v = staatVorschau(state, st, Math.exp(0.14 * gauss(rng)));
  const vorher = st.pop;
  st.pop = Math.max(1, st.pop + v.zuzug - v.wegzug);
  const plus = st.pop - vorher;
  st.mood = cap(Math.round(st.mood + (v.moodZiel - (haft ? 15 : 0) - st.mood) * 0.35));
  const kannte = Math.floor(st.recog);
  st.recog = clamp(rund(st.recog + v.recogPlus), 0, Math.max(st.recog, gebietOf(st).max));

  // Kasse und Gehalt
  if (v.lohn > 0 && !haft) payProject(state, 'staat', v.lohn);
  if (!ausKasse(state, st, -(v.saldo - (haft ? 0 : v.lohn)))) {
    st.mood = cap(st.mood - 12);
    st.recog = Math.max(0, st.recog - 2);
    news.push(tr`Der Staat ist pleite. Die Beamten nehmen die Bürostühle als Lohn mit.`);
    setFlag(state, 'staat_pleite', true);
  }

  nachbarJahr(st, v.relPlus, rng, news);
  st.heimat = clamp(Math.round(st.heimat * 0.93 + v.heimatPlus), -100, 100);

  // Was aus den Neuen vom Steg geworden ist
  for (const h of st.haken.filter((x) => age >= x.ab)) {
    const d = bewerberDef(h.id);
    st.haken = st.haken.filter((x) => x !== h);
    if (!rng.chance(d.haken.chance)) continue;
    const nb = rng.pick(st.nb);
    wendeAn(state, st, gastFx(st, d.haken.fx), nb);
    news.push(`${d.emoji} ${d.haken.text.replace(/\{name\}/g, h.name).replace(/\{nachbar\}/g, nachbarDef(nb.id).name)}`);
  }
  // Bilanz eines eigenen Gesetzes
  if (st.own.length) {
    const g = rng.pick(st.own);
    const n = Math.max(1, Math.round(eigenesWirkung(st, g).faelle * (0.6 + rng.next() * 0.8)));
    const f = STAAT.folge.find((x) => x.id === g.f)!;
    news.push(tr`📜 Paragraf ${g.nr}: ${f.bilanz.replace(/\{n\}/g, zahl(n))}`);
  }

  // Krisen vormerken
  if (st.form === 'republik' && age >= (st.nextWahl ?? age + 4)) {
    st.faellig.push('wahl');
    st.nextWahl = age + 4;
  }
  if (rng.chance(sturzRisiko(st))) st.faellig.unshift('umsturz');
  if (kannte < 1 && st.recog >= 1 && !hasFlag(state, 'staat_erkannt')) {
    st.faellig.push('anerkennung1');
    setFlag(state, 'staat_erkannt', true);
  }
  if (st.recog >= UNO_AB && !st.uno && !st.heuer.uno && !st.faellig.includes('uno')) st.faellig.push('uno');
  st.faellig = [...new Set(st.faellig)].slice(0, 4);

  st.steg = neueGaeste(state, st, rng);
  st.unruhe = Math.round(st.unruhe * 0.45);
  st.tourSchub = Math.abs(st.tourSchub) < 0.02 ? 0 : st.tourSchub * 0.6;
  st.ruhm = Math.round(st.ruhm * 0.75);
  st.heuer = {};
  st.years.push([age, st.pop, Math.floor(st.recog), v.saldo]);
  if (st.years.length > 80) st.years.shift();
  st.news = news.filter(Boolean).slice(0, 5);

  const glueck = [...STAAT.gesetze.filter((g) => st.laws.includes(g.id)), ...STAAT.bauten.filter((b) => st.builds[b.id])].reduce((s, x) => s + (x.glueck ?? 0), 0);
  addStat(state, 'happiness', clamp((st.mood >= 60 ? 1 : st.mood < 30 ? -2 : 0) + Math.min(3, glueck), -2, 3));
  if (st.pop >= 100) setFlag(state, 'staat_100', true);
  if (st.mood >= 90 && st.pop >= 20) setFlag(state, 'staat_paradies', true);
  log(state, tr`🚩 ${st.name}: ${zahl(st.pop)} Einwohner (${plus < 0 ? '−' : '+'}${zahl(Math.abs(plus))}), Stimmung ${st.mood}, anerkannt von ${Math.floor(st.recog)} Staaten, Kasse ${formatMoney(st.kasse, state)}.`, age);
  for (const t of st.news) log(state, t, age);
}

// ---------------------------------------------------------------------------
// Momente

const passtNb = (n: Nachbar, w: { minRel?: number; maxRel?: number; minZoff?: number }) => (w.minRel === undefined || n.rel >= w.minRel) && (w.maxRel === undefined || n.rel <= w.maxRel) && (w.minZoff === undefined || n.zoff >= w.minZoff);
const besetzt = (state: GameState, st: StaatData) => STAAT.ministerien.map((m) => ({ m, wer: minister(state, st, m.id) })).filter((x): x is { m: (typeof STAAT.ministerien)[number]; wer: NonNullable<ReturnType<typeof minister>> } => !!x.wer);

/** Grundbetrag für Momente: ein Viertel der Einnahmen, mindestens passend zum Gebiet. */
const grundbetrag = (state: GameState, st: StaatData) => Math.max(eur(state, { garten: 900, festung: 14_000, insel: 45_000 }[st.land] ?? 900), staatVorschau(state, st).einnahmen * 0.25);

function endeText(st: StaatData, ende: StaatEnde): string {
  return ende === 'gestuerzt'
    ? tr`${st.name} gehört dir nicht mehr${st.inselWert ? tr`, und die Insel auch nicht` : ''}. Im Boot liegt ein belegtes Brot für dich. Käse.`
    : ende === 'abgewaehlt'
      ? tr`Du übergibst den Schlüssel von ${st.name}. Er hat nie irgendwo gepasst.`
      : tr`${st.name} macht ohne dich weiter. Vielleicht rufen sie irgendwann an.`;
}

function verliere(state: GameState, st: StaatData, ende: StaatEnde): string {
  const text = endeText(st, ende);
  beendeStaat(state, ende);
  return text;
}

function momentFx(state: GameState, st: StaatData, key: string, v: unknown, rng: Rng, amount: number, data: Record<string, number | string>): string | void {
  const n = Number(v);
  const nb = st.nb.find((x) => x.id === data.nb);
  switch (key) {
    case 'mood': st.mood = cap(st.mood + n); return;
    case 'recog': st.recog = clamp(st.recog + n, 0, gebietOf(st).max); return;
    case 'kasse':
      if (!ausKasse(state, st, -n * amount)) st.mood = cap(st.mood - 5);
      return;
    case 'rel': if (nb) nb.rel = clamp(nb.rel + n, -100, 100); return;
    case 'alle': for (const x of st.nb) x.rel = clamp(x.rel + n, -100, 100); return;
    case 'zoff': if (nb) { nb.zoff = clamp(nb.zoff + n, 0, 4); if (nb.zoff >= 2) delete nb.handel; } return;
    case 'unruhe': st.unruhe = cap(st.unruhe + n); return;
    case 'fame': st.ruhm = clamp(st.ruhm + n, 0, 40); return;
    case 'tour': st.tourSchub = clamp(st.tourSchub + n, -0.6, 1.5); return;
    case 'leute': st.pop = Math.max(1, st.pop + n); return;
    case 'heimat': st.heimat = clamp(st.heimat + n, -100, 100); return;
    case 'bond': if (data.m1) kraenke(state, String(data.m1), n); return;
    case 'zweit': if (data.m2) kraenke(state, String(data.m2), n); return;
    case 'bondweg': if (data.vkey) kraenke(state, String(data.vkey), n); return;
    case 'minister': for (const [k, p] of Object.entries(st.cabinet)) if (p === data.m1) delete st.cabinet[k]; return;
    case 'tausch': {
      const a = Object.entries(st.cabinet).find(([, p]) => p === data.m1)?.[0];
      const b = Object.entries(st.cabinet).find(([, p]) => p === data.m2)?.[0];
      if (a && b) [st.cabinet[a], st.cabinet[b]] = [st.cabinet[b], st.cabinet[a]];
      return;
    }
    case 'weg':
      if (v === 'dieses') st.own = st.own.filter((g) => g.nr !== Number(data.nr));
      else if (st.own.length && (!st.laws.length || rng.chance(0.5))) st.own.pop();
      else st.laws.pop();
      return;
    case 'form': setzeForm(state, st, String(v)); return tr`Auf deinem Türschild steht jetzt: ${staatsAmt(state, st)}.`;
    case 'uno':
      st.uno = true;
      setFlag(state, 'staat_uno', true);
      return;
    case 'krieg': {
      if (!nb) return;
      const d = nachbarDef(nb.id);
      if (v === 'sieg') {
        const beute = eur(state, d.macht * 60_000 * (st.land === 'garten' ? 0.05 : 1));
        st.kasse += beute;
        st.siege += 1;
        st.mood = cap(st.mood + 12);
        st.recog = clamp(st.recog + 3, 0, gebietOf(st).max);
        nb.zoff = 1;
        nb.rel = -20;
        setFlag(state, 'staat_sieg', true);
        return tr`${d.name} zahlt ${formatMoney(beute, state)} und entschuldigt sich bei der Ziege.`;
      }
      if (v === 'remis') {
        nb.zoff = 1;
        nb.rel = Math.max(nb.rel, -15);
        return tr`Es ist Frieden mit ${d.name}. Beide Seiten haben gewonnen, sagen beide Seiten.`;
      }
      nb.zoff = 1;
      nb.rel = -10;
      st.pop = Math.max(1, Math.round(st.pop * 0.8));
      st.mood = cap(st.mood - 14);
      st.recog = Math.max(0, st.recog - 4);
      const steht = STAAT.bauten.filter((b) => st.builds[b.id]);
      const weg = steht.length ? rng.pick(steht) : null;
      if (weg && --st.builds[weg.id] <= 0) delete st.builds[weg.id];
      setFlag(state, 'staat_niederlage', true);
      return weg ? tr`${d.name} nimmt als Andenken mit: ${weg.name}. Und ein paar Leute, die mitwollten.` : tr`${d.name} hält eine Parade durch euer Wohnzimmer ab.`;
    }
    case 'wahl':
      if (v === 'sieg') {
        setFlag(state, 'staat_wiederwahl', true);
        st.mood = cap(st.mood + 4);
        return;
      }
      return verliere(state, st, 'abgewaehlt');
    case 'ende': return verliere(state, st, v === 'gestuerzt' ? 'gestuerzt' : 'abgedankt');
    default:
  }
}

registerProjectKind({
  id: 'staat',
  emoji: '🚩',
  name: tr`Eigener Staat`,
  pitch: tr`Flagge hissen, Gesetze erfinden, Nachbarn ärgern.`,
  minAge: STAAT_MIN_AGE,
  order: 85,
  boost: 0.3,
  status: (s) => {
    const st = peekStaat(s);
    return st ? (st.pop === 1 ? tr`${st.name} · 1 Einwohner` : tr`${st.name} · ${zahl(st.pop)} Einwohner`) : null;
  },
  active: (s) => !!peekStaat(s),
  amount: (s) => {
    const st = peekStaat(s);
    return st ? grundbetrag(s, st) : 0;
  },
  odds: staatOdds,
  due: (s) => {
    const st = peekStaat(s);
    while (st?.faellig.length) {
      const id = st.faellig.shift()!;
      if (id === 'krieg' && !st.nb.some((n) => n.zoff >= 4)) continue;
      if (id === 'blockade' && !st.nb.some((n) => n.zoff >= 3)) continue;
      if (id === 'wahl' && st.form !== 'republik') continue;
      return id;
    }
    return undefined;
  },
  when: (s, key, v) => {
    const st = peekStaat(s);
    if (!st) return false;
    const n = Number(v);
    switch (key) {
      case 'nb': return st.nb.some((x) => passtNb(x, v as object));
      case 'minJahre': return s.character.age - st.since >= n;
      case 'maxHeimat': return st.heimat <= n;
      case 'minRecog': return st.recog >= n;
      case 'maxRecog': return st.recog <= n;
      case 'minPop': return st.pop >= n;
      case 'form': return st.form === v;
      case 'gebiete': return (v as string[]).includes(st.land);
      case 'minister': return besetzt(s, st).length >= 1;
      case 'minister2': return besetzt(s, st).length >= 2;
      case 'eigenes': return st.own.length > 0;
      case 'amt': return imAmt(s) === !!v;
      default: return undefined;
    }
  },
  context: (s, def, rng): Record<string, number | string> => {
    const st = peekStaat(s);
    if (!st) return {};
    const w = (def.when?.nb ?? {}) as { minRel?: number; maxRel?: number; minZoff?: number };
    const pool = st.nb.filter((n) => passtNb(n, w));
    const nb = w.minZoff ? [...(pool.length ? pool : st.nb)].sort((a, b) => b.zoff - a.zoff)[0] : rng.pick(pool.length ? pool : st.nb);
    const kab = besetzt(s, st);
    const a = kab.length ? rng.pick(kab) : null;
    const rest = kab.filter((x) => x !== a);
    const b = rest.length ? rng.pick(rest) : null;
    const g = st.own.length ? rng.pick(st.own) : null;
    return {
      nb: nb.id,
      ...(a ? { m1: a.wer.key, n1: a.wer.name, vkey: a.wer.key } : {}),
      ...(b ? { m2: b.wer.key, n2: b.wer.name } : {}),
      ...(g ? { nr: g.nr, paragraph: gesetzText(s, g).replace(/\.$/, '') } : {}),
    };
  },
  fill: (s, text, data) => {
    const st = peekStaat(s) ?? staatAlt(s);
    const d = nachbarDef(String(data.nb ?? ''));
    const map: Record<string, string> = {
      nachbar: d.name,
      chef: d.chef,
      staat: st?.name ?? '',
      minister: String(data.n1 ?? d.chef),
      minister2: String(data.n2 ?? d.chef),
      verdacht: String(data.n1 ?? d.chef),
      n: zahl(st?.pop ?? 3),
      umfrage: String(st ? umfrage(st) : 50),
      gruendung: zahl(Math.max(3, st?.startPop ?? 3)),
      nr: String(data.nr ?? 1),
      paragraph: String(data.paragraph ?? ''),
    };
    return text.replace(/\{(\w+)\}/g, (m, k: string) => map[k] ?? m);
  },
  fx: (s, key, v, rng, amount, data) => {
    const st = peekStaat(s);
    return st ? momentFx(s, st, key, v, rng, amount, data) : undefined;
  },
  moments: STAAT.moments as ProjectMomentDef[],
});

registerYearHook(yearStaat);
registerFameSource((s) => {
  const st = peekStaat(s);
  return st ? Math.round(clamp(4 + st.recog * 0.33 + Math.log10(Math.max(1, st.pop)) * 4 + (st.uno ? 8 : 0) + st.ruhm, 0, 88)) : 0;
});
/** Wohnsitz im eigenen Land: ab 5 Anerkennungen nimmt das Finanzamt der alten Heimat nur noch zwei Drittel. */
registerTaxRelief((s, _gross, tax) => {
  const st = peekStaat(s);
  return st?.wohnsitz && st.recog >= 5 ? tax * 0.35 : 0;
});
registerTextWords((s): Record<string, string> => ({ staat: peekStaat(s)?.name ?? staatNamen(s)[0], altstaat: staatAlt(s)?.name ?? peekStaat(s)?.name ?? staatNamen(s)[0] }));

registerMoveHook((s, move) => {
  const h = (s.extra.life as LifeData | undefined)?.staat;
  const st = h?.jetzt;
  if (h?.alt) h.alt.kasse = Math.round(h.alt.kasse * move.rate);
  if (!st) return;
  st.kasse = Math.round(st.kasse * move.rate);
  if (st.inselWert) st.inselWert = Math.round(st.inselWert * move.rate);
  st.years = st.years.map(([a, p, r, e]) => [a, p, r, Math.round(e * move.rate)]);
  if (move.fromCountry !== move.toCountry) {
    st.heimat = 0;
    delete st.heimatAnerkannt;
  }
  if (st.land === 'garten') log(s, tr`🪧 Du gräbst die Grenzpfosten aus und nimmst sie mit. ${st.name} liegt jetzt woanders.`, move.age);
});

/** Erbe: Den Thron erbt dein Kind immer, ein Amt nur, wenn die Leute zufrieden sind. */
registerHeirHook((old, state, kidId) => {
  const h = (old.extra.life as LifeData | undefined)?.staat;
  const st = h?.jetzt;
  if (!h) return;
  const weg = old.character.age - state.character.age;
  const kid = personById(old, kidId);
  const bleibt = st && (st.form === 'monarchie' || st.form === 'pirat' || st.mood >= (st.form === 'allein' ? 60 : 50));
  if (!st || !bleibt) return;
  const n = staatHaus(state);
  n.jetzt = {
    ...structuredClone(st),
    since: st.since - weg,
    cabinet: {},
    haken: [],
    faellig: [],
    heuer: {},
    news: [],
    steg: [],
    unruhe: Math.min(st.unruhe, 20),
    mood: Math.round(50 + (st.mood - 50) * 0.6),
    lohn: 'nix',
    years: st.years.map(([a, p, r, e]) => [a - weg, p, r, e]),
    ...(st.nextWahl ? { nextWahl: state.character.age + 4 } : {}),
  };
  delete n.jetzt.wohnsitz;
  setFlag(state, 'staat', true);
  setFlag(state, 'staat_erkannt', st.recog >= 1);
  setFlag(state, 'staat_erbe', true);
  log(state, st.form === 'monarchie' ? tr`🚩 ${st.name} gehört jetzt dir. Bei der Krönung rutscht die Krone, und alle finden das gut.` : tr`🚩 ${st.name} will ${kid?.firstName ?? state.character.firstName} an der Spitze. Du hattest eigentlich andere Pläne.`);
});

// ---------------------------------------------------------------------------
// Ereignisse

registerLifeCondition('staat', (s, v) => {
  const st = peekStaat(s);
  if (typeof v === 'boolean') return !!st === v;
  const w = v as { minStaaten?: number; minPop?: number; form?: string };
  return !!st && st.recog >= (w.minStaaten ?? 0) && st.pop >= (w.minPop ?? 0) && (w.form === undefined || st.form === w.form);
});
/** Ein Land von früher läuft ohne dich weiter (abgewählt, gestürzt oder zurückgetreten). */
registerLifeCondition('staatEx', (s, v) => (!!staatAlt(s) && !peekStaat(s)) === !!v);
registerLifeEffect('staat', () => (s, v, rng) => {
  const w = v as { gruenden?: boolean; zurueck?: boolean; mood?: number; recog?: number; kasse?: number; unruhe?: number; heimat?: number; pop?: number };
  if (w.gruenden) gruendeAusVersehen(s, staatNamen(s)[0], rng);
  if (w.zurueck) holeZurueck(s);
  const st = peekStaat(s);
  if (st) wendeAn(s, st, { mood: w.mood, recog: w.recog, kasse: w.kasse, unruhe: w.unruhe, heimat: w.heimat, leute: w.pop });
});

// ---------------------------------------------------------------------------
// Erfolge

const best = (s: GameState, jetzt: (st: StaatData) => number, akte: (a: ReturnType<typeof staatChronik>[number]) => number) => {
  const st = peekStaat(s);
  return Math.max(0, st ? jetzt(st) : 0, ...staatChronik(s).map(akte));
};
registerMetric('staatVolk', (c) => best(c.state, (st) => Math.max(st.pop, ...st.years.map((y) => y[1])), (a) => a.pop));
registerMetric('staatStaaten', (c) => Math.min(ALLE_STAATEN, Math.floor(best(c.state, (st) => st.recog, (a) => a.recog))));
registerMetric('staatJahre', (c) => best(c.state, (st) => c.state.character.age - st.since, (a) => a.to - a.from), 'years');
registerMetric('staatParagrafen', (c) => (peekStaat(c.state)?.nr ?? 1) - 1);
registerMetric('staatSiege', (c) => peekStaat(c.state)?.siege ?? 0);
registerMetric('staatKabinett', (c) => Object.keys(peekStaat(c.state)?.cabinet ?? {}).length);

/** Für Lebenslauf und Grabrede: alle Länder dieses Lebens, das laufende zuletzt. */
export function staatStationen(state: GameState): { name: string; amt: string; from: number; to: number; ende?: StaatEnde; pop: number; recog: number }[] {
  const st = peekStaat(state);
  const out: ReturnType<typeof staatStationen> = staatChronik(state).map((a) => ({ name: a.name, amt: staatsAmt(state, a), from: a.from, to: a.to, ende: a.ende, pop: a.pop, recog: a.recog }));
  if (st) out.push({ name: st.name, amt: staatsAmt(state, st), from: st.since, to: life(state) ? state.character.age : 0, pop: st.pop, recog: Math.floor(st.recog) });
  return out;
}
export { peekStaat };
export { STAAT_SCENES } from './staat';
