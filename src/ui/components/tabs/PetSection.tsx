import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { adoptPet, formatMoney, life, PET_KINDS, petBlocker, petPrice, petViews, playWithPet } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { Bildchen } from '../../panorama/Bildchen';
import { variantOf } from '../../symbols/look';
import { Sheet } from '../Sheet';

/** Haustiere: Tiere mit Eigenart und Bindung, einmal im Jahr etwas zusammen machen, neue aufnehmen. */
export function PetSection({ game }: { game: Game }) {
  const { state } = game;
  const [choosing, setChoosing] = useState(false);
  const pets = petViews(state);
  const alive = pets.filter((p) => p.alive);
  const gone = pets.filter((p) => !p.alive);
  if (state.character.age < 18 && !pets.length) return null;
  const blocker = petBlocker(state);
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🐾 Haustiere`}</h3>
      <List className="job-list">
        {alive.map((p) => {
          const used = life(state).actionsThisYear.includes(`tier:${p.id}`);
          return (
            <li key={p.id} className="person">
              <div className="person-head">
                <Bildchen art="tier" id={p.kind} n={p.id + variantOf(p.name)} />
                <span className="job-info">
                  <span className="job-title">{p.name}</span>
                  <span className="muted small">{p.label} · {p.age} {tr`Jahre`} · {p.traitLabel}{p.tricks ? ` · ${p.tricks === 1 ? tr`1 Trick` : tr`${p.tricks} Tricks`}` : ''}</span>
                  <span className="bond" aria-label={tr`Bindung ${p.bond} von 100`}><span style={{ transform: `scaleX(${p.bond / 100})` }} /></span>
                </span>
              </div>
              <div className="chip-row">
                {used ? <span className="muted small">{tr`Dieses Jahr schon etwas zusammen gemacht.`}</span> : (
                  <>
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => playWithPet(s, p.id, 'zeit'))}>{tr`Zeit verbringen`}</button>
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => playWithPet(s, p.id, 'trick'))}>{tr`Trick üben`}</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </List>
      {gone.length > 0 && <p className="muted small">{tr`🕯️ In Erinnerung:`} {gone.map((p) => p.name).join(', ')}</p>}
      {!blocker && (
        <div className="chip-row">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => setChoosing(true)}>{tr`Tier aufnehmen`}</button>
        </div>
      )}
      {choosing && (
        <Sheet title={tr`🐾 Wer darf einziehen?`} onClose={() => setChoosing(false)}>
          <List className="job-list">
            {PET_KINDS.map((k) => (
              <li key={k.id}>
                <button type="button" className="job job-button" disabled={state.character.money < petPrice(state, k)} onClick={() => { setChoosing(false); game.run((s) => adoptPet(s, k.id)); }}>
                  <Bildchen art="tier" id={k.id} n={1} />
                  <span className="job-info">
                    <span className="job-title">{k.label}</span>
                    <span className="muted small">{tr`${formatMoney(petPrice(state, k), state)}, danach ${formatMoney(petPrice(state, { ...k, price: k.yearly }), state)} im Jahr`} · {tr`wird ${k.years[0]} bis ${k.years[1]}`}</span>
                  </span>
                </button>
              </li>
            ))}
          </List>
        </Sheet>
      )}
    </section>
  );
}
