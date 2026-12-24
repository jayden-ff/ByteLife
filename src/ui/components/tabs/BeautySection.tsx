/* Schönheitsklinik im Thema Ich: Eingriff wählen, Klinik wählen, Pfusch beheben, Vorher-nachher-Bild zeigen. Ab 18. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { BEAUTY_AGE, beautyView, clinicViews, formatMoney, showResult, startOp, type OpGroup, type OpView } from '../../../life';
import { tr } from '../../../i18n';
import { ChanceBar } from '../charts/LineChart';
import { List } from '../List';
import { NameFace } from '../PersonFace';
import { Sheet } from '../Sheet';

const TABS: { id: OpGroup; label: string }[] = [
  { id: 'klein', label: tr`Klein` },
  { id: 'op', label: tr`Operation` },
  { id: 'extrem', label: tr`Ausgefallen` },
];

export function BeautySection({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<OpGroup>('klein');
  const [picked, setPicked] = useState<string | null>(null);
  if (state.character.age < BEAUTY_AGE) return null;
  const v = beautyView(state);
  const op = v.ops.find((o) => o.def.id === picked);
  const repair = v.ops.find((o) => o.def.gruppe === 'korrektur');
  const close = () => { setOpen(false); setPicked(null); };
  const pick = (id: string) => { setPicked(id); setOpen(true); };

  const row = (o: OpView) => (
    <li key={o.def.id} className="job">
      <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
      <div className="job-info">
        <span className="job-title">{o.def.name}</span>
        <span className="muted small">{o.def.desc}</span>
      </div>
      <button type="button" className="btn btn-secondary btn-small" disabled={!!o.reason} onClick={() => pick(o.def.id)}>
        {o.reason ?? tr`ab ${formatMoney(o.from, state)}`}
      </button>
    </li>
  );

  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`💉 Schönheitsklinik`}</h3>
      {v.count > 0 && (
        <p className="muted small">
          {v.count === 1 ? tr`1 Eingriff` : tr`${v.count} Eingriffe`} · {tr`So wirkst du:`} {v.maskeText}
          {v.pfusch ? ` · ${tr`Pfusch: ${v.pfusch.name}`}` : ''}
        </p>
      )}
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" disabled={!!v.blocker} onClick={() => setOpen(true)}>{v.blocker ?? tr`Eingriff aussuchen`}</button>
        {repair && !v.blocker && <button type="button" className="btn btn-primary btn-small" disabled={!!repair.reason} onClick={() => pick(repair.def.id)}>{tr`🩹 Korrigieren`}</button>}
        {v.canShow && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run(showResult)}>{tr`📸 Vorher-nachher posten`}</button>}
      </div>
      {open && !op && (
        <Sheet title={tr`Was darf es sein?`} onClose={close}>
          <div className="segmented" role="tablist">
            {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-active' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
          </div>
          <ul className="job-list">{v.ops.filter((o) => o.def.gruppe === tab).map(row)}</ul>
          <p className="muted small">{tr`Pro Jahr ein kleiner Eingriff und eine Operation. Je mehr du machen lässt, desto künstlicher wirkst du und desto weniger bringt der nächste Eingriff.`}</p>
        </Sheet>
      )}
      {open && op && (
        <Sheet title={op.def.name} onClose={close}>
          <p className="muted">{op.def.desc} {tr`Wer soll ran?`}</p>
          <List className="job-list">
            {clinicViews(state, op.def.id).map((c) => (
              <li key={c.def.id} className="person">
                <div className="person-head">
                  <NameFace name={c.doctor} outfit="kittel" mood={Math.round(c.chance * 100)} />
                  <span className="job-info">
                    <span className="job-title">{c.def.name}</span>
                    <span className="muted small">{c.sign} · {c.doctor}</span>
                    <span className="muted small">{c.def.desc}</span>
                    <span className="small">⭐ {c.review}</span>
                    <ChanceBar percent={Math.round(c.chance * 100)} label={tr`Gelingt`} />
                  </span>
                </div>
                <div className="chip-row">
                  <button type="button" className="btn btn-primary btn-small" disabled={!!c.reason} onClick={() => { close(); game.run((s) => startOp(s, content, op.def.id, c.def.id)); }}>
                    {c.reason ? `${c.reason} · ${formatMoney(c.price, state)}` : tr`Termin für ${formatMoney(c.price, state)}`}
                  </button>
                </div>
              </li>
            ))}
          </List>
          {op.def.gruppe !== 'korrektur' && <button type="button" className="btn btn-ghost" onClick={() => setPicked(null)}>{tr`Anderer Eingriff`}</button>}
        </Sheet>
      )}
    </section>
  );
}
