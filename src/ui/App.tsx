import { useEffect, useMemo, useState } from 'react';
import { pendingChoices, type StatKey } from '../core';
import { useGame, type Game } from '../app/useGame';
import { beantworteDuell, duellFrage, geistRufen, geistWartet, gegner, peekDuell, weitergeben, zugVorbei, classRoleForChoice, answerBusinessPrompt, answerFamePrompt, answerMarketPrompt, answerPoliticsPrompt, answerProjectPrompt, blockedChoices, businessPrompt, chaosOf, chaosScene, chaosSeen, choiceOdds, famePrompt, isSecondEvent, jahr, life, marketPrompt, politicsPrompt, previewChoice, projectPrompt, sceneView, traitForChoice } from '../life';
import { dailyNr } from '../meta';
import { createTranslator, getLocale, tr } from '../i18n';
import { TranslateContext } from '../i18n/useT';
import { agendaAll } from './agenda';
import { areaOfTopic, area, openTopics, type AreaId, type TopicId } from './areas';
import { keep } from './kept';
import { Funken } from './panorama/Funken';
import { topicOf, usePlaces, type PlaceId } from './places';
import { AfterSchoolSheet } from './components/AfterSchoolSheet';
import { AreaPage } from './components/AreaPage';
import { ChaosReveal } from './components/ChaosReveal';
import { CharacterCreator } from './components/CharacterCreator';
import { DailySheet } from './components/daily/DailySheet';
import { DuellSchirm } from './components/duell/DuellSchirm';
import { DuellSetup } from './components/duell/DuellSetup';
import { DecisionSheet } from './components/DecisionSheet';
import { InselPegel, InselView } from './components/insel/InselView';
import { SceneSheet } from './components/SceneSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { Dial } from './components/life/Dial';
import { ringsOf } from './components/life/Disc';
import { Echo } from './components/life/Echo';
import { EndView } from './components/life/EndView';
import { Header } from './components/life/Header';
import { MenuSheet } from './components/life/MenuSheet';
import { StatSheet } from './components/life/StatSheet';
import { Story } from './components/life/Story';
import { AchievementsSheet } from './components/meta/AchievementsSheet';
import { MetaToasts } from './components/meta/MetaToasts';
import { NIGHT, PHASES, phaseOf, useTheme, useWide } from './theme';

/** App-Hülle: Charaktererstellung, laufendes Leben oder Lebensende, dazu Erfolge und Einstellungen. */
export function App() {
  // Sprache gilt für die ganze Sitzung (siehe src/i18n); ein Wechsel lädt die Seite neu.
  const t = useMemo(() => createTranslator(getLocale()), []);
  const game = useGame();
  const [metaOpen, setMetaOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [duellSetup, setDuellSetup] = useState(false);
  const openTrophies = () => {
    setMetaOpen(true);
    game.markSeen();
  };
  const schirm = game.creating ? null : peekDuell(game.state)?.schirm ?? null;
  const tone = useTheme(duellSetup || game.creating ? PHASES[0] : game.state.character.alive && schirm !== 'ergebnis' && schirm !== 'geist' ? phaseOf(game.state.character.age) : NIGHT);
  const shared = { onTrophies: openTrophies, onSettings: () => setSettingsOpen(true) };

  return (
    <TranslateContext.Provider value={t}>
      <div className="app">
        {duellSetup ? (
          <DuellSetup warnung={game.duellPause?.join(' & ') ?? null} onStart={(d) => { setDuellSetup(false); game.startDuell(d); }} onClose={() => setDuellSetup(false)} />
        ) : schirm ? (
          <DuellSchirm game={game} line={tone.ground} />
        ) : game.creating ? (
          <CharacterCreator onDuell={() => setDuellSetup(true)} duell={game.duellPause} onDuellWeiter={game.duellFortsetzen} onCreate={game.create} onDaily={() => game.openDaily(dailyNr())} livedRules={game.collection.albums.chaos} unseen={game.unseen} {...shared} />
        ) : game.state.character.alive ? (
          <LifeView key={game.state.seed} game={game} line={tone.ground} onDuell={() => setDuellSetup(true)} {...shared} />
        ) : (
          <EndView game={game} line={tone.ground} {...shared} />
        )}
      </div>
      <MetaToasts events={game.metaEvents} onDone={game.dismissMetaEvent} />
      {game.dailyOpen !== null && <DailySheet game={game} nr={game.dailyOpen} onClose={() => game.openDaily(null)} />}
      {metaOpen && (
        <AchievementsSheet
          state={game.creating ? null : game.state}
          content={game.content}
          collection={game.collection}
          onClose={() => {
            setMetaOpen(false);
            game.markSeen();
          }}
        />
      )}
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} state={game.creating ? null : game.state} onImportSave={game.importSave} />}
    </TranslateContext.Provider>
  );
}

type Prompt = { title: string; text: string; emoji?: string; options: { label: string; chance?: number; hint?: string }[]; answer: (index: number) => void; before?: string | null };

/** Die nächste offene Frage aus Geld, Firma, Politik, Ruhm oder Projekten. Immer nur eine auf einmal. */
function nextPrompt(game: Game): Prompt | null {
  const { state, content, run } = game;
  const zuZweit = duellFrage(state);
  if (zuZweit) return { ...zuZweit, before: game.notice, answer: (i) => run((s) => beantworteDuell(s, content, i)) };
  const market = marketPrompt(state);
  if (market) return { ...market, answer: (i) => run((s) => answerMarketPrompt(s, content, i)) };
  const business = businessPrompt(state);
  if (business) return { ...business, answer: (i) => run((s) => answerBusinessPrompt(s, content, i)) };
  const politics = politicsPrompt(state);
  if (politics) return { ...politics, answer: (i) => run((s) => answerPoliticsPrompt(s, content, i)) };
  const fame = famePrompt(state);
  if (fame) return { ...fame, answer: (i) => run((s) => answerFamePrompt(s, i)) };
  const project = projectPrompt(state);
  if (project) return { ...project, answer: (i) => run((s) => answerProjectPrompt(s, content, i)) };
  return null;
}

function LifeView({ game, line, onTrophies, onSettings, onDuell }: { game: Game; line: string; onTrophies: () => void; onSettings: () => void; onDuell: () => void }) {
  const { state, content } = game;
  const { character } = state;
  const d = peekDuell(state);
  const wide = useWide();
  const [place, setPlace] = useState<PlaceId | null>(null);
  const { buds, visit, toggle, last, isBud } = usePlaces(state);
  const [stat, setStat] = useState<StatKey | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);

  const rings = useMemo(() => ringsOf(state), [state]);
  // Der Lebenslauf zeigt Gesichter und soll nur neu zeichnen, wenn sich daran etwas ändert.
  const wer = `${state.character.age}|${life(state).people?.list.map((p) => p.id + p.firstName).join() ?? ''}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stand = useMemo(() => state, [wer, state.character.log.length]);
  const agenda = useMemo(() => agendaAll(state, content), [state, content]);
  const alerts = useMemo(() => new Set(agenda.filter((a) => a.weight >= 50).map((a) => areaOfTopic(a.topic).id)), [agenda]);

  const open = pendingChoices(state, game.catalog);
  // Gestrandet: Die Insel liegt über allem, bis die Figur zurück ist. Vorfälle dort kommen als normale Ereignisse.
  const insel = life(state).insel;
  const afterSchool = !insel && life(state).decision === 'nachDerSchule';
  const scene = open ? null : chaosScene(state, content, sceneView(state, content));
  const prompt = !open && !afterSchool && !scene && !insel ? nextPrompt(game) : null;
  const reveal = !!chaosOf(state)?.neu;
  const blocked = reveal || !!open || afterSchool || !!scene || !!insel || !!prompt;

  // Auf breiten Bildschirmen steht rechts immer ein Bereich.
  const shown = place ?? (wide ? 'du' : null);
  const shownTopic = shown && topicOf(shown);
  const go = (id: PlaceId) => {
    game.clearNotice();
    setPlace(id);
    if (id !== place) visit(id);
  };
  const openArea = (id: AreaId) => {
    if (!wide && shownTopic && areaOfTopic(shownTopic).id === id) return home();
    const topics = openTopics(area(id), character.age);
    // Dringendes zuerst, sonst dorthin, wo man in diesem Bereich zuletzt war, sonst wo etwas ansteht.
    const hint = agenda.find((a) => topics.some((x) => x.id === a.topic));
    const next = (hint && hint.weight >= 50 ? hint.topic : null) ?? last(id) ?? hint?.topic ?? topics[0]?.id;
    if (next) go(next);
  };
  const openTopic = (id: TopicId) => {
    if (!areaOfTopic(id).topics.some((x) => x.id === id && character.age >= x.minAge)) return;
    keep(`scroll.${id}`, 0); // Hinweise zeigen auf den Anfang des Themas
    go(id);
  };
  const home = () => {
    setPlace(null);
    game.clearNotice();
  };

  const inArea = !wide && shown !== null;
  useEffect(() => {
    if (!inArea) return;
    // Zurück-Geste und Zurück-Taste schließen den Bereich, statt die App zu verlassen.
    window.history.pushState({ area: true }, '');
    const onPop = () => setPlace(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPlace(null);
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      if (window.history.state?.area) window.history.back();
    };
  }, [inArea]);

  const caption = useMemo(() => {
    if (scrub === null) return null;
    const entry = character.log.find((e) => e.age === scrub);
    return entry ? `${scrub}: ${entry.text}` : `${scrub}: ${tr`Ein ruhiges Jahr.`}`;
  }, [scrub, character.log]);

  // Chancen je Antwort aus den Gewichten der Ausgänge (nur wo wirklich Zufall drin ist).
  const lies = open ? blockedChoices(state, game.catalog) : [];
  const eventChoices = open?.choices.map((c) => {
    if (lies.includes(c.index)) return { ...c, blocked: tr`wäre gelogen` };
    if (chaosOf(state)?.id === 'orakel') return { ...c, preview: previewChoice(state, game.catalog, c.index) };
    const def = game.catalog.byId.get(open.event.id)?.choices?.[c.index];
    const odds = choiceOdds(open.event.choices?.[c.index]?.outcomes ?? []);
    const trait = traitForChoice(state, def?.conditions) ?? classRoleForChoice(def?.conditions);
    return { ...c, ...(odds.uncertain ? { chance: odds.good } : {}), ...(trait ? { hint: `${trait.emoji} ${trait.name}` } : {}) };
  });

  const page = shown && (
    <AreaPage game={game} place={shown} onPlace={go} pinned={isBud(shown)} onPin={() => { const text = toggle(shown); game.run((s) => ({ state: s, text })); }} onClose={wide ? undefined : home} />
  );

  return (
    <>
      <div className="life" data-mode={inArea ? 'area' : 'life'} data-buds={buds.some(Boolean) || undefined}>
        <Header state={state} compact={inArea || (blocked && !wide)} unseen={game.unseen} onStat={setStat} onMoney={() => (character.age >= 16 ? openTopic('besitz') : game.run((s) => ({ state: s, text: tr`Um dein eigenes Geld kümmerst du dich ab 16.` })))} onMenu={() => setMenuOpen(true)} />
        <div className="below">
          {inArea ? page : <Story entries={character.log} rings={rings} agenda={agenda.slice(0, 3)} focus={scrub} onOpen={openTopic} born={jahr(game.state, 0)} stand={stand} />}
          <Dial
            mode={blocked ? 'hidden' : inArea ? 'area' : 'life'}
            age={character.age}
            rings={rings}
            line={line}
            active={shownTopic ? areaOfTopic(shownTopic).id : null}
            alerts={alerts}
            buds={buds}
            place={shown}
            urgent={agenda}
            onBud={(id) => (inArea && id === shown ? home() : go(id))}
            blocked={blocked}
            highlight={scrub}
            caption={caption}
            onAge={() => (geistWartet(state) ? game.apply(geistRufen) : game.ageUp())}
            pass={d && zugVorbei(state) ? { name: gegner(d).firstName, onPass: () => { game.clearNotice(); game.apply((s) => weitergeben(s, content)); } } : undefined}
            onArea={openArea}
            onLocked={(text) => game.run((s) => ({ state: s, text }))}
            onHome={home}
            onScrub={setScrub}
          />
          <Funken state={state} ruhig={blocked} />
          <Echo text={blocked ? null : game.notice} onDone={game.clearNotice} />

          {open && !reveal && <DecisionSheet state={state} id={open.event.id} subjectId={state.pendingEvent?.subjectId ?? state.subjectId} top={insel && <InselPegel d={insel} />} title={isSecondEvent(state) ? tr`Und gleich noch eins: ${open.event.title}` : open.event.title} text={open.event.text} emoji={open.event.emoji} choices={eventChoices ?? open.choices} chanceLabel={tr`geht gut`} onChoose={game.choose} />}
          {scene && !reveal && <SceneSheet view={scene} state={state} onAnswer={game.answerScene} onClose={game.closeScene} />}
          {!open && !scene && insel && !reveal && <InselView game={game} d={insel} />}
          {!open && afterSchool && !reveal && <AfterSchoolSheet game={game} />}
          {prompt && !reveal && (
            <DecisionSheet
              state={state}
              title={prompt.title}
              text={prompt.text}
              emoji={prompt.emoji}
              choices={prompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
              chanceLabel=""
              before={prompt.before}
              onChoose={prompt.answer}
            />
          )}
          {reveal && <ChaosReveal state={state} onDone={() => game.apply(chaosSeen)} />}
        </div>
      </div>
      {wide && <div className="side" inert={blocked}>{page}</div>}
      {stat && <StatSheet game={game} stat={stat} onStat={setStat} onClose={() => setStat(null)} />}
      {menuOpen && (
        <MenuSheet
          game={game}
          onClose={() => setMenuOpen(false)}
          onTrophies={() => { setMenuOpen(false); onTrophies(); }}
          onSettings={() => { setMenuOpen(false); onSettings(); }}
          onRestart={() => { setMenuOpen(false); game.restart(); }}
          onDuell={onDuell}
        />
      )}
    </>
  );
}
