/* Abschnitt „Von früher“ im Thema Menschen: Leute ohne Kontakt, mit dem letzten Stand, den die Figur kennt. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { BACK_BOND, fateView, formatMoney, interact, interactionsFor, life, lostPeople, people, roleLabel, type Person } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { PersonFace } from '../PersonFace';
import { Sheet } from '../Sheet';

const OWN = /^f_/;

export function FrueherSection({ game }: { game: Game }) {
  const { state } = game;
  const [sheet, setSheet] = useState(false);
  const ex = people(state).list.filter((p) => p.alive && !p.temp && p.role === 'ex' && p.bond < BACK_BOND);
  const list = [...ex, ...lostPeople(state)];
  if (!list.length) return null;
  const debts = list.filter((p) => (p.fate?.schuld ?? 0) > 0).length;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🕰️ Von früher`}</h3>
      <p className="muted small">{list.length === 1 ? tr`Ein Mensch, der ohne dich weiterlebt.` : tr`${list.length} Menschen, die ohne dich weiterleben.`} {debts > 0 && tr`Bei jemandem hast du noch Schulden.`}</p>
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" onClick={() => setSheet(true)}>{tr`Letzter Stand`}</button>
      </div>
      {sheet && <Sheet title={tr`🕰️ Von früher`} onClose={() => setSheet(false)}><Rows list={list} game={game} /></Sheet>}
    </section>
  );
}

function Rows({ list, game }: { list: Person[]; game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [echo, setEcho] = useState('');
  return (
    <>
      {echo && <p role="status">{echo}</p>}
      <List className="job-list">
        {list.map((p) => {
          const v = fateView(state, p);
          const acts = interactionsFor(state, p);
          const own = acts.filter((a) => OWN.test(a.id));
          const rest = acts.filter((a) => !OWN.test(a.id) && !a.dark);
          const used = life(state).actionsThisYear.includes(`p:${p.id}`);
          return (
            <li key={p.id} className="person">
              <button type="button" className="person-head" onClick={() => { setOpen(open === p.id ? null : p.id); setAll(false); }} aria-expanded={open === p.id}>
                <PersonFace p={p} state={state} />
                <span className="job-info">
                  <span className="job-title">{p.firstName} {p.lastName}</span>
                  <span className="muted small">{roleLabel(p)}{v?.gesehen !== undefined ? ` · ${tr`zuletzt gehört mit ${v.gesehen}`}` : ''}</span>
                  {v && <span className="small">{v.emoji} {v.lage}{v.weg === 'bruch' ? ` · ${tr`im Streit`}` : ''}{v.schuld > 0 ? ` · ${tr`offen: ${formatMoney(v.schuld, state)}`}` : ''}</span>}
                </span>
              </button>
              {open === p.id && (
                <>
                  {v?.news.slice(0, 2).map((x) => <p key={x.text} className="muted small">{tr`Mit ${x.age}:`} {x.text}</p>)}
                  <div className="chip-row">
                    {(all ? rest : own).map((a) => (
                      <button
                        key={a.id} type="button" className={`btn btn-secondary btn-small${a.id === 'f_loslassen' ? ' btn-danger' : ''}`}
                        disabled={(used && a.id !== 'f_suchen') || (a.cost ?? 0) > Math.max(0, state.character.money)}
                        onClick={() => { const r = interact(state, content, p.id, a.id); setEcho(r.text); game.run(() => r); }}
                      >
                        {a.emoji} {a.label}{a.cost ? ` · ${formatMoney(a.cost, state)}` : ''}{a.chance !== undefined ? ` · ${Math.round(a.chance * 100)} %` : ''}
                      </button>
                    ))}
                    {rest.length > 0 && <button type="button" className="btn btn-ghost btn-small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? tr`Zurück` : tr`Mehr`}</button>}
                    {used && <span className="muted small">{tr`Dieses Jahr schon etwas zusammen gemacht.`}</span>}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </List>
    </>
  );
}
