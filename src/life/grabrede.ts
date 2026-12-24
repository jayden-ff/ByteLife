/* Grabrede am Lebensende: Wer der Figur am nächsten stand, erzählt ihr Leben nach. Fest aus dem Spielstand, kein Zufall aus dem Seed. */
import type { GameState } from '../core';
import { tr } from '../i18n';
import { netWorth } from './assets';
import { peekFame } from './fame-state';
import { HOBBY_LEVELS } from './hobbies';
import { life } from './life';
import { musicHistory } from './musik';
import { personAge, type Person } from './people';
import { staatStationen } from './staat';
import { cvEntries, eulogist, firmReviews } from './summary';
import type { LifeContent } from './types';
import { formatMoney } from './util';
import { world } from './world';

export interface Eulogy {
  /** null: Niemand war da, es spricht der Trauerredner vom Friedhof. */
  speaker: Person | null;
  paragraphs: string[];
}

/** Feste Zahl aus Name und Leben, damit dieselbe Rede bei jedem Öffnen gleich klingt. */
function seedOf(state: GameState): number {
  const c = state.character;
  let h = 2166136261;
  for (const ch of `${c.firstName}${c.lastName}${c.age}${c.log.length}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function eulogy(state: GameState, content: LifeContent): Eulogy {
  const l = life(state);
  const ch = state.character;
  const { age, firstName: me } = ch;
  let n = seedOf(state);
  const pick = (list: string[]) => {
    n = Math.imul(n ^ (n >>> 13), 1540483477) >>> 0;
    return list[n % list.length];
  };
  const fmt = (v: number) => formatMoney(v, state);
  const people = (l.people?.list ?? []).filter((p) => !p.temp);
  const speaker = eulogist(state) ?? null;

  const paragraphs: string[] = [opening(speaker)];
  // Themen mit Gewicht: Die prägendsten vier kommen in die Rede.
  const topics: [number, string][] = [];
  const say = (weight: number, ...variants: string[]) => topics.push([weight, pick(variants)]);

  work();
  love();
  children();
  crimes();
  fame();
  money();
  quirks();

  const body = topics.sort((a, b) => b[0] - a[0]).slice(0, age < 14 ? 1 : 4).map((x) => x[1]);
  if (body.length) paragraphs.push(...pairs(body));
  paragraphs.push(closing());
  return { speaker, paragraphs };

  function opening(p: Person | null): string {
    if (!p) return pick([
      tr`Liebe Trauergemeinde. Also, liebe Stühle. Ich kannte ${me} nicht persönlich, aber mir liegt eine Mappe vor.`,
      tr`${me}, wir sind uns nie begegnet. Ich mache das hier beruflich und lese vor, was auf dem Zettel steht.`,
    ]);
    if (p.role === 'ehepartner' || p.role === 'partner') return pick([
      tr`${me}, du hast immer gesagt, ich rede zu viel. Heute kannst du nichts dagegen machen.`,
      tr`${me}, deine Seite vom Bett ist noch warm. Das ist die Heizdecke, die du so schrecklich fandest.`,
      tr`${me}, ich habe drei Reden geschrieben und alle weggeworfen. Du hättest gesagt: Mach es kurz.`,
    ]);
    if (p.role === 'kind') return pick([
      tr`${me}. So habe ich dich nie genannt, du hättest mir was erzählt. Heute darf ich das.`,
      tr`Ich soll etwas über dich sagen, ${me}. Du hast mir beigebracht, nicht zu lügen, also wird es stellenweise peinlich.`,
      tr`Als Kind dachte ich, du kannst alles, ${me}. Später habe ich gemerkt, dass du sehr gut so tun konntest.`,
    ]);
    if (p.role === 'mutter' || p.role === 'vater' || p.role === 'grosseltern') return pick([
      tr`${me}, die Reihenfolge stimmt nicht. Ich hätte dort liegen sollen und du hättest hier vorne stottern müssen.`,
      tr`${me}, ich weiß noch, wie klein deine Schuhe waren. Ich habe sie alle aufgehoben.`,
    ]);
    if (p.role === 'enkel') return pick([
      tr`${me}, bei dir durfte ich alles, was zu Hause verboten war. Ich verrate nichts. Außer das mit dem Traktor.`,
      tr`${me}, du hast mir jede Geschichte viermal erzählt. Ich würde sie gern ein fünftes Mal hören.`,
    ]);
    if (p.role === 'geschwister') return pick([
      tr`${me}, ich möchte zuerst klarstellen: Die Vase damals, das warst du.`,
      tr`${me}, ich habe mein Leben lang darauf gewartet, dass du mich einmal ausreden lässt. So hatte ich mir das nicht vorgestellt.`,
    ]);
    if (p.role === 'freund') return pick([
      tr`${me}, wir hatten abgemacht: Wer übrig bleibt, löscht beim anderen den Browserverlauf. Ist erledigt.`,
      tr`${me} und ich, das war eine dieser Freundschaften, bei denen man nie wusste, wer hier auf wen aufpasst.`,
      tr`${me}, du schuldest mir noch einen Umzug. Ich habe damals das Klavier getragen.`,
    ]);
    return pick([
      tr`Ich weiß selbst nicht genau, warum ich hier vorne stehe, ${me}. Die anderen haben alle auf den Boden geschaut.`,
      tr`${me}, so gut kannten wir uns gar nicht. Aber irgendwer muss ja anfangen.`,
    ]);
  }

  function work() {
    const cv = cvEntries(state);
    const firms = firmReviews(state);
    const firm = [...firms].sort((a, b) => b.peakValue - a.peakValue)[0];
    if (firm) {
      const big = firm.peakStaff >= 50 ? 12 : 0;
      if (firm.outcome === 'laufend') say(78 + big,
        tr`${firm.name} läuft weiter. Am Empfang brennt eine Kerze, und niemand traut sich auf deinen Stuhl.`,
        firm.peakStaff < 1 ? tr`${firm.name} war dein Leben. Chefetage, Belegschaft und Betriebsfeier, alles in einer Person.` : firm.peakStaff === 1 ? tr`${firm.name} war dein Leben. Eine einzige Person stand auf der Gehaltsliste, und ihren Geburtstag hast du nie vergessen.` : tr`${firm.name} war dein Leben. Bis zu ${firm.peakStaff} Leute standen auf der Gehaltsliste, und du kanntest erstaunlich viele Geburtstage.`);
      else if (firm.outcome === 'verkauft') say(76 + big,
        tr`${firm.name} hast du aufgebaut und dann verkauft. Danach warst du wochenlang unausstehlich, weil dich keiner mehr anrief.`,
        firm.payout ? tr`${firm.name}: aufgebaut, verkauft, ${fmt(firm.payout)} kassiert. Und trotzdem hast du bis zuletzt Servietten aus Cafés mitgenommen.` : tr`${firm.name}: aufgebaut und verkauft. Am Schild bist du trotzdem jahrelang langsamer vorbeigefahren.`);
      else if (firm.outcome === 'pleite') say(76 + big,
        tr`${firm.name} ging pleite. Du hast es nie Scheitern genannt, sondern die teuerste Fortbildung deines Lebens.`,
        tr`Von ${firm.name} blieb am Ende ein Karton Visitenkarten. Du hast sie bis zuletzt als Einkaufszettel benutzt.`);
      else say(70 + big, tr`${firm.name} war dein Werk. Das Firmenschild hängt jetzt bei uns im Flur.`);
      if (firms.length >= 3) say(60, tr`Insgesamt waren es ${firms.length} Firmen. Beim Notar hattest du einen eigenen Parkplatz.`);
    }
    const jobs = cv.filter((e) => e.kind === 'arbeit');
    const main = [...jobs].sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    const office = cv.filter((e) => e.kind === 'amt').at(-1);
    if (office) say(74,
      tr`Als ${office.title} hast du viel bewegt. Vor allem Termine.`,
      tr`${office.title}: So stand es an deiner Tür. Zu Hause durftest du trotzdem den Müll rausbringen.`);
    if (main && main.to - main.from >= 4) {
      const years = main.to - main.from;
      say(firm ? 44 : Math.min(72, 48 + years / 2),
        tr`${years} Jahre lang stand ${main.title} auf deinem Türschild. Den Schlüssel hast du nie zurückgegeben.`,
        tr`${years} Jahre hast du als ${main.title} gearbeitet und dich an jedem einzelnen Montag gewundert, dass schon wieder Montag ist.`,
        tr`Wer dich nach deinem Beruf fragte, brauchte Zeit. ${main.title}, ${years} Jahre, und zu jedem Jahr eine Geschichte.`);
    } else if (jobs.length >= 4) say(58, tr`Du hattest ${jobs.length} Stellen und in keiner davon einen eigenen Kaffeebecher. Dafür warst du nie lange genug da.`);
    else if (!jobs.length && !firm && age >= 35) say(66, tr`Gearbeitet hast du nie. Du hast es immer Zeitreichtum genannt.`);
    if (jobs.length >= 6) say(52, tr`${jobs.length} Stellen in einem Leben. Dein Lebenslauf liest sich wie ein Branchenbuch.`);
    const bands = musicHistory(state);
    const act = [...bands].sort((a, b) => (a.best ?? 999) - (b.best ?? 999) || b.albums - a.albums)[0];
    if (act?.best === 1) say(79, tr`Mit „${act.name}“ warst du ganz oben. Ich höre dich bis heute im Supermarkt, meistens bei den Konserven.`);
    else if (act?.albums) say(68,
      tr`Bei „${act.name}“ warst du am lautesten du selbst. Die Nachbarn haben uns Blumen geschickt. Und Ohrstöpsel zurückgegeben.`,
      tr`Von „${act.name}“ gibt es Platten, die mein Hund mitsingt. Heute singt er leiser.`);
    else if (act) say(40, tr`Weltberühmt wurde „${act.name}“ nie. In unserem Keller schon.`);
    const jail = cv.find((e) => e.kind === 'haft');
    const years = Math.round(l.vars?.haftGesamt ?? 0);
    if (jail && years >= 1) say(80, years === 1 ? tr`Ein Jahr warst du hinter Gittern. Die Suppe, hast du gesagt, war besser als in der Reha.` : tr`${years} Jahre warst du hinter Gittern. Die Suppe, hast du gesagt, war besser als in der Reha.`);
  }

  function love() {
    const loves = people.filter((p) => ['partner', 'ehepartner', 'ex'].includes(p.role));
    const other = people.filter((p) => p.role === 'ehepartner').sort((a, b) => a.sinceAge - b.sinceAge)[0];
    if (other) {
      const years = (other.alive ? age : (other.diedAge ?? age)) - other.sinceAge;
      if (speaker?.id === other.id) say(years >= 10 ? 72 : 60,
        years >= 10
          ? tr`${years} Jahre wir zwei. Davon ungefähr vier mit der Frage, was es zu essen gibt. Ich würde alle wieder nehmen.`
          : tr`Viel Zeit hatten wir nicht. Ich hätte dich gern früher getroffen, da warst du leider noch beschäftigt.`);
      else if (years >= 5) say(64,
        tr`${other.firstName} und du, das waren ${years} Jahre. Gestritten habt ihr nur über die Spülmaschine, aber darüber täglich.`,
        other.alive ? tr`${other.firstName} sitzt in der ersten Reihe und hält deine Lesebrille. ${years} Jahre lang war das Suchen eine gemeinsame Aufgabe.` : tr`${other.firstName} ist vorausgegangen und hat sicher schon die bessere Seite vom Sofa.`);
    }
    const exes = loves.filter((p) => p.role === 'ex');
    if (exes.length >= 3) say(68, tr`In der dritten Reihe sitzen ${exes.length} frühere Lieben. Sie verstehen sich inzwischen blendend und haben Notizen verglichen.`);
    if (!loves.length && age >= 30) say(56, tr`Eine große Liebe gab es nicht, jedenfalls keine, von der wir wissen. Die Topfpflanze in deinem Flur wirkt allerdings sehr getroffen.`);
  }

  function children() {
    const kids = people.filter((p) => p.role === 'kind' && personAge(state, p) >= 0);
    if (kids.length >= 2) say(62 + kids.length * 2,
      speaker?.role === 'kind' ? tr`Wir sind ${kids.length} Kinder, und jedes von uns glaubt, dein Liebling gewesen zu sein. Ich war es.` : tr`Du hinterlässt ${kids.length} Kinder. Jedes glaubt, dein Liebling gewesen zu sein, und du hast das nie aufgeklärt.`,
      tr`${kids.length} Kinder hast du großgezogen und dabei nur ein einziges Mal eines an der Raststätte vergessen.`);
    else if (kids.length === 1) say(60, speaker?.id === kids[0].id
      ? tr`Von dir habe ich die Augen und leider auch die Art, eine Spülmaschine einzuräumen.`
      : tr`${kids[0].firstName} hat deine Augen und leider auch deine Art, eine Spülmaschine einzuräumen.`);
  }

  function crimes() {
    const j = l.justice?.stats;
    if (!j) return;
    if (j.convictions >= 2) say(77, tr`Über die Polizei reden wir heute nicht. Dafür fehlt die Zeit: ${j.committed} Taten, ${j.convictions} Urteile und ein Hafttagebuch, das sich gar nicht schlecht liest.`);
    else if (j.committed >= 5 && j.convictions === 0) say(75, tr`Auf manche Fragen haben wir nie eine Antwort bekommen. Woher das Geld kam, zum Beispiel. Die zwei Herren in der letzten Reihe schreiben gerade mit.`);
  }

  function fame() {
    const f = peekFame(state);
    if (!f || f.peakFame < 40) return;
    say(73,
      tr`Draußen stehen Menschen, die dich nie getroffen haben und trotzdem weinen. Einer verkauft die Kränze.`,
      tr`Alle kannten dein Gesicht. Wir kannten auch das von morgens um sieben und haben nie ein Foto davon verkauft.`);
  }

  function money() {
    const worth = netWorth(state);
    const unit = world.localPrice(state, 1000);
    if (worth >= unit * 2000) say(63,
      tr`Du hinterlässt ${fmt(worth)}. Auffällig viele von uns haben heute sehr freundlich gegrüßt.`,
      tr`${fmt(worth)} sind übrig. Du hast trotzdem bis zuletzt die Teebeutel zweimal benutzt.`);
    else if (worth <= -unit * 5) say(63, tr`Du hinterlässt ${fmt(-worth)} Schulden. Die Bank hat einen Kranz geschickt, mit Zahlungsziel.`);
  }

  function quirks() {
    const best = [...(l.hobbies ?? [])].sort((a, b) => b.skill - a.skill)[0];
    const def = best && content.hobbies.find((h) => h.id === best.id);
    if (best && def && best.skill >= (HOBBY_LEVELS.at(-1)?.min ?? 90)) say(57,
      tr`${def.name}: Da konnte dir niemand etwas vormachen. Versucht haben es viele, meistens nur einmal.`);
    // Kindheit, die später zurückkam (events-spaeter, events-erpressung).
    const flag = (f: string) => ch.flags.includes(f);
    const insel = l.inseln?.at(-1);
    if (insel?.ende === 'tot') say(90, tr`Von der Insel kam nur eine Flasche zurück. Darin lag ein Zettel: „Mir geht es gut, das Essen ist schlecht.“`);
    else if (insel?.ende === 'allein') say(79, tr`Damals auf der Insel bist du nachts allein losgefahren. Einige sind heute trotzdem gekommen. Sie sitzen hinten und sagen nichts.`);
    else if (insel) say(80,
      tr`${insel.tage} Tage warst du verschollen. Danach hast du nie wieder über Regen geschimpft und nie wieder eine Kokosnuss gegessen.`,
      tr`Wir hatten dich schon einmal beerdigt. Nach ${insel.tage} Tagen standest du mit Sand in den Ohren in der Tür. Deshalb habe ich heute dreimal nachgefragt.`);
    if (flag('kr_gestuerzt')) say(82, tr`Man hat dich vom Thron gejagt, und du hast im Exil weiter jeden Morgen aus dem Fenster gewinkt. Die Müllabfuhr winkte zurück.`);
    else if (flag('kr_gekroent')) say(81, tr`Du hast eine Krone getragen und trotzdem jeden Abend gefragt, ob noch Pudding da ist.`);
    else if (flag('kr_adel')) say(67, tr`Vor dir hat man sich verbeugt. Du hast dich jedes Mal umgedreht, um zu sehen, wer da kommt.`);
    const staat = staatStationen(state).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    if (staat?.ende === 'gestuerzt') say(83,
      tr`Dein eigenes Volk hat dich aus ${staat.name} gejagt. Du hast danach noch jedes Jahr die Nationalhymne gesungen, und zwar allein, im Treppenhaus.`,
      tr`${staat.name} hat dich gestürzt und drei Wochen später gefragt, wo der Schlüssel zum Fähranleger liegt.`);
    else if (staat && staat.pop >= 100) say(84,
      tr`Andere hinterlassen ein Haus. Du hinterlässt ${staat.name}, ein ganzes Land mit Flagge, und keiner von uns weiß, wie man das bei der Post abmeldet.`,
      tr`In ${staat.name} hängt heute deine Flagge auf halber Höhe. Höher kam sie ohnehin selten, der Mast klemmt.`);
    else if (staat) say(76,
      tr`Du hattest ein eigenes Land. ${staat.name} war kleiner als dieser Saal, aber beim Einreisen musste ich jedes Mal den Pass zeigen.`);
    if (flag('eisdiele_schwur')) say(65, tr`Mit zehn hast du geschworen, eine Eisdiele aufzumachen, und Jahrzehnte später hast du Wort gehalten. Rosinen gab es keine.`);
    if (flag('erpressung_gestellt')) say(61, tr`Einmal wollte dich jemand mit einer alten Aufnahme erpressen. Du hast sie danach auf jeder Feier selbst gezeigt.`);
    if (flag('blubb_zurueck')) say(59, tr`Ganz hinten ist ein Stuhl frei. Du hättest gewollt, dass wir ihn für Herrn Blubb freihalten, samt Gummistiefeln.`);
    const ops = l.schoenheit?.liste.length ?? 0;
    if (flag('neues_gesicht')) say(66, tr`Wir haben lange überlegt, welches Foto wir aufstellen. Es stehen jetzt zwei da, und die Polizei hat nach dem linken gefragt.`);
    else if (ops >= 5) say(62, tr`${ops}-mal warst du in der Schönheitsklinik. Geliebt haben wir dich vor jedem einzelnen Mal, aber du hast ja nie gefragt.`);
    const pet = l.pets?.find((p) => p.alive);
    if (pet) say(55, tr`${pet.name} liegt seit Tagen vor der Haustür und wartet. Wir haben es erklärt, aber es wird nicht akzeptiert.`);
    const trips = l.reisen?.length ?? 0;
    if (trips >= 6) say(54, tr`${trips} Länder hast du bereist und aus jedem einen Kühlschrankmagneten mitgebracht. Die Tür geht kaum noch auf.`);
    const homeland = new Set([...(l.ziele?.lived ?? []), world.countryId(state)]).size;
    if (homeland >= 3) say(56, tr`In ${homeland} Ländern warst du zu Hause. Fluchen konntest du in allen fließend.`);
  }

  /** Je zwei Sätze zu einem Absatz, damit die Rede atmet. */
  function pairs(list: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2).join(' '));
    return out;
  }

  function closing(): string {
    if (age < 14) return tr`Viel zu kurz. Mehr gibt es dazu nicht zu sagen.`;
    if (age < 35) return pick([
      tr`${age} Jahre. Das ist keine Geschichte, das ist ein Anfang. Wir erzählen den Rest eben selbst.`,
      tr`Mit ${age} geht man nicht. In dem Alter sagt man, man kommt gleich nach.`,
    ]);
    if (age >= 95) return pick([
      tr`${age} Jahre. Der Arzt sagt, du warst einfach fertig.`,
      tr`${age} Jahre alt, und bis zuletzt hast du behauptet, früher sei der Schnee tiefer gewesen. Schlaf gut.`,
    ]);
    if (!speaker) return tr`Damit wäre ich durch. Es war mir eine Ehre, soweit ich das beurteilen kann.`;
    if (ch.stats.happiness >= 70) return pick([
      tr`Du bist zufrieden gegangen. Das schafft fast niemand, und du hast es natürlich wieder geschafft.`,
      tr`Mach's gut, ${me}. Wir lassen das Licht im Flur an, du findest ja sonst nichts.`,
    ]);
    if (ch.stats.happiness < 35) return tr`Leicht hattest du es zuletzt nicht. Ruh dich aus, ${me}. Den Rest machen wir.`;
    return pick([
      tr`Mach's gut, ${me}. Und wenn es da oben langweilig ist: Mit Ärger kennst du dich ja aus.`,
      tr`Es gibt jetzt Kuchen. Du hättest gesagt, das ist der beste Teil, und du hättest recht gehabt.`,
    ]);
  }
}

/** Wer spricht, in Worten: „deine Tochter Sophia“. */
export function speakerLabel(state: GameState, p: Person | null): string {
  if (!p) return tr`Es spricht der Trauerredner vom Friedhof.`;
  const f = p.gender === 'f';
  const role: Partial<Record<Person['role'], string>> = {
    ehepartner: f ? tr`deine Frau` : tr`dein Mann`,
    partner: f ? tr`deine Partnerin` : tr`dein Partner`,
    kind: f ? tr`deine Tochter` : tr`dein Sohn`,
    mutter: tr`deine Mutter`,
    vater: tr`dein Vater`,
    geschwister: f ? tr`deine Schwester` : tr`dein Bruder`,
    freund: f ? tr`eine gute Freundin` : tr`ein guter Freund`,
    grosseltern: f ? tr`deine Großmutter` : tr`dein Großvater`,
    enkel: f ? tr`deine Enkelin` : tr`dein Enkel`,
    ex: f ? tr`deine Ex` : tr`dein Ex`,
  };
  const who = role[p.role] ?? tr`jemand aus deinem Bekanntenkreis`;
  return tr`Es spricht ${p.firstName}, ${who}, ${personAge(state, p)} Jahre alt.`;
}
