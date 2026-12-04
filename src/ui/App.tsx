import { useMemo } from 'react';
import { pendingChoices } from '../core';
import { useGame } from '../app/useGame';
import { createTranslator } from '../i18n';
import { TranslateContext } from '../i18n/useT';
import { CharacterHeader } from './components/CharacterHeader';
import { DecisionSheet } from './components/DecisionSheet';
import { LifeLog } from './components/LifeLog';
import { StatPanel } from './components/StatPanel';

/**
 * App-Hülle: Kopfzeile, Figur, Lebenslauf, Aktionsleiste.
 * Die spielbare Lebensansicht aus dem Inhalts-Branch kann einzelne Bereiche ersetzen.
 */
export function App() {
  // Annahme: vorerst nur Deutsch. Englisch wird später über eine Spracheinstellung zugeschaltet.
  const t = useMemo(() => createTranslator('de'), []);
  const game = useGame();
  const { character } = game.state;
  const open = pendingChoices(game.state, game.catalog);

  const handleRestart = () => {
    if (!character.alive || window.confirm(t('action.confirmNewLife'))) game.restart();
  };

  return (
    <TranslateContext.Provider value={t}>
      <div className="app">
        <header className="topbar">
          <span className="brand">{t('app.title')}</span>
          <button type="button" className="btn btn-ghost" onClick={handleRestart}>
            {t('action.newLife')}
          </button>
        </header>

        <main className="layout">
          <section className="panel panel-character">
            <CharacterHeader character={character} />
            <StatPanel stats={character.stats} />
          </section>

          <section className="panel panel-log">
            <LifeLog entries={character.log} />
          </section>
        </main>

        <footer className="actionbar">
          {character.alive ? (
            <button type="button" className="btn btn-primary btn-age" onClick={game.ageUp} disabled={!!open}>
              <span className="btn-age-plus" aria-hidden="true">+</span>
              {t('action.ageUp')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-age" onClick={game.restart}>
              {t('action.newLife')}
            </button>
          )}
        </footer>

        {open && (
          <DecisionSheet
            title={open.event.title}
            text={open.event.text}
            choices={open.choices}
            onChoose={game.choose}
          />
        )}
      </div>
    </TranslateContext.Provider>
  );
}
