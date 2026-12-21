import { useMemo, useState, type ReactNode } from 'react';
import { randomSeed } from '../../core';
import { EYE_COLORS, randomCharacterOptions, type CharacterOptions } from '../../life';
import { WORLD, CITY_SIZE_LABEL, citiesOf, citySize, type Appearance, type Gender, type HairColor, type SkinTone } from '../../world';
import { avatarEmoji } from '../emoji';
import { LanguagePicker, SettingsSheet } from './SettingsSheet';
import type { SaveResult } from '../../app/storage';
import { tr, decimalSep } from '../../i18n';

const GENDERS: [Gender, string, string][] = [
  ['female', '👩', tr`Weiblich`],
  ['male', '👨', tr`Männlich`],
  ['diverse', '🧑', tr`Divers`],
];
const SKIN_HANDS = ['✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const HAIR: [HairColor, string][] = [['schwarz', tr`Schwarz`], ['braun', tr`Braun`], ['blond', tr`Blond`], ['rot', tr`Rot`]];
const EYES: Record<Appearance['eyes'], string> = { braun: tr`Braun`, blau: tr`Blau`, 'grün': tr`Grün`, grau: tr`Grau` };

function populationLabel(p: number) {
  return p >= 1_000_000 ? tr`${(p / 1_000_000).toFixed(1).replace('.', decimalSep())} Mio.` : tr`${Math.round(p / 1000)} Tsd.`;
}

function costLabel(cost: number) {
  return cost >= 1.3 ? tr`💸 sehr teuer` : cost >= 1.1 ? tr`teuer` : cost <= 0.8 ? tr`günstig` : tr`mittel`;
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

type Draft = ReturnType<typeof randomCharacterOptions>;

/** Vor dem Spielstart: Name, Aussehen und Geburtsort wählen oder würfeln. */
export function CharacterCreator({ onCreate, trophy, onImportSave }: { onCreate: (o: CharacterOptions) => void; trophy?: ReactNode; onImportSave?: (text: string) => SaveResult }) {
  const [draft, setDraft] = useState<Draft>(() => randomCharacterOptions(randomSeed()));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const cities = useMemo(() => citiesOf(draft.countryId), [draft.countryId]);
  const city = cities.find((c) => c.id === draft.cityId) ?? cities[0];

  const look = (patch: Partial<Appearance>) => setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const reroll = (keep: CharacterOptions = {}) => setDraft(randomCharacterOptions(randomSeed(), keep));
  // Neues Geschlecht: passender Vorname (und in Polen die weibliche/männliche Form des Nachnamens).
  const changeGender = (gender: Gender) => {
    if (gender === draft.appearance.gender) return;
    const r = randomCharacterOptions(randomSeed(), { countryId: draft.countryId, cityId: draft.cityId, appearance: { ...draft.appearance, gender } });
    setDraft((d) => ({ ...d, firstName: r.firstName, lastName: d.countryId === 'PL' ? r.lastName : d.lastName, appearance: { ...d.appearance, gender } }));
  };
  const rerollName = () => {
    const r = randomCharacterOptions(randomSeed(), { countryId: draft.countryId, cityId: draft.cityId, appearance: draft.appearance });
    setDraft((d) => ({ ...d, firstName: r.firstName, lastName: r.lastName }));
  };

  return (
    <div className="app creator">
      <header className="topbar">
        <span className="brand"><span className="brand-mark" aria-hidden="true">🌱</span>{tr`ByteLife`}</span>
        <span className="topbar-actions">
          <button type="button" className="btn btn-ghost" onClick={() => reroll()}>{tr`🎲 Alles würfeln`}</button>
          {trophy}
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => setSettingsOpen(true)} aria-label={tr`Einstellungen`}>⚙️</button>
        </span>
      </header>

      <main className="creator-body">
        <section className="panel creator-preview">
          <span key={`${draft.appearance.gender}${draft.appearance.skinTone}${draft.appearance.hair}`} className="creator-avatar" aria-hidden="true">
            {avatarEmoji(30, true, draft.appearance)}
          </span>
          <div>
            <h1 className="character-name">{draft.firstName || '…'} {draft.lastName}</h1>
            <p className="character-meta">
              {WORLD.countries.find((c) => c.id === draft.countryId)?.emoji} {tr`Geboren in`} {city.name}
            </p>
          </div>
        </section>

        <section className="panel creator-section">
          <h2 className="section-title">{tr`✍️ Name`}</h2>
          <div className="creator-names">
            <input className="input" aria-label={tr`Vorname`} value={draft.firstName} maxLength={30} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} />
            <input className="input" aria-label={tr`Nachname`} value={draft.lastName} maxLength={30} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} />
            <button type="button" className="btn btn-secondary btn-small" aria-label={tr`Namen würfeln`} onClick={rerollName}>🎲</button>
          </div>
        </section>

        <section className="panel creator-section">
          <h2 className="section-title">{tr`🪞 Aussehen`}</h2>
          <div className="chip-row" role="radiogroup" aria-label={tr`Geschlecht`}>
            {GENDERS.map(([g, emoji, label]) => (
              <button key={g} type="button" role="radio" aria-checked={draft.appearance.gender === g} className="chip" onClick={() => changeGender(g)}>
                {emoji} {label}
              </button>
            ))}
          </div>
          <div className="chip-row" role="radiogroup" aria-label={tr`Hautton`}>
            {SKIN_HANDS.map((hand, i) => (
              <button key={hand} type="button" role="radio" aria-checked={draft.appearance.skinTone === i + 1} aria-label={tr`Hautton ${i + 1}`} className="chip chip-emoji" onClick={() => look({ skinTone: (i + 1) as SkinTone })}>
                {hand}
              </button>
            ))}
          </div>
          <div className="chip-row" role="radiogroup" aria-label={tr`Haarfarbe`}>
            {HAIR.map(([h, label]) => (
              <button key={h} type="button" role="radio" aria-checked={draft.appearance.hair === h} className="chip" onClick={() => look({ hair: h })}>
                {label}
              </button>
            ))}
          </div>
          <div className="chip-row" role="radiogroup" aria-label={tr`Augenfarbe`}>
            {EYE_COLORS.map((e) => (
              <button key={e} type="button" role="radio" aria-checked={draft.appearance.eyes === e} className="chip" onClick={() => look({ eyes: e })}>
                👁️ {EYES[e]}
              </button>
            ))}
          </div>
          <label className="creator-height">
            <span>{tr`📏 Größe als Erwachsene/r:`} <strong>{draft.appearance.height} cm</strong></span>
            <input type="range" min={145} max={210} value={draft.appearance.height} onChange={(e) => look({ height: Number(e.target.value) })} />
          </label>
        </section>

        <section className="panel creator-section">
          <h2 className="section-title">{tr`🌍 Geburtsort`}</h2>
          {COUNTRY_GROUPS.map(([continent, list]) => (
            <div key={continent} className="continent-group">
              <div className="continent-label">{continent}</div>
              <div className="chip-row" role="radiogroup" aria-label={tr`Land`}>
                {list.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={draft.countryId === c.id}
                    className="chip"
                    onClick={() => c.id !== draft.countryId && reroll({ countryId: c.id, appearance: draft.appearance })}
                  >
                    {c.emoji} {c.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <select className="input" aria-label={tr`Stadt`} value={city.id} onChange={(e) => setDraft({ ...draft, cityId: e.target.value })}>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {populationLabel(c.population)} · {costLabel(c.cost)}
              </option>
            ))}
          </select>
          <p className="muted small">
            {WORLD.countries.find((c) => c.id === draft.countryId)!.regions.find((r) => r.id === city.region)?.name} · {CITY_SIZE_LABEL[citySize(city.population)]}{tr`. Der Ort bestimmt Schulsystem, Hochschulen, Löhne und Preise.`}
          </p>
        </section>

        <section className="panel creator-section">
          <h2 className="section-title">🌐 Sprache · Language</h2>
          <LanguagePicker />
        </section>
      </main>
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} onImportSave={onImportSave} />}

      <footer className="actionbar">
        <button type="button" className="btn btn-primary btn-age" disabled={!draft.firstName.trim() || !draft.lastName.trim()} onClick={() => onCreate(draft)}>
          <span className="btn-emoji" aria-hidden="true">🐣</span>
          {tr`Leben starten`}
        </button>
      </footer>
    </div>
  );
}
