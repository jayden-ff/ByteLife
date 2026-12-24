/* Duell zu zweit, alles zwischen den Zügen: Handy weitergeben, Neuigkeiten, Geisterstunde und die Abrechnung am Ende. */
import { useMemo, useState, type CSSProperties } from 'react';
import type { Game } from '../../../app/useGame';
import { duell, gegner, geistTaten, ohneEnde, sag, schirm, spuken, verhaeltnis, type Chronik, type Platz } from '../../../life';
import { DUELL_TEILE, duellErgebnis } from '../../../meta';
import { tr } from '../../../i18n';
import { Hills, type HillChoice } from '../Hills';
import { Disc, ringsFrom } from '../life/Disc';
import { List } from '../List';
import { DuellGesicht } from './DuellGesicht';

export function DuellSchirm({ game, line }: { game: Game; line: string }) {
  const { state } = game;
  const d = duell(state);
  // Bei der Geisterstunde wird das Handy erst übergeben, dann gewählt.
  const [bereit, setBereit] = useState(false);
  if (d.schirm === 'ergebnis') return <Ergebnis game={game} line={line} />;

  const ich = state.character.firstName;
  const b = gegner(d);
  const zu = (to: typeof d.schirm) => game.apply((s) => schirm(s, to));

  if (d.schirm === 'neues') {
    const anfang = d.start.startAge === state.character.age && d.chronik.length === 0;
    const offen = d.fragen.length;
    return (
      <div className="creator">
        <main className="creator-main">
          <p className="decide-title">{tr`${ich}, ${state.character.age} Jahre`}</p>
          <h1 className="duell-kopf">{anfang ? tr`So fängt es an` : tr`Das hast du verpasst`}</h1>
          <ul className="duell-neues">{d.neues.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </main>
        <Hills step="neues" choices={[{ key: 'los', label: tr`Weiterleben`, meta: offen === 0 ? undefined : offen === 1 ? tr`Eine Sache wartet auf deine Antwort` : tr`${offen} Sachen warten auf deine Antwort`, onChoose: () => zu(null) }]} />
      </div>
    );
  }

  const geist = d.schirm === 'geist';
  if (geist && bereit) {
    return (
      <div className="creator duell-nacht">
        <main className="creator-main">
          <div className="duell-wer"><DuellGesicht b={b} /></div>
          <p className="decide-title">{tr`Geisterstunde`}</p>
          <h1 className="duell-kopf">{tr`${ich} schläft. Was machst du?`}</h1>
        </main>
        <Hills step="spuk" choices={geistTaten(state).map((g, i): HillChoice => ({ key: g.id, label: `${g.emoji} ${sag(state, g.name)}`, onChoose: () => { setBereit(false); game.apply((s) => spuken(s, game.content, i)); } }))} />
      </div>
    );
  }

  const [an, von] = geist ? [b, d.brief[d.ich]] : [d.brief[d.ich], b];
  const erster = !geist && d.schirm === 'uebergabe' && d.ich === 0 && b.age === d.start.startAge && an.age === d.start.startAge;
  const satz = geist
    ? tr`Es ist Mitternacht. ${an.firstName} darf aus dem Jenseits einmal spuken.`
    : erster ? (d.takt === 1 ? tr`Danach wechselt ihr euch jedes Jahr ab. Wer nicht dran ist, guckt weg.` : tr`Danach wechselt ihr euch alle ${d.takt} Jahre ab. Wer nicht dran ist, guckt weg.`)
    : tr`${von.firstName}, ab jetzt nicht mehr gucken.`;
  return (
    <div className={`creator${geist ? ' duell-nacht' : ''}`}>
      <main className="creator-main">
        <div className="duell-wer"><DuellGesicht b={von} className="face duell-weg" /><DuellGesicht b={an} /></div>
        {!erster && !geist && <p className="decide-title">{verhaeltnis(d).emoji} {verhaeltnis(d).name}, {d.punkte[0]} : {d.punkte[1]}</p>}
        <h1 className="duell-kopf">{erster ? tr`${an.firstName} fängt an` : tr`Gib ${an.firstName} das Handy`}</h1>
        <p className="muted">{satz}</p>
      </main>
      <Hills step={`${d.schirm}-${d.ich}-${state.character.age}`} choices={[{ key: 'ich', label: tr`Ich bin ${an.firstName}`, onChoose: () => (geist ? setBereit(true) : zu('neues')) }]} />
    </div>
  );
}

/** Abrechnung: beide Scheiben, sechs Teile im Vergleich und was bis jetzt geheim war. */
function Ergebnis({ game, line }: { game: Game; line: string }) {
  const { state, content } = game;
  const d = duell(state);
  const { seiten, sieger } = useMemo(() => duellErgebnis(state, content), [state, content]);
  const name = (p: Platz) => seiten[p].state.character.firstName;
  const zeile = (c: Chronik): string =>
    c.von === null ? tr`Mit ${c.age}: ${c.text}` : c.age > seiten[c.von].state.character.age ? tr`${name(c.von)} als Geist: ${c.text}` : tr`${name(c.von)} mit ${c.age}: ${c.text}`;
  const geheim = d.chronik.filter((c) => c.geheim && c.von !== null);
  const offen = d.chronik.filter((c) => !c.geheim);
  const abstand = Math.abs(seiten[0].punkte - seiten[1].punkte);
  const weiter = d.ende !== null && seiten.some((s) => s.state.character.alive);

  return (
    <div className="end">
      <div className="end-scroll">
        <p className="decide-title">{verhaeltnis(d).emoji} {verhaeltnis(d).name}</p>
        <h1 className="end-name">{sieger === null ? tr`Unentschieden` : tr`${name(sieger)} gewinnt`}</h1>
        <p className="end-line">
          {sieger === null ? tr`Niemand hat recht. Ihr müsst es also noch einmal machen.`
            : abstand < 25 ? tr`Um Haaresbreite. ${name((1 - sieger) as Platz)} verlangt eine Nachzählung.`
            : abstand < 150 ? tr`Verdient, sagt ${name(sieger)}. Glück, sagt ${name((1 - sieger) as Platz)}.`
            : tr`Das war deutlich. ${name((1 - sieger) as Platz)} räumt heute die Küche auf.`}
        </p>
        <div className="duell-scheiben">
          {seiten.map((s) => (
            <figure key={s.platz} className={sieger === s.platz ? 'is-sieger' : undefined}>
              <Disc rings={ringsFrom(s.ergebnis.rings)} size={136} inner={7} outer={67} line={line} replay label={tr`Lebensscheibe von ${name(s.platz)}`} />
              <figcaption><strong>{s.punkte}</strong><span>{name(s.platz)}</span><span className="muted small">{s.state.character.alive ? tr`${s.state.character.age} Jahre` : tr`${s.state.character.age} Jahre, tot`}</span></figcaption>
            </figure>
          ))}
        </div>
        <ul className="duell-teile">
          {DUELL_TEILE.map((label, i) => {
            const [a, b] = seiten.map((s) => s.ergebnis.parts[i]);
            return (
              <li key={label} style={{ '--a': a / 200, '--b': b / 200 } as CSSProperties}>
                <b className={a > b ? 'is-vorn' : undefined}>{a}</b><span>{label}</span><b className={b > a ? 'is-vorn' : undefined}>{b}</b>
              </li>
            );
          })}
        </ul>
        {geheim.length > 0 && (
          <section className="activity-section duell-chronik">
            <h3 className="section-title">{tr`🤫 Jetzt kommt alles raus`}</h3>
            <List className="duell-neues">{geheim.map((c, i) => <li key={i}>{c.emoji} {zeile(c)}</li>)}</List>
          </section>
        )}
        {offen.length > 0 && (
          <section className="activity-section duell-chronik">
            <h3 className="section-title">{tr`📖 Eure Geschichte`}</h3>
            <List className="duell-neues">{offen.map((c, i) => <li key={i}>{c.emoji} {zeile(c)}</li>)}</List>
          </section>
        )}
      </div>
      <Hills
        step="ergebnis"
        choices={[
          ...(weiter ? [{ key: 'weiter', label: tr`Weiterspielen bis zum Lebensende`, onChoose: () => game.apply((s) => ohneEnde(s, content)) }] : []),
          { key: 'revanche', label: tr`Revanche`, meta: tr`Gleiche Namen, neues Glück`, onChoose: game.revanche },
          { key: 'ende', label: game.solo ? tr`Zurück zu ${game.solo}` : tr`Duell beenden`, onChoose: game.duellBeenden },
        ]}
      />
    </div>
  );
}
