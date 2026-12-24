/* Bausteine für ein neues Leben: Aussehen und Geburtsort. Genutzt von CharacterCreator und DuellSetup. */
import type { ReactNode } from 'react';
import { EYE_COLORS } from '../../life';
import { WORLD, CITY_SIZE_LABEL, citiesOf, citySize, type Appearance, type Gender, type HairColor, type SkinTone } from '../../world';
import { tr, decimalSep } from '../../i18n';
import { Face } from '../symbols/Face';
import { Kleiderschrank } from './Kleiderschrank';

const GENDERS: [Gender, string][] = [['female', tr`Weiblich`], ['male', tr`Männlich`], ['diverse', tr`Divers`]];
const SKIN_TONES: SkinTone[] = [1, 2, 3, 4, 5];
const HAIR: [HairColor, string][] = [['schwarz', tr`Schwarz`], ['braun', tr`Braun`], ['blond', tr`Blond`], ['rot', tr`Rot`]];
const EYES: Record<Appearance['eyes'], string> = { braun: tr`Braun`, blau: tr`Blau`, 'grün': tr`Grün`, grau: tr`Grau` };

function populationLabel(p: number) {
  return p >= 1_000_000 ? tr`${(p / 1_000_000).toFixed(1).replace('.', decimalSep())} Mio.` : tr`${Math.round(p / 1000)} Tsd.`;
}

function costLabel(cost: number) {
  return cost >= 1.3 ? tr`sehr teuer` : cost >= 1.1 ? tr`teuer` : cost <= 0.8 ? tr`günstig` : tr`mittel`;
}

/** Länder nach Kontinent gruppiert, damit die Auswahl übersichtlich bleibt. */
const CONTINENTS: [string, string[]][] = [
  [tr`Europa`, ['DE', 'AT', 'CH', 'GB', 'FR', 'IT', 'ES', 'NL', 'PL', 'TR']],
  [tr`Amerika`, ['US', 'CA', 'MX', 'BR', 'AR']],
  [tr`Asien`, ['JP', 'KR', 'CN', 'IN', 'AE']],
  [tr`Afrika`, ['ZA', 'NG']],
  [tr`Ozeanien`, ['AU']],
];
const COUNTRY_GROUPS = (() => {
  const known = new Set(CONTINENTS.flatMap(([, ids]) => ids));
  const groups = CONTINENTS.map(([name, ids]) => [name, ids.map((id) => WORLD.countries.find((c) => c.id === id)).filter((c) => !!c)] as const);
  const rest = WORLD.countries.filter((c) => !known.has(c.id));
  return rest.length ? [...groups, [tr`Weitere`, rest] as const] : groups;
})();

/** Eine Zeile Auswahlknöpfe, genau einer ist aktiv. */
export function Options<T extends string | number>({ label, items, value, onPick, render }: { label: string; items: readonly T[]; value: T; onPick: (v: T) => void; render: (v: T) => ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="chip-row" role="radiogroup" aria-label={label}>
        {items.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} className="chip" onClick={() => onPick(v)}>{render(v)}</button>
        ))}
      </div>
    </div>
  );
}

/** Geschlecht, Hautton, Haare, Augen, Stil und Größe. seed bestimmt alles, was nicht gewählt ist. */
export function LookFields({ value: a, seed = 0, onGender, onChange }: { value: Appearance; seed?: number; onGender: (g: Gender) => void; onChange: (patch: Partial<Appearance>) => void }) {
  return (
    <>
      <Options label={tr`Geschlecht`} items={GENDERS.map(([g]) => g)} value={a.gender} onPick={onGender} render={(g) => GENDERS.find(([x]) => x === g)![1]} />
      <div className="field">
        <span className="field-label">{tr`Hautton`}</span>
        <div className="chip-row" role="radiogroup" aria-label={tr`Hautton`}>
          {SKIN_TONES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={a.skinTone === s} aria-label={tr`Hautton ${s}`} className="chip chip-face" onClick={() => onChange({ skinTone: s })}>
              <Face age={30} gender={a.gender} skin={s} hair={a.hair} eyes={a.eyes} variant={seed} stil={a.stil} />
            </button>
          ))}
        </div>
      </div>
      <Options label={tr`Haarfarbe`} items={HAIR.map(([h]) => h)} value={a.hair} onPick={(hair) => onChange({ hair, ...(a.stil?.haarfarbe ? { stil: { ...a.stil, haarfarbe: undefined } } : {}) })} render={(h) => HAIR.find(([x]) => x === h)![1]} />
      <Options label={tr`Augenfarbe`} items={EYE_COLORS} value={a.eyes} onPick={(eyes) => onChange({ eyes })} render={(e) => EYES[e]} />
      <div className="field">
        <span className="field-label">{tr`Stil`}</span>
        <Kleiderschrank look={a} age={24} n={seed} onChange={(stil) => onChange({ stil })} />
      </div>
      <label className="field">
        <span className="field-label">{tr`Größe als Erwachsene/r:`} {a.height} cm</span>
        <input type="range" min={145} max={210} value={a.height} onChange={(e) => onChange({ height: Number(e.target.value) })} />
      </label>
    </>
  );
}

/** Stadt und Land. */
export function PlaceFields({ countryId, cityId, onCity, onCountry }: { countryId: string; cityId?: string; onCity: (id: string) => void; onCountry: (id: string) => void }) {
  const cities = citiesOf(countryId);
  const city = cities.find((c) => c.id === cityId) ?? cities[0];
  const country = WORLD.countries.find((c) => c.id === countryId)!;
  return (
    <>
      <div className="field">
        <span className="field-label">{tr`Stadt`}</span>
        <select className="input" aria-label={tr`Stadt`} value={city.id} onChange={(e) => onCity(e.target.value)}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}, {populationLabel(c.population)}, {costLabel(c.cost)}</option>)}
        </select>
        <p className="muted small">
          {country.regions.find((r) => r.id === city.region)?.name}, {CITY_SIZE_LABEL[citySize(city.population)]}{tr`. Der Ort bestimmt Schulsystem, Hochschulen, Löhne und Preise.`}
        </p>
      </div>
      {COUNTRY_GROUPS.map(([continent, list]) => (
        <div key={continent} className="field">
          <span className="field-label">{continent}</span>
          <div className="chip-row" role="radiogroup" aria-label={continent}>
            {list.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={countryId === c.id} className="chip" onClick={() => c.id !== countryId && onCountry(c.id)}>
                {c.emoji} {c.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
