import { useState } from 'react';
import { STAT_KEYS, type GameState } from '../../core';
import { compactNumber, fameTier, life, peekFame, statSeries, summarizeLife, worthSeries } from '../../life';
import { LineChart } from './charts/LineChart';
import { useT } from '../../i18n/useT';
import { statEmoji } from '../emoji';
import { formatLocalMoney, getCity, highestQualification, qualificationName, world } from '../../world';
import { tr } from '../../i18n';
import { lifeAchievementList } from '../../meta';
import { formatPoints, RARITY_INFO } from './meta/metaFormat';

/** Lebensbilanz am Ende: Eckdaten, Berufsweg, Erfolge und ein paar Momente. */
export function LifeSummaryView({ state }: { state: GameState }) {
  const t = useT();
  const s = summarizeLife(state);
  const w = world(state);
  const best = highestQualification(state);
  const formatMoney = (v: number) => formatLocalMoney(state, v);
  const [allAchievements, setAllAchievements] = useState(false);
  // Seltenste zuerst, bei gleicher Seltenheit in der Reihenfolge des Lebens.
  const earned = lifeAchievementList(state).sort((a, b) => b.points - a.points || (a.unlockedAge ?? 0) - (b.unlockedAge ?? 0));
  const earnedPoints = earned.reduce((sum, a) => sum + a.points, 0);
  const shown = allAchievements ? earned : earned.slice(0, 8);

  return (
    <section className="summary" aria-labelledby="summary-title">
      <h2 id="summary-title" className="section-title">📜 {t('label.summary')}</h2>
      <dl className="summary-grid">
        <dt>🪦 {t('label.causeOfDeath')}</dt>
        <dd>{s.causeOfDeath}</dd>
        <dt>{tr`🐣 Geboren in`}</dt>
        <dd>{getCity(w.birthCityId).name}</dd>
        <dt>🎓 {t('label.education')}</dt>
        <dd>{best ? qualificationName(best.def.id, best.record.countryId) : t('education.none')}</dd>
        <dt>💶 {t('label.finalMoney')}</dt>
        <dd>{formatMoney(s.money)}</dd>
        <dt>📈 {t('label.peakMoney')}</dt>
        <dd>{formatMoney(s.peakMoney)}</dd>
        <dt>🎲 {t('label.eventsExperienced')}</dt>
        <dd>{s.eventsExperienced}</dd>
        {!!life(state).ziele?.done.length && (
          <>
            <dt>{tr`🎯 Lebensziele erreicht`}</dt>
            <dd>{life(state).ziele!.done.length}</dd>
          </>
        )}
        {!!life(state).reisen?.length && (
          <>
            <dt>{tr`✈️ Länder bereist`}</dt>
            <dd>{life(state).reisen!.length}</dd>
          </>
        )}
        <FameSummary state={state} />
      </dl>

      {worthSeries(state).values.length > 1 && (
        <>
          <h3 className="summary-subtitle">{tr`📈 Vermögen im Leben`}</h3>
          <LineChart {...worthSeries(state)} format={formatMoney} height={130} label={tr`Vermögen im Verlauf`} />
          <h3 className="summary-subtitle">{tr`😊 Glück im Leben`}</h3>
          <LineChart {...statSeries(state, 'happiness')} format={(v) => tr`Glück ${v}`} domain={[0, 100]} height={90} tone="good" label={tr`Glück im Verlauf`} />
        </>
      )}

      <h3 className="summary-subtitle">📊 {t('label.finalStats')}</h3>
      <dl className="summary-grid">
        {STAT_KEYS.map((k) => (
          <div key={k} className="summary-pair">
            <dt>{statEmoji(k, s.stats[k])} {t(`stat.${k}`)}</dt>
            <dd>{s.stats[k]}%</dd>
          </div>
        ))}
      </dl>

      <h3 className="summary-subtitle">💼 {t('label.jobs')}</h3>
      {s.career.length === 0 ? (
        <p className="muted">{t('label.noCareer')}</p>
      ) : (
        <ul className="summary-list">
          {s.career.map((c, i) => {
            const steps = c.steps ?? [];
            return (
              <li key={i}>
                {c.title}
                {c.employer ? <span className="muted"> · {c.employer}</span> : null}{' '}
                <span className="muted">({t('label.yearsRange', { from: c.fromAge, to: c.toAge })})</span>
                {steps.length > 1 && (
                  <ol className="career-steps">
                    {steps.map((st, j) => (
                      <li key={j}>
                        {st.title}{' '}
                        <span className="muted small">({t('label.yearsRange', { from: st.fromAge, to: j + 1 < steps.length ? steps[j + 1].fromAge : c.toAge })})</span>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="summary-subtitle">🏆 {t('label.achievements')}</h3>
      {earned.length === 0 ? (
        <p className="muted">{t('label.noAchievements')}</p>
      ) : (
        <>
          <p className="muted small">{tr`${earned.length} Erfolge, ${formatPoints(earnedPoints)} Punkte`}</p>
          <ul className="achievements">
            {shown.map((a) => (
              <li key={a.id} className={`achievement rarity-${a.rarity}`}>
                <span className="achievement-title">
                  {a.emoji} {a.title} <span className="achievement-medal" title={RARITY_INFO[a.rarity].label}>{RARITY_INFO[a.rarity].medal}</span>
                </span>
                <span className="muted small">
                  {a.description} · {t('label.ageShort', { age: a.unlockedAge ?? 0 })}
                </span>
              </li>
            ))}
          </ul>
          {earned.length > shown.length && (
            <button type="button" className="btn btn-ghost btn-small summary-more" onClick={() => setAllAchievements(true)}>
              {tr`Alle ${earned.length} Erfolge zeigen`}
            </button>
          )}
        </>
      )}

      {s.highlights.length > 0 && (
        <>
          <h3 className="summary-subtitle">✨ {t('label.highlights')}</h3>
          <ul className="summary-list">
            {s.highlights.map((h, i) => (
              <li key={i}>
                <span className="muted">{t('label.ageShort', { age: h.age })}:</span> {h.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Ruhm in der Lebensbilanz: höchste Bekanntheit, Follower-Rekord, Virales und Skandale. */
function FameSummary({ state }: { state: GameState }) {
  const f = peekFame(state);
  if (!f || (f.peakFame < 10 && f.peakFollowers < 1000)) return null;
  const tier = fameTier(state, f.peakFame);
  const extras = [
    f.viral ? tr`${f.viral}× viral` : '',
    f.scandals ? tr`${f.scandals} Skandale` : '',
    f.dealsTotal ? tr`${f.dealsTotal} Werbeverträge` : '',
  ].filter(Boolean);
  return (
    <>
      <dt>{tr`🤳 Ruhm`}</dt>
      <dd>
        {tier.emoji} {tier.name}
        {f.peakFollowers > 0 ? tr` · bis zu ${compactNumber(f.peakFollowers)} Follower` : ''}
        {extras.length ? <span className="muted"> · {extras.join(' · ')}</span> : null}
      </dd>
    </>
  );
}
