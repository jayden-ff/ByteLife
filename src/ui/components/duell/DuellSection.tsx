/* Der Mitspieler ganz oben bei den Menschen: Stand der Dinge und was man ihm Gutes oder Böses tun kann. */
import { useState, type ReactNode } from 'react';
import type { Game } from '../../../app/useGame';
import { STAT_KEYS } from '../../../core';
import {
  aktionen, antraege, beantragen, betraege, bitten, duell, eintreiben, euro, formatMoney, gegner, herausfordern, peekDuell, selbeStadt, STAT_ICON, tue, verhaeltnis, verlassen, wettkaempfe, zurueckzahlen, type AktionView,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Sheet } from '../Sheet';
import { DuellGesicht } from './DuellGesicht';

type Blatt = 'nett' | 'fies' | 'wettkampf' | 'geld' | 'liebe';

export function DuellSection({ game }: { game: Game }) {
  const { state, content } = game;
  const [blatt, setBlatt] = useState<Blatt | null>(null);
  const [kampf, setKampf] = useState<string | null>(null);
  const [einsatz, setEinsatz] = useState(0);
  const [sicher, setSicher] = useState(false);
  const d = peekDuell(state);
  if (!d) return null;
  const b = gegner(d);
  const n = b.firstName;
  const v = verhaeltnis(d);
  const jung = Math.min(state.character.age, b.age);
  const zu = () => { setBlatt(null); setKampf(null); setSicher(false); };
  const los = (fn: Parameters<Game['run']>[0]) => { zu(); game.run(fn); };
  const [ich, du] = [d.schuld[d.ich], d.schuld[1 - d.ich]];
  const knopf = (id: Blatt, text: ReactNode) => <button type="button" className="btn btn-secondary btn-small" onClick={() => setBlatt(id)}>{text}</button>;

  const zeile = ({ a, kosten, chance, spur, sperre }: AktionView) => (
    <li key={a.id}>
      <button type="button" className="job job-button" disabled={!!sperre || (a.sonder === 'geld' && !betraege(state, 'geben').length)} onClick={() => (a.sonder === 'geld' ? setBlatt('geld') : los((s) => tue(s, content, a.id)))}>
        <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
        <span className="job-info">
          <span className="job-title">{a.name}</span>
          <span className="muted small">{sperre ?? a.hint}</span>
          {!sperre && (chance !== undefined || spur !== undefined || kosten > 0) && (
            <span className="small">{[chance !== undefined && tr`${chance} % klappt`, spur !== undefined && tr`${spur} % fliegt auf`, kosten > 0 && formatMoney(kosten, state)].filter(Boolean).join(' · ')}</span>
          )}
        </span>
      </button>
    </li>
  );
  const w = wettkaempfe(state).find((x) => x.id === kampf);
  const gefordert = d.genutzt.includes('wettkampf');

  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`⚔️ Duell mit ${n}`}</h3>
      <div className="duell-stand">
        <DuellGesicht b={b} />
        <span className="job-info">
          <span className="job-title">{v.emoji} {v.name}</span>
          <span className="muted small">{!b.alive ? tr`Gestorben mit ${b.age}` : [String(b.age), b.haft ? tr`in Haft` : b.beruf, b.stadt].filter(Boolean).join(', ')}</span>
          {b.partner && b.alive && <span className="muted small">{b.ehe ? tr`Verheiratet mit ${b.partner}` : tr`Zusammen mit ${b.partner}`}</span>}
        </span>
        <span className="duell-punkte" aria-label={tr`Duellpunkte: du ${d.punkte[d.ich]}, ${n} ${d.punkte[1 - d.ich]}`}><strong>{d.punkte[d.ich]}</strong><span>:</span><strong>{d.punkte[1 - d.ich]}</strong></span>
      </div>
      {d.einblick && (
        <p className="duell-einblick small">
          {tr`🔭 Ausgekundschaftet:`} {tr`Konto ${euro(state, b.geld)}, Vermögen ${euro(state, b.vermoegen)}`}<br />
          {STAT_KEYS.map((k) => <span key={k} className="duell-wert">{`${STAT_ICON[k]} ${b.stats[k]}`}</span>)}
        </p>
      )}
      {ich > 0 && <p className="small">{tr`🧾 Du schuldest ${n} ${euro(state, ich)}, 4 % Zinsen im Jahr.`}</p>}
      {du > 0 && <p className="small">{tr`🧾 ${n} schuldet dir ${euro(state, du)}.`}</p>}
      {b.alive && (jung < 3 ? <p className="muted small">{tr`Mit 3 geht es los: helfen, ärgern, herausfordern.`}</p> : (
        <>
          <div className="chip-row">
            {knopf('nett', tr`🤝 Helfen`)}
            {knopf('fies', tr`😈 Ärgern`)}
            {jung >= 4 && knopf('wettkampf', tr`🏁 Herausfordern`)}
            {jung >= 6 && knopf('geld', tr`🪙 Geld`)}
            {jung >= 16 && knopf('liebe', tr`💞 Zu zweit`)}
          </div>
          <p className="muted small">{selbeStadt(state) ? tr`Was du tust, erfährt ${n} mit dem Handy. Die Reaktion kommt im nächsten Zug zurück.` : tr`${n} wohnt in ${b.stadt}. Vieles geht nur in derselben Stadt.`}</p>
        </>
      ))}

      {(blatt === 'nett' || blatt === 'fies') && (
        <Sheet title={blatt === 'nett' ? tr`${n} helfen` : tr`${n} ärgern`} onClose={zu}>
          <p className="muted small">{blatt === 'nett' ? tr`Hilfe bringt 10 Duellpunkte und rückt euch näher zusammen.` : tr`Unentdeckt bringt es 15 Punkte. Jede weitere Gemeinheit in diesem Zug fliegt leichter auf.`}</p>
          <List className="job-list">{[...aktionen(state, blatt)].sort((x, y) => Number(!!x.sperre) - Number(!!y.sperre)).map(zeile)}</List>
        </Sheet>
      )}

      {blatt === 'wettkampf' && !w && (
        <Sheet title={tr`${n} herausfordern`} onClose={zu}>
          <p className="muted small">{gefordert ? tr`In diesem Zug hast du schon herausgefordert.` : tr`Du legst deine Taktik geheim fest, ${n} antwortet im nächsten Zug. Der Sieg bringt 25 Duellpunkte.`}</p>
          <List className="job-list">
            {wettkaempfe(state).map((x) => (
              <li key={x.id}>
                <button type="button" className="job job-button" disabled={gefordert} onClick={() => { setKampf(x.id); setEinsatz(0); }}>
                  <span className="job-emoji" aria-hidden="true">{x.emoji}</span>
                  <span className="job-info"><span className="job-title">{x.name}</span><span className="muted small">{x.werte.length ? x.werte.map((k) => STAT_ICON[k]).join(' ') + ' ' + tr`zählt mit` : tr`Reines Glück`}</span></span>
                </button>
              </li>
            ))}
          </List>
        </Sheet>
      )}
      {blatt === 'wettkampf' && w && (
        <Sheet title={w.name} onClose={zu}>
          {jung >= 6 && betraege(state, 'geben').length > 0 && (
            <div className="field">
              <span className="field-label">{tr`Einsatz`}</span>
              <div className="chip-row" role="radiogroup" aria-label={tr`Einsatz`}>
                {[0, ...betraege(state, 'geben')].map((x) => <button key={x} type="button" role="radio" aria-checked={x === einsatz} className="chip" onClick={() => setEinsatz(x)}>{x ? euro(state, x) : tr`Um die Ehre`}</button>)}
              </div>
            </div>
          )}
          <span className="field-label">{tr`Deine geheime Taktik`}</span>
          <ul className="job-list">
            {w.taktik.map((t, i) => (
              <li key={t}>
                <button type="button" className="job job-button" onClick={() => los((s) => herausfordern(s, w.id, i, einsatz))}>
                  <span className="job-emoji" aria-hidden="true">{w.emoji}</span>
                  <span className="job-info"><span className="job-title">{t}</span><span className="muted small">{tr`schlägt „${w.taktik[(i + 1) % 3]}“`}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {blatt === 'geld' && (
        <Sheet title={tr`Geld zwischen dir und ${n}`} onClose={zu}>
          <div className="field">
            <span className="field-label">{tr`Schenken`}</span>
            {d.genutzt.includes('geld') ? <p className="muted small">{tr`In diesem Zug schon gemacht.`}</p> : betraege(state, 'geben').length === 0 ? <p className="muted small">{tr`Dafür hast du gerade nichts übrig.`}</p> : (
              <div className="chip-row">{betraege(state, 'geben').map((x) => <button key={x} type="button" className="btn btn-secondary btn-small" onClick={() => los((s) => tue(s, content, 'geld', x))}>{euro(state, x)}</button>)}</div>
            )}
          </div>
          <div className="field">
            <span className="field-label">{tr`${n} um Geld bitten`}</span>
            {d.genutzt.includes('bitten') ? <p className="muted small">{tr`In diesem Zug hast du schon gefragt.`}</p> : (
              <div className="chip-row">{betraege(state, 'bitten').map((x) => <button key={x} type="button" className="btn btn-secondary btn-small" onClick={() => los((s) => bitten(s, x))}>{euro(state, x)}</button>)}</div>
            )}
          </div>
          {(ich > 0 || du > 0) && (
            <div className="field">
              <span className="field-label">{tr`Schulden`}</span>
              <div className="chip-row">
                {ich > 0 && <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money <= 0} onClick={() => los(zurueckzahlen)}>{tr`Zurückzahlen, bis zu ${euro(state, ich)}`}</button>}
                {du > 0 && <button type="button" className="btn btn-secondary btn-small" disabled={d.genutzt.includes('eintreiben')} onClick={() => los(eintreiben)}>{tr`${euro(state, du)} eintreiben`}</button>}
              </div>
            </div>
          )}
        </Sheet>
      )}

      {blatt === 'liebe' && (
        <Sheet title={tr`${n} und du`} onClose={zu}>
          <ul className="job-list">
            {antraege(state).map(({ a, sperre }) => (
              <li key={a.id}>
                <button type="button" className="job job-button" disabled={!!sperre} onClick={() => los((s) => beantragen(s, a.id))}>
                  <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
                  <span className="job-info"><span className="job-title">{a.name}</span><span className="muted small">{sperre ?? a.hint}</span></span>
                </button>
              </li>
            ))}
            {(duell(state).band === 'paar' || duell(state).band === 'ehe') && (
              <li>
                <button type="button" className="job job-button" onClick={() => (sicher ? los(verlassen) : setSicher(true))}>
                  <span className="job-emoji" aria-hidden="true">💔</span>
                  <span className="job-info"><span className="job-title">{sicher ? tr`Ja, es ist aus` : d.band === 'ehe' ? tr`Die Scheidung einreichen` : tr`Schluss machen`}</span><span className="muted small">{d.band === 'ehe' ? tr`Wer mehr hat, gibt ein Drittel des Unterschieds ab.` : tr`${n} erfährt es bei der Übergabe.`}</span></span>
                </button>
              </li>
            )}
          </ul>
        </Sheet>
      )}
    </section>
  );
}
