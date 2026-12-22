/* Lebensende, Reiter Erfolge: Leben in Zahlen, Werte, Lebensziele (auch die offenen) und Erfolge. */
import { useMemo, useState } from 'react';
import { STAT_KEYS, type GameState } from '../../../core';
import { compactNumber, fameTier, goalViews, life, peekFame, type LifeContent } from '../../../life';
import { lifeAchievementList, metaContext, metricValue, peekAchievements } from '../../../meta';
import { tr } from '../../../i18n';
import { useT } from '../../../i18n/useT';
import { statEmoji } from '../../emoji';
import { formatPoints, RARITY_INFO } from '../meta/metaFormat';

/** Zahlen, die am Ende gezeigt werden, wenn sie größer als null sind: Metrik (life-metrics.ts), Symbol, Einzahl, Mehrzahl. */
const NUMBERS: [string, string, string, string][] = [
  ['jobs', '💼', tr`Beruf`, tr`Berufe`],
  ['businesses', '🏢', tr`Firma`, tr`Firmen`],
  ['partners', '💞', tr`Beziehung`, tr`Beziehungen`],
  ['children', '👶', tr`Kind`, tr`Kinder`],
  ['moves', '📦', tr`Umzug`, tr`Umzüge`],
  ['countries', '🌍', tr`Heimatland`, tr`Heimatländer`],
  ['hobbiesTried', '🎨', tr`Hobby`, tr`Hobbys`],
  ['hobbyWins', '🏅', tr`Wettbewerb gewonnen`, tr`Wettbewerbe gewonnen`],
  ['illnessesSurvived', '🩺', tr`Krankheit überstanden`, tr`Krankheiten überstanden`],
  ['sportTitles', '🏆', tr`Titel im Sport`, tr`Titel im Sport`],
  ['sportCaps', '⚽', tr`Länderspiel`, tr`Länderspiele`],
  ['medals', '🎖️', tr`Orden`, tr`Orden`],
  ['missions', '🪖', tr`Militäreinsatz`, tr`Militäreinsätze`],
  ['electionWins', '🗳️', tr`Wahl gewonnen`, tr`Wahlen gewonnen`],
  ['laws', '📜', tr`Gesetz`, tr`Gesetze`],
  ['crimes', '🕶️', tr`Straftat`, tr`Straftaten`],
  ['convictions', '⚖️', tr`Verurteilung`, tr`Verurteilungen`],
  ['prisonYears', '🔒', tr`Jahr in Haft`, tr`Jahre in Haft`],
  ['escapes', '🏃', tr`Ausbruch`, tr`Ausbrüche`],
];

export function ErfolgeTab({ state, content }: { state: GameState; content: LifeContent }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const numbers = useMemo(() => {
    // Ohne Gedächtnis (sehr alte Spielstände) zählen nur Zahlen, die im Spielstand selbst stehen.
    const ctx = metaContext(state, content, peekAchievements(state)?.mem);
    const l = life(state);
    const out = NUMBERS.map(([id, emoji, one, many]) => ({ emoji, value: Math.round(metricValue(ctx, id)), one, many }));
    out.push({ emoji: '✈️', value: l.reisen?.length ?? 0, one: tr`Reiseland`, many: tr`Reiseländer` });
    out.push({ emoji: '📜', value: l.law?.stats.won ?? 0, one: tr`Klage gewonnen`, many: tr`Klagen gewonnen` });
    out.push({ emoji: '📱', value: peekFame(state)?.posts ?? 0, one: tr`Beitrag gepostet`, many: tr`Beiträge gepostet` });
    out.push({ emoji: '🔥', value: peekFame(state)?.viral ?? 0, one: tr`Mal viral`, many: tr`Mal viral` });
    return out.filter((x) => x.value > 0);
  }, [state, content]);
  const goals = goalViews(state, content).filter((g) => g.active || g.doneAge !== undefined);
  // Seltenste zuerst, bei gleicher Seltenheit in der Reihenfolge des Lebens.
  const earned = lifeAchievementList(state).sort((a, b) => b.points - a.points || (a.unlockedAge ?? 0) - (b.unlockedAge ?? 0));
  const shown = all ? earned : earned.slice(0, 8);
  const fame = peekFame(state);
  const tier = fame && (fame.peakFame >= 10 || fame.peakFollowers >= 1000) ? fameTier(state, fame.peakFame) : null;

  return (
    <>
      <h3 className="summary-subtitle">{tr`Dein Leben in Zahlen`}</h3>
      <ul className="numbers">
        <li><strong>{compactNumber(state.character.age * 365)}</strong><span>{tr`Tage`}</span></li>
        {numbers.map((x) => <li key={x.many}><strong>{compactNumber(x.value)}</strong><span>{x.emoji} {x.value === 1 ? x.one : x.many}</span></li>)}
      </ul>
      {tier && fame && (
        <p className="numbers-note">{tr`Auf dem Höhepunkt warst du ${tier.name}`}{fame.peakFollowers > 0 ? tr` · bis zu ${compactNumber(fame.peakFollowers)} Follower` : ''}</p>
      )}

      <h3 className="summary-subtitle">{t('label.finalStats')}</h3>
      <ul className="end-stats">
        {STAT_KEYS.map((k) => (
          <li key={k}>
            <span className="end-stat" aria-hidden="true"><i style={{ transform: `scaleY(${state.character.stats[k] / 100})` }} /><b>{statEmoji(k, state.character.stats[k])}</b></span>
            <strong>{state.character.stats[k]}</strong>
            <span className="muted small">{t(`stat.${k}`)}</span>
          </li>
        ))}
      </ul>

      {goals.length > 0 && (
        <>
          <h3 className="summary-subtitle">{tr`Lebensziele`}</h3>
          <ul className="job-list">
            {goals.map((g) => (
              <li key={g.id} className={`job${g.doneAge !== undefined ? '' : ' is-gone'}`}>
                <span className="job-emoji" aria-hidden="true">{g.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{g.title}</span>
                  <span className="muted small">{g.doneAge !== undefined ? tr`Geschafft mit ${g.doneAge}` : g.progress >= 0.5 ? tr`Blieb offen, dabei fehlte nicht mehr viel.` : tr`Blieb offen. Vielleicht im nächsten Leben.`}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="summary-subtitle">{t('label.achievements')}</h3>
      {earned.length === 0 ? (
        <p className="muted">{t('label.noAchievements')}</p>
      ) : (
        <>
          <p className="muted small">{tr`${earned.length} Erfolge, ${formatPoints(earned.reduce((sum, a) => sum + a.points, 0))} Punkte`}</p>
          <ul className="achievements">
            {shown.map((a) => (
              <li key={a.id} className={`achievement rarity-${a.rarity}`}>
                <span className="achievement-title">
                  {a.emoji} {a.title} <span className="achievement-medal" title={RARITY_INFO[a.rarity].label}>{RARITY_INFO[a.rarity].medal}</span>
                </span>
                <span className="muted small">{a.description} · {t('label.ageShort', { age: a.unlockedAge ?? 0 })}</span>
              </li>
            ))}
          </ul>
          {earned.length > shown.length && (
            <button type="button" className="btn btn-ghost btn-small summary-more" onClick={() => setAll(true)}>{tr`Alle ${earned.length} Erfolge zeigen`}</button>
          )}
        </>
      )}
    </>
  );
}
