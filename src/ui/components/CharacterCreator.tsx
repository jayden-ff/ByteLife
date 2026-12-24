/* Neues Leben anlegen: Name, Aussehen, Geschlecht und Geburtsort. */
import { APP_NAME } from '../../app/brand';
import { useMemo, useState } from 'react';
import { randomSeed } from '../../core';
import { CHAOS_RULES, ERSTER_JAHRGANG, HEUTE, START_AGES, randomCharacterOptions, randomJahrgang, randomRule, zeitmarken, type CharacterOptions } from '../../life';
import { WORLD, citiesOf, type Appearance, type Gender } from '../../world';
import { tr, decimalSep } from '../../i18n';
import { dailyNr } from '../../meta';
import { dailyTeaser } from './daily/teaser';
import { Face } from '../symbols/Face';
import { Sym } from '../symbols/Sym';
import { LookFields, PlaceFields } from './creator-parts';
import { Hills } from './Hills';
import { Sheet } from './Sheet';

type Draft = ReturnType<typeof randomCharacterOptions>;
type Editing = 'name' | 'look' | 'place' | 'start' | 'year' | 'rule' | null;

const STARTS: Record<number, [title: string, hint: string]> = {
  0: [tr`Ab der Geburt`, tr`Alles selbst erleben, vom ersten Wort an.`],
  6: [tr`Mit 6`, tr`Schulranzen statt Windeln.`],
  10: [tr`Mit 10`, tr`Alt genug für Unsinn, zu jung für Ärger.`],
  14: [tr`Mit 14`, tr`Pickel, Drama und das erste eigene Geld.`],
  18: [tr`Mit 18`, tr`Volljährig. Ab jetzt ist alles deine Schuld.`],
};
/** Das zuletzt gewählte Startalter gilt auch fürs nächste Leben. */
const START_KEY = 'bytelife.startalter';
function savedStart(): number {
  try {
    const n = Number(localStorage.getItem(START_KEY));
    return START_AGES.find((a) => a === n) ?? 0;
  } catch {
    return 0;
  }
}

/** Chaos-Modus: '' ohne Regel, 'zufall' Überraschung, sonst die Id. Nur die Überraschung gilt auch fürs nächste Leben. */
const RULE_KEY = 'bytelife.chaos';
function savedRule(): string {
  try {
    return localStorage.getItem(RULE_KEY) === 'zufall' ? 'zufall' : '';
  } catch {
    return '';
  }
}

interface Props {
  onCreate: (o: CharacterOptions, startAge: number) => void;
  /** Leben des Tages öffnen. */
  onDaily: () => void;
  /** Zu zweit abwechselnd an einem Handy. */
  onDuell: () => void;
  /** Namen im pausierten Duell. */
  duell: [string, string] | null;
  onDuellWeiter: () => void;
  /** Sonderregeln, die schon in einem Leben dran waren. */
  livedRules?: string[];
  unseen: number;
  onTrophies: () => void;
  onSettings: () => void;
}

/** Vor dem Spielstart: ein Satz über das neue Leben. Alles Unterstrichene lässt sich antippen und ändern. */
export function CharacterCreator({ onCreate, onDaily, onDuell, duell, onDuellWeiter, livedRules, unseen, onTrophies, onSettings }: Props) {
  const [draft, setDraft] = useState<Draft>(() => randomCharacterOptions(randomSeed()));
  const [edit, setEdit] = useState<Editing>(null);
  const [rolls, setRolls] = useState(0);
  const [start, setStart] = useState(savedStart);
  const [rule, setRule] = useState(savedRule);
  const [royal, setRoyal] = useState(false);
  const [year, setYear] = useState(() => randomJahrgang(randomSeed()));
  const cities = useMemo(() => citiesOf(draft.countryId), [draft.countryId]);
  const city = cities.find((c) => c.id === draft.cityId) ?? cities[0];
  const country = WORLD.countries.find((c) => c.id === draft.countryId)!;
  const a = draft.appearance;

  const look = (patch: Partial<Appearance>) => setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const reroll = (keep: CharacterOptions = {}) => setDraft(randomCharacterOptions(randomSeed(), keep));
  // Neues Geschlecht: passender Vorname (und in Polen die weibliche/männliche Form des Nachnamens).
  const changeGender = (gender: Gender) => {
    if (gender === a.gender) return;
    const r = randomCharacterOptions(randomSeed(), { countryId: draft.countryId, cityId: draft.cityId, appearance: { ...a, gender } });
    setDraft((d) => ({ ...d, firstName: r.firstName, lastName: d.countryId === 'PL' ? r.lastName : d.lastName, appearance: { ...d.appearance, gender } }));
  };
  const rerollName = () => {
    const r = randomCharacterOptions(randomSeed(), { countryId: draft.countryId, cityId: draft.cityId, appearance: a });
    setDraft((d) => ({ ...d, firstName: r.firstName, lastName: r.lastName }));
  };
  const pickStart = (age: number) => {
    setStart(age);
    setEdit(null);
    try { localStorage.setItem(START_KEY, String(age)); } catch { /* ohne Speicher gilt es nur für dieses Leben */ }
  };
  const pickRule = (id: string) => {
    setRule(id);
    setEdit(null);
    try { localStorage.setItem(RULE_KEY, id === 'zufall' ? id : ''); } catch { /* ohne Speicher gilt es nur für dieses Leben */ }
  };
  const lived = livedRules ?? [];
  const chaos = () => (rule === 'zufall' ? { chaos: { id: randomRule(lived), zufall: true } } : rule ? { chaos: { id: rule } } : {});
  const ready = draft.firstName.trim() && draft.lastName.trim();
  const portrait = (age: number) => <Face age={age} gender={a.gender} skin={a.skinTone} hair={a.hair} eyes={a.eyes} mood={80} variant={draft.seed} stil={a.stil} />;

  return (
    <div className="creator">
      <header className="creator-head">
        <span className="brand"><Sym id="rings" />{APP_NAME}</span>
        <span className="creator-tools">
          <button type="button" className="btn-round" onClick={onTrophies} aria-label={unseen > 0 ? tr`Erfolge, ${unseen} neu` : tr`Erfolge`}><Sym id="trophy" /></button>
          <button type="button" className="btn-round" onClick={onSettings} aria-label={tr`Einstellungen`}><Sym id="gear" /></button>
        </span>
      </header>

      <main className="creator-main">
        <button type="button" className="creator-faces" onClick={() => setEdit('look')} aria-label={tr`Aussehen ändern`}>
          <span key={`${rolls}${rule === 'jung'}`} className={`creator-row${rule === 'jung' ? ' is-backwards' : ''}`}>{portrait(1)}{portrait(9)}{portrait(30)}{portrait(75)}</span>
        </button>
        <p className="creator-text">
          {tr`Ich heiße`}{' '}
          <span className="slot-end"><button type="button" className="slot" onClick={() => setEdit('name')}>{ready ? `${draft.firstName} ${draft.lastName}` : tr`…`}</button>,</span>{' '}
          {tr`komme`}{' '}
          <button type="button" className="slot" onClick={() => setEdit('year')}>{year}</button>{' '}
          {tr`in`}{' '}
          <button type="button" className="slot" onClick={() => setEdit('place')}>{city.name}, {country.name}</button>{' '}
          {tr`zur Welt und werde mal`}{' '}
          <button type="button" className="slot" onClick={() => setEdit('look')}>{(a.height / 100).toFixed(2).replace('.', decimalSep())} m</button>{' '}
          {tr`groß.`}{' '}
          {tr`Ich spiele`}{' '}
          <span className="slot-end"><button type="button" className="slot" onClick={() => setEdit('start')}>{start === 0 ? tr`ab der Geburt` : tr`ab ${start}`}</button>.</span>{' '}
          {tr`Meine Familie ist`}{' '}
          <span className="slot-end"><button type="button" className="slot" aria-pressed={royal} onClick={() => setRoyal(!royal)}>{royal ? tr`ein Königshaus` : tr`ganz normal`}</button>.</span>{' '}
          {tr`Meine Sonderregel:`}{' '}
          <button type="button" className="slot" onClick={() => setEdit('rule')}>{rule === 'zufall' ? tr`eine Überraschung` : rule ? CHAOS_RULES.find((r) => r.id === rule)!.title : tr`keine`}</button>
        </p>
        <p className="muted">{tr`Tippe an, was du ändern willst.`}</p>
      </main>

      <Hills
        choices={[
          { key: 'tag', label: tr`Leben des Tages`, meta: dailyTeaser(dailyNr()), onChoose: onDaily },
          duell
            ? { key: 'duell', label: tr`Duell fortsetzen`, meta: tr`${duell[0]} und ${duell[1]} warten`, onChoose: onDuellWeiter }
            : { key: 'duell', label: tr`Duell zu zweit`, meta: tr`Abwechselnd an einem Handy`, onChoose: onDuell },
          { key: 'roll', label: tr`Neu würfeln`, onChoose: () => { setRolls((n) => n + 1); setYear(randomJahrgang(randomSeed())); reroll(); } },
          { key: 'start', label: ready ? (start === 0 ? tr`Zur Welt kommen` : tr`Mit ${start} einsteigen`) : tr`Erst einen Namen eintragen`, onChoose: () => (ready ? onCreate({ ...draft, jahrgang: year, ...(royal ? { royal } : {}), ...chaos() }, start) : setEdit('name')) },
        ]}
      />

      {edit === 'name' && (
        <Sheet title={tr`Name`} onClose={() => setEdit(null)}>
          <div className="field"><span className="field-label">{tr`Vorname`}</span><input className="input" aria-label={tr`Vorname`} value={draft.firstName} maxLength={30} autoComplete="off" onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /></div>
          <div className="field"><span className="field-label">{tr`Nachname`}</span><input className="input" aria-label={tr`Nachname`} value={draft.lastName} maxLength={30} autoComplete="off" onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></div>
          <div className="sheet-actions">
            <button type="button" className="btn btn-secondary" onClick={rerollName}>{tr`Namen würfeln`}</button>
            <button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button>
          </div>
        </Sheet>
      )}

      {edit === 'look' && (
        <Sheet title={tr`Aussehen`} onClose={() => setEdit(null)}>
          <div className="look-faces" aria-hidden="true">{portrait(9)}{portrait(30)}{portrait(75)}</div>
          <LookFields value={a} seed={draft.seed} onGender={changeGender} onChange={look} />
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}

      {edit === 'year' && (
        <Sheet title={tr`Geburtsjahr`} onClose={() => setEdit(null)}>
          <label className="field">
            <span className="year-pick">{year}</span>
            <input type="range" min={ERSTER_JAHRGANG} max={HEUTE} value={year} aria-label={tr`Geburtsjahr`} onChange={(e) => setYear(Number(e.target.value))} />
          </label>
          <ul className="year-marks" aria-label={tr`Das erlebst du`}>
            {zeitmarken(year).map((m) => <li key={m.jahr}><strong>{m.jahr}</strong><span>{m.text}</span><span className="muted">{tr`mit ${m.age}`}</span></li>)}
          </ul>
          <p className="muted small">{tr`Was wirklich geschah, kommt in seinem Jahr. Die Zukunft ist offen. Geldbeträge gelten immer in heutiger Kaufkraft.`}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setYear(randomJahrgang(randomSeed()))}>{tr`Würfeln`}</button>
            <button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button>
          </div>
        </Sheet>
      )}

      {edit === 'start' && (
        <Sheet title={tr`Einstieg`} onClose={() => setEdit(null)}>
          <p className="muted small">{tr`Die Jahre davor laufen im Zeitraffer. Was dabei passiert, kann dich später einholen.`}</p>
          <ul className="job-list">
            {START_AGES.map((age) => (
              <li key={age}>
                <button type="button" className="job job-button" aria-pressed={age === start} onClick={() => pickStart(age)}>
                  <span className="job-emoji" aria-hidden="true">{portrait(Math.max(1, age))}</span>
                  <span className="job-info"><span className="job-title">{STARTS[age][0]}</span><span className="muted small">{STARTS[age][1]}</span></span>
                  {age === start && <Sym id="check" />}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {edit === 'rule' && (
        <Sheet title={tr`Chaos-Modus`} onClose={() => setEdit(null)}>
          <p className="muted small">{tr`Ein ganzes Leben mit einer verrückten Regel. Abschalten geht nicht.`}</p>
          <ul className="job-list">
            {[
              { id: '', emoji: '🙂', title: tr`Keine Sonderregel`, desc: tr`Ein Leben wie alle anderen. Verrückt genug.` },
              { id: 'zufall', emoji: '🌀', title: tr`Überraschung`, desc: tr`Du erfährst es bei der Geburt. Am liebsten etwas, das du noch nicht hattest.` },
              ...CHAOS_RULES,
            ].map((r) => (
              <li key={r.id}>
                <button type="button" className="job job-button" aria-pressed={r.id === rule} onClick={() => pickRule(r.id)}>
                  <span className="job-emoji" aria-hidden="true">{r.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{r.title}</span>
                    <span className="muted small">{r.desc}</span>
                    {lived.includes(r.id) && <span className="small rule-lived">{tr`Schon überlebt`}</span>}
                  </span>
                  {r.id === rule && <Sym id="check" />}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {edit === 'place' && (
        <Sheet title={tr`Geburtsort`} onClose={() => setEdit(null)}>
          <PlaceFields countryId={draft.countryId} cityId={draft.cityId} onCity={(cityId) => setDraft({ ...draft, cityId })} onCountry={(countryId) => reroll({ countryId, appearance: a })} />
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setEdit(null)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}
    </div>
  );
}
