import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { startDate, interact, life, interactionsFor, partnerOf, people, personAge, roleLabel, type Person, type Role, formatMoney } from '../../../life';
import type { GameState } from '../../../core';
import { tr } from '../../../i18n';
import { world } from '../../../world';
import { Face, variantOf } from '../../symbols/Face';
import { List } from '../List';

const ORDER: Role[] = ['ehepartner', 'partner', 'kind', 'mutter', 'vater', 'grosseltern', 'geschwister', 'freund', 'chef', 'kollege', 'ex', 'bekannt'];

export function PeopleTab({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const pd = people(state);
  const list = pd.list
    .filter((p) => p.alive && !p.temp && personAge(state, p) >= 0)
    .sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || b.bond - a.bond);
  const lost = pd.list.filter((p) => !p.alive);
  const age = state.character.age;

  return (
    <>
      {age >= 16 && !partnerOf(state) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`💘 Liebe`}</h3>
          <div className="chip-row">
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startDate(s, content, 'ausgehen'))}>{tr`🍸 Ausgehen`}</button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startDate(s, content, 'app'))}>{tr`📱 Dating-App`}</button>
          </div>
        </section>
      )}

      <section className="activity-section">
        <h3 className="section-title">{tr`👥 Deine Menschen`}</h3>
        <List className="job-list">
          {list.map((p) => (
            <PersonRow key={p.id} p={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} game={game} />
          ))}
        </List>
        {list.length === 0 && <p className="muted small">{tr`Noch niemand. Das ändert sich.`}</p>}
        {lost.length > 0 && <p className="muted small" style={{ marginTop: 10 }}>{tr`🕯️ In Erinnerung:`} {lost.map((p) => p.firstName).join(', ')}</p>}
      </section>
    </>
  );
}

function PersonRow({ p, open, onToggle, game }: { p: Person; open: boolean; onToggle: () => void; game: Game }) {
  const { state, content } = game;
  const acts = interactionsFor(state, p);
  const used = life(state).actionsThisYear.includes(`p:${p.id}`);
  return (
    <li className="person">
      <button type="button" className="person-head" onClick={onToggle} aria-expanded={open}>
        <PersonFace p={p} state={state} />
        <span className="job-info">
          <span className="job-title">{p.firstName} {p.lastName}</span>
          <span className="muted small">{roleLabel(p)} · {personAge(state, p)} {tr`Jahre`}{p.occupation ? ` · ${p.occupation}` : ''}</span>
          <span className="bond" aria-label={tr`Bindung ${p.bond} von 100`}><span style={{ transform: `scaleX(${p.bond / 100})` }} /></span>
        </span>
      </button>
      {open && (
        <div className="chip-row">
          {acts.map((a) => (
            <button key={a.id} type="button" className={`btn btn-secondary btn-small${['trennen', 'streit', 'abbrechen'].includes(a.id) ? ' btn-danger' : ''}`} disabled={!!used} onClick={() => game.run((s) => interact(s, content, p.id, a.id))}>
              {a.emoji} {a.label}{a.cost ? ` · ${formatMoney(a.cost, state)}` : ''}
            </button>
          ))}
          {used && <span className="muted small">{tr`Dieses Jahr schon etwas zusammen gemacht.`}</span>}
        </div>
      )}
    </li>
  );
}

const HAIR = ['schwarz', 'braun', 'blond', 'rot', 'braun', 'schwarz'] as const;
const EYES = ['braun', 'blau', 'grün', 'braun', 'grau'] as const;
const FAMILY: Role[] = ['mutter', 'vater', 'geschwister', 'kind', 'grosseltern'];

/** Gesicht einer Person: Familie ähnelt der Figur, alle anderen bekommen ein festes eigenes Aussehen. */
function PersonFace({ p, state }: { p: Person; state: GameState }) {
  const v = variantOf(p.id + p.firstName);
  const look = world(state).appearance;
  const family = FAMILY.includes(p.role) && look;
  return (
    <Face
      className="person-face"
      age={personAge(state, p)}
      gender={p.gender === 'f' ? 'female' : 'male'}
      skin={family ? look.skinTone : 1 + (v % 5)}
      hair={family && v % 3 !== 0 ? look.hair : HAIR[v % HAIR.length]}
      eyes={family && v % 2 ? look.eyes : EYES[v % EYES.length]}
      mood={p.bond}
      variant={v}
    />
  );
}
