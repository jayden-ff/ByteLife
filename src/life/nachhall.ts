import { clampStat, Rng, type GameState } from '../core';
import { tr } from '../i18n';
import { currentBusiness } from './business';
import { jobDef } from './career';
import { fameScore, ownCareer, registerYearHook } from './hooks';
import { livingPets } from './haustiere';
import { wantedLevel } from './justice';
import { activeMusic } from './musik';
import { living, partnerOf, people, personAge, type Person, type Role } from './people';
import { politics } from './politics';
import { registerLifeCondition } from './rules';
import type { LifeContent, LifeData } from './types';
import { addStat, clamp, hasFlag, life, log } from './util';

/*
 * Nachhall: Was in einem Lebensbereich passiert, wirkt in einem anderen nach. Eine Trennung drückt die Leistung im Job,
 * eine Fahndung stört die Beziehung, ein Hobby macht im Büro gelassener. Höchstens ein Nachhall im Jahr, jeder nur so oft
 * im Leben, wie er Zeilen hat, immer mit einer Zeile im Lebenslauf (Kettensymbol). Die Wirkungen sind klein.
 * Neuer Nachhall: Eintrag in ECHOES, fertig. Er zieht mit eigenem Zufall und verschiebt den Seed-Zufall nicht.
 * Dazu die Bedingungen taten, eigeneFirma, hobby und amt für Ereignisse, die Bereiche verbinden (events-quer).
 */

const CHANCE = 0.4;
const PAUSE = 7;
/** Zeilen je Nachhall und damit höchstens so oft im Leben. */
const LINES = 2;

interface Ctx {
  s: GameState;
  l: LifeData;
  content: LifeContent;
  rng: Rng;
  /** Neues Lebensjahr. Was im letzten Jahr oder gerade eben geschah, trägt mindestens age - 1. */
  age: number;
}

interface Echo {
  id: string;
  /** Frische Nachrichten (5) gehen vor Dauerzuständen (1 bis 2). */
  weight: number;
  /** Wen es betrifft, true ohne Person, sonst kein Nachhall. */
  who: (c: Ctx) => Person | boolean | undefined;
  /** Wirkt und liefert die Zeilen, jedes Mal kommt eine andere dran. */
  run: (c: Ctx, p: Person) => string[];
  /** Gilt auch in Haft (sonst nur draußen). */
  haft?: boolean;
}

const bond = (p: Person | undefined, d: number) => { if (p) p.bond = clampStat(p.bond + d); };
const perf = ({ l }: Ctx, d: number) => { if (l.job) l.job.performance = clampStat(l.job.performance + d); };
/** Normale Stelle. Sport, Militär und Ähnliches rechnen ihre Leistung selbst. */
const works = ({ l }: Ctx) => !!l.job && !ownCareer(l.job.id);
const deeds = (s: GameState) => (s.extra.life as LifeData | undefined)?.justice?.stats.committed ?? 0;
const pick = ({ s, rng }: Ctx, min: number, max: number, ...roles: Role[]) => {
  const list = living(s, ...roles).filter((p) => personAge(s, p) >= min && personAge(s, p) <= max);
  return list.length ? rng.pick(list) : undefined;
};
const hitNow = (c: Ctx) => !!activeMusic(c.s)?.songs.some((x) => (x.out ?? -9) >= c.age - 1 && (x.pos ?? 999) <= 10);
const parent = (c: Ctx) => pick(c, 0, 200, 'mutter', 'vater');

const ECHOES: Echo[] = [
  // Musik → Arbeit, Zuhause, Unterwelt
  { id: 'hit_job', weight: 4, who: (c) => works(c) && hitNow(c),
    run: (c) => { perf(c, 6); for (const k of living(c.s, 'kollege', 'chef')) bond(k, 6); return [
      tr`Dein Song läuft in der Kantine. Die Buchhaltung kennt die zweite Strophe, und im Job verzeiht man dir gerade fast alles.`,
      tr`In der Telefonschleife deiner Firma läuft jetzt dein Song. Manche Kunden legen nicht mehr auf.`,
    ]; } },
  { id: 'band_partner', weight: 3, who: (c) => ((activeMusic(c.s)?.stress ?? 0) >= 45 ? partnerOf(c.s) : undefined),
    run: (_c, p) => { bond(p, -6); return [
      tr`${p.firstName} kennt den Streit in deiner Band inzwischen auswendig, mit verteilten Rollen. Zu Hause wird es stiller.`,
      tr`Du hast ${p.firstName} beim Frühstück mit dem Namen deines Schlagzeugers angesprochen. Zweimal.`,
    ]; } },
  { id: 'fans_polizei', weight: 3, who: (c) => (activeMusic(c.s)?.fans ?? 0) >= 5000 && wantedLevel(c.s) >= 1,
    run: (c) => { const m = activeMusic(c.s)!; m.fans = Math.round(m.fans * 1.05); addStat(c.s, 'happiness', -3); return [
      tr`Zwei Leute in der ersten Reihe klatschen nie und tragen Funkgeräte. Die Fans halten die Fahndung nach dir für Werbung.`,
      tr`Dein Fahndungsfoto wird als Poster verkauft. Es hat besseres Licht als dein Albumcover.`,
    ]; } },
  // Privatleben → Arbeit
  { id: 'trennung_job', weight: 5, who: (c) => works(c) && people(c.s).list.find((p) => p.alive && (p.splitAge ?? -9) >= c.age - 1),
    run: (c, p) => { perf(c, -8); return [
      tr`Seit der Trennung von ${p.firstName} schaust du in Meetings nur noch aus dem Fenster. Deine Leistung im Job sinkt.`,
      tr`Du hast eine Kundenmail mit „Komm zurück, ${p.firstName}“ beendet. Im Job läuft es gerade nicht.`,
    ]; } },
  { id: 'trauer_job', weight: 5, who: (c) => works(c) && people(c.s).list.find((p) => !p.alive && (p.diedAge ?? -9) >= c.age - 1 && p.bond >= 50),
    run: (c, p) => { perf(c, -5); for (const k of living(c.s, 'kollege', 'chef')) bond(k, 6); return [
      tr`${p.firstName} fehlt, auch bei der Arbeit. Jemand hat dir wortlos Suppe auf die Tastatur gestellt.`,
      tr`Nach dem Tod von ${p.firstName} übernimmt dein Team still deine Spätschichten.`,
    ]; } },
  { id: 'glueck_job', weight: 1, who: (c) => { const p = partnerOf(c.s); return works(c) && !!p && p.bond >= 80 ? p : undefined; },
    run: (c, p) => { perf(c, 6); return [
      tr`Mit ${p.firstName} läuft es so gut, dass du im Büro summst. Deine Leistung steigt, die Kollegen leiden.`,
      tr`${p.firstName} legt dir jeden Morgen einen Zettel in die Tasche. Du arbeitest seitdem wie zwei.`,
    ]; } },
  { id: 'krise_job', weight: 2, who: (c) => { const p = partnerOf(c.s); return works(c) && !!p && p.bond < 30 ? p : undefined; },
    run: (c, p) => { perf(c, -6); return [
      tr`Der Streit mit ${p.firstName} kommt jeden Morgen mit ins Büro und setzt sich neben dich. Deine Leistung sinkt.`,
      tr`Du machst freiwillig Überstunden, um ${p.firstName} nicht zu sehen. Besser wird davon weder das eine noch das andere.`,
    ]; } },
  { id: 'baby_job', weight: 4, who: (c) => works(c) && pick(c, 0, 1, 'kind'),
    run: (c, p) => { perf(c, -5); bond(partnerOf(c.s), 3); return [
      tr`${p.firstName} schläft nicht, also schläfst du im Lager. Deine Leistung sinkt, alle haben Verständnis. Noch.`,
      tr`Du hast eine Vertragsverhandlung mit „Bäuerchen?“ eröffnet. ${p.firstName} wirkt nach.`,
    ]; } },
  { id: 'affaere_job', weight: 3, who: (c) => works(c) && hasFlag(c.s, 'affaere'),
    run: (c) => { perf(c, -5); return [
      tr`Zwei Kalender, zwei Handys, ein Kopf. Deine Affäre kostet dich Schlaf, und das merkt man im Job.`,
      tr`Du hast „Zahnarzt“ so oft in den Dienstkalender geschrieben, dass dich alle auf Prothesen ansprechen.`,
    ]; } },
  { id: 'tier_job', weight: 1, who: (c) => works(c) && livingPets(c.s).length > 0,
    run: (c) => { const t = livingPets(c.s)[0]; perf(c, -2); t.bond = clamp(t.bond + 5, 0, 100); return [
      tr`${t.name} hat deine Unterlagen gefressen. In der Firma glaubt dir das niemand, bis du ein Röntgenbild zeigst.`,
      tr`${t.name} saß bei einer Videokonferenz auf der Tastatur und hat dreimal zugestimmt.`,
    ]; } },
  { id: 'hobby_job', weight: 1, who: (c) => works(c) && !!c.l.hobbies?.some((h) => h.skill >= 40),
    run: (c) => { perf(c, 5); return [
      tr`Seit du in deinem Hobby richtig gut bist, regt dich im Job nichts mehr auf. Das wird dort mit Führungsstärke verwechselt.`,
      tr`Eine Idee aus deinem Hobby löst ein altes Problem in der Firma. Deine Leistung steigt.`,
    ]; } },
  // Arbeit und Geld → Privatleben
  { id: 'entlassen_partner', weight: 5, who: (c) => { const e = c.l.career.at(-1); return !c.l.job && e?.reason === 'entlassen' && e.toAge >= c.age - 1 ? partnerOf(c.s) : undefined; },
    run: (_c, p) => { const good = p.bond >= 55; bond(p, good ? 5 : -8); return good ? [
      tr`Nach der Entlassung kocht ${p.firstName} drei Wochen lang dein Lieblingsessen und stellt keine einzige Frage.`,
      tr`„Dann hast du ja jetzt Zeit für mich“, sagt ${p.firstName} nach der Entlassung und meint es genau so.`,
    ] : [
      tr`Seit der Entlassung zählt ${p.firstName} beim Einkaufen laut mit.`,
      tr`${p.firstName} legt dir Stellenanzeigen aufs Kopfkissen. Romantisch ist das nicht.`,
    ]; } },
  { id: 'befoerdert_eltern', weight: 4, who: (c) => (c.l.job && (c.l.job.level ?? 0) > 0 && (c.l.job.levelSinceAge ?? -9) >= c.age - 1 ? parent(c) : undefined),
    run: (c, p) => { bond(p, 6); for (const f of living(c.s, 'freund')) bond(f, -2); return [
      tr`${p.firstName} hat deine neue Visitenkarte laminiert und zeigt sie beim Bäcker. Deine Freunde sehen dich seltener.`,
      tr`Seit der Beförderung stellt ${p.firstName} dich allen mit vollem Titel vor. Auch Leuten, die dich kennen.`,
    ]; } },
  { id: 'stress_kind', weight: 2, who: (c) => ((c.l.job && (jobDef(c.content, c.l.job.id)?.stress ?? 5) >= 7) ? pick(c, 3, 13, 'kind') : undefined),
    run: (_c, p) => { bond(p, -6); return [
      tr`${p.firstName} malt die Familie. Du bist der Laptop.`,
      tr`${p.firstName} hat beim Spielen „Ich muss noch kurz telefonieren“ gesagt. Zu einem Teddy.`,
    ]; } },
  { id: 'firma_partner', weight: 2, who: (c) => (currentBusiness(c.s) ? partnerOf(c.s) : undefined),
    run: (_c, p) => { bond(p, -5); return [
      tr`${p.firstName} hat deiner Firma einen Teller hingestellt. „Sie sitzt ja sowieso immer mit am Tisch.“`,
      tr`Du hast ${p.firstName} aus Versehen eine Zahlungserinnerung geschickt. Mit freundlichen Grüßen.`,
    ]; } },
  { id: 'schulden_partner', weight: 3, who: (c) => (c.s.character.money < 0 ? partnerOf(c.s) : undefined),
    run: (_c, p) => { bond(p, -6); return [
      tr`Das Konto ist im Minus, und ${p.firstName} und du streitet euch über den Preis von Käse. Es geht nicht um Käse.`,
      tr`${p.firstName} hat die Mahnung gefunden, die du im Kochbuch versteckt hattest. Seite 40, Auflauf.`,
    ]; } },
  { id: 'amt_familie', weight: 2, who: (c) => (politics(c.s)?.office ? partnerOf(c.s) ?? pick(c, 5, 25, 'kind') : undefined),
    run: (_c, p) => { bond(p, -5); return [
      tr`${p.firstName} muss für dein Amt auf jedem Foto lächeln. Zu Hause ist das Lächeln dann aufgebraucht.`,
      tr`Beim Abendessen fordert ${p.firstName} eine Fragestunde und verkürzte Redezeit.`,
    ]; } },
  // Kriminelles → Arbeit und Privatleben
  { id: 'urteil_eltern', weight: 5, who: (c) => (c.l.justice?.record.some((r) => r.age >= c.age - 1) ? parent(c) : undefined),
    run: (_c, p) => { bond(p, -7); return [
      tr`${p.firstName} geht jetzt in einem anderen Viertel einkaufen, wegen der Blicke. Dein Urteil war in der Zeitung.`,
      tr`Seit dem Urteil hängt bei ${p.firstName} im Flur wieder das Kinderbild von dir. Das mit dem Heiligenschein.`,
    ]; } },
  { id: 'fahndung_partner', weight: 4, who: (c) => (wantedLevel(c.s) >= 2 ? partnerOf(c.s) : undefined),
    run: (c, p) => { bond(p, -6); addStat(c.s, 'happiness', -3); return [
      tr`Du schläfst mit Schuhen, die Polizei sucht dich. ${p.firstName} schläft inzwischen auf dem Sofa.`,
      tr`Bei jedem Klingeln verschwindest du im Schrank. ${p.firstName} öffnet dann dem Paketboten und schämt sich.`,
    ]; } },
  { id: 'akte_job', weight: 4, who: (c) => works(c) && (c.l.justice?.cases.length ?? 0) > 0,
    run: (c) => { perf(c, -6); return [
      tr`Zwei Beamte haben in der Firma nach dir gefragt. Seitdem wird es still, wenn du in die Küche kommst. Deine Leistung sinkt.`,
      tr`Die Ermittlung gegen dich hat jetzt einen eigenen Chat bei der Arbeit. Du bist nicht drin.`,
    ]; } },
  { id: 'alibi_freund', weight: 4, who: (c) => ((c.l.justice?.cases.length ?? 0) > 0 ? living(c.s, 'freund').find((p) => p.bond >= 70 && personAge(c.s, p) >= 16) : undefined),
    run: (c, p) => { bond(p, 3); for (const x of c.l.justice!.cases) x.evidence = clamp(x.evidence - 8, 0, 100); return [
      tr`${p.firstName} hat der Polizei erzählt, ihr hättet den ganzen Abend Karten gespielt. Die Beweise gegen dich werden dünner.`,
      tr`${p.firstName} hat für dich ausgesagt, mit sehr vielen Details über einen Kartoffelsalat. Es hilft.`,
    ]; } },
  { id: 'unterwelt_job', weight: 2, who: (c) => works(c) && (c.l.justice?.rep ?? 0) >= 30,
    run: (c) => { perf(c, 6); for (const k of living(c.s, 'kollege')) bond(k, -4); return [
      tr`In der Firma widerspricht dir niemand mehr. Niemand sagt, warum. Deine Leistung gilt plötzlich als hervorragend.`,
      tr`Seit dein Ruf aus der Unterwelt im Büro angekommen ist, hält man dir die Tür auf. Mit zwei Händen, gut sichtbar.`,
    ]; } },
  { id: 'taten_kind', weight: 2, who: (c) => (deeds(c.s) >= 3 ? pick(c, 8, 17, 'kind') : undefined),
    run: (_c, p) => { bond(p, -5); return [
      tr`${p.firstName} fragt nicht mehr, wo du nachts warst. Das ist schlimmer als die Fragen.`,
      tr`${p.firstName} hat in der Schule gesagt, du seist „selbstständig“, und dabei Anführungszeichen gemacht.`,
    ]; } },
  { id: 'haft_eltern', weight: 2, haft: true, who: (c) => (hasFlag(c.s, 'inHaft') ? parent(c) : undefined),
    run: (_c, p) => { bond(p, -4); return [
      tr`${p.firstName} erzählt allen, du seist auf Montage. Inzwischen glauben die Nachbarn, du baust eine sehr große Brücke.`,
      tr`${p.firstName} schickt dir jeden Monat Socken in die Haft. Keine Briefe, nur Socken.`,
    ]; } },
  // Ruhm und Gesundheit → alles andere
  { id: 'ruhm_job', weight: 2, who: (c) => works(c) && fameScore(c.s) >= 30,
    run: (c) => { perf(c, 4); return [
      tr`Kunden wollen nur noch von dir bedient werden, wegen des Selfies. Deine Bekanntheit hilft dir im Job.`,
      tr`Deine Firma hat dein Gesicht auf die Broschüre gedruckt. Gefragt hat niemand, gelobt wirst du trotzdem.`,
    ]; } },
  { id: 'ruhm_freund', weight: 2, who: (c) => (fameScore(c.s) >= 40 ? pick(c, 14, 200, 'freund') : undefined),
    run: (_c, p) => { bond(p, -6); return [
      tr`${p.firstName} trifft dich nur noch mit Mütze und durch den Hintereingang. Berühmte Freunde sind anstrengend.`,
      tr`${p.firstName} stand mit dir in der Zeitung, als „unbekannte Begleitung“. Das sitzt.`,
    ]; } },
  { id: 'krank_job', weight: 3, who: (c) => works(c) && c.s.character.stats.health < 35,
    run: (c) => { perf(c, -6); return [
      tr`Dein Körper hat andere Termine als dein Kalender. Du fehlst oft, und deine Leistung im Job sinkt.`,
      tr`Du kennst inzwischen mehr Leute im Wartezimmer als in der Firma.`,
    ]; } },
];

registerYearHook((s, content, _rng, age) => {
  const l = life(s);
  if (age < 16 || !s.character.alive) return;
  // Eigener Zufall aus Seed und Alter, damit alle anderen Würfe gleich bleiben.
  const rng = new Rng(Math.imul(s.seed ^ 0x51ed27, 2654435761) + Math.imul(age, 40503));
  const c: Ctx = { s, l, content, rng, age };
  if (!rng.chance(CHANCE)) return;
  const inside = hasFlag(s, 'inHaft');
  const open = ECHOES.flatMap((e) => {
    const past = l.nachhall?.[e.id] ?? [];
    if (inside !== !!e.haft || past.length >= LINES || age - (past.at(-1) ?? -99) < PAUSE) return [];
    const p = e.who(c);
    return p ? [{ e, p }] : [];
  });
  const i = rng.weightedIndex(open.map((x) => x.e.weight));
  if (i < 0) return;
  const { e, p } = open[i];
  const past = ((l.nachhall ??= {})[e.id] ??= []);
  const lines = e.run(c, p as Person);
  log(s, `🔗 ${lines[(s.seed + past.length) % lines.length]}`, age);
  past.push(age);
});

/** Begangene Straftaten { min, max }, auch unentdeckte. */
registerLifeCondition('taten', (s, v) => { const r = v as { min?: number; max?: number }; const n = deeds(s); return n >= (r.min ?? 0) && n <= (r.max ?? Infinity); });
/** Führt gerade eine eigene Firma (true/false). */
registerLifeCondition('eigeneFirma', (s, v) => !!currentBusiness(s) === Boolean(v));
/** Irgendein Hobby (true/false) oder eins davon: "schach", ["klavier", "gitarre"]. */
registerLifeCondition('hobby', (s, v) => {
  const list = (s.extra.life as LifeData | undefined)?.hobbies ?? [];
  return typeof v === 'boolean' ? list.length > 0 === v : list.some((h) => [v].flat().includes(h.id));
});
/** Hat gerade ein politisches Amt (true/false). */
registerLifeCondition('amt', (s, v) => !!politics(s)?.office === Boolean(v));

export const ECHO_IDS = ECHOES.map((e) => e.id);
