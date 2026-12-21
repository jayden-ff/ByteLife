import { useEffect, useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  appraisalCost,
  appraisePiece,
  bookValue,
  buyPiece,
  closeMuseum,
  collectionOffers,
  formatMoney,
  hasBlackMarket,
  museumForecast,
  museumNameOptions,
  museumSizeOptions,
  museumSlots,
  MUSEUM_DATA,
  openMuseum,
  peekCollection,
  pieceEmoji,
  pieceName,
  saleQuotePiece,
  sellPiece,
  setMuseumSecurity,
  togglePieceShown,
  trueValue,
  type Offer,
  type Piece,
} from '../../../life';
import { tr } from '../../../i18n';
import { Choice, fmtInt, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

function provTag(p: Piece) {
  if (p.prov === 'gestohlen' && p.appraised) return <span className="project-tag is-bad">{tr`🚨 gestohlen`}</span>;
  if (p.prov !== 'sauber') return <span className="project-tag is-bad">{tr`❓ Herkunft unklar`}</span>;
  return <span className="project-tag is-good">{tr`📄 Herkunft sauber`}</span>;
}

/** Sammlung: Angebote (Flohmarkt, Auktion, Schwarzmarkt), Gutachten, Verkauf und eigenes Museum. */
export function CollectionSection({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const c = peekCollection(state);
  // Die Angebote des Jahres werden beim ersten Öffnen gewürfelt und im Spielstand gemerkt.
  useEffect(() => {
    if (!c || c.offersAge !== state.character.age) game.run((s) => ({ ...collectionOffers(s), text: '' }));
  }, [state.character.age]); // eslint-disable-line react-hooks/exhaustive-deps
  const offers = c?.offersAge === state.character.age ? c.offers : [];
  const pieces = c?.pieces ?? [];
  const m = c?.museum ?? null;
  const f = museumForecast(state);
  const black = hasBlackMarket(state);
  const shownCount = pieces.filter((p) => p.shown).length;
  const total = pieces.reduce((s, p) => s + bookValue(p), 0);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🏺 Deine Sammlung`}</h3>
        {!pieces.length ? (
          <p className="muted small">{tr`Noch leer. Unten findest du die Angebote dieses Jahres. Ob ein Stück echt ist, weißt du erst nach einem Gutachten.`}</p>
        ) : (
          <Kpis items={[{ label: tr`🧳 Stücke`, value: pieces.length }, { label: tr`💶 Buchwert`, value: formatMoney(total, state) }, { label: tr`🔬 Geprüft`, value: `${pieces.filter((p) => p.appraised).length}/${pieces.length}` }]} />
        )}
        <List className="job-list">
          {pieces.map((p) => {
            const expanded = open === p.uid;
            return (
              <Row
                key={p.uid}
                emoji={pieceEmoji(p)}
                title={pieceName(p)}
                sub={p.appraised ? (p.genuine ? tr`✅ echt · Wert ${formatMoney(trueValue(p), state)}` : tr`❌ Fälschung · Wert ${formatMoney(trueValue(p), state)}`) : tr`gekauft für ${formatMoney(p.paid, state)}${p.claimed ? tr` · angeblich ${formatMoney(p.claimed, state)}` : ''}`}
                action={<button type="button" className="btn btn-ghost btn-small" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.uid)}>{expanded ? tr`Schließen` : tr`Mehr`}</button>}
              >
                <span className="project-tags">
                  {provTag(p)}
                  {p.shown && <span className="project-tag">{tr`🏛️ ausgestellt`}</span>}
                  {(p.damage ?? 0) > 0 && <span className="project-tag is-bad">{tr`🩹 beschädigt`}</span>}
                </span>
                {expanded && (
                  <span className="chip-row">
                    {!p.appraised && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => appraisePiece(s, content, p.uid))}>{tr`🔬 Gutachten (${formatMoney(appraisalCost(state, p), state)})`}</button>}
                    {m && <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => togglePieceShown(s, p.uid))}>{p.shown ? tr`Ins Depot` : tr`Ausstellen`}</button>}
                    <button type="button" className="btn btn-secondary btn-small" onClick={() => game.run((s) => sellPiece(s, content, p.uid, 'auktion'))}>{tr`🔨 Versteigern`}</button>
                    {black && <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => sellPiece(s, content, p.uid, 'haendler'))}>{tr`🕶️ An Händler (${formatMoney(saleQuotePiece(state, p, 'haendler'), state)})`}</button>}
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => sellPiece(s, content, p.uid, 'spende'))}>{tr`🎁 Spenden`}</button>
                  </span>
                )}
              </Row>
            );
          })}
        </List>
      </section>

      {MUSEUM_DATA.sources.map((src) => {
        const list = offers.filter((o) => o.source === src.id);
        const locked = src.id === 'schwarzmarkt' && !black;
        if (state.character.age < src.minAge) return null;
        return (
          <section key={src.id} className="activity-section">
            <h3 className="section-title">{src.emoji} {src.name}</h3>
            <p className="muted small">{locked ? tr`Dafür brauchst du Kontakte in die Unterwelt (Ruf ab 15) oder jemanden, der dich einführt.` : src.desc}</p>
            {!locked && <List className="job-list">{list.map((o) => <OfferRow key={o.uid} o={o} game={game} />)}</List>}
            {!locked && !list.length && <p className="muted small">{tr`Für dieses Jahr ist alles weg. Nächstes Jahr gibt es neue Angebote.`}</p>}
          </section>
        );
      })}

      <section className="activity-section">
        <h3 className="section-title">{tr`🏛️ Eigenes Museum`}</h3>
        {!m ? (
          <>
            <p className="muted small">{tr`Stell deine Schätze aus: Bekannte Stücke locken Besucher, Versicherung und Wachleute kosten.`}</p>
            <div className="chip-row">
              {museumNameOptions(state).map((n) => (
                <button key={n} type="button" className="chip" role="radio" aria-checked={(name || museumNameOptions(state)[0]) === n} onClick={() => setName(n)}>{n}</button>
              ))}
            </div>
            <List className="job-list">
              {museumSizeOptions(state).map((o) => (
                <Row key={o.size.id} emoji={o.size.emoji} title={o.size.name} sub={tr`${o.size.slots} Vitrinen · ${o.size.desc}`} action={<button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => openMuseum(s, o.index, name || museumNameOptions(state)[0]))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>} />
              ))}
            </List>
          </>
        ) : (
          <ProjectHero emoji={MUSEUM_DATA.museums[m.size].emoji} title={m.name} sub={tr`${MUSEUM_DATA.museums[m.size].name} seit ${m.since}`}>
            <Meter emoji="⭐" label={tr`Ruf`} value={m.rep} />
            {f && (
              <Kpis
                items={[
                  { label: tr`🖼️ Vitrinen`, value: `${shownCount}/${museumSlots(state)}` },
                  { label: tr`👥 Besucher`, value: fmtInt(f.visitors) },
                  { label: tr`📈 Erwartet`, value: formatMoney(f.profit, state), tone: f.profit >= 0 ? 'up' : 'down' },
                ]}
              />
            )}
            <Choice label={tr`Sicherheit`} value={m.security} options={MUSEUM_DATA.security.map((x) => ({ id: x.id, label: x.name, emoji: x.emoji }))} onPick={(id) => game.run((s) => setMuseumSecurity(s, id))} />
            <List className="job-list">
              {museumSizeOptions(state).filter((o) => o.index > m.size).map((o) => (
                <Row key={o.size.id} emoji={o.size.emoji} title={tr`Umziehen: ${o.size.name}`} sub={tr`${o.size.slots} Vitrinen`} action={<button type="button" className="btn btn-secondary btn-small" disabled={!o.eligible} onClick={() => game.run((s) => openMuseum(s, o.index, m.name))}>{o.eligible ? formatMoney(o.price, state) : o.reason}</button>} />
              ))}
            </List>
            <div className="chip-row">
              <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => { if (window.confirm(tr`${m.name} wirklich schließen?`)) game.run(closeMuseum); }}>{tr`Museum schließen`}</button>
            </div>
          </ProjectHero>
        )}
      </section>
    </>
  );
}

function OfferRow({ o, game }: { o: Offer; game: Game }) {
  const { state, content } = game;
  return (
    <Row
      emoji={pieceEmoji(o)}
      title={pieceName(o)}
      sub={`${o.claimed ? tr`Geschätzt ${formatMoney(o.claimed, state)} · ` : ''}${tr`Preis ${formatMoney(o.price, state)}`}${o.dealer ? ` · ${o.dealer}` : ''}`}
    >
      <span className="project-tags">
        {o.source === 'auktion' && <span className="project-tag is-good">{tr`📄 geprüft`}</span>}
        {o.source === 'schwarzmarkt' && <span className="project-tag is-bad">{tr`❓ ohne Papiere`}</span>}
        {o.abroad && <span className="project-tag">{tr`✈️ im Ausland`}</span>}
      </span>
      <span className="chip-row">
        {o.abroad ? (
          <>
            <button type="button" className="btn btn-secondary btn-small" disabled={state.character.money < o.price * 1.2} onClick={() => game.run((s) => buyPiece(s, content, o.uid, 'zoll'))}>{tr`🛃 Verzollen (+20 %)`}</button>
            <button type="button" className="btn btn-ghost btn-small" disabled={state.character.money < o.price} onClick={() => game.run((s) => buyPiece(s, content, o.uid, 'schmuggel'))}>{tr`🧳 Schmuggeln`}</button>
          </>
        ) : (
          <button type="button" className="btn btn-primary btn-small" disabled={state.character.money < o.price} onClick={() => game.run((s) => buyPiece(s, content, o.uid))}>{tr`Kaufen`}</button>
        )}
      </span>
    </Row>
  );
}
