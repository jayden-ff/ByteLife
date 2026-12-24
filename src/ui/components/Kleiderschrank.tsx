/* Aussehen selbst bestimmen: Frisur, Haarfarbe, Bart, Brille, Kopfbedeckung, Kleidung. In der Charaktererstellung und im Thema Ich. */
import { useMemo, useState } from 'react';
import { tr } from '../../i18n';
import type { Appearance } from '../../world';
import { Portrait } from '../symbols/Face';
import type { FrisurId } from '../symbols/frisuren';
import { HAARE, lookOf, STOFF, type Look, type Stil } from '../symbols/look';
import type { OutfitId } from '../symbols/outfits';

type Fach = 'frisur' | 'haarfarbe' | 'outfit' | 'farbe' | 'brille' | 'bart' | 'hut';
const FAECHER: { id: Fach; label: string; ab: number }[] = [
  { id: 'frisur', label: tr`Frisur`, ab: 3 },
  { id: 'haarfarbe', label: tr`Haarfarbe`, ab: 3 },
  { id: 'outfit', label: tr`Kleidung`, ab: 3 },
  { id: 'farbe', label: tr`Stoff`, ab: 3 },
  { id: 'brille', label: tr`Brille`, ab: 3 },
  { id: 'hut', label: tr`Kopf`, ab: 3 },
  { id: 'bart', label: tr`Bart`, ab: 16 },
];

const FRISUREN: FrisurId[] = ['scheitel', 'kurz', 'tolle', 'strubbel', 'stoppel', 'undercut', 'zurueck', 'iro', 'vokuhila', 'mannbun', 'locken', 'afrokurz', 'afro', 'cornrows', 'rasta', 'puffs', 'pixie', 'bob', 'bobseite', 'halblang', 'lang', 'langpony', 'wellen', 'lockenlang', 'pferdeschwanz', 'dutt', 'duttlocker', 'zoepfe', 'seitenzopf', 'rattenschwaenze', 'dauerwelle', 'geheimrat', 'kranz', 'glatze'];
const OUTFITS: OutfitId[] = ['tshirt', 'ringel', 'traeger', 'kapuze', 'hemd', 'karo', 'polo', 'krawatte', 'anzug', 'blazer', 'frack', 'bluse', 'rolli', 'strick', 'cardigan', 'blumen', 'punkte', 'leder', 'jeans', 'latzhose', 'kleid', 'abendkleid', 'bestickt', 'wickel', 'daunen', 'trainer', 'trikot', 'bademantel', 'clown', 'raumanzug'];
const WAHL: Record<Exclude<Fach, 'farbe'>, readonly string[]> = {
  frisur: FRISUREN,
  haarfarbe: Object.keys(HAARE),
  outfit: OUTFITS,
  brille: ['', 'rund', 'eckig', 'katze', 'halb', 'sonne'],
  hut: ['', 'cap', 'capback', 'muetze', 'stirnband', 'kopfhoerer', 'haarspange', 'haarreif', 'strohhut', 'barett', 'hijab', 'wickeltuch', 'turban', 'kippa', 'zylinder', 'diadem', 'partyhut', 'weihnacht'],
  bart: ['', 'stoppeln', 'schnauzer', 'kinn', 'koteletten', 'voll', 'lang'],
};

interface Props {
  look: Appearance;
  /** Alter im Bild. */
  age: number;
  /** Feste Zahl für alles, was nicht gewählt ist. */
  n: number;
  onChange: (stil: Stil) => void;
}

export function Kleiderschrank({ look, age, n, onChange }: Props) {
  const [fach, setFach] = useState<Fach>('frisur');
  const stil = look.stil ?? {};
  const key = JSON.stringify(look);
  const mit = (patch: Stil): Look => lookOf({ n: stil.n ?? n, gender: look.gender, age, haut: look.skinTone, haar: look.hair, augen: look.eyes, stil: { ...stil, ...patch } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const jetzt = useMemo(() => mit({}), [key, age, n]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const auswahl = useMemo(() => (fach === 'farbe' ? [] : WAHL[fach].map((id) => ({ id, look: mit({ [fach]: id, ...(fach === 'frisur' || fach === 'haarfarbe' ? { hut: '' } : {}) }) }))), [fach, key, age, n]);

  const pick = (id: string | undefined) => {
    const neu: Stil = { ...stil, n: stil.n ?? n };
    if (id === undefined) delete neu[fach];
    else neu[fach] = id;
    onChange(neu);
  };
  const wuerfeln = () => onChange({ n: Math.floor(Math.random() * 4294967296) });
  const aktiv = stil[fach];

  return (
    <div className="schrank">
      <div className="schrank-spiegel">
        <Portrait ganz look={jetzt} mood={70} />
        <button type="button" className="btn btn-secondary btn-small" onClick={wuerfeln}>🎲 {tr`Neuer Stil`}</button>
      </div>
      <div className="segmented" role="tablist">
        {FAECHER.filter((f) => age >= f.ab).map((f) => <button key={f.id} type="button" role="tab" aria-selected={fach === f.id} className={fach === f.id ? 'is-active' : ''} onClick={() => setFach(f.id)}>{f.label}</button>)}
      </div>
      <div className={fach === 'farbe' ? 'schrank-stoffe' : 'schrank-wahl'} role="radiogroup" aria-label={FAECHER.find((f) => f.id === fach)!.label}>
        <button type="button" role="radio" aria-checked={aktiv === undefined} className="schrank-auto" onClick={() => pick(undefined)}>{tr`Wie es kommt`}</button>
        {fach === 'farbe'
          ? STOFF.map((f, i) => <button key={f} type="button" role="radio" aria-checked={aktiv === f} aria-label={tr`Stoff ${i + 1}`} style={{ background: f }} onClick={() => pick(f)} />)
          : auswahl.map((a, i) => (
            <button key={a.id || 'ohne'} type="button" role="radio" aria-checked={aktiv === a.id} aria-label={a.id ? `${FAECHER.find((f) => f.id === fach)!.label} ${i + 1}` : tr`Ohne`} onClick={() => pick(a.id)}>
              <Portrait ganz={fach === 'outfit'} look={a.look} mood={62} />
            </button>
          ))}
      </div>
      {fach === 'outfit' && <p className="muted small">{tr`Ohne eigene Wahl trägst du, was zu Alter, Job und Lage passt.`}</p>}
    </div>
  );
}
