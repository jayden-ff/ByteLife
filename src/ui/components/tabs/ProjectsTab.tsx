/* Thema Projekte: Übersicht aller Lebensprojekte und Ansicht des gewählten. */
import type { ComponentType } from 'react';
import type { Game } from '../../../app/useGame';
import { projectTiles } from '../../../life';
import { tr } from '../../../i18n';
import { ZooSection } from '../projects/ZooSection';
import { CasinoSection } from '../projects/CasinoSection';
import { CollectionSection } from '../projects/CollectionSection';
import { MusicSection } from '../projects/MusicSection';
import { MovementSection } from '../projects/MovementSection';
import { FilmSection } from '../projects/FilmSection';
import { RacingSection } from '../projects/RacingSection';
import { AgentSection } from '../projects/AgentSection';
import { StateSection } from '../projects/StateSection';
import { StartupSection } from '../projects/StartupSection';
import { LuxurySection } from '../projects/LuxurySection';
import { Sym } from '../../symbols/Sym';

/** Abschnitte je Projekt. Projekte ohne Eintrag hier springen in einen anderen Reiter (jump). */
const SECTIONS: Record<string, ComponentType<{ game: Game }>> = {
  film: FilmSection,
  musik: MusicSection,
  rennsport: RacingSection,
  agent: AgentSection,
  zoo: ZooSection,
  casino: CasinoSection,
  sammlung: CollectionSection,
  bewegung: MovementSection,
  beteiligungen: StartupSection,
  luxus: LuxurySection,
  staat: StateSection,
};

/** Lebensprojekte: Kacheln für Film, Motorsport, Geheimdienst, Casino, Zoo, Museum, Bewegung. */
export function ProjectsTab({ game, open, onOpen, onJump }: { game: Game; open: string | null; onOpen: (project: string | null) => void; onJump?: (tab: string) => void }) {
  const tiles = projectTiles(game.state);
  const Section = open ? SECTIONS[open] : undefined;

  if (Section) {
    const tile = tiles.find((t) => t.id === open);
    return (
      <>
        <div className="project-back">
          <button type="button" className="btn btn-ghost btn-small" onClick={() => onOpen(null)}><Sym id="back" /> {tr`Alle Projekte`}</button>
          {tile && <span className="muted small">{tile.emoji} {tile.name}</span>}
        </div>
        <Section game={game} />
      </>
    );
  }

  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`✨ Lebensprojekte`}</h3>
      <p className="muted small">{tr`Große Vorhaben neben Job und Familie. Jedes läuft über die Jahre weiter und bringt eigene Entscheidungen mit.`}</p>
      <div className="action-grid project-grid">
        {tiles.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`btn btn-choice btn-tile project-tile${t.status ? ' is-running' : ''}`}
            disabled={!!t.locked && !t.status}
            onClick={() => {
              if (SECTIONS[t.id]) onOpen(t.id);
              else if (t.jump) onJump?.(t.jump);
            }}
          >
            <span className="tile-emoji" aria-hidden="true">{t.emoji}</span>
            {t.name}
            <span className="btn-hint">{t.status ?? t.locked ?? t.pitch}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
