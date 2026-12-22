/* Abschnitt „Deine Klasse“ im Thema Menschen: in der Schulzeit offen, danach hinter einem Knopf. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { BREAKS, breaksLeft, classClique, schoolEmoji, classLine, classmates, classQuote, classRole, classTag, inClass, interact, interactionsFor, life, type Person } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { PersonFace } from '../PersonFace';
import { Sheet } from '../Sheet';

const RANK = (p: Person) => (p.schule?.platz === 'schwarm' ? 0 : p.schule?.platz === 'rivale' ? 1 : p.role !== 'bekannt' ? 2 : p.schule?.platz === 'lehrer' ? 4 : 3);

export function KlasseSection({ game }: { game: Game }) {
  const { state } = game;
  const [sheet, setSheet] = useState(false);
  const list = classmates(state).sort((a, b) => RANK(a) - RANK(b) || b.bond - a.bond);
  if (!list.length) return null;
  const now = inClass(state);
  const role = classRole(state);
  const clique = classClique(state);
  const left = breaksLeft(state);
  return (
    <section className="activity-section">
      <h3 className="section-title">{now ? tr`🎒 Deine Klasse` : tr`🎒 Deine alte Klasse`}</h3>
      {role && <p>{role.emoji} <strong>{role.name}</strong>. {now ? role.desc : tr`So erinnert man sich an dich.`}</p>}
      {now ? (
        <>
          <p className="muted small">
            {clique && <>{tr`Deine Leute: ${clique.name}.`} </>}
            {left > 0 ? tr`Noch ${left} von ${BREAKS} Pausen in diesem Jahr.` : tr`Alle Pausen für dieses Jahr sind verbraucht.`}
          </p>
          <Rows list={list} game={game} />
        </>
      ) : (
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => setSheet(true)}>{tr`Was wurde aus ihnen?`}</button>
        </div>
      )}
      {sheet && !now && <Sheet title={tr`🎒 Deine alte Klasse`} onClose={() => setSheet(false)}><Rows list={list} game={game} /></Sheet>}
    </section>
  );
}

function Rows({ list, game }: { list: Person[]; game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <List className="job-list">
      {list.map((p) => {
        const known = p.role !== 'bekannt';
        const used = life(state).actionsThisYear.includes(`p:${p.id}`);
        // Wer schon im Bekanntenkreis ist, hat seine Aktionen unter „Deine Menschen“.
        const acts = known ? [] : interactionsFor(state, p).filter((a) => a.id.startsWith('k_'));
        const tag = classTag(state, p);
        return (
          <li key={p.id} className="person">
            <button type="button" className="person-head" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
              <PersonFace p={p} state={state} />
              <span className="job-info">
                <span className="job-title">{p.firstName} {p.lastName}</span>
                {tag && <span className="small">{tag}</span>}
                <span className="muted small">{classLine(state, p)}</span>
                <span className="bond" aria-label={tr`Bindung ${p.bond} von 100`}><span style={{ transform: `scaleX(${p.bond / 100})` }} /></span>
              </span>
            </button>
            {open === p.id && (
              <>
                <p className="small">{schoolEmoji(p)} {classQuote(p)}</p>
                <div className="chip-row">
                  {acts.map((a) => (
                    <button key={a.id} type="button" className="btn btn-secondary btn-small" disabled={used} onClick={() => game.run((s) => interact(s, content, p.id, a.id))}>
                      {a.emoji} {a.label}{a.chance !== undefined ? ` · ${Math.round(a.chance * 100)} %` : ''}
                    </button>
                  ))}
                  {used && <span className="muted small">{tr`Dieses Jahr schon etwas zusammen gemacht.`}</span>}
                  {known && <span className="muted small">{tr`Mehr dazu oben bei deinen Menschen.`}</span>}
                </div>
              </>
            )}
          </li>
        );
      })}
    </List>
  );
}
