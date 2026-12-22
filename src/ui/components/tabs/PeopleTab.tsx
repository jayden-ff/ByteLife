/* Thema Menschen: Beziehungen, Aktionen mit Personen, Haustiere. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { adultOk, nightBlocker, nightCost, startNight, startDate, setWill, willCost, willKids, interact, life, interactionsFor, partnerOf, people, personAge, roleLabel, currentStage, parentView, yearlyStudyCost, type Person, type Role, formatMoney } from '../../../life';
import { tr } from '../../../i18n';
import { PersonFace } from '../PersonFace';
import { List } from '../List';
import { Sheet } from '../Sheet';
import { CrownSection } from './CrownSection';
import { KlasseSection } from './KlasseSection';

const ORDER: Role[] = ['ehepartner', 'partner', 'kind', 'mutter', 'vater', 'grosseltern', 'geschwister', 'freund', 'chef', 'kollege', 'ex', 'bekannt'];

const CUSTODY = { ich: tr`lebt bei dir`, ex: tr`lebt beim anderen Elternteil`, beide: tr`lebt abwechselnd bei euch` };

export function PeopleTab({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const pd = people(state);
  const list = pd.list
    .filter((p) => p.alive && !p.temp && personAge(state, p) >= 0)
    .sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role) || b.bond - a.bond);
  const lost = pd.list.filter((p) => !p.alive);
  const age = state.character.age;
  const nights = adultOk(state);

  return (
    <>
      <CrownSection game={game} />
      {age >= 16 && (!partnerOf(state) || nights) && (
        <section className="activity-section">
          <h3 className="section-title">{tr`💘 Liebe`}</h3>
          <div className="chip-row">
            {!partnerOf(state) && <>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startDate(s, content, 'ausgehen'))}>{tr`🍸 Ausgehen`}</button>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => startDate(s, content, 'app'))}>{tr`📱 Dating-App`}</button>
            </>}
            {nights && <button type="button" className="btn btn-secondary btn-small" disabled={!!nightBlocker(state)} onClick={() => game.run((s) => startNight(s, content))}>{tr`🌙 Wilde Nacht`} · {formatMoney(nightCost(state), state)}</button>}
          </div>
          {nights && nightBlocker(state) && <p className="muted small">{nightBlocker(state)}</p>}
          {nights && partnerOf(state) && !nightBlocker(state) && <p className="muted small">{tr`Du bist vergeben. Die Nacht fragt nicht danach, zu Hause schon.`}</p>}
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
      <KlasseSection game={game} />
      <ParentSection game={game} />
      <WillSection game={game} />
    </>
  );
}

/** Was die Eltern gerade zahlen, bis 30. Mehr herausholen geht über die Person (elternhilfe.ts). */
function ParentSection({ game }: { game: Game }) {
  const { state } = game;
  const cur = currentStage(state);
  const v = parentView(state, cur ? yearlyStudyCost(state, cur.stage, cur.enrollment.tuition) : 0);
  if (!v) return null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`👪 Rückhalt deiner Eltern`}</h3>
      <p>{v.line}</p>
      <p className="muted small">
        {v.stopped ? <span style={{ display: 'block' }}>{tr`Der Geldhahn ist zugedreht. Vorerst.`}</span> : <>
          {v.pocket > 0 && <span style={{ display: 'block' }}>{tr`🪙 Taschengeld: ${formatMoney(v.pocket, state)} im Monat`}</span>}
          {v.study && <span style={{ display: 'block' }}>{tr`🎓 Ausbildung: Eltern ${formatMoney(v.study.pay, state)}, du ${formatMoney(v.study.cost - v.study.pay, state)} im Jahr`}</span>}
        </>}
        {v.total > 0 && <span style={{ display: 'block' }}>{tr`Bisher insgesamt ${formatMoney(v.total, state)}`}</span>}
        {v.custom && <span style={{ display: 'block' }}>{v.custom}</span>}
      </p>
    </section>
  );
}

/** Testament beim Notar: gleich teilen oder ein Kind bevorzugen. Erst ab zwei Kindern sinnvoll. */
function WillSection({ game }: { game: Game }) {
  const { state } = game;
  const [open, setOpen] = useState(false);
  const cost = willCost(state);
  if (cost === undefined) return null;
  const testament = life(state).testament;
  const chosen = willKids(state).find((k) => k.id === testament?.heirId);
  const pick = (id: string | null) => { setOpen(false); game.run((s) => setWill(s, id)); };
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`📜 Testament`}</h3>
      <p className="muted small">{chosen ? tr`${chosen.firstName} bekommt alles, die anderen den Pflichtteil.` : testament ? tr`Alle Kinder bekommen gleich viel.` : tr`Noch keins. Dann teilt später das Gesetz gleich auf.`}</p>
      <div className="chip-row">
        <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money < cost} onClick={() => setOpen(true)}>{testament ? tr`Testament ändern` : tr`Testament aufsetzen`} · {formatMoney(cost, state)}</button>
      </div>
      {open && (
        <Sheet title={tr`📜 Wer soll was bekommen?`} onClose={() => setOpen(false)}>
          <List className="job-list">
            <li><button type="button" className="job job-button" onClick={() => pick(null)}><span className="job-emoji" aria-hidden="true">⚖️</span><span className="job-info"><span className="job-title">{tr`Alle Kinder gleich`}</span><span className="muted small">{tr`Kein Streit, versprochen. Fast.`}</span></span></button></li>
            {willKids(state).map((k) => (
              <li key={k.id}><button type="button" className="job job-button" onClick={() => pick(k.id)}><PersonFace p={k} state={state} /><span className="job-info"><span className="job-title">{tr`Alles an ${k.firstName}`}</span><span className="muted small">{tr`Die anderen bekommen nur den Pflichtteil.`}</span></span></button></li>
            ))}
          </List>
        </Sheet>
      )}
    </section>
  );
}

function PersonRow({ p, open, onToggle, game }: { p: Person; open: boolean; onToggle: () => void; game: Game }) {
  const { state, content } = game;
  const all = interactionsFor(state, p);
  const [dark, setDark] = useState(false);
  const acts = all.filter((a) => !!a.dark === dark);
  const used = life(state).actionsThisYear.includes(`p:${p.id}`);
  return (
    <li className="person">
      <button type="button" className="person-head" onClick={onToggle} aria-expanded={open}>
        <PersonFace p={p} state={state} />
        <span className="job-info">
          <span className="job-title">{p.firstName} {p.lastName}</span>
          <span className="muted small">{roleLabel(p)} · {personAge(state, p)} {tr`Jahre`}{p.occupation ? ` · ${p.occupation}` : ''}{p.custody ? ` · ${CUSTODY[p.custody]}` : ''}</span>
          <span className="bond" aria-label={tr`Bindung ${p.bond} von 100`}><span style={{ transform: `scaleX(${p.bond / 100})` }} /></span>
        </span>
      </button>
      {open && (
        <div className="chip-row">
          {acts.map((a) => (
            <button key={a.id} type="button" className={`btn btn-secondary btn-small${['trennen', 'streit', 'abbrechen'].includes(a.id) ? ' btn-danger' : ''}`} disabled={!!used} onClick={() => game.run((s) => interact(s, content, p.id, a.id))}>
              {a.emoji} {a.label}{a.cost ? ` · ${formatMoney(a.cost, state)}` : ''}{a.chance !== undefined ? ` · ${Math.round(a.chance * 100)} %` : ''}
            </button>
          ))}
          {all.some((a) => a.dark) && <button type="button" className="btn btn-ghost btn-small" aria-expanded={dark} onClick={() => setDark(!dark)}>{dark ? tr`😇 Doch lieber nett` : tr`😈 Hinterhältig`}</button>}
          {used && <span className="muted small">{tr`Dieses Jahr schon etwas zusammen gemacht.`}</span>}
        </div>
      )}
    </li>
  );
}

