/* Samtly im Thema Ruhm: Profil anlegen, Drehs, Sonderwünsche, Preis, Studio. Nur ab 18 sichtbar (samtlyVisible). */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  answerWish,
  buySamtly,
  closeSamtly,
  compactNumber,
  formatMoney,
  openSamtly,
  samtlyView,
  samtlyVisible,
  SAMTLY_PRICES,
  setSamtlyPrice,
  shoot,
  studioCost,
  unmask,
  type SamtlyView,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';

const tone = (good: number) => (good >= 60 ? 'is-good' : good >= 35 ? 'is-mid' : 'is-bad');

export function SamtlySection({ game }: { game: Game }) {
  const { state } = game;
  if (!samtlyVisible(state)) return null;
  const v = samtlyView(state);
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🍑 Samtly`}</h3>
      {v ? <Studio game={game} v={v} /> : <Start game={game} />}
    </section>
  );
}

function Start({ game }: { game: Game }) {
  return (
    <>
      <p className="muted small">{tr`Fans zahlen im Monat, du zeigst dich von deiner samtigsten Seite. Mit Maske bleibt es eher geheim, ohne kommen mehr Fans.`}</p>
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => openSamtly(s, true))}>{tr`🎭 Mit Maske starten`}</button>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => openSamtly(s, false))}>{tr`💋 Ohne Maske starten`}</button>
      </div>
    </>
  );
}

function Studio({ game, v }: { game: Game; v: SamtlyView }) {
  const { state } = game;
  const { data: d } = v;
  const [more, setMore] = useState(false);
  const cost = studioCost(state);
  return (
    <>
      <div className="person">
        <div className="person-head">
          <span className="job-emoji" aria-hidden="true">{d.mask ? '🎭' : '💋'}</span>
          <span className="job-info">
            <span className="job-title">{d.name}{v.star ? ' ⭐' : ''}</span>
            <span className="muted small">{d.known ? tr`Dein Umfeld weiß Bescheid` : tr`Noch dein Geheimnis`}</span>
            <span className="bond" aria-label={tr`Laune der Fans ${Math.round(d.mood)} von 100`}><span style={{ transform: `scaleX(${d.mood / 100})` }} /></span>
          </span>
        </div>
        <dl className="kpi-grid">
          <div><dt>{tr`Fans`}</dt><dd>{compactNumber(d.fans)}</dd></div>
          <div><dt>{tr`Im Jahr etwa`}</dt><dd>{formatMoney(v.yearly, state)}</dd></div>
          <div><dt>{tr`Drehs übrig`}</dt><dd>{d.shootsLeft}/{v.budget}</dd></div>
        </dl>
      </div>

      {v.wishes.length > 0 && (
        <List key="wuensche" className="job-list">
          {v.wishes.map(({ def, pay }) => (
            <li key={def.id} className="job">
              <span className="job-emoji" aria-hidden="true">{def.emoji}</span>
              <div className="job-info">
                <span className="job-title">{tr`Sonderwunsch`} · {formatMoney(pay[0], state)} – {formatMoney(pay[1], state)}</span>
                <span className="muted small">{def.text}</span>
                <div className="chip-row">
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => answerWish(s, def.id, true))}>{tr`Na gut`}</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => answerWish(s, def.id, false))}>{tr`Lieber nicht`}</button>
                </div>
              </div>
            </li>
          ))}
        </List>
      )}

      <List key="drehs" className="job-list">
        {[...v.shoots].sort((a, b) => Number(!!a.reason) - Number(!!b.reason)).map(({ def, reason, quality, leak, cost: price }) => (
          <li key={def.id} className={`job${reason ? ' is-locked' : ''}`}>
            <span className="job-emoji" aria-hidden="true">{def.emoji}</span>
            <div className="job-info">
              <span className="job-title">{def.label}</span>
              <span className="muted small">{reason ?? def.hint}</span>
              {!reason && (
                <span className="samtly-odds">
                  <span className={`scene-badge ${tone(quality)}`}>{tr`Güte ${quality}`}</span>
                  {leak > 0 && <span className={`scene-badge ${tone(100 - leak * 4)}`}>{tr`fliegt auf ${leak} %`}</span>}
                </span>
              )}
            </div>
            <button type="button" className="btn btn-secondary btn-small" disabled={!!reason} onClick={() => game.run((s) => shoot(s, def.id))}>{price ? formatMoney(price, state) : tr`Drehen`}</button>
          </li>
        ))}
      </List>

      <div className="segmented" role="radiogroup" aria-label={tr`Abopreis`}>
        {SAMTLY_PRICES.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={d.price === p.id} className={d.price === p.id ? 'is-active' : ''} onClick={() => d.price !== p.id && game.run((s) => setSamtlyPrice(s, p.id))}>{p.label}</button>
        ))}
      </div>
      <div className="chip-row">
        <button type="button" className="btn btn-ghost btn-small" aria-expanded={more} onClick={() => setMore(!more)}>{more ? tr`Weniger` : tr`⚙️ Studio und Profil`}</button>
        {more && (
          <>
            {!d.studio && <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money < cost} onClick={() => game.run((s) => buySamtly(s, 'studio'))}>{tr`💡 Studio einrichten`} · {formatMoney(cost, state)}</button>}
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => buySamtly(s, 'chat'))}>{d.chat ? tr`💬 Chat-Team entlassen` : tr`💬 Chat-Team für 15 %`}</button>
            {d.mask && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => unmask(s))}>{tr`🎭 Maske fallen lassen`}</button>}
            <button type="button" className="btn btn-ghost btn-small btn-danger" onClick={() => game.run((s) => closeSamtly(s))}>{tr`🚪 Profil löschen`}</button>
          </>
        )}
      </div>
    </>
  );
}
