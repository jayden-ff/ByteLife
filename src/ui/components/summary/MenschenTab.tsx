/* Lebensende, Reiter Menschen: Trauerfeier, Lieben, Kinder, Familie, Freunde und Tiere. */
import { useMemo } from 'react';
import type { GameState } from '../../../core';
import { classLine, classmates, classRole, funeral, life, peopleGroups, PET_KINDS, type PersonStory } from '../../../life';
import { numberLocale, tr } from '../../../i18n';
import { List } from '../List';
import { PersonFace } from '../PersonFace';

export function MenschenTab({ state }: { state: GameState }) {
  const g = useMemo(() => peopleGroups(state), [state]);
  const f = useMemo(() => funeral(state), [state]);
  const pets = life(state).pets ?? [];
  const role = classRole(state);
  const mates = classmates(state).filter((p) => p.role === 'bekannt' && (p.schule?.platz || p.bond >= 30)).map((p) => ({ p, line: classLine(state, p) }));
  return (
    <>
      <div className="funeral">
        <strong>{f.guests.toLocaleString(numberLocale())}</strong>
        <p>{f.guests === 1 ? tr`Mensch kam zur Beerdigung.` : tr`Menschen kamen zur Beerdigung.`}</p>
      </div>
      {f.notes.length > 0 && <ul className="funeral-notes">{f.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      <Group title={tr`Lieben`} list={g.love} state={state} empty={state.character.age >= 18 ? tr`Dein Herz blieb frei. Aufgeräumt war es immerhin.` : undefined} />
      <Group title={tr`Kinder`} list={g.kids} state={state} />
      <Group title={tr`Freunde`} list={g.friends} state={state} />
      <Group title={tr`Was du nicht mehr erfahren hast`} list={g.frueher} state={state} />
      {g.lost > 0 && <p className="muted small">{g.lost === 1 ? tr`Eine weitere Bekanntschaft hat sich mit der Zeit verloren.` : tr`${g.lost} weitere Bekanntschaften haben sich mit der Zeit verloren.`}</p>}
      <Group title={tr`Familie`} list={g.family} state={state} />
      <Group title={role ? tr`Alte Klasse, du warst: ${role.name}` : tr`Alte Klasse`} list={mates} state={state} />
      {pets.length > 0 && (
        <>
          <h3 className="summary-subtitle">{tr`Tiere`}</h3>
          <List className="job-list">
            {pets.map((p) => {
              const kind = PET_KINDS.find((k) => k.id === p.kind);
              return (
                <li key={p.id} className="job">
                  <span className="job-emoji" aria-hidden="true">{kind?.emoji ?? '🐾'}</span>
                  <span className="job-info">
                    <span className="job-title">{p.name}</span>
                    <span className="muted small">{p.alive ? tr`überlebt dich` : tr`wurde ${p.span}`}{p.tricks ? ` · ${p.tricks === 1 ? tr`1 Trick gelernt` : tr`${p.tricks} Tricks gelernt`}` : ''}</span>
                  </span>
                </li>
              );
            })}
          </List>
        </>
      )}
    </>
  );
}

function Group({ title, list, state, empty }: { title: string; list: PersonStory[]; state: GameState; empty?: string }) {
  if (!list.length && !empty) return null;
  return (
    <>
      <h3 className="summary-subtitle">{title}</h3>
      {!list.length ? <p className="muted">{empty}</p> : (
        <List className="job-list">
          {list.map(({ p, line }) => (
            <li key={p.id} className={`job${p.alive ? '' : ' is-gone'}`}>
              <PersonFace p={p} state={state} />
              <span className="job-info">
                <span className="job-title">{p.firstName}</span>
                <span className="muted small">{line}</span>
              </span>
            </li>
          ))}
        </List>
      )}
    </>
  );
}
