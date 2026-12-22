import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  acceptSponsor,
  cancelSponsor,
  closeAccount,
  compactNumber,
  declineSponsor,
  brandDef,
  fameAction,
  fameActions,
  fameView,
  formatMoney,
  imageLabel,
  openAccount,
  peekFame,
  platformDef,
  platformViews,
  postContent,
  postDef,
  postOptions,
  sponsorOffers,
  ACCOUNT_MIN_AGE,
  type PlatformView,
} from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { SamtlySection } from './SamtlySection';

function Meter({ label, value, emoji, hint }: { label: string; value: number; emoji: string; hint?: string }) {
  return (
    <span className="job-info">
      <span className="muted small">{emoji} {label} · {Math.round(value)}{hint ? ` · ${hint}` : ''}</span>
      <span className="bond" aria-label={tr`${label} ${Math.round(value)} von 100`}><span style={{ transform: `scaleX(${value / 100})` }} /></span>
    </span>
  );
}

function trendBadge(trend: number | undefined) {
  if (!trend || (trend > 0.8 && trend < 1.25)) return null;
  return trend >= 1.25
    ? <span className="fame-trend is-hot">{tr`🔥 Algorithmus im Rausch`}</span>
    : <span className="fame-trend is-cold">{tr`🧊 Algorithmus zäh`}</span>;
}

function signed(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${compactNumber(Math.abs(n))}`;
}

/** Ruhm und Social Media: Bekanntheit, Plattformen, Posten, Feed, Werbeverträge, Promi-Leben. */
export function FameTab({ game }: { game: Game }) {
  const { state } = game;
  const [open, setOpen] = useState<string | null>(null);
  const v = fameView(state);
  const f = peekFame(state);
  const platforms = platformViews(state);
  const offers = sponsorOffers(state);
  const actions = fameActions(state);
  const age = state.character.age;
  const hasAccount = platforms.some((p) => p.account);
  const toNext = v.nextTier ? Math.max(1, Math.ceil(v.nextTier.min - v.fame)) : 0;

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🌟 Dein Ruhm`}</h3>
        <div className="person">
          <div className="person-head fame-hero">
            <span key={v.tier.emoji} className="job-emoji fame-badge" aria-hidden="true">{v.tier.emoji}</span>
            <span className="job-info">
              <span className="job-title">{v.tier.name}{v.verified ? <span className="verified" title={tr`Verifiziert`}> ✔️</span> : null}</span>
              <span className="muted small">
                {v.followers > 0 ? tr`${compactNumber(v.followers)} Follower` : tr`Noch keine Follower`}
                {v.careerFame > v.followerFame + 5 ? tr` · bekannt durch deinen Beruf` : ''}
              </span>
            </span>
          </div>
          <Meter emoji="📣" label={tr`Bekanntheit`} value={v.fame} hint={v.nextTier ? tr`noch ${toNext} bis ${v.nextTier.emoji} ${v.nextTier.name}` : undefined} />
          <Meter emoji="🪞" label={tr`Ansehen`} value={v.image} hint={imageLabel(v.image)} />
          {hasAccount && (
            <dl className="kpi-grid">
              <div><dt>{tr`✍️ Posts übrig`}</dt><dd>{v.postsLeft}/{v.postBudget}</dd></div>
              <div><dt>{tr`🤝 Verträge`}</dt><dd>{f?.deals.length ?? 0}/{v.dealSlots}</dd></div>
              <div><dt>{tr`💶 Letztes Jahr`}</dt><dd>{formatMoney(v.lastIncome, state)}</dd></div>
            </dl>
          )}
          {age < ACCOUNT_MIN_AGE && <p className="muted small">{tr`Ab ${ACCOUNT_MIN_AGE} kannst du eigene Accounts anlegen. Bis dahin bleibt dein Leben privat.`}</p>}
          {v.management && <span className="muted small">{tr`📇 Ein Management kümmert sich um deine Deals.`}</span>}
          {v.security > 0 && <span className="muted small">{v.security === 1 ? tr`🕶️ Ein Bodyguard begleitet dich.` : tr`🛡️ Ein Sicherheitsteam schützt dich.`}</span>}
        </div>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`📱 Plattformen`}</h3>
        <List className="job-list">
          {platforms.map((p) => (
            <PlatformRow key={p.def.id} p={p} game={game} open={open === p.def.id} onToggle={() => setOpen(open === p.def.id ? null : p.def.id)} trend={f?.trend?.[p.def.id]} />
          ))}
        </List>
      </section>

      <SamtlySection game={game} />

      {f && f.feed.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📰 Dein Feed`}</h3>
          <ul className="feed">
            {f.feed.slice(0, 5).map((item, i) => {
              const plat = platformDef(item.platform);
              const post = postDef(item.post);
              return (
                <li key={`${item.age}-${i}-${item.post}`} className={`feed-item${item.viral ? ' is-viral' : ''}${item.storm ? ' is-storm' : ''}`}>
                  <span className="feed-emoji" aria-hidden="true">{item.viral ? '🚀' : item.storm ? '🔥' : post.emoji}</span>
                  <span className="job-info">
                    <span className="small">{item.text}</span>
                    <span className="feed-meta">
                      <span>{plat.emoji} {plat.name}</span>
                      <span>❤️ {compactNumber(item.likes)}</span>
                      <span className={item.gained > 0 ? 'up' : undefined}>👥 {signed(item.gained)}</span>
                      <span>{tr`mit ${item.age}`}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(f?.deals.length || offers.length || v.dealSlots > 0) ? (
        <section className="activity-section">
          <h3 className="section-title">{tr`🤝 Werbeverträge`}</h3>
          {!f?.deals.length && !offers.length && <p className="muted small">{tr`Gerade keine Anfragen. Marken melden sich zum Jahreswechsel, je bekannter du bist, desto öfter.`}</p>}
          <List className="job-list">
            {f?.deals.map((d) => {
              const b = brandDef(d.brandId);
              if (!b) return null;
              return (
                <li key={d.brandId} className="job">
                  <span className="job-emoji" aria-hidden="true">{b.emoji}</span>
                  <span className="job-info">
                    <span className="job-title">{b.name}{b.dubious ? ' ⚠️' : ''}</span>
                    <span className="muted small">{tr`${formatMoney(d.pay, state)} im Jahr · noch ${d.yearsLeft} J.`}</span>
                  </span>
                  <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.run((s) => cancelSponsor(s, d.brandId))}>{tr`Kündigen`}</button>
                </li>
              );
            })}
            {offers.map((o) => (
              <li key={o.brand.id} className="job advisor">
                <span className="job-emoji" aria-hidden="true">{o.brand.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{o.brand.name}{o.brand.dubious ? ' ⚠️' : ''}</span>
                  <span className="muted small">{o.brand.pitch}</span>
                  <span className="small">
                    <strong>{formatMoney(o.offer.pay, state)}</strong> {o.offer.years > 1 ? tr`im Jahr, ${o.offer.years} Jahre` : tr`für ein Jahr`}
                  </span>
                  {o.brand.dubious && <span className="muted small">{tr`⚠️ Unseriös: kostet jedes Jahr Ansehen und kann zum Skandal werden.`}</span>}
                  {o.reason && <span className="muted small">{o.reason}</span>}
                  <div className="chip-row">
                    <button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => acceptSponsor(s, o.brand.id))}>{tr`Unterschreiben`}</button>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => declineSponsor(s, o.brand.id))}>{tr`Absagen`}</button>
                  </div>
                </span>
              </li>
            ))}
          </List>
          <p className="muted small">{tr`Gagen zählen wie Gehalt (brutto, versteuert). Ein Jahr ohne Posts beendet die Verträge, außer dein Beruf hält dich im Gespräch.`}</p>
        </section>
      ) : null}

      {actions.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`⚡ Aktionen`}</h3>
          <List className="job-list">
            {actions.map((a) => (
              <li key={a.id} className="job">
                <span className="job-emoji" aria-hidden="true">{a.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{a.label}</span>
                  <span className="muted small">{a.enabled ? a.hint : a.reason ?? a.hint}</span>
                </span>
                <button type="button" className="btn btn-secondary btn-small" disabled={!a.enabled} onClick={() => game.run((s) => fameAction(s, a.id))}>{tr`Los`}</button>
              </li>
            ))}
          </List>
        </section>
      )}
    </>
  );
}

function PlatformRow({ p, game, open, onToggle, trend }: { p: PlatformView; game: Game; open: boolean; onToggle: () => void; trend?: number }) {
  const { state } = game;
  const acc = p.account;
  if (!acc) {
    return (
      <li className="job">
        <span className="job-emoji" aria-hidden="true">{p.def.emoji}</span>
        <span className="job-info">
          <span className="job-title">{p.def.name}</span>
          <span className="muted small">{p.reason ?? p.def.desc}</span>
        </span>
        <button type="button" className="btn btn-secondary btn-small" disabled={!p.canOpen} onClick={() => game.run((s) => openAccount(s, p.def.id))}>{tr`Account anlegen`}</button>
      </li>
    );
  }
  const options = open ? postOptions(state, p.def.id) : [];
  const shown = options.filter((o) => !o.locked).sort((a, b) => Number(b.eligible) - Number(a.eligible));
  const hidden = options.filter((o) => o.locked).length;
  return (
    <li className="job advisor platform">
      <span className="job-emoji" aria-hidden="true">{p.def.emoji}</span>
      <span className="job-info">
        <span className="job-title">{p.def.name}</span>
        <span className="muted small">
          <strong key={p.followers} className="fame-count">{compactNumber(p.followers)}</strong> {tr`Follower`}
          {p.change !== 0 ? <span className={p.change > 0 ? 'up' : 'down'}> {p.change > 0 ? '▲' : '▼'} {compactNumber(Math.abs(p.change))}</span> : null}
          {tr` · Bindung ${Math.round(acc.engagement)}`}
          {acc.fake > 0 ? tr` · 🤖 ${compactNumber(acc.fake)} Bots` : ''}
        </span>
        {trendBadge(trend)}
      </span>
      <button type="button" className="btn btn-secondary btn-small" aria-expanded={open} onClick={onToggle}>{open ? tr`Zuklappen` : tr`✍️ Posten`}</button>
      {open && (
        <div className="post-pick">
          <List className="job-list">
            {shown.map((o) => (
              <li key={o.def.id} className={`job post-option${o.eligible ? '' : ' is-locked'}`}>
                <span className="job-emoji" aria-hidden="true">{o.def.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{o.def.label}</span>
                  <span className="muted small">{o.eligible ? o.def.hint : o.reason}</span>
                  <span className="job-perks">
                    <span className={`scene-badge ${o.viral >= 8 ? 'is-good' : o.viral >= 3 ? 'is-mid' : ''}`}>{tr`🚀 Viral ${o.viral} %`}</span>
                    {o.risk > 0 && <span className={`scene-badge ${o.risk >= 8 ? 'is-bad' : 'is-mid'}`}>{tr`🔥 Shitstorm ${o.risk} %`}</span>}
                    <span className="scene-badge">{tr`⭐ Qualität ${o.quality}`}</span>
                    {o.cost > 0 && <span className="scene-badge is-cost">{formatMoney(o.cost, state)}</span>}
                  </span>
                </span>
                <button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => postContent(s, p.def.id, o.def.id))}>{tr`Posten`}</button>
              </li>
            ))}
          </List>
          {hidden > 0 && <p className="muted small">{tr`${hidden} weitere Post-Arten gibt es mit Partner, Kindern, Hobby oder bekanntem Beruf.`}</p>}
          <div className="chip-row">
            <button
              type="button"
              className="btn btn-ghost btn-danger btn-small"
              onClick={() => window.confirm(tr`${p.def.name}-Account mit ${compactNumber(p.followers)} Followern wirklich löschen?`) && game.run((s) => closeAccount(s, p.def.id))}
            >
              {tr`Account löschen`}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
