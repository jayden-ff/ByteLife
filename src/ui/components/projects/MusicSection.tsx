import { useState, type ReactNode } from 'react';
import type { Game } from '../../../app/useGame';
import {
  ALBUM_MIN, activeMusic, albumBlock, bandAction, buyOut, buyoutCost, catalogValue, comebackView, crowdText, currentLabel, drawer, dropSong, EVENING_COST, findMate, fireMate, formatMoney, freeSongs, fullTimeBlock,
  goFullTime, goSolo, haggleDeal, isMusician, labelOffers, METAL_NAME, MUSIC, musicBlocker, musicGenre, musicHint, musicMates, musicNames, musicPart, musicTheme, musicTours, musicTrait, musicVenues, peekMusic, playGig,
  quitFullTime, recordAlbum, refuseDeal, releaseSingle, sellCatalog, signDeal, songThemes, songWord, splitUp, startMusic, startTour, tryComeback, world, writeSong, type Album, type MusikData,
} from '../../../life';
import { tr } from '../../../i18n';
import { useKept } from '../../kept';
import { ChanceBar } from '../charts/LineChart';
import { List } from '../List';
import { PersonFace } from '../PersonFace';
import { Choice, Kpis, Meter, Row } from './common';

/** Eine Platte: jeder Song ist eine Rille, je kräftiger die Farbe, desto besser der Song. slots = noch leere Rillen. */
function Vinyl({ tracks, slots = 0, metal, emoji, size }: { tracks: number[]; slots?: number; metal?: Album['metal']; emoji: string; size: number }) {
  const n = Math.max(tracks.length, slots, 1);
  const step = 27 / n;
  return (
    <span className={`vinyl${metal ? ` is-${metal}` : ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="vinyl-base" cx="50" cy="50" r="49" />
        {Array.from({ length: n }, (_, i) => {
          const q = tracks[i];
          return <circle key={i} className={q === undefined ? 'vinyl-empty' : 'vinyl-ring'} cx="50" cy="50" r={45.5 - step * (i + 0.5)} strokeWidth={q === undefined ? 1 : Math.min(step * 0.62, 6)} style={q === undefined ? undefined : { strokeOpacity: 0.22 + Math.pow(q / 100, 1.4) * 0.78 }} />;
        })}
        <path className="vinyl-shine" d="M50 50L32 5A48 48 0 0 1 50 2zM50 50L68 95A48 48 0 0 1 50 98z" />
        <circle className="vinyl-label" cx="50" cy="50" r="16.5" />
      </svg>
      <span className="vinyl-mark" style={{ fontSize: size * 0.17 }}>{emoji}</span>
    </span>
  );
}

/** Knopf, der vor Endgültigem einmal nachfragt. */
function Sure({ label, yes, onYes, disabled }: { label: ReactNode; yes: string; onYes: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn-small btn-ghost music-sure" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <span className="chip-row">
      <button type="button" className="btn btn-small btn-danger" onClick={() => { setOpen(false); onYes(); }}>{yes}</button>
      <button type="button" className="btn btn-small btn-ghost" onClick={() => setOpen(false)}>{tr`Abbrechen`}</button>
    </span>
  );
}

/** Band gründen oder allein anfangen. */
function Start({ game, again }: { game: Game; again?: boolean }) {
  const { state } = game;
  const [genre, setGenre] = useState('rock');
  const [part, setPart] = useState('gesang');
  const [mode, setMode] = useState<'band' | 'solo'>('band');
  const [roll, setRoll] = useState(0);
  const [name, setName] = useState('');
  const options = musicNames(state, mode === 'solo', roll);
  const picked = options.includes(name) ? name : options[0] ?? '';
  const block = musicBlocker(state);
  return (
    <section className="activity-section music-start">
      <h3 className="section-title">{again ? tr`🎸 Etwas Neues gründen` : tr`🎸 Musik machen`}</h3>
      {!again && <p className="muted small">{tr`Schreib Songs, spiel in Kneipen und irgendwann in Stadien. Das Geld kommt spät, der Ruhm plötzlich, der Streit sicher.`}</p>}
      <Choice value={mode} options={[{ id: 'band', label: tr`Mit Band` }, { id: 'solo', label: tr`Allein` }]} onPick={setMode} />
      <div className="chip-row">
        {MUSIC.genres.map((g) => <button key={g.id} type="button" className="chip" role="radio" aria-checked={genre === g.id} onClick={() => setGenre(g.id)}>{g.name}</button>)}
      </div>
      <span className="muted small">{tr`Dein Platz auf der Bühne`}</span>
      <div className="chip-row">
        {MUSIC.parts.map((p) => <button key={p.id} type="button" className="chip" role="radio" aria-checked={part === p.id} onClick={() => setPart(p.id)}>{p.emoji} {p.name}</button>)}
      </div>
      <span className="muted small">{tr`Name`}</span>
      <div className="chip-row">
        {options.map((o) => <button key={o} type="button" className="chip" role="radio" aria-checked={picked === o} onClick={() => setName(o)}>{o}</button>)}
        <button type="button" className="chip" onClick={() => setRoll(roll + 1)}>{tr`🎲 Andere`}</button>
      </div>
      <button type="button" className="btn btn-primary" disabled={!!block} onClick={() => game.run((s) => startMusic(s, game.content, { genre, part, name: picked, solo: mode === 'solo' }))}>{block ?? tr`„${picked}“ gründen`}</button>
    </section>
  );
}

function Studio({ game, m }: { game: Game; m: MusikData }) {
  const { state } = game;
  const themes = [...songThemes(state)].sort((a, b) => b.fit - a.fit);
  const songs = [...drawer(m)].reverse();
  const free = freeSongs(m).length;
  const best = musicGenre(m.genre).best.map((t) => musicTheme(t).name).join(', ');
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`✍️ Einen Song schreiben über …`}</h3>
        <div className="chip-row">
          {themes.map((t) => <button key={t.def.id} type="button" className="chip" onClick={() => game.run((s) => writeSong(s, t.def.id))}>{t.def.emoji} {t.who ? `${t.def.name}: ${t.who.firstName}` : t.def.name}</button>)}
        </div>
        <p className="muted small music-tip">{tr`Zu ${musicGenre(m.genre).name} passt: ${best}.`}{m.written >= 3 ? tr` Dieses Jahr fällt dir schon weniger ein.` : ''}</p>
      </section>
      {songs.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`🗄️ In der Schublade`}</h3>
          <List className="job-list">
            {songs.map((s) => (
              <Row key={s.id} emoji={musicTheme(s.theme).emoji} title={s.title} sub={songWord(s.q)} action={<button type="button" className="btn btn-small btn-secondary" onClick={() => game.run((x) => releaseSingle(x, s.id))}>{tr`Als Single`}</button>}>
                {s.q < 42 && <button type="button" className="link-btn" onClick={() => game.run((x) => dropSong(x, s.id))}>{tr`Zerknüllen`}</button>}
              </Row>
            ))}
          </List>
        </section>
      )}
      <section className="activity-section">
        <h3 className="section-title">{tr`💿 Album aufnehmen`}</h3>
        <p className="muted small">{free >= ALBUM_MIN ? (m.deal ? tr`${free} Songs liegen bereit. Das Label zahlt das Studio und holt es sich später zurück.` : tr`${free} Songs liegen bereit. Die besten zehn kommen drauf.`) : tr`${free} von ${ALBUM_MIN} Songs. Auch Singles zählen mit.`}</p>
        {free >= ALBUM_MIN && (
          <List className="job-list">
            {MUSIC.studios.map((st) => {
              const block = albumBlock(state, m, st);
              return <Row key={st.id} emoji={st.emoji} title={st.name} sub={`${st.hint} ${st.cost ? formatMoney(world.localPrice(state, st.cost), state) : tr`Kostet nichts.`}`} action={<button type="button" className="btn btn-small btn-primary" disabled={!!block} onClick={() => game.run((s) => recordAlbum(s, st.id))}>{block ?? tr`Aufnehmen`}</button>} />;
            })}
          </List>
        )}
      </section>
    </>
  );
}

function Stage({ game }: { game: Game }) {
  const { state } = game;
  // Offenes zuerst, dazu nur die nächste verschlossene Bühne: Der Rest kommt von selbst.
  const visible = <T extends { reason?: string; def: { minFans: number } }>(all: T[], fans: number) => { const next = all.find((x) => x.def.minFans > fans); return all.filter((x) => x.def.minFans <= fans || x === next); };
  const fans = activeMusic(state)?.fans ?? 0;
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🎤 Auftritte`}</h3>
        <List className="job-list">
          {visible(musicVenues(state), fans).map((v) => (
            <Row key={v.def.id} emoji={v.def.emoji} title={v.def.name} sub={`${v.def.hint} ${formatMoney(v.pay[0], state)} – ${formatMoney(v.pay[1], state)}`} action={<button type="button" className="btn btn-small btn-primary" disabled={!!v.reason} onClick={() => game.run((s) => playGig(s, v.def.id))}>{v.reason ?? tr`Spielen`}</button>}>
              {!v.reason && <ChanceBar percent={Math.round(v.chance * 100)} label={tr`Guter Abend`} />}
            </Row>
          ))}
        </List>
      </section>
      <section className="activity-section">
        <h3 className="section-title">{tr`🚐 Auf Tour gehen`}</h3>
        <p className="muted small">{tr`Bringt viele Fans, kostet Nerven. Unterwegs entscheidest du, wie sie läuft.`}</p>
        <List className="job-list">
          {visible(musicTours(state), fans).map((t) => (
            <Row key={t.def.id} emoji={t.def.emoji} title={t.def.name} sub={`${t.def.hint}${t.reason ? '' : ` ${tr`Etwa ${crowdText(t.seen)} Leute, ${formatMoney(t.pay, state)} für dich.`}`}`} action={<button type="button" className="btn btn-small btn-primary" disabled={!!t.reason} onClick={() => game.run((s) => startTour(s, game.content, t.def.id))}>{t.reason ?? tr`Losfahren`}</button>} />
          ))}
        </List>
      </section>
    </>
  );
}

function Crew({ game, m }: { game: Game; m: MusikData }) {
  const { state } = game;
  const mates = musicMates(state);
  const label = currentLabel(m);
  const offers = labelOffers(state);
  const evening = world.localPrice(state, EVENING_COST);
  const used = (id: string) => m.done.includes(id);
  const full = isMusician(state);
  const fullBlock = fullTimeBlock(state);
  const worth = catalogValue(state);
  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{m.solo ? tr`🎤 Du allein` : tr`👥 Die Band`}</h3>
        {mates.length > 0 && (
          <ul className="job-list">
            {mates.map(({ mate, person }) => (
              <li key={mate.id} className="job">
                <PersonFace p={person} state={state} />
                <span className="job-info">
                  <span className="job-title">{mate.name}</span>
                  <span className="muted small">{musicPart(mate.part).name} · {musicTrait(mate.trait).name}. {musicTrait(mate.trait).hint}</span>
                  <span className="bond" aria-label={tr`Bindung ${Math.round(person.bond)} von 100`}><span style={{ transform: `scaleX(${person.bond / 100})` }} /></span>
                  <Sure label={tr`Rauswerfen`} yes={tr`${mate.name} rauswerfen`} onYes={() => game.run((s) => fireMate(s, mate.id))} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="chip-row">
          <button type="button" className="btn btn-small btn-secondary" disabled={used('proben')} onClick={() => game.run((s) => bandAction(s, 'proben'))}>{tr`🎼 Proben`}</button>
          <button type="button" className="btn btn-small btn-secondary" disabled={used('abend') || state.character.money < evening} onClick={() => game.run((s) => bandAction(s, 'abend'))}>{tr`🍕 Freier Abend (${formatMoney(evening, state)})`}</button>
          <button type="button" className="btn btn-small btn-secondary" disabled={used('pause')} onClick={() => game.run((s) => bandAction(s, 'pause'))}>{tr`🏝️ Auszeit`}</button>
          {(m.solo || mates.length < 3) && <button type="button" className="btn btn-small btn-secondary" onClick={() => game.run((s) => findMate(s, game.content))}>{m.solo ? tr`👋 Doch eine Band gründen` : tr`👋 Jemanden suchen`}</button>}
        </div>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`📜 Plattenvertrag`}</h3>
        {m.deal && label ? (
          <List className="job-list">
            <Row emoji={label.emoji} title={label.name} sub={`${tr`Dein Anteil: ${Math.round(m.deal.share * 100)} %. Noch ${m.deal.albums} Alben.`}${m.deal.open > 0 ? ` ${tr`Offener Vorschuss: ${formatMoney(world.localPrice(state, m.deal.open), state)}.`}` : ''}`}>
              <Sure label={tr`Freikaufen (${formatMoney(buyoutCost(state, m), state)})`} yes={tr`Ja, raus hier`} disabled={state.character.money < buyoutCost(state, m)} onYes={() => game.run(buyOut)} />
            </Row>
          </List>
        ) : offers.length ? offers.map((o) => (
          <div key={o.offer.id} className="person">
            <span className="job-title">{o.def.emoji} {o.def.name}</span>
            <span className="muted small">{o.def.text}</span>
            <Kpis items={[{ label: tr`Vorschuss für dich`, value: formatMoney(o.advance, state) }, { label: tr`Anteil`, value: `${Math.round(o.offer.share * 100)} %` }, { label: tr`Alben`, value: o.offer.albums }]} />
            {o.warning && <p className="small">{o.warning}</p>}
            <div className="chip-row">
              <button type="button" className="btn btn-small btn-primary" onClick={() => game.run((s) => signDeal(s, o.offer.id))}>{tr`Unterschreiben`}</button>
              {!o.offer.tried && <button type="button" className="btn btn-small btn-secondary" onClick={() => game.run((s) => haggleDeal(s, o.offer.id))}>{tr`Verhandeln (${Math.round(o.haggle * 100)} %)`}</button>}
              <button type="button" className="btn btn-small btn-ghost" onClick={() => game.run((s) => refuseDeal(s, o.offer.id))}>{tr`Ablehnen`}</button>
            </div>
          </div>
        )) : <p className="muted small">{tr`Labels melden sich, wenn genug Leute zuhören. Unabhängig bleiben geht auch: Dann gehört dir fast alles.`}</p>}
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🧭 Wie weiter?`}</h3>
        <div className="chip-row">
          {full ? <Sure label={tr`Wieder nebenbei spielen`} yes={tr`Ja, Beruf aufgeben`} onYes={() => game.run(quitFullTime)} />
            : <Sure label={fullBlock ? tr`Von der Musik leben: ${fullBlock}` : tr`Von der Musik leben`} yes={tr`Ja, alles auf eine Karte`} disabled={!!fullBlock} onYes={() => game.run(goFullTime)} />}
          {!m.solo && <Sure label={tr`Solo weitermachen`} yes={tr`Ja, ohne die anderen`} onYes={() => game.run(goSolo)} />}
          {worth >= world.localPrice(state, 1000) && <Sure label={tr`Songrechte verkaufen (${formatMoney(worth, state)})`} yes={tr`Ja, verkaufen`} onYes={() => game.run(sellCatalog)} />}
          <Sure label={m.solo ? tr`Aufhören` : tr`Band auflösen`} yes={tr`Ja, Schluss`} onYes={() => game.run(splitUp)} />
        </div>
      </section>
    </>
  );
}

/** Alle Alben als Platten, antippen dreht sie und zeigt die Titel. */
function Records({ m }: { m: MusikData }) {
  const [open, setOpen] = useState<number | null>(null);
  const singles = m.songs.filter((s) => s.out !== undefined && s.pos !== undefined).sort((a, b) => a.pos! - b.pos!).slice(0, 8);
  if (!m.albums.length && !singles.length) return <section className="activity-section"><p className="muted small">{tr`Noch leer. Jede Platte, die du aufnimmst, steht später hier, und jeder Song ist eine Rille.`}</p></section>;
  return (
    <>
      {m.albums.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`💿 Alben`}</h3>
          <div className="vinyl-shelf">
            {[...m.albums].reverse().map((a) => (
              <button key={a.id} type="button" className={`vinyl-item${open === a.id ? ' is-open' : ''}`} aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>
                <Vinyl tracks={a.tracks} metal={a.metal} emoji={a.pos === 1 ? '👑' : '🎵'} size={open === a.id ? 132 : 92} />
                <span className="vinyl-text">
                  <strong>{a.title}</strong>
                  <span className="muted small">{a.band} · {tr`mit ${a.age}`} · {tr`Kritik ${a.critics}`}</span>
                  <span className="muted small">{tr`${crowdText(a.sales)} verkauft`}{a.pos ? ` · ${tr`Platz ${a.pos}`}` : ''}{a.metal ? ` · ${METAL_NAME[a.metal]}` : ''}</span>
                  {open === a.id && <span className="small vinyl-tracks">{m.songs.filter((s) => s.album === a.id).sort((x, y) => y.q - x.q).map((s) => s.title).join(' · ')}</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {singles.length > 0 && (
        <section className="activity-section">
          <h3 className="section-title">{tr`📈 In den Charts`}</h3>
          <List className="job-list">
            {singles.map((s) => <Row key={s.id} emoji={musicTheme(s.theme).emoji} title={s.title} sub={`${tr`Platz ${s.pos!}`} · ${tr`mit ${s.out!}`}`} />)}
          </List>
        </section>
      )}
      {m.awards.length > 0 && <section className="activity-section"><p className="small">{tr`🏆 Preise: ${m.awards.map((a) => a.name).join(', ')}`}</p></section>}
    </>
  );
}

function Comeback({ game }: { game: Game }) {
  const { state } = game;
  const m = peekMusic(state)!;
  const v = comebackView(state);
  if (!v) return null;
  return (
    <section className="activity-section">
      <div className="music-hero">
        <Vinyl tracks={m.albums.at(-1)?.tracks ?? []} slots={ALBUM_MIN} emoji={musicGenre(m.genre).emoji} size={104} />
        <span className="job-info">
          <span className="job-title">{m.name}</span>
          <span className="muted small">{v.years < 1 ? tr`Seit diesem Jahr Geschichte.` : tr`Seit ${v.years} Jahren Geschichte.`} {tr`Bestwert: ${crowdText(m.peak)} Fans.`}</span>
        </span>
      </div>
      {!v.reason && <ChanceBar percent={Math.round(v.chance * 100)} label={m.solo ? tr`Der Saal will dich zurück` : tr`Die anderen sagen ja`} />}
      {v.mates.length > 0 && <p className="muted small">{tr`Damals dabei: ${v.mates.map((p) => p.firstName).join(', ')}. Wer sich noch versteht, sagt eher zu. Je länger ihr weg wart, desto größer die Sehnsucht.`}</p>}
      <button type="button" className="btn btn-primary" disabled={!!v.reason} onClick={() => game.run((s) => tryComeback(s, game.content))}>{v.reason ?? tr`Comeback wagen`}</button>
    </section>
  );
}

/** Musikkarriere: anfangen, Songs und Alben, Bühne, Band und Vertrag, Platten. */
export function MusicSection({ game }: { game: Game }) {
  const { state } = game;
  const [tab, setTab] = useKept<'studio' | 'buehne' | 'band' | 'werke'>('musik.tab', 'studio');
  const m = peekMusic(state);
  const on = activeMusic(state);
  if (!m) return <Start game={game} />;
  if (!on) return <><Comeback game={game} /><Records m={m} /><Start game={game} again /></>;
  const next = [...freeSongs(on)].sort((a, b) => b.q - a.q).slice(0, 10).map((s) => s.q);
  return (
    <>
      <section className="activity-section">
        <div className="music-hero">
          <Vinyl tracks={next} slots={ALBUM_MIN} emoji={musicGenre(on.genre).emoji} size={118} />
          <span className="job-info">
            <span className="job-title">{on.name}</span>
            <span className="muted small">{musicGenre(on.genre).name} · {tr`${crowdText(on.fans)} Fans`}{on.best ? ` · ${tr`Bester Platz: ${on.best}`}` : ''}</span>
            <span className="small">{musicHint(state)}</span>
          </span>
        </div>
        <Meter emoji="🎓" label={tr`Können`} value={on.skill} />
        <Meter emoji="🎧" label={tr`Glaubwürdigkeit`} value={on.ruf} />
        <Meter emoji="⚡" label={on.solo ? tr`Stress` : tr`Spannung in der Band`} value={on.stress} />
      </section>
      <div className="segmented" role="tablist">
        {([['studio', tr`Studio`], ['buehne', tr`Bühne`], ['band', on.solo ? tr`Du` : tr`Band`], ['werke', tr`Platten`]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>{label}{id === 'band' && on.offers.length ? ' •' : ''}</button>
        ))}
      </div>
      {tab === 'studio' && <Studio game={game} m={on} />}
      {tab === 'buehne' && <Stage game={game} />}
      {tab === 'band' && <Crew game={game} m={on} />}
      {tab === 'werke' && <Records m={on} />}
    </>
  );
}
