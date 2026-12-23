/* Vergleich beim Leben des Tages: eigene Scheibe und die von anderen, dazu Teilen und Eintragen. */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { APP_NAME, PLAY_URL } from '../../../app/brand';
import type { Game } from '../../../app/useGame';
import { DAILY_PARTS, dailyScore, encodeDaily, type DailyResult } from '../../../meta';
import { tr } from '../../../i18n';
import { formatMoney } from '../../format';
import { Disc, ringsFrom } from '../life/Disc';
import { shareDisc } from '../life/share-disc';
import { dailyTeaser, dayLabel } from './teaser';

const MINI = 56;

function Row({ r, place, you, open, onToggle }: { r: DailyResult; place: number; you: boolean; open: boolean; onToggle: () => void }) {
  const rings = useMemo(() => ringsFrom(r.rings), [r]);
  const score = dailyScore(r);
  return (
    <li className="day-row">
      <button type="button" className="day-head" aria-expanded={open} onClick={onToggle} style={{ '--fill': score / 1000 } as CSSProperties}>
        <Disc rings={rings} size={MINI} inner={5} outer={MINI / 2} line="#0000" label={tr`Lebensscheibe von ${r.name}`} />
        <span className="job-info">
          <span className="job-title">{place}. {you ? tr`Du` : r.name}</span>
          <span className="muted small">{tr`${r.rings.length - 1} Jahre, bis zu ${formatMoney(r.eur)}`}</span>
        </span>
        <span className="day-score">{score}</span>
      </button>
      {open && (
        <ul className="day-parts">
          {DAILY_PARTS.map((label, i) => (
            <li key={label} style={{ '--fill': r.parts[i] / 200 } as CSSProperties}><b>{r.parts[i]}</b><span>{label}</span></li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** run = gerade beendetes Leben. Gewertet ist immer der erste Durchgang des Tages. */
export function DailyBoard({ game, nr, run }: { game: Game; nr: number; run?: DailyResult }) {
  const { daily } = game;
  const own = daily.own.find((r) => r.nr === nr);
  const rows = [...(own ? [own] : []), ...daily.friends.filter((r) => r.nr === nr)].sort((a, b) => dailyScore(b) - dailyScore(a));
  const [open, setOpen] = useState<DailyResult | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const shown = open ?? own ?? null;
  const [closed, setClosed] = useState(false);
  const again = run && own && dailyScore(run) !== dailyScore(own) ? dailyScore(run) : null;

  const link = () => {
    if (!own) return null;
    if (!daily.name.trim()) {
      setNote(tr`Trag erst deinen Namen ein, damit andere wissen, wer da vorne liegt.`);
      nameRef.current?.focus();
      return null;
    }
    return `${PLAY_URL}#tag=${encodeDaily({ ...own, name: daily.name.trim() })}`;
  };
  const share = async () => {
    const url = link();
    if (!url || !own) return;
    const score = dailyScore(own);
    const text = `${tr`Leben des Tages, ${dayLabel(nr)}: ${score} Punkte. Holst du mehr raus?`}\n${url}`;
    setNote(await shareDisc(ringsFrom(own.rings), daily.name.trim(), tr`${score} Punkte, ${own.rings.length - 1} Jahre, ${formatMoney(own.eur)}`, `${APP_NAME}, ${dayLabel(nr)}: ${dailyTeaser(nr)}`, text));
  };
  const copy = async () => {
    const url = link();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setNote(tr`Link kopiert.`);
    } catch {
      setNote(url);
    }
  };
  const onPaste = (text: string) => {
    const name = game.addDailyFriend(text);
    setPaste(name ? '' : text);
    setNote(name ? tr`${name} ist eingetragen.` : text.length > 20 ? tr`Darin steckt kein Ergebnis.` : null);
  };

  return (
    <section className="day-board">
      {again !== null && <p className="muted">{tr`Dieser Durchgang: ${again} Punkte. Gewertet ist dein erster.`}</p>}
      {rows.length > 0 && (
        <ol className="day-list">
          {rows.map((r, i) => {
            const isOpen = !closed && shown === r;
            return <Row key={`${r.name}-${i}`} r={r} place={i + 1} you={r === own} open={isOpen} onToggle={() => { setOpen(r); setClosed(isOpen); }} />;
          })}
        </ol>
      )}
      {own && (
        <>
          <div className="field"><span className="field-label">{tr`Dein Name fürs Teilen`}</span><input ref={nameRef} className="input" aria-label={tr`Dein Name fürs Teilen`} value={daily.name} maxLength={20} autoComplete="nickname" onChange={(e) => game.setDailyName(e.target.value)} /></div>
          <div className="sheet-actions">
            <button type="button" className="btn btn-secondary" onClick={copy}>{tr`Link kopieren`}</button>
            <button type="button" className="btn btn-primary" onClick={share}>{tr`Scheibe teilen`}</button>
          </div>
        </>
      )}
      <div className="field"><span className="field-label">{tr`Link von jemand anderem einfügen`}</span><input className="input" aria-label={tr`Link von jemand anderem einfügen`} value={paste} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="#tag=…" onChange={(e) => onPaste(e.target.value)} /></div>
      {note && <p className="muted small day-note" role="status">{note}</p>}
    </section>
  );
}
