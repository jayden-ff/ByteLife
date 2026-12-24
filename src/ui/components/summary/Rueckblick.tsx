/* Lebensende, Reiter Rückblick: Holzart, Grabrede, Eckdaten, Kapitel nach Lebensphase und Wendejahre. */
import { useMemo, useState } from 'react';
import type { GameState } from '../../../core';
import { allEvents } from '../../../content';
import { chaosRule, chaosStatus, eulogy, lifeChapters, speakerLabel, statSeries, summarizeLife, turningPoints, type Chapter, type LifeContent, type Moment } from '../../../life';
import { lifeWood } from '../../../meta';
import { tr } from '../../../i18n';
import { useT } from '../../../i18n/useT';
import { formatLocalMoney, getCity, highestQualification, qualificationName, world } from '../../../world';
import { phaseOf, PHASES } from '../../theme';
import { LineChart } from '../charts/LineChart';
import { entryParts } from '../life/Story';
import { PersonFace } from '../PersonFace';
import { TreePic } from './TreePic';

/** Einmalige und seltene Ereignisse erzählen mehr als Alltag. */
const RARE = new Map((allEvents as { id: string; weight?: number; once?: boolean; choices?: unknown[] }[]).map((e) => [e.id, (e.once ? 2 : 0) + (e.choices ? 1 : 0) + Math.max(0, 2 - (e.weight ?? 1))]));

export function Rueckblick({ state, content }: { state: GameState; content: LifeContent }) {
  const t = useT();
  const s = summarizeLife(state);
  const wood = useMemo(() => lifeWood(state, content), [state, content]);
  const speech = useMemo(() => eulogy(state, content), [state, content]);
  const chapters = useMemo(() => lifeChapters(state, PHASES.map((p) => p.from), (id) => RARE.get(id) ?? 0), [state]);
  const turns = useMemo(() => turningPoints(state), [state]);
  const best = highestQualification(state);
  const rule = chaosRule(state);
  const status = chaosStatus(state);
  const mood = statSeries(state, 'happiness');

  return (
    <>
      <div className="wood">
        <TreePic wood={wood} />
        <div>
          <p className="muted small">{tr`Du warst aus diesem Holz:`}</p>
          <h3 className="wood-name">{wood.name}</h3>
          <p>{wood.text}</p>
        </div>
      </div>

      <h3 className="summary-subtitle">{tr`Grabrede`}</h3>
      <figure className="speech">
        <figcaption>
          {speech.speaker && <PersonFace p={speech.speaker} state={state} />}
          <span className="muted small">{speakerLabel(state, speech.speaker)}</span>
        </figcaption>
        <blockquote>{speech.paragraphs.map((x, i) => <p key={i}>{x}</p>)}</blockquote>
      </figure>

      <h3 className="summary-subtitle">{tr`Eckdaten`}</h3>
      <dl className="summary-grid">
        <dt>{t('label.causeOfDeath')}</dt><dd>{s.causeOfDeath}</dd>
        <dt>{tr`Geboren in`}</dt><dd>{getCity(world(state).birthCityId).name}</dd>
        <dt>{tr`Zuletzt in`}</dt><dd>{getCity(world(state).cityId).name}</dd>
        <dt>{t('label.education')}</dt><dd>{best ? qualificationName(best.def.id, best.record.countryId) : t('education.none')}</dd>
        <dt>{t('label.finalMoney')}</dt><dd>{formatLocalMoney(state, s.money)}</dd>
        <dt>{t('label.eventsExperienced')}</dt><dd>{s.eventsExperienced}</dd>
        {rule && <><dt>{tr`Sonderregel`}</dt><dd>{rule.title}{status !== rule.title && <span className="life-info-sub">{status}</span>}</dd></>}
      </dl>

      <h3 className="summary-subtitle">{tr`Dein Leben in Kapiteln`}</h3>
      <div className="chapters">
        {chapters.map((c) => <ChapterBand key={c.from} c={c} state={state} />)}
      </div>

      {mood.values.length > 1 && (
        <>
          <h3 className="summary-subtitle">{tr`Glück im Leben`}</h3>
          <LineChart {...mood} format={(v) => tr`Glück ${v}`} domain={[0, 100]} height={100} tone="good" label={tr`Glück im Verlauf`} />
          {(turns.best || turns.worst) && (
            <ul className="turns">
              {turns.best && <li><strong>{tr`Der größte Aufschwung: mit ${turns.best.age}`}</strong><span className="muted">{turns.best.text ?? tr`Einfach so. Das gibt es.`}</span></li>}
              {turns.worst && <li><strong>{tr`Das schwerste Jahr: mit ${turns.worst.age}`}</strong><span className="muted">{turns.worst.text ?? tr`Darüber hast du nie viel gesagt.`}</span></li>}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/** Ein Kapitel in der Farbe seiner Lebensphase. Die ganze Chronik der Phase öffnet sich auf Wunsch. */
function ChapterBand({ c, state }: { c: Chapter; state: GameState }) {
  const [all, setAll] = useState(false);
  const phase = phaseOf(c.from);
  const { ground, strong, ink } = phase.light;
  const moments: Moment[] = all
    ? c.log.map((e) => { const [emoji, text] = entryParts(e); return { age: e.age, emoji, text }; })
    : c.moments.map((m) => { if (m.emoji) return m; const [emoji, text] = entryParts({ ...m, eventId: c.log.find((e) => e.text === m.text && e.age === m.age)?.eventId }); return { age: m.age, emoji, text }; });
  const facts = [
    c.mood !== null ? tr`Glück ${c.mood}` : '',
    c.from >= 18 && c.worth ? `${c.worth > 0 ? '+' : ''}${formatLocalMoney(state, c.worth)}` : '',
  ].filter(Boolean);
  return (
    <section className="chapter" style={{ '--ground': ground, '--strong': strong, '--ink': ink } as React.CSSProperties}>
      <header>
        <h4>{phase.name}</h4>
        <span>{c.from === c.to ? c.from : tr`${c.from} bis ${c.to}`}</span>
      </header>
      {facts.length > 0 && <p className="chapter-facts">{facts.join(' · ')}</p>}
      <ol>
        {moments.map((m, i) => (
          <li key={i}>
            <span className="chapter-age">{i && moments[i - 1].age === m.age ? '' : m.age}</span>
            <span className="chapter-sym" aria-hidden="true">{m.emoji || '•'}</span>
            <span>{m.text}</span>
          </li>
        ))}
      </ol>
      {c.log.length > c.moments.length && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? tr`Nur das Wichtigste` : tr`Alle ${c.log.length} Einträge`}
        </button>
      )}
    </section>
  );
}
