import { describe, expect, it } from 'vitest';
import { WORLD, getQualification } from '..';

const qualIds = new Set(WORLD.qualifications.map((q) => q.id));
const fieldIds = new Set(WORLD.fields.map((f) => f.id));
const cityIds = new Set(WORLD.cities.map((c) => c.id));

describe('Weltdaten', () => {
  it('Ids sind eindeutig', () => {
    for (const list of [WORLD.countries, WORLD.cities, WORLD.universities, WORLD.qualifications, WORLD.vocations, WORLD.fields, WORLD.cars.brands.flatMap((b) => b.models)]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('jedes Land hat Schulsystem, Namen, Städte und Hochschulen', () => {
    for (const c of WORLD.countries) {
      expect(WORLD.systems[c.schoolSystem], c.id).toBeTruthy();
      const names = WORLD.names[c.id];
      expect(names.female.length + names.male.length, c.id).toBeGreaterThan(40);
      expect(names.last.length, c.id).toBeGreaterThan(25);
      const cities = WORLD.cities.filter((x) => x.country === c.id);
      expect(cities.length, c.id).toBeGreaterThanOrEqual(8);
      const unis = WORLD.universities.filter((u) => cities.some((x) => x.id === u.city));
      expect(unis.length, c.id).toBeGreaterThanOrEqual(8);
      // Steuerkurve steigt und bleibt plausibel
      for (let i = 1; i < c.tax.length; i++) expect(c.tax[i][1]).toBeGreaterThanOrEqual(c.tax[i - 1][1]);
      expect(c.tax.at(-1)![1]).toBeLessThan(0.6);
    }
  });

  it('Städte liegen in bekannten Regionen', () => {
    for (const city of WORLD.cities) {
      const country = WORLD.countries.find((c) => c.id === city.country);
      expect(country?.regions.some((r) => r.id === city.region), city.id).toBe(true);
      expect(city.cost).toBeGreaterThan(0.5);
      expect(city.cost).toBeLessThan(2.1);
    }
  });

  it('Schulsysteme verweisen nur auf bekannte Stufen und Abschlüsse', () => {
    const known = (id: string) => qualIds.has(id);
    for (const [sid, system] of Object.entries(WORLD.systems)) {
      const stageIds = new Set(system.stages.map((s) => s.id));
      expect(system.stages[0].automatic, sid).toBe(true);
      for (const st of system.stages) {
        for (const n of st.next ?? []) expect(stageIds.has(n.stage), `${sid}.${st.id} → ${n.stage}`).toBe(true);
        for (const q of [st.grants, ...(st.alsoGrants ?? []), ...(st.partial ?? []).map((p) => p.grants), ...(st.requires?.anyOf ?? []), ...(st.requires?.noneOf ?? [])]) {
          if (q) expect(known(q), `${sid}.${st.id}: ${q}`).toBe(true);
        }
        if (st.degree) expect(known(st.degree), st.degree).toBe(true);
        if (st.field) expect(fieldIds.has(st.field)).toBe(true);
        expect(st.untilClass !== undefined || st.years !== undefined || st.pick === 'university', `${sid}.${st.id} ohne Dauer`).toBe(true);
      }
      // Jedes Land hat Ausbildung, Studium und einen Weg zur Hochschulreife.
      expect(system.stages.some((s) => s.pick === 'vocation'), sid).toBe(true);
      expect(system.stages.some((s) => s.pick === 'university' && s.degree === 'bachelor'), sid).toBe(true);
      expect(system.stages.some((s) => s.grants === 'hochschulreife'), sid).toBe(true);
    }
  });

  it('Gruppen von Abschlüssen sind gültig und die ISCED-Stufen passen dazu', () => {
    for (const q of WORLD.qualifications) {
      for (const g of q.groups ?? []) {
        expect(qualIds.has(g), `${q.id} → ${g}`).toBe(true);
        expect(getQualification(g).isced).toBeLessThanOrEqual(q.isced);
      }
    }
  });

  it('Hochschulen haben gültige Städte, Arten und Fächer', () => {
    for (const u of WORLD.universities) {
      expect(cityIds.has(u.city), u.id).toBe(true);
      expect(WORLD.universityKinds[u.kind], u.id).toBeTruthy();
      for (const f of [...(u.fields ?? []), ...(u.fieldsAdd ?? []), ...(u.fieldsRemove ?? [])]) expect(fieldIds.has(f), `${u.id}: ${f}`).toBe(true);
      if (u.acceptance !== undefined) expect(u.acceptance).toBeGreaterThan(0);
      expect(u.tuition).toBeGreaterThanOrEqual(0);
      expect(u.logo ?? null).toBeNull();
    }
  });

  it('Ausbildungsberufe und Autos sind vollständig', () => {
    for (const v of WORLD.vocations) for (const q of v.requires.anyOf ?? []) expect(qualIds.has(q)).toBe(true);
    for (const b of WORLD.cars.brands) {
      expect(b.logo).toBeNull();
      for (const m of b.models) {
        expect(WORLD.cars.classes[m.class], m.id).toBeTruthy();
        expect(m.price).toBeGreaterThan(5000);
      }
    }
  });
});
