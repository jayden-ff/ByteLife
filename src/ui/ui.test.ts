import { describe, expect, it } from 'vitest';
import { AREAS, areaMinAge, areaOfTopic, openTopics } from './areas';
import { discRadius, ringRadii } from './components/life/Disc';
import { canPin, growBuds, type PlaceId } from './places';
import { shapeFor, splitSymbols } from './symbols/Sym';
import { NIGHT, PHASES, phaseOf, ringColor } from './theme';

/** Kontrast nach WCAG zwischen zwei Hex-Farben. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('Oberfläche', () => {
  it('Text ist in jeder Lebensphase gut lesbar', () => {
    for (const p of [...PHASES, NIGHT]) for (const tone of [p.light, p.dark]) expect(contrast(tone.ink, tone.ground), p.id).toBeGreaterThan(7);
  });

  it('jedes Alter hat eine Phase und eine Ringfarbe', () => {
    expect(phaseOf(0).id).toBe('anfang');
    expect(phaseOf(18).id).toBe('aufbruch');
    expect(phaseOf(120).id).toBe('abend');
    for (const mood of [-5, 0, 55, 100, 140]) expect(ringColor(40, mood)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('die Scheibe wächst mit dem Alter und bleibt im Rahmen', () => {
    const rings = Array.from({ length: 100 }, (_, age) => ({ age, color: '#000000', weight: 1 + (age % 3) }));
    expect(discRadius(10, 45, 98)).toBeLessThan(discRadius(50, 45, 98));
    const radii = ringRadii(rings, 45, discRadius(99, 45, 98));
    expect(radii.every((r, i) => i === 0 || r > radii[i - 1])).toBe(true);
    expect(radii[99]).toBeLessThanOrEqual(98);
  });

  it('Emojis werden zu eigenen Symbolen, Flaggen und Text bleiben', () => {
    expect(splitSymbols('🎓 Studium')).toEqual([{ shape: 'cap' }, ' Studium']);
    expect(splitSymbols('Berlin 🇩🇪')).toBeNull();
    expect(splitSymbols('Kein Symbol')).toBeNull();
    expect(shapeFor('👩🏽‍⚕️')).toBe(shapeFor('👩‍⚕️'));
    expect(shapeFor('🏃🏽‍♀️')).toBe('run');
  });

  it('jedes Thema gehört zu genau einem Bereich und jeder Bereich öffnet sich spätestens mit 18', () => {
    const topics = AREAS.flatMap((a) => a.topics.map((t) => t.id));
    expect(new Set(topics).size).toBe(topics.length);
    for (const a of AREAS) {
      expect(areaMinAge(a)).toBeLessThanOrEqual(18);
      expect(openTopics(a, areaMinAge(a)).length).toBeGreaterThan(0);
      for (const t of a.topics) expect(areaOfTopic(t.id).id).toBe(a.id);
    }
  });

  it('Knospen behalten ihren Platz, Angeheftetes geht vor', () => {
    const all = () => true;
    const prefs = { slots: [] as (PlaceId | null)[], pins: [] as PlaceId[], hidden: [] as PlaceId[], visits: {} };
    const first = growBuds(prefs, ['firma', 'projekte:zoo', 'politik'], all);
    expect(first).toEqual(['firma', 'projekte:zoo', 'politik', null]);
    // Die Firma ist weg: ihr Platz bleibt frei, der Rest rutscht nicht nach.
    expect(growBuds({ ...prefs, slots: first }, ['projekte:zoo', 'politik'], all)).toEqual([null, 'projekte:zoo', 'politik', null]);
    // Vier angeheftete Orte verdrängen, was von selbst gewachsen ist.
    const pins: PlaceId[] = ['anlegen', 'risiko', 'berater', 'politik'];
    expect([...growBuds({ ...prefs, slots: first, pins }, ['firma'], all)].sort()).toEqual([...pins].sort());
    // Gelöstes wächst nicht nach, häufig Besuchtes schon.
    expect(growBuds({ ...prefs, hidden: ['firma'], visits: { anlegen: 5, risiko: 1 } }, ['firma'], all)).toEqual(['anlegen', null, null, null]);
    expect(canPin('firma')).toBe(true);
    expect(canPin('menschen')).toBe(false);
  });
});

describe('Bühne', () => {
  it('besetzt erwachsene Rollen nie mit Kindern', async () => {
    const { besetzung } = await import('./buehne/besetzung');
    const { createCharacter } = await import('../life');
    const s = createCharacter({ seed: 5 });
    s.character.age = 30;
    for (let i = 0; i < 40; i++) {
      const { andere } = besetzung(s, { id: `test_${i}`, title: 'Besuch', text: 'Vor der Tür steht eine Kommissarin.' }, 'zuhause');
      expect(andere).toHaveLength(1);
      expect(andere[0].hoehe).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('Szenen', () => {
  it('jeder Bereich hat in jedem Alter ein Bild, ohne den Spielstand anzufassen', async () => {
    const { szeneFuer } = await import('./panorama/szenen');
    const { erinnerungen } = await import('./panorama/erinnerung');
    const { startLife, projectTiles } = await import('../life');
    const { lifeContent } = await import('../content');
    const s = startLife(lifeContent, { seed: 12, countryId: 'DE', firstName: 'Mika', lastName: 'Sommer' });
    const orte = [...AREAS.flatMap((a) => a.topics.map((t) => t.id)), ...projectTiles(s).filter((t) => !t.jump && t.id !== 'staat').map((t) => `projekte:${t.id}`)] as PlaceId[];
    for (const age of [0, 8, 17, 35, 80]) {
      s.character.age = age;
      const vorher = JSON.stringify(s);
      for (const ort of orte) for (const u of [{ stunde: 12, monat: 7, tag: 1 }, { stunde: 23, monat: 12, tag: 24 }]) {
        const szene = szeneFuer(ort, s, lifeContent, u);
        expect(szene, ort).not.toBeNull();
        expect(new Set(szene!.teile.map((t) => t.id)).size, `${ort} doppelte Id`).toBe(szene!.teile.length);
        expect(JSON.stringify(szene), ort).not.toMatch(/NaN|undefined/);
      }
      for (const [, bau] of erinnerungen(s)) expect(bau().leute.length).toBeGreaterThan(0);
      expect(JSON.stringify(s)).toBe(vorher);
    }
  });

  it('Effekte kommen nur bei merklichen Schritten', async () => {
    const { effektFuer } = await import('./panorama/Funken');
    const a = { wer: 'x', alter: 25, geld: 10_000, glueck: 50, k: 1 };
    expect(effektFuer(a, { ...a, geld: 10_200 })).toBeNull();
    expect(effektFuer(a, { ...a, geld: 14_000 })).toBe('geld');
    expect(effektFuer(a, { ...a, glueck: 60 })).toBe('herzen');
    expect(effektFuer({ ...a, alter: 29 }, { ...a, alter: 30 })).toBe('konfetti');
    expect(effektFuer(a, { ...a, wer: 'y', geld: 99_999 })).toBeNull();
  });
});
