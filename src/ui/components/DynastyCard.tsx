import { useState } from 'react';
import type { GameState } from '../../core';
import { DYNASTY_ACHIEVEMENTS, dynastyView, eurToLocal, formatMoney, living, personAge, type DynastyMember, type Gender } from '../../life';
import { LineChart } from './charts/LineChart';
import { tr } from '../../i18n';

const face = (g: Gender, age: number) => (age >= 65 ? (g === 'f' ? '👵' : '👴') : g === 'f' ? '👩' : '👨');

/**
 * Familie über Generationen: eine Zeile auf der Hauptansicht (ab der 2. Generation),
 * antippen öffnet Stammbaum, Generationen mit Vermögen und Dynastie-Erfolge.
 */
export function DynastyCard({ state }: { state: GameState }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'baum' | 'generationen' | 'erfolge'>('baum');
  const d = dynastyView(state);
  if (d.generation < 2) return null;
  const money = (eur: number) => formatMoney(eurToLocal(state, eur), state);

  return (
    <section className="history dynasty">
      <button type="button" className="history-head" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="info-emoji" aria-hidden="true">🌳</span>
        <span className="history-title">
          <span className="history-label">{tr`Familie`} {d.name}</span>
          <strong>{d.generation}{tr`. Generation`}</strong>
        </span>
        {d.achievements.length > 0 && <span className="dynasty-badges" aria-label={tr`${d.achievements.length} Dynastie-Erfolge`}>{d.achievements.slice(-3).map((a) => a.emoji).join('')}</span>}
        <span className="history-chevron" aria-hidden="true">›</span>
      </button>
      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="dynasty-title" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 id="dynasty-title" className="sheet-title">{tr`🌳 Familie`} {d.name}</h2>
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{tr`Schließen`}</button>
            </div>
            <div className="segmented" role="tablist">
              <button type="button" role="tab" aria-selected={view === 'baum'} className={view === 'baum' ? 'is-active' : ''} onClick={() => setView('baum')}>{tr`🌳 Stammbaum`}</button>
              <button type="button" role="tab" aria-selected={view === 'generationen'} className={view === 'generationen' ? 'is-active' : ''} onClick={() => setView('generationen')}>{tr`💰 Vermögen`}</button>
              <button type="button" role="tab" aria-selected={view === 'erfolge'} className={view === 'erfolge' ? 'is-active' : ''} onClick={() => setView('erfolge')}>{tr`🏆 Erfolge`}</button>
            </div>
            {view === 'baum' && <Tree state={state} />}
            {view === 'generationen' && (
              <>
                <LineChart
                  ages={[...d.members.map((m) => m.gen), d.generation]}
                  values={[...d.members.map((m) => eurToLocal(state, m.worthEur)), eurToLocal(state, d.current.worthEur)]}
                  format={(v) => formatMoney(v, state)}
                  height={150}
                  label={tr`Vermögen je Generation`}
                  xLabel={(g, where) => (where === 'tip' ? tr`in Generation ${g}` : tr`Gen. ${g}`)}
                />
                <ul className="job-list gen-list">
                  {d.members.map((m) => (
                    <li key={m.gen} className="job">
                      <span className="job-emoji" aria-hidden="true">{face(m.gender, m.age)}</span>
                      <span className="job-info">
                        <span className="job-title">{m.gen}. {m.firstName} {m.lastName}</span>
                        <span className="muted small">{m.age} {tr`Jahre ·`} {m.business ? `🏭 ${m.business}` : (m.job ?? tr`ohne Job`)}{m.education ? ` · ${m.education}` : ''}</span>
                      </span>
                      <span className="gen-worth">{money(m.worthEur)}</span>
                    </li>
                  ))}
                  <li className="job is-current">
                    <span className="job-emoji" aria-hidden="true">🌱</span>
                    <span className="job-info">
                      <span className="job-title">{d.generation}. {d.current.firstName} {d.current.lastName}</span>
                      <span className="muted small">{d.current.age} {tr`Jahre ·`} {d.current.alive ? 'lebt' : 'verstorben'}</span>
                    </span>
                    <span className="gen-worth">{money(d.current.worthEur)}</span>
                  </li>
                </ul>
                <p className="muted small">{tr`🧾 Erbschaftssteuer über alle Generationen:`} {money(d.totalTaxEur)}{d.trust ? tr` · 💼 Treuhand bis 18: ${formatMoney(d.trust.amount, state)}` : ''}{d.firm ? tr` · 🏭 ${d.firm.name} seit Generation ${d.firm.since}` : ''}</p>
              </>
            )}
            {view === 'erfolge' && (
              <ul className="achievements">
                {DYNASTY_ACHIEVEMENTS.map((a) => {
                  const got = d.achievements.find((x) => x.id === a.id);
                  return (
                    <li key={a.id} className={`achievement${got ? '' : ' is-locked'}`}>
                      <span className="achievement-title">{got ? a.emoji : '🔒'} {a.title}</span>
                      <span className="muted small">{a.description}{got ? tr` Erreicht in Generation ${got.gen}.` : ''}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** Stammbaum als senkrechte Linie: je Generation die Person, Partner und Kinder, das weiterspielende Kind hervorgehoben. */
function Tree({ state }: { state: GameState }) {
  const d = dynastyView(state);
  const kids = living(state, 'kind').filter((p) => personAge(state, p) >= 0);
  return (
    <ol className="tree">
      {d.members.map((m: DynastyMember) => (
        <li key={m.gen} className="tree-gen">
          <div className="tree-person">
            <span className="tree-face" aria-hidden="true">{face(m.gender, m.age)}</span>
            <span>
              <strong>{m.firstName} {m.lastName}</strong> <span className="muted small">† {m.age}</span>
              {m.partner && <span className="muted small"> · ⚭ {m.partner}</span>}
            </span>
          </div>
          <div className="chip-row tree-kids">
            {m.children.map((c, i) => (
              <span key={i} className={`tree-kid${c.heir ? ' is-heir' : ''}${c.alive ? '' : ' is-gone'}`}>{c.heir ? '🌱' : c.gender === 'f' ? '👧' : '👦'} {c.name}</span>
            ))}
          </div>
        </li>
      ))}
      <li className="tree-gen is-current">
        <div className="tree-person">
          <span className="tree-face" aria-hidden="true">🌱</span>
          <span><strong>{d.current.firstName} {d.current.lastName}</strong> <span className="muted small">{d.current.alive ? tr`${d.current.age} Jahre` : `† ${d.current.age}`}</span></span>
        </div>
        {kids.length > 0 && (
          <div className="chip-row tree-kids">
            {kids.map((k) => (
              <span key={k.id} className="tree-kid">{k.gender === 'f' ? '👧' : '👦'} {k.firstName}</span>
            ))}
          </div>
        )}
      </li>
    </ol>
  );
}
