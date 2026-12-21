import { useMemo, useState, type ReactNode } from 'react';
import { pendingChoices } from '../core';
import { useGame } from '../app/useGame';
import { answerBusinessPrompt, answerMarketPrompt, answerPoliticsPrompt, politicsPrompt, businessPrompt, choiceOdds, heirOptions, life, marketPrompt, sceneView, happinessFactors, contentment, famePrompt, answerFamePrompt, projectPrompt, answerProjectPrompt } from '../life';
import { createTranslator, getLocale } from '../i18n';
import { TranslateContext } from '../i18n/useT';
import { ActivitiesSheet } from './components/ActivitiesSheet';
import { AfterSchoolSheet } from './components/AfterSchoolSheet';
import { CharacterHeader } from './components/CharacterHeader';
import { CharacterCreator } from './components/CharacterCreator';
import { DecisionSheet } from './components/DecisionSheet';
import { DynastyCard } from './components/DynastyCard';
import { HeirSheet } from './components/HeirSheet';
import { HistoryCard } from './components/HistoryCard';
import { SceneSheet } from './components/SceneSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { LifeInfo } from './components/LifeInfo';
import { LifeLog } from './components/LifeLog';
import { LifeSummaryView } from './components/LifeSummaryView';
import { StatPanel } from './components/StatPanel';
import { MoneyFlowCard } from './components/MoneyFlowCard';
import { AchievementsSheet } from './components/meta/AchievementsSheet';
import { MetaToasts } from './components/meta/MetaToasts';
import { TrophyButton } from './components/meta/TrophyButton';
import { tr } from '../i18n';

/** App-Hülle: Kopfzeile, Figur mit Lebensüberblick, Lebenslauf, Aktionsleiste. */
export function App() {
  // Sprache gilt für die ganze Sitzung (siehe src/i18n); ein Wechsel lädt die Seite neu.
  const t = useMemo(() => createTranslator(getLocale()), []);
  const game = useGame();
  const [metaOpen, setMetaOpen] = useState(false);
  // Erfolge, Challenges und Sammlung: von überall über 🏆 in der Kopfzeile erreichbar, auch vor dem ersten Leben.
  const trophy = (
    <TrophyButton
      unseen={game.unseen}
      onClick={() => {
        setMetaOpen(true);
        game.markSeen();
      }}
    />
  );
  return (
    <TranslateContext.Provider value={t}>
      {game.creating ? <CharacterCreator onCreate={game.create} trophy={trophy} onImportSave={game.importSave} /> : <GameView game={game} t={t} trophy={trophy} />}
      <MetaToasts events={game.metaEvents} onDone={game.dismissMetaEvent} />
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
    </TranslateContext.Provider>
  );
}

function GameView({ game, t, trophy }: { game: ReturnType<typeof useGame>; t: ReturnType<typeof createTranslator>; trophy: ReactNode }) {
  const [activitiesOpen, setActivitiesOpen] = useState(false);
  const [heirOpen, setHeirOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { character } = game.state;
  const open = pendingChoices(game.state, game.catalog);
  const afterSchool = character.alive && life(game.state).decision === 'nachDerSchule';
  const scene = sceneView(game.state, game.content);
  const prompt = character.alive && !open && !afterSchool && !scene ? marketPrompt(game.state) : null;
  const bizPrompt = character.alive && !open && !afterSchool && !scene && !prompt ? businessPrompt(game.state) : null;
  const polPrompt = character.alive && !open && !afterSchool && !scene && !prompt && !bizPrompt ? politicsPrompt(game.state) : null;
  const fmPrompt = character.alive && !open && !afterSchool && !scene && !prompt && !bizPrompt && !polPrompt ? famePrompt(game.state) : null;
  const prjPrompt = character.alive && !open && !afterSchool && !scene && !prompt && !bizPrompt && !polPrompt && !fmPrompt ? projectPrompt(game.state) : null;
  const blocked = !!open || afterSchool || !!prompt || !!bizPrompt || !!polPrompt || !!fmPrompt || !!prjPrompt || !!scene;
  // Chancen je Antwort aus den Gewichten der Ausgänge (nur wo wirklich Zufall drin ist).
  const eventChoices = open?.choices.map((c) => {
    const odds = choiceOdds(open.event.choices?.[c.index]?.outcomes ?? []);
    return odds.uncertain ? { ...c, chance: odds.good } : c;
  });

  const heirs = character.alive ? [] : heirOptions(game.state);
  const handleRestart = () => {
    if (!character.alive || window.confirm(t('action.confirmNewLife'))) {
      setActivitiesOpen(false);
      setHeirOpen(false);
      game.restart();
    }
  };

  return (
    <TranslateContext.Provider value={t}>
      <div className="app">
        <header className="topbar">
          <span className="brand"><span className="brand-mark" aria-hidden="true">🌱</span>{t('app.title')}</span>
          <span className="topbar-actions">
            <button type="button" className="btn btn-ghost" onClick={handleRestart}>
              {t('action.newLife')}
            </button>
            {trophy}
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setSettingsOpen(true)} aria-label={tr`Einstellungen`}>
              ⚙️
            </button>
          </span>
        </header>

        <main className="layout">
          <section className="panel panel-character">
            <CharacterHeader state={game.state} />
            {/* Neuer Schlüssel je Figur: Beim Weiterspielen als Kind keine Sprünge gegenüber dem Elternteil anzeigen. */}
            <StatPanel key={`${character.firstName}-${(game.state.extra.dynasty as { generation?: number } | undefined)?.generation ?? 1}`} stats={character.stats} factors={happinessFactors(game.state, game.content)} contentment={contentment(game.state, game.content)} />
            <LifeInfo state={game.state} content={game.content} />
            <MoneyFlowCard game={game} />
            <HistoryCard state={game.state} />
            <DynastyCard state={game.state} />
            {!character.alive && <LifeSummaryView state={game.state} />}
          </section>

          <section className="panel panel-log">
            <LifeLog entries={character.log} count={character.log.length} />
          </section>
        </main>

        {game.notice && !activitiesOpen && (
          <p className="toast" role="status" onClick={game.clearNotice}>
            {game.notice}
          </p>
        )}

        <footer className="actionbar">
          {character.alive ? (
            <div className="actionbar-row">
              <button type="button" className="btn btn-secondary btn-activities" onClick={() => setActivitiesOpen(true)} disabled={blocked}>
                <span className="btn-emoji" aria-hidden="true">🧭</span>
                {t('action.activities')}
              </button>
              <button type="button" className="btn btn-primary btn-age" onClick={game.ageUp} disabled={blocked}>
                <span key={character.age} className="btn-emoji btn-age-emoji" aria-hidden="true">🎂</span>
                {t('action.ageUp')}
              </button>
            </div>
          ) : heirs.length > 0 ? (
            <div className="actionbar-row">
              <button type="button" className="btn btn-secondary btn-new" onClick={handleRestart}>
                <span className="btn-emoji" aria-hidden="true">🐣</span>
                {t('action.newLife')}
              </button>
              <button type="button" className="btn btn-primary btn-age" onClick={() => setHeirOpen(true)}>
                <span className="btn-emoji" aria-hidden="true">🌳</span>
                {tr`Als Kind weiterspielen`}
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary btn-age" onClick={handleRestart}>
              <span className="btn-emoji" aria-hidden="true">🐣</span>
              {t('action.newLife')}
            </button>
          )}
        </footer>

        {scene && !open && (
          <SceneSheet view={scene} state={game.state} onAnswer={game.answerScene} onClose={game.closeScene} />
        )}
        {open && (
          <DecisionSheet title={open.event.title} text={open.event.text} emoji={open.event.emoji} choices={eventChoices ?? open.choices} chanceLabel={tr`geht gut`} onChoose={game.choose} />
        )}
        {prompt && (
          <DecisionSheet
            title={prompt.title}
            text={prompt.text}
            emoji={prompt.emoji}
            choices={prompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
            chanceLabel=""
            onChoose={(i) => game.run((s) => answerMarketPrompt(s, game.content, i))}
          />
        )}
        {bizPrompt && (
          <DecisionSheet
            title={bizPrompt.title}
            text={bizPrompt.text}
            emoji={bizPrompt.emoji}
            choices={bizPrompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
            chanceLabel=""
            onChoose={(i) => game.run((s) => answerBusinessPrompt(s, game.content, i))}
          />
        )}
        {polPrompt && (
          <DecisionSheet
            title={polPrompt.title}
            text={polPrompt.text}
            emoji={polPrompt.emoji}
            choices={polPrompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
            chanceLabel=""
            onChoose={(i) => game.run((s) => answerPoliticsPrompt(s, game.content, i))}
          />
        )}
        {!open && afterSchool && (
          <AfterSchoolSheet game={game} />
        )}
        {heirOpen && !character.alive && heirs.length > 0 && (
          <HeirSheet
            state={game.state}
            onClose={() => setHeirOpen(false)}
            onContinue={(id, will) => {
              setHeirOpen(false);
              game.continueAs(id, will);
            }}
          />
        )}
        {/* Bleibt unter einer Szene geöffnet, damit der Reiter danach erhalten bleibt. */}
        {activitiesOpen && character.alive && !open && !afterSchool && (
          <ActivitiesSheet game={game} onClose={() => { setActivitiesOpen(false); game.clearNotice(); }} />
        )}
        {/* Ruhm-Momente nach dem Reiter, damit ein Shitstorm direkt nach dem Posten über dem Reiter erscheint. */}
        {fmPrompt && (
          <DecisionSheet
            title={fmPrompt.title}
            text={fmPrompt.text}
            emoji={fmPrompt.emoji}
            choices={fmPrompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
            chanceLabel=""
            onChoose={(i) => game.run((s) => answerFamePrompt(s, i))}
          />
        )}
        {prjPrompt && (
          <DecisionSheet
            title={prjPrompt.title}
            text={prjPrompt.text}
            emoji={prjPrompt.emoji}
            choices={prjPrompt.options.map((o, index) => ({ index, label: o.label, chance: o.chance, hint: o.hint }))}
            chanceLabel=""
            onChoose={(i) => game.run((s) => answerProjectPrompt(s, game.content, i))}
          />
        )}
        {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} state={game.state} onImportSave={game.importSave} />}
      </div>
    </TranslateContext.Provider>
  );
}
