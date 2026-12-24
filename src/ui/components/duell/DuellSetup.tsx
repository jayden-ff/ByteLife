/* Duell zu zweit starten: zwei Figuren, eine Stadt und die Regeln, wieder als ein Satz zum Antippen. */
import { useState } from 'react';
import { APP_NAME } from '../../../app/brand';
import { randomSeed } from '../../../core';
import { ERSTER_JAHRGANG, HEUTE, START_AGES, randomCharacterOptions, randomJahrgang, zeitmarken, type DuellStart } from '../../../life';
import { tr } from '../../../i18n';
import { WORLD, citiesOf, type Appearance, type Gender } from '../../../world';
import { Face } from '../../symbols/Face';
import { Sym } from '../../symbols/Sym';
import { LookFields, Options, PlaceFields } from '../creator-parts';
import { Hills } from '../Hills';
import { Sheet } from '../Sheet';

type Figur = ReturnType<typeof randomCharacterOptions>;
type Regeln = { start: number; takt: number; ende: number | null; gleich: boolean };

const TAKTE = [1, 2, 3, 5];
const ENDEN = [30, 50, 70, 0];
const KEY = 'bytelife.duell.regeln';

/** Die zuletzt gewählten Regeln gelten auch fürs nächste Duell. */
function letzteRegeln(): Regeln {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Regeln>;
    return {
      start: START_AGES.find((x) => x === r.start) ?? 6,
      takt: TAKTE.find((x) => x === r.takt) ?? 2,
      ende: r.ende === null ? null : ENDEN.find((x) => x && x === r.ende) ?? 50,
      gleich: r.gleich !== false,
    };
  } catch {
    return { start: 6, takt: 2, ende: 50, gleich: true };
  }
}

/** Der Startwert wird beim Start neu gewürfelt, das Gesicht aus der Vorschau soll bleiben. */
const mitGesicht = (f: Figur): Figur => ({ ...f, appearance: { ...f.appearance, stil: { ...f.appearance.stil, n: f.appearance.stil?.n ?? f.seed } } });
const wuerfeln = (ort: { countryId?: string; cityId?: string } = {}): [Figur, Figur] => {
  const a = randomCharacterOptions(randomSeed(), ort);
  let b = randomCharacterOptions(randomSeed(), { countryId: a.countryId, cityId: a.cityId });
  for (let i = 0; i < 8 && b.firstName === a.firstName; i++) b = randomCharacterOptions(randomSeed(), { countryId: a.countryId, cityId: a.cityId });
  return [mitGesicht(a), mitGesicht(b)];
};

/** warnung: Es wartet noch ein pausiertes Duell, das dadurch verloren geht. */
export function DuellSetup({ warnung, onStart, onClose }: { warnung: string | null; onStart: (d: DuellStart) => void; onClose: () => void }) {
  const [figuren, setFiguren] = useState(wuerfeln);
  const [regeln, setRegeln] = useState(letzteRegeln);
  const [year, setYear] = useState(() => randomJahrgang(randomSeed()));
  const [edit, setEdit] = useState<0 | 1 | 'ort' | 'jahr' | 'start' | 'takt' | 'ende' | null>(null);
  const [rolls, setRolls] = useState(0);
  const { countryId, cityId } = figuren[0];
  const country = WORLD.countries.find((c) => c.id === countryId)!;
  const city = citiesOf(countryId).find((c) => c.id === cityId) ?? citiesOf(countryId)[0];

  const setFigur = (i: 0 | 1, patch: Partial<Figur>) => setFiguren((f) => f.map((x, k) => (k === i ? { ...x, ...patch } : x)) as [Figur, Figur]);
  const regel = (patch: Partial<Regeln>) => {
    const next = { ...regeln, ...patch };
    setRegeln(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ohne Speicher gilt es nur für dieses Duell */ }
  };
  // Neuer Ort: Namen passen zum Land, Aussehen bleibt.
  const ort = (o: { countryId?: string; cityId?: string }) =>
    setFiguren((f) => f.map((x) => (o.countryId ? { ...randomCharacterOptions(randomSeed(), { countryId: o.countryId, appearance: x.appearance }), appearance: x.appearance } : { ...x, ...o })).map((x, _i, all) => ({ ...x, cityId: o.cityId ?? all[0].cityId })) as [Figur, Figur]);
  const geschlecht = (i: 0 | 1, gender: Gender) => {
    const x = figuren[i];
    if (gender === x.appearance.gender) return;
    const r = randomCharacterOptions(randomSeed(), { countryId, cityId, appearance: { ...x.appearance, gender } });
    setFigur(i, { firstName: r.firstName, ...(countryId === 'PL' ? { lastName: r.lastName } : {}), appearance: { ...x.appearance, gender } });
  };
  const fehlt = figuren.findIndex((f) => !f.firstName.trim() || !f.lastName.trim());
  const start = () => {
    if (fehlt >= 0) return setEdit(fehlt as 0 | 1);
    onStart({ figuren: figuren.map((f) => ({ ...f, firstName: f.firstName.trim(), lastName: f.lastName.trim(), jahrgang: year })) as DuellStart['figuren'], startAge: regeln.start, takt: regeln.takt, ende: regeln.ende, gleich: regeln.gleich });
  };
  const gesicht = (a: Appearance, age: number) => <Face age={age} gender={a.gender} skin={a.skinTone} hair={a.hair} eyes={a.eyes} mood={80} stil={a.stil} />;
  const slot = (was: typeof edit, text: string) => <button type="button" className="slot" onClick={() => setEdit(was)}>{text}</button>;
  const wer = edit === 0 || edit === 1 ? figuren[edit] : null;

  return (
    <div className="creator">
      <header className="creator-head">
        <span className="brand"><Sym id="rings" />{APP_NAME}</span>
        <button type="button" className="btn-round" onClick={onClose} aria-label={tr`Zurück`}><Sym id="close" /></button>
      </header>

      <main className="creator-main">
        <div key={rolls} className="duell-paar">
          {figuren.map((f, i) => (
            <button key={i} type="button" onClick={() => setEdit(i as 0 | 1)} aria-label={tr`${f.firstName || tr`Figur`} ändern`}>
              {gesicht(f.appearance, 30)}
              <strong>{f.firstName.trim() || '…'}</strong>
            </button>
          ))}
        </div>
        <p className="creator-text duell-satz">
          {tr`Wir kommen`}{' '}{slot('jahr', String(year))}{' '}{tr`in`}{' '}{slot('ort', city.name)}{' '}{tr`zur Welt und spielen`}{' '}
          <span className="slot-end">{slot('start', regeln.start === 0 ? tr`ab der Geburt` : tr`ab ${regeln.start}`)}.</span>{' '}
          {tr`Das Handy wandert`}{' '}<span className="slot-end">{slot('takt', regeln.takt === 1 ? tr`jedes Jahr` : tr`alle ${regeln.takt} Jahre`)}.</span>{' '}
          {tr`Schluss ist`}{' '}<span className="slot-end">{slot('ende', regeln.ende ? tr`mit ${regeln.ende}` : tr`am Lebensende`)}.</span>{' '}
          {tr`Unsere Familien sind`}{' '}
          <span className="slot-end"><button type="button" className="slot" aria-pressed={regeln.gleich} onClick={() => regel({ gleich: !regeln.gleich })}>{regeln.gleich ? tr`gleich reich` : tr`verschieden reich`}</button>.</span>
        </p>
        <p className="muted">{warnung ? tr`Das pausierte Duell ${warnung} geht dadurch verloren.` : tr`Ein Handy, zwei Leben. Helft euch, ärgert euch oder heiratet.`}</p>
      </main>

      <Hills
        choices={[
          { key: 'roll', label: tr`Neu würfeln`, onChoose: () => { setRolls((n) => n + 1); setYear(randomJahrgang(randomSeed())); setFiguren(wuerfeln()); } },
          { key: 'start', label: fehlt >= 0 ? tr`Erst einen Namen eintragen` : tr`Duell starten`, onChoose: start },
        ]}
      />

      {wer && (edit === 0 || edit === 1) && (
        <Sheet title={edit === 0 ? tr`Wer fängt an?` : tr`Wer kommt danach?`} onClose={() => setEdit(null)}>
          <div className="look-faces" aria-hidden="true">{gesicht(wer.appearance, 9)}{gesicht(wer.appearance, 30)}{gesicht(wer.appearance, 75)}</div>
          <div className="field"><span className="field-label">{tr`Vorname`}</span><input className="input" aria-label={tr`Vorname`} value={wer.firstName} maxLength={30} autoComplete="off" onChange={(e) => setFigur(edit, { firstName: e.target.value })} /></div>
          <div className="field"><span className="field-label">{tr`Nachname`}</span><input className="input" aria-label={tr`Nachname`} value={wer.lastName} maxLength={30} autoComplete="off" onChange={(e) => setFigur(edit, { lastName: e.target.value })} /></div>
          <LookFields value={wer.appearance} onGender={(g) => geschlecht(edit, g)} onChange={(patch) => setFigur(edit, { appearance: { ...wer.appearance, ...patch } })} />
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}

      {edit === 'ort' && (
        <Sheet title={tr`Geburtsort`} onClose={() => setEdit(null)}>
          <p className="muted small">{tr`${country.name}. Ihr wohnt anfangs beide hier. Zieht jemand weg, geht vieles nur noch aus der Ferne.`}</p>
          <PlaceFields countryId={countryId} cityId={city.id} onCity={(id) => ort({ cityId: id })} onCountry={(id) => ort({ countryId: id })} />
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}

      {edit === 'jahr' && (
        <Sheet title={tr`Geburtsjahr`} onClose={() => setEdit(null)}>
          <label className="field">
            <span className="year-pick">{year}</span>
            <input type="range" min={ERSTER_JAHRGANG} max={HEUTE} value={year} aria-label={tr`Geburtsjahr`} onChange={(e) => setYear(Number(e.target.value))} />
          </label>
          <ul className="year-marks" aria-label={tr`Das erlebst du`}>
            {zeitmarken(year).map((m) => <li key={m.jahr}><strong>{m.jahr}</strong><span>{m.text}</span><span className="muted">{tr`mit ${m.age}`}</span></li>)}
          </ul>
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}

      {(edit === 'start' || edit === 'takt' || edit === 'ende') && (
        <Sheet title={tr`Spielregeln`} onClose={() => setEdit(null)}>
          <Options label={tr`Einstieg`} items={START_AGES} value={regeln.start} onPick={(x) => regel({ start: x })} render={(x) => (x === 0 ? tr`Geburt` : tr`mit ${x}`)} />
          <Options label={tr`Das Handy wandert`} items={TAKTE} value={regeln.takt} onPick={(x) => regel({ takt: x })} render={(x) => (x === 1 ? tr`jedes Jahr` : tr`alle ${x} Jahre`)} />
          <Options label={tr`Schluss ist`} items={ENDEN} value={regeln.ende ?? 0} onPick={(x) => regel({ ende: x || null })} render={(x) => (x ? tr`mit ${x}` : tr`am Lebensende`)} />
          <p className="muted small">{tr`Mit 30 dauert ein Duell am kürzesten. Am Ende werden Alter, Geld, Glück, Menschen, Erfolge und das Duell selbst verglichen.`}</p>
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}
    </div>
  );
}
