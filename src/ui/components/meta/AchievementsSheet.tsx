import { useMemo, useState } from 'react';
import type { GameState } from '../../../core';
import type { LifeContent } from '../../../life';
import {
  achievementViews,
  ALBUM_ITEM_POINTS,
  allAlbums,
  allCategories,
  allRanks,
  CHALLENGE_POINTS,
  challengeStats,
  collectionPoints,
  conditionProgress,
  metaContext,
  PERFECT_WEEK_POINTS,
  rankFor,
  RECORDS,
  weekInfo,
  weeklyChallenges,
  weekProgress,
  type AchievementView,
  type Collection,
  type Progress,
} from '../../../meta';
import { tr } from '../../../i18n';
import { formatDay, formatMetric, formatPoints, LEVEL_INFO, RARITY_INFO } from './metaFormat';

type Tab = 'woche' | 'erfolge' | 'sammlung' | 'rekorde';
type Filter = 'alle' | 'offen' | 'geschafft';

const TABS: { id: Tab; emoji: string; label: string }[] = [
  { id: 'woche', emoji: '🎯', label: tr`Woche` },
  { id: 'erfolge', emoji: '🏆', label: tr`Erfolge` },
  { id: 'sammlung', emoji: '📚', label: tr`Sammlung` },
  { id: 'rekorde', emoji: '🥇', label: tr`Rekorde` },
];

/** Übersicht über Erfolge, Wochen-Challenges, Sammelalben, Rekorde und den Rang über alle Leben. */
export function AchievementsSheet({ state, content, collection, onClose }: { state: GameState | null; content: LifeContent; collection: Collection; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('woche');
  const points = collectionPoints(collection);
  const rank = rankFor(points.total);
  const views = useMemo(() => achievementViews(state, content), [state, content]);
  const collected = views.filter((v) => collection.achievements[v.id]).length;
  const albumCount = Object.values(collection.albums).reduce((s, l) => s + l.length, 0);
  const cStats = challengeStats(collection);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall meta-sheet" role="dialog" aria-modal="true" aria-labelledby="meta-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="meta-title" className="sheet-title">🏆 {tr`Erfolge`}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{tr`Schließen`}</button>
        </div>

        <section className="rank-card" aria-label={tr`Dein Rang`}>
          <span className="rank-emoji" aria-hidden="true">{rank.rank.emoji}</span>
          <div className="rank-info">
            <p className="rank-kicker">{tr`Rang ${rank.level} von ${allRanks().length}`}</p>
            <p className="rank-title">{rank.rank.title}</p>
            <div className="meta-bar" aria-hidden="true"><span style={{ transform: `scaleX(${rank.share})` }} /></div>
            <p className="muted small">
              {rank.next ? tr`${formatPoints(points.total)} Punkte · noch ${formatPoints(rank.next.points - points.total)} bis ${rank.next.emoji} ${rank.next.title}` : tr`${formatPoints(points.total)} Punkte · höchster Rang erreicht`}
            </p>
          </div>
        </section>
        <ul className="meta-stats">
          <li><span aria-hidden="true">🏆</span><b>{collected}<small>/{views.length}</small></b><span>{tr`Erfolge`}</span></li>
          <li><span aria-hidden="true">📚</span><b>{albumCount}</b><span>{tr`Sammelstücke`}</span></li>
          <li><span aria-hidden="true">🎯</span><b>{cStats.total}</b><span>{tr`Challenges`}</span></li>
          <li><span aria-hidden="true">🪦</span><b>{collection.lives}</b><span>{tr`Leben`}</span></li>
        </ul>

        <div className="tabs" role="tablist">
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={`btn tab${tab === x.id ? ' is-active' : ''}`} onClick={() => setTab(x.id)}>
              <span aria-hidden="true">{x.emoji}</span> {x.label}
            </button>
          ))}
        </div>

        {tab === 'woche' && <WeekTab state={state} content={content} collection={collection} />}
        {tab === 'erfolge' && <AchievementsTab views={views} collection={collection} />}
        {tab === 'sammlung' && <AlbumsTab content={content} collection={collection} />}
        {tab === 'rekorde' && <RecordsTab collection={collection} points={points} />}
      </div>
    </div>
  );
}

function ProgressLine({ p }: { p: Progress }) {
  return (
    <div className="meta-progress">
      <div className="meta-bar" aria-hidden="true"><span style={{ transform: `scaleX(${p.share})` }} /></div>
      <span className="muted small">{formatMetric(p.value, p.unit)} / {formatMetric(p.target, p.unit)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WeekTab({ state, content, collection }: { state: GameState | null; content: LifeContent; collection: Collection }) {
  const now = new Date();
  const week = weekInfo(now);
  const list = weeklyChallenges(now);
  const done = weekProgress(collection, now);
  const ctx = state?.extra.life && state.character.alive ? metaContext(state, content) : null;
  const stats = challengeStats(collection);
  return (
    <div className="meta-tab">
      <p className="sheet-kicker">
        {tr`Kalenderwoche ${week.isoWeek}`} · {week.daysLeft === 1 ? tr`neue Challenges morgen` : tr`neue Challenges in ${week.daysLeft} Tagen`}
      </p>
      <ul className="meta-list">
        {list.map((c, i) => {
          const ok = done.includes(c.id);
          let p: Progress | null = null;
          if (ctx && !ok) {
            try {
              p = conditionProgress(c.when, ctx);
            } catch {
              p = null;
            }
          }
          return (
            <li key={c.id} className={`meta-card challenge${ok ? ' is-done' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="meta-card-emoji" aria-hidden="true">{ok ? '✅' : c.emoji}</span>
              <div className="meta-card-body">
                <p className="meta-card-title">{c.title}</p>
                <p className="muted small">{c.description}</p>
                {p && <ProgressLine p={p} />}
              </div>
              <span className={`meta-badge level-${c.level}`}>
                {LEVEL_INFO[c.level].label}
                <b>+{CHALLENGE_POINTS[c.level]}</b>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted small meta-note">
        {done.length >= 3 ? tr`🌟 Perfekte Woche! Bonus +${PERFECT_WEEK_POINTS} Punkte erhalten.` : tr`Alle drei in einer Woche: Bonus +${PERFECT_WEEK_POINTS} Punkte. Jedes Leben zählt, auch ein neues.`}
      </p>
      {stats.weeks > 0 && (
        <p className="muted small">{tr`Bisher ${stats.total} Challenges in ${stats.weeks} Wochen, davon ${stats.perfect} perfekte Wochen.`}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function AchievementsTab({ views, collection }: { views: AchievementView[]; collection: Collection }) {
  const [cat, setCat] = useState<string>('alle');
  const [filter, setFilter] = useState<Filter>('alle');
  const cats = allCategories().filter((c) => views.some((v) => v.category === c.id));
  const has = (v: AchievementView) => !!collection.achievements[v.id] || v.unlockedAge !== undefined;
  const list = views
    .filter((v) => cat === 'alle' || v.category === cat)
    .filter((v) => (filter === 'offen' ? !has(v) : filter === 'geschafft' ? has(v) : true))
    // Geschaffte zuerst (seltenste oben), dann offene mit dem meisten Fortschritt, dann die leichtesten.
    .sort((a, b) => Number(has(b)) - Number(has(a)) || (b.progress?.share ?? -1) - (a.progress?.share ?? -1) || (has(a) ? b.points - a.points : a.points - b.points));

  return (
    <div className="meta-tab">
      <div className="chip-row meta-cats" role="radiogroup" aria-label={tr`Kategorie`}>
        <button type="button" role="radio" aria-checked={cat === 'alle'} className="chip" onClick={() => setCat('alle')}>
          {tr`Alle`} <span className="tab-count">{views.filter(has).length}/{views.length}</span>
        </button>
        {cats.map((c) => {
          const inCat = views.filter((v) => v.category === c.id);
          return (
            <button key={c.id} type="button" role="radio" aria-checked={cat === c.id} className="chip" onClick={() => setCat(c.id)}>
              <span aria-hidden="true">{c.emoji}</span> {c.title} <span className="tab-count">{inCat.filter(has).length}/{inCat.length}</span>
            </button>
          );
        })}
      </div>
      <div className="chip-row" role="radiogroup" aria-label={tr`Anzeigen`}>
        {(['alle', 'offen', 'geschafft'] as Filter[]).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} className="chip chip-small" onClick={() => setFilter(f)}>
            {f === 'alle' ? tr`Alle` : f === 'offen' ? tr`Offen` : tr`Geschafft`}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="muted meta-note">{tr`Hier ist nichts zu sehen.`}</p>
      ) : (
        <ul className="meta-list">
          {list.map((v, i) => (
            <AchievementCard key={v.id} v={v} got={collection.achievements[v.id]} delay={Math.min(i, 12) * 30} />
          ))}
        </ul>
      )}
    </div>
  );
}

function AchievementCard({ v, got, delay }: { v: AchievementView; got?: Collection['achievements'][string]; delay: number }) {
  const unlocked = !!got || v.unlockedAge !== undefined;
  const hidden = v.secret && !unlocked;
  const r = RARITY_INFO[v.rarity];
  return (
    <li className={`meta-card rarity-${v.rarity}${unlocked ? ' is-done' : ' is-locked'}`} style={{ animationDelay: `${delay}ms` }}>
      <span className="meta-card-emoji" aria-hidden="true">{hidden ? '❓' : v.emoji}</span>
      <div className="meta-card-body">
        <p className="meta-card-title">{hidden ? tr`Geheimer Erfolg` : v.title}</p>
        <p className="muted small">{hidden ? tr`Bleibt verborgen, bis du ihn schaffst.` : v.description}</p>
        {v.unlockedAge !== undefined ? (
          <p className="meta-card-note">{tr`✓ In diesem Leben mit ${v.unlockedAge}`}</p>
        ) : got ? (
          <p className="meta-card-note muted">{got.times > 1 ? tr`${got.times}× geschafft, zuerst als ${got.name}` : tr`Geschafft als ${got.name} (${formatDay(got.first)})`}</p>
        ) : v.progress ? (
          <ProgressLine p={v.progress} />
        ) : null}
      </div>
      <span className="meta-badge" title={r.label}>
        <span aria-hidden="true">{r.medal}</span>
        <b>{v.points}</b>
      </span>
    </li>
  );
}

// ---------------------------------------------------------------------------

function AlbumsTab({ content, collection }: { content: LifeContent; collection: Collection }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="meta-tab">
      <p className="muted small meta-note">{tr`Alles, was du in irgendeinem Leben erlebt hast. Jedes neue Sammelstück bringt ${ALBUM_ITEM_POINTS} Punkte.`}</p>
      {allAlbums().map((album) => {
        const items = album.items(content);
        const have = new Set(collection.albums[album.id] ?? []);
        const count = items.filter((x) => have.has(x.id)).length;
        const full = open === album.id;
        const shown = full ? items : [...items.filter((x) => have.has(x.id)), ...items.filter((x) => !have.has(x.id))].slice(0, 12);
        return (
          <section key={album.id} className="album">
            <div className="album-head">
              <h3 className="summary-subtitle"><span aria-hidden="true">{album.emoji}</span> {album.title}</h3>
              <span className="tab-count">{count}/{items.length}</span>
            </div>
            <div className="meta-bar" aria-hidden="true"><span style={{ transform: `scaleX(${items.length ? count / items.length : 0})` }} /></div>
            <ul className="album-grid">
              {shown.map((x) => (
                <li key={x.id} className={`album-item${have.has(x.id) ? ' is-done' : ''}`} title={x.title}>
                  <span className="album-emoji" aria-hidden="true">{x.emoji}</span>
                  <span className="album-label">{have.has(x.id) ? x.title : '?'}</span>
                </li>
              ))}
            </ul>
            {items.length > 12 && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(full ? null : album.id)}>
                {full ? tr`Weniger zeigen` : tr`Alle ${items.length} zeigen`}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

function RecordsTab({ collection, points }: { collection: Collection; points: ReturnType<typeof collectionPoints> }) {
  return (
    <div className="meta-tab">
      <ul className="meta-list">
        {RECORDS.map((r) => {
          const best = collection.records[r.id];
          return (
            <li key={r.id} className={`meta-card${best ? ' is-done' : ' is-locked'}`}>
              <span className="meta-card-emoji" aria-hidden="true">{r.emoji}</span>
              <div className="meta-card-body">
                <p className="meta-card-title">{r.title}</p>
                <p className="muted small">{best ? tr`${best.name} · ${formatDay(best.date)}` : tr`Noch kein Rekord. Er zählt am Ende eines Lebens.`}</p>
              </div>
              {best && <span className="record-value">{formatMetric(best.value, r.unit)}</span>}
            </li>
          );
        })}
      </ul>
      <h3 className="summary-subtitle">{tr`Punkte`}</h3>
      <dl className="summary-grid">
        <dt>🏆 {tr`Erfolge`}</dt>
        <dd>{formatPoints(points.achievements)}</dd>
        <dt>🎯 {tr`Wochen-Challenges`}</dt>
        <dd>{formatPoints(points.challenges)}</dd>
        <dt>📚 {tr`Sammelalben`}</dt>
        <dd>{formatPoints(points.albums)}</dd>
        <dt>✨ {tr`Zusammen`}</dt>
        <dd>{formatPoints(points.total)}</dd>
      </dl>
    </div>
  );
}
