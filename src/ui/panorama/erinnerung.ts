/*
 * Erinnerungsbilder im Lebenslauf: aus den großen Momenten eines Lebens (Geburt, Schule, Hochzeit, Kinder, Abschied, Firma, Amt, Haft …)
 * wird je Jahr höchstens ein Bild. Quelle sind die gespeicherten Daten, nie die Texte. Kein Zufallszug.
 */
import type { GameState } from '../../core';
import { lifeContent } from '../../content';
import { cvEntries, jobDef, life, partnerOf, type Person } from '../../life';
import { world } from '../../world';
import { hoeheVon } from '../buehne/besetzung';
import { KULISSEN, type KulisseId } from '../buehne/kulissen';
import { berufsOutfit, variantOf } from '../symbols/look';
import type { OutfitId } from '../symbols/outfits';
import { personLook, playerLook, type Anlass } from '../symbols/person';
import { shapeFor } from '../symbols/Sym';
import { C, firmensitz, L, P, R } from './dinge';
import { ARBEIT, ballon, bild, ding, herzen, himmelRuhig, zeichen, type Stehend, type Szene, type Teil } from './szenen';

type Bau = () => Szene;
const NAH = new Set(['mutter', 'vater', 'kind', 'geschwister', 'ehepartner', 'partner', 'grosseltern', 'enkel']);

/** Alter → Bild. Die Bilder entstehen erst, wenn sie gezeigt werden. */
export function erinnerungen(state: GameState): Map<number, Bau> {
  const out = new Map<number, { rang: number; bau: Bau }>();
  const setze = (alter: number | undefined, rang: number, bau: Bau) => {
    if (alter === undefined || alter < 0 || alter > state.character.age || (out.get(alter)?.rang ?? -1) >= rang) return;
    out.set(alter, { rang, bau });
  };
  const l = life(state);
  const leute = l.people?.list ?? [];
  const heute = state.character.age;
  const damals = (a: number): GameState => ({ ...state, character: { ...state.character, age: a } });
  const ich = (a: number, x: number, anlass: Anlass = {}, mehr: Partial<Stehend> = {}): Stehend => ({ key: 'ich', look: playerLook(damals(a), { outfit: undefined, hut: undefined, ...anlass }), mood: 80, hoehe: hoeheVon(a, world(state).appearance?.height), x, blick: x > 195 ? -1 : 1, ...mehr });
  const wer = (p: Person, a: number, x: number, anlass: Anlass = {}, mehr: Partial<Stehend> = {}): Stehend => {
    // So alt wie damals, auch wenn die Person inzwischen gestorben ist.
    return { key: p.id, look: personLook(damals(a), { ...p, alive: true, diedAge: undefined, ageOffset: Math.max(-a, p.ageOffset) }, anlass), mood: 80, hoehe: hoeheVon(Math.max(0, a + p.ageOffset)), x, blick: x > 195 ? -1 : 1, ...mehr };
  };
  const mit = (k: KulisseId, l2: Stehend[], teile: Teil[] = [], drinnen = true): Szene => ({ hinten: KULISSEN[k], licht: 'tag', drinnen, leute: l2, teile: drinnen ? teile : [...himmelRuhig(), ...teile] });
  const krippe = (x: number) => bild('krippe', 70, 34, R(0, 6, 70, 22, '#fffaf0', 6) + L('M10 8v18M22 8v18M35 8v18M48 8v18M60 8v18', '#d9c8a8', 2.4) + R(6, 28, 4, 6, '#d9c8a8') + R(60, 28, 4, 6, '#d9c8a8'), x, 0, { vorn: true });
  const konfetti = () => bild('konfetti', 390, 80, Array.from({ length: 30 }, (_, i) => `<rect x="${(i * 61) % 386}" y="${(i * 37) % 76}" width="6" height="4" rx="1" fill="${['#ff5d7a', '#ffd75e', '#6fd08c', '#6fb7ff'][i % 4]}" transform="rotate(${i * 47} ${(i * 61) % 386} ${(i * 37) % 76})"/>`).join(''), 195, 40);

  const eltern = leute.filter((p) => p.role === 'mutter' || p.role === 'vater');
  setze(0, 9, () => mit('klinik', [...eltern.slice(0, 2).map((p, i) => wer(p, 0, i ? 276 : 114)), ich(0, 195, {}, { y: 14, g: 1.25 })], [krippe(195), ...herzen(195, 92, 1)]));

  for (const p of leute) {
    if (p.temp) continue;
    if (p.marriedAge !== undefined) setze(p.marriedAge, 10, () => mit('hochzeit', [ich(p.marriedAge!, 162, { outfit: world(state).appearance?.gender === 'female' ? 'braut' : 'frack' }), wer(p, p.marriedAge!, 228, { outfit: p.gender === 'f' ? 'braut' : 'frack', hut: '' })], [konfetti(), ...herzen(195, 96, 1)]));
    if (p.role === 'kind' && -p.ageOffset <= heute) {
      const a = -p.ageOffset;
      const anderer = leute.find((q) => q.id === p.otherParentId) ?? partnerOf(state);
      const zwilling = p.twinId ? leute.find((q) => q.id === p.twinId) : undefined;
      setze(a, 8, () => mit('kinderzimmer', [ich(a, 122), ...(anderer && a < (anderer.diedAge ?? 999) ? [wer(anderer, a, 268)] : []), wer(p, a, zwilling ? 180 : 195, {}, { y: 14, g: 1.25 }), ...(zwilling ? [wer(zwilling, a, 214, {}, { y: 14, g: 1.25 })] : [])], [krippe(195), ...herzen(195, 92, 1)]));
    }
    if (!p.alive && p.diedAge !== undefined && NAH.has(p.role)) setze(p.diedAge, 7, () => mit('friedhof', [{ ...ich(p.diedAge!, 150, p.diedAge! >= 14 ? { outfit: 'anzug', hut: '' } : {}), mood: 12 }], [
      bild('stein', 50, 60, P('M4 60V22Q4 0 25 0t21 22v38z', '#c9ccd4') + L('M25 14v18M17 21h16', '#8b8f9b', 3), 244, 2),
      bild('blumen', 40, 24, [6, 16, 26, 35].map((x, i) => L(`M${x} 24V9`, '#4d8a55', 2) + C(x, 7, 4.4, ['#e8506a', '#fffaf0', '#f2b632'][i % 3])).join(''), 244, 0, { vorn: true }),
    ], false));
  }

  if (heute >= 6 && (l.stage || l.completedStages.length)) setze(6, 6, () => mit('schule', [ich(6, 170)], [bild('tuete', 26, 54, P('M2 8h22L13 54z', '#e8506a') + P('M4 18h18l-2 8H6z', '#ffd75e') + P('M0 8q6-12 13-6 7-6 13 6z', '#8fd0ff'), 214, 2, { vorn: true })]));
  const erste = [...l.career.map((c) => ({ id: c.id, title: c.steps?.[0]?.title ?? c.title, ab: c.fromAge })), ...(l.job ? [{ id: l.job.id, title: l.job.steps?.[0]?.title ?? l.job.title, ab: l.job.sinceAge }] : [])].sort((x, y) => x.ab - y.ab)[0];
  if (erste) {
    const sektor = jobDef(lifeContent, erste.id)?.sector;
    setze(erste.ab, 4, () => mit(ARBEIT[sektor ?? ''] ?? 'buero', [ich(erste.ab, 195, { outfit: berufsOutfit(erste.title, sektor) ?? 'hemd', hut: '' })], [zeichen('koffer', 'briefcase', 246, 2, 30, { vorn: true })]));
  }
  for (const e of cvEntries(state)) {
    if (e.kind === 'bildung') {
      setze(e.to, 5, () => mit('schule', [ich(e.to, 195, { outfit: 'robe', hut: '' })], [konfetti(), zeichen('hut', shapeFor('🎓'), 262, 74, 34, { vorn: true })]));
    } else if (e.kind === 'firma') {
      setze(e.from, 8, () => mit('stadt', [ich(e.from, 110)], [ding('sitz', firmensitz(1, variantOf(e.title), 0.8), 236, 4), bild('tafel', 32, 32, R(0, 0, 32, 32, '#fffaf0', 8), 236, 62), zeichen('logo', shapeFor(e.emoji), 236, 67, 22, { tafel: true }), konfetti()], false));
    } else if (e.kind === 'amt') {
      const krone = shapeFor(e.emoji) === shapeFor('👑');
      setze(e.from, 9, () => mit(krone ? 'schloss' : 'parlament', [ich(e.from, 195, e.from < 3 ? {} : krone ? { outfit: 'koenig', hut: 'krone' } : { outfit: 'anzug', hut: '' }, { y: 10 })], [...(krone ? [] : [bild('pult', 60, 44, P('M4 6h52l-6 38H10z', '#8a5a3a') + R(0, 0, 60, 8, '#a87848', 2), 195, 0, { vorn: true })]), konfetti()], krone));
    } else if (e.kind === 'haft') {
      setze(e.from, 9, () => mit('haft', [{ ...ich(e.from, 195, { outfit: 'haft', hut: '' }), mood: 20 }]));
    } else if (e.kind === 'projekt') {
      setze(e.from, 6, () => mit('natur', [ich(e.from, 160)], [ballon(300, 40), bild('schild', 40, 58, R(18, 34, 4, 24, '#7d6a58') + R(0, 0, 40, 38, '#fffaf0', 9), 230, 0), zeichen('zeichen', shapeFor(e.emoji), 230, 25, 28, { tafel: true })], false));
    } else if (e.kind === 'ruhestand') {
      setze(e.from, 6, () => mit('strand', [ich(e.from, 176, { outfit: 'blumen' as OutfitId, hut: 'strohhut' })], [bild('schirm', 90, 84, R(43, 10, 4, 74, '#7d6a58') + P('M0 34Q8 0 45 0t45 34q-8-6-15 0-8-6-15 0-8-6-15 0-8-6-15 0-8-6-15 0-8-6-15 0z', '#e8506a') + P('M30 34Q32 8 45 0q13 8 15 34-8-6-15 0-8-6-15 0z', '#fffaf0'), 268, 0)], false));
    }
  }
  return new Map([...out].map(([a, x]) => [a, x.bau]));
}
