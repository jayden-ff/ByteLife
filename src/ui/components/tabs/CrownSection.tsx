/* Königshaus im Thema Menschen: Titel, Ansehen, Thronfolge, Termine, Erlasse. Ohne Bezug zur Krone unsichtbar. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { canStepDown, chooseHeir, coupRisk, decreeUsed, decreeViews, doDecree, doDuty, dutiesLeft, dutyViews, formatMoney, heirChoices, kroneView, life, renounce, rivalOf, spreadRumour } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Sheet } from '../Sheet';

type Open = 'termine' | 'erlass' | 'folge' | 'ende' | null;

const Standing = ({ emoji, label, value }: { emoji: string; label: string; value: number }) => (
  <li className="person">
    <div className="person-head">
      <span className="job-emoji" aria-hidden="true">{emoji}</span>
      <span className="job-info">
        <span className="job-title">{label}</span>
        <span className="muted small">{value >= 75 ? tr`verehrt dich` : value >= 50 ? tr`steht hinter dir` : value >= 30 ? tr`murrt` : tr`hat genug von dir`}</span>
        <span className="bond" aria-label={tr`Ansehen ${value} von 100`}><span style={{ transform: `scaleX(${value / 100})` }} /></span>
      </span>
    </div>
  </li>
);

/** „Volk +8 · Hof −3“ */
const delta = (volk: number, hof: number) =>
  [[tr`Volk`, volk] as const, [tr`Palast`, hof] as const].filter(([, n]) => n).map(([l, n]) => `${l} ${n > 0 ? '+' : '−'}${Math.abs(n)}`).join(' · ');

export function CrownSection({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<Open>(null);
  const v = kroneView(state);
  if (!v) return null;
  const close = () => setOpen(null);
  const duties = dutyViews(state);
  const left = dutiesLeft(state);
  const rival = rivalOf(state);
  const heirs = heirChoices(state);
  const risk = Math.round(coupRisk(state) * 100);
  const whispered = life(state).actionsThisYear.includes('krone:intrige');

  return (
    <section className="activity-section">
      <h3 className="section-title">👑 {v.realm.reich}</h3>
      <p>
        <strong>{v.title}</strong>
        {v.place > 0 && <> · {tr`Platz ${v.place} der Thronfolge`}</>}
        {v.rules && v.reignYears > 0 && <> · {v.reignYears === 1 ? tr`seit 1 Jahr` : tr`seit ${v.reignYears} Jahren`}</>}
      </p>
      <p className="muted small">
        <span style={{ display: 'block' }}>{v.realm.info}</span>
        {v.active && v.monarchLabel && <span style={{ display: 'block' }}>{tr`Auf dem Thron: ${v.monarch}, ${v.monarchLabel}`}</span>}
        {v.active && v.apanage > 0 && <span style={{ display: 'block' }}>{tr`Der Hof zahlt dir ${formatMoney(v.apanage, state)} im Jahr. Ohne Termine wird gekürzt.`}</span>}
        {v.rank === 'kindkoenig' && <span style={{ display: 'block' }}>{tr`Bis du 18 bist, regiert der Kronrat für dich.`}</span>}
        {v.rules && risk > 0 && <span style={{ display: 'block' }}>{tr`🔥 Gefahr eines Umsturzes: ${risk} % im Jahr`}</span>}
      </p>
      {v.active && (
        <>
          <List className="job-list">
            <Standing emoji="🧑‍🤝‍🧑" label={tr`Das Volk`} value={v.volk} />
            <Standing emoji="🏰" label={tr`Der Palast`} value={v.hof} />
          </List>
          <div className="chip-row">
            {duties.length > 0 && <button type="button" className="btn btn-secondary btn-small" disabled={!left} onClick={() => setOpen('termine')}>{tr`🗓️ Termine`} · {left}</button>}
            {v.rules && <button type="button" className="btn btn-secondary btn-small" disabled={decreeUsed(state)} onClick={() => setOpen('erlass')}>{tr`📜 Erlass`}</button>}
            <button type="button" className="btn btn-secondary btn-small" onClick={() => setOpen('folge')}>{tr`👑 Thronfolge`}</button>
            {canStepDown(state) && <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen('ende')}>{v.rules ? tr`Abdanken` : tr`Titel ablegen`}</button>}
          </div>
        </>
      )}

      {open === 'termine' && (
        <Sheet title={left === 1 ? tr`🗓️ Noch ein Termin dieses Jahr` : tr`🗓️ Noch ${left} Termine dieses Jahr`} onClose={close}>
          <List className="job-list">
            {duties.map((d) => (
              <li key={d.id}>
                <button type="button" className="job job-button" disabled={d.used || !left} onClick={() => { close(); game.run((s) => doDuty(s, d.id)); }}>
                  <span className="job-emoji" aria-hidden="true">{d.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{d.label}</span>
                    <span className="muted small">{d.used ? tr`Dieses Jahr schon gemacht.` : `${delta(d.volk, d.hof)} · ${Math.round(d.chance * 100)} %`}</span>
                  </span>
                </button>
              </li>
            ))}
          </List>
        </Sheet>
      )}

      {open === 'erlass' && (
        <Sheet title={tr`📜 Ein Erlass im Jahr`} onClose={close}>
          <List className="job-list">
            {decreeViews(state).map((d) => (
              <li key={d.id}>
                <button type="button" className="job job-button" disabled={!!d.locked} onClick={() => { close(); game.run((s) => doDecree(s, d.id)); }}>
                  <span className="job-emoji" aria-hidden="true">{d.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{d.label}</span>
                    <span className="muted small">{d.locked ?? [delta(d.volk, d.hof), d.money ? (d.money > 0 ? tr`bringt Geld` : tr`kostet Geld`) : ''].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </List>
        </Sheet>
      )}

      {open === 'folge' && (
        <Sheet title={tr`👑 Wer kommt als Nächstes?`} onClose={close}>
          {v.line.length === 0 && <p>{tr`Niemand. Der Kronrat schläft schlecht.`}</p>}
          <List className="job-list">
            {v.line.map((c, i) => {
              const pick = i > 0 && heirs.some((h) => h.key === c.key);
              return (
                <li key={c.key} className="person">
                  <div className="person-head">
                    <span className="job-emoji" aria-hidden="true">{i === 0 ? '👑' : c.me ? '⭐' : '🎖️'}</span>
                    <span className="job-info">
                      <span className="job-title">{i + 1}. {c.firstName}</span>
                      <span className="muted small">{c.label} · {c.age} {tr`Jahre`}</span>
                    </span>
                  </div>
                  {pick && <div className="chip-row"><button type="button" className="btn btn-secondary btn-small" onClick={() => { close(); game.run((s) => chooseHeir(s, c.key)); }}>{tr`Auf Platz 1 setzen`}</button></div>}
                  {rival?.key === c.key && (
                    <div className="chip-row">
                      <button type="button" className="btn btn-secondary btn-small btn-danger" disabled={whispered} onClick={() => { close(); game.run(spreadRumour); }}>{tr`🤫 Gerücht streuen`} · {Math.round(rival.chance * 100)} %</button>
                    </div>
                  )}
                </li>
              );
            })}
          </List>
        </Sheet>
      )}

      {open === 'ende' && (
        <Sheet title={v.rules ? tr`Die Krone ablegen?` : tr`Den Titel ablegen?`} onClose={close}>
          <p>{v.rules ? tr`Der Nächste in der Thronfolge übernimmt sofort. Zurück geht es nicht.` : tr`Kein Geld vom Hof, kein Thron, keine Termine. Zurück geht es nicht.`}</p>
          <div className="sheet-actions">
            <button type="button" className="btn btn-secondary" onClick={close}>{tr`Doch nicht`}</button>
            <button type="button" className="btn btn-primary" onClick={() => { close(); game.run((s) => renounce(s, content)); }}>{v.rules ? tr`Abdanken` : tr`Titel ablegen`}</button>
          </div>
        </Sheet>
      )}
    </section>
  );
}
