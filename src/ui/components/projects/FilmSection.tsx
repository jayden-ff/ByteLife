import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  COMPANY_COST,
  FILM_DATA,
  filmGenre,
  filmPlanCheck,
  filmTitleOptions,
  formatMoney,
  foundFilmCompany,
  isDirector,
  peekFilm,
  quitDirecting,
  startFilm,
  world,
} from '../../../life';
import { tr } from '../../../i18n';
import { Choice, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

/** Filmregie: Film planen (Genre, Budget, Besetzung, Drehbuch), Filmografie, Produktionsfirma. */
export function FilmSection({ game }: { game: Game }) {
  const { state } = game;
  const f = peekFilm(state);
  const [genre, setGenre] = useState('drama');
  const [budget, setBudget] = useState(0);
  const [cast, setCast] = useState('neu');
  const [script, setScript] = useState('eigen');
  const [title, setTitle] = useState('');
  const [self, setSelf] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const titles = filmTitleOptions(state, genre);
  const pickedTitle = titles.includes(title) ? title : titles[0] ?? '';
  const plan = { genre, budget, cast, script, title: pickedTitle, self };
  const check = filmPlanCheck(state, plan);
  const rep = f?.rep ?? 0;
  const job = (state.extra.life as { job?: { title: string; employer?: string } | null } | undefined)?.job;
  const companyCost = world.localPrice(state, COMPANY_COST);

  return (
    <>
      <section className="activity-section">
        {f && f.films.length + (f.current ? 1 : 0) > 0 ? (
          <ProjectHero emoji="🎬" title={job && isDirector(state) ? job.title : tr`Eigene Kurzfilme`} sub={job && isDirector(state) ? (job.employer ? tr`Zuletzt für ${job.employer}` : tr`Regie als Beruf`) : tr`Noch kein Beruf, sondern Leidenschaft`}>
            <Meter emoji="⭐" label={tr`Ruf`} value={rep} />
            <Meter emoji="🎓" label={tr`Können`} value={f.skill} />
            <Kpis
              items={[
                { label: tr`🎞️ Filme`, value: f.films.length },
                { label: tr`🔥 Hits`, value: f.hits, tone: f.hits ? 'up' : undefined },
                { label: tr`💤 Flops`, value: f.flops, tone: f.flops ? 'down' : undefined },
                { label: tr`🏆 Preise`, value: f.awards },
                { label: tr`🍿 Einnahmen`, value: formatMoney(f.boxTotal, state) },
                { label: tr`🏢 Firma`, value: f.company ? tr`ja` : tr`nein` },
              ]}
            />
          </ProjectHero>
        ) : (
          <>
            <h3 className="section-title">{tr`🎬 Filme machen`}</h3>
            <p className="muted small">{tr`Fang mit Kurzfilmen an, die du selbst bezahlst. Mit gutem Ruf finanzieren Studios deine Filme, und Regie wird dein Beruf. Ganz oben warten Blockbuster und die Goldene Linse.`}</p>
          </>
        )}
        {f?.current && (
          <p className="small">{tr`🎥 Gerade im Dreh: „${f.current.title}“ (${filmGenre(f.current.genre).name}). Start beim nächsten Jahreswechsel.`}</p>
        )}
      </section>

      {!f?.current && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📝 Neuer Film`}</h3>
          <span className="muted small">{tr`Genre`}</span>
          <div className="chip-row">
            {FILM_DATA.genres.map((g) => (
              <button key={g.id} type="button" className="chip" role="radio" aria-checked={genre === g.id} onClick={() => { setGenre(g.id); setTitle(''); }}>{g.emoji} {g.name}</button>
            ))}
          </div>
          <List className="job-list">
            {FILM_DATA.budgets.map((b, i) => {
              const c = filmPlanCheck(state, { ...plan, budget: i, cast: i < 2 && cast === 'stars' ? 'bekannt' : cast });
              const locked = rep < b.minRep || (i > 0 && state.character.age < 18);
              return (
                <Row
                  key={b.id}
                  emoji={b.emoji}
                  title={b.name}
                  sub={`${b.desc} ${i === 0 ? tr`Kosten etwa ${formatMoney(world.localPrice(state, b.budget), state)}.` : tr`Budget ${formatMoney(world.localPrice(state, b.budget), state)}.`}`}
                  action={
                    <button type="button" className={`btn btn-small ${budget === i ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={budget === i} disabled={locked} onClick={() => { setBudget(i); if (i < 2 && cast === 'stars') setCast('bekannt'); }}>
                      {locked ? (c.reason ?? tr`Ruf ${b.minRep}`) : budget === i ? tr`Gewählt` : tr`Wählen`}
                    </button>
                  }
                />
              );
            })}
          </List>
          <Choice label={tr`Besetzung`} value={cast} options={FILM_DATA.cast.map((c) => ({ id: c.id, label: c.name, emoji: c.emoji }))} onPick={setCast} />
          <Choice label={tr`Drehbuch`} value={script} options={FILM_DATA.script.map((c) => ({ id: c.id, label: c.name, emoji: c.emoji }))} onPick={setScript} />
          <p className="muted small">{FILM_DATA.script.find((x) => x.id === script)?.desc} {FILM_DATA.cast.find((x) => x.id === cast)?.desc}</p>
          {f?.company && budget > 0 && budget <= 2 && (
            <Choice label={tr`Finanzierung`} value={self ? 'selbst' : 'studio'} options={[{ id: 'studio', label: tr`Studio`, emoji: '🏛️' }, { id: 'selbst', label: tr`Eigene Firma`, emoji: '🏢' }]} onPick={(id) => setSelf(id === 'selbst')} />
          )}
          <span className="muted small">{tr`Titel`}</span>
          <div className="chip-row">
            {titles.map((t) => (
              <button key={t} type="button" className="chip" role="radio" aria-checked={pickedTitle === t} onClick={() => setTitle(t)}>{t}</button>
            ))}
          </div>
          <p className="small">
            {check.self ? tr`💶 Du zahlst ${formatMoney(check.ownCost, state)} und bekommst die Hälfte der Einnahmen.` : tr`🏛️ Ein Studio zahlt ${formatMoney(check.budget + check.extras, state)}. Deine Gage: ${formatMoney(check.fee, state)}.`}
            {!check.self && !isDirector(state) ? tr` Regie wird damit dein Beruf, ein anderer Job endet.` : ''}
          </p>
          <button type="button" className="btn btn-primary" disabled={!check.ok} onClick={() => game.run((s) => startFilm(s, plan))}>
            {check.ok ? tr`🎬 Klappe, die erste` : check.reason}
          </button>
        </section>
      )}

      {f && f.films.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🎞️ Filmografie`}</h3>
          <List className="job-list">
            {[...f.films].reverse().slice(0, 10).map((x) => {
              const g = filmGenre(x.genre);
              const fest = FILM_DATA.festivals.find((y) => y.id === x.award);
              return (
                <Row
                  key={x.id}
                  emoji={g.emoji}
                  title={`${x.title}${fest ? ` ${fest.emoji}` : ''}`}
                  sub={`${FILM_DATA.budgets[x.budget].name} · ${tr`Kritik ${x.critics ?? 0}/100`}${x.streaming ? tr` · im Stream` : x.budget > 0 ? ` · ${formatMoney(x.box ?? 0, state)}` : ''}`}
                >
                  {(x.hit || x.flop || fest) && (
                    <span className="project-tags">
                      {x.hit && <span className="project-tag is-good">{tr`🔥 Hit`}</span>}
                      {x.flop && <span className="project-tag is-bad">{tr`💤 Flop`}</span>}
                      {fest && <span className="project-tag is-good">{fest.name}</span>}
                    </span>
                  )}
                </Row>
              );
            })}
          </List>
        </section>
      )}

      {f && f.films.length > 0 && (
        <section className="activity-section">
          {!f.company && (
            <button type="button" className="btn btn-secondary" disabled={rep < 25 || state.character.money < companyCost} onClick={() => game.run(foundFilmCompany)}>
              {rep < 25 ? tr`🏢 Produktionsfirma ab Ruf 25` : tr`🏢 Produktionsfirma gründen (${formatMoney(companyCost, state)})`}
            </button>
          )}
          {isDirector(state) && (confirm ? (
            <div className="chip-row">
              <button type="button" className="btn btn-small btn-danger" onClick={() => { setConfirm(false); game.run(quitDirecting); }}>{tr`Ja, aufhören`}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(false)}>{tr`Abbrechen`}</button>
            </div>
          ) : (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(true)}>{tr`🪑 Regie aufgeben`}</button>
          ))}
        </section>
      )}
    </>
  );
}
