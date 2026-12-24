/* Kleiderschrank im Thema Ich: Frisur, Kleidung und Brille jederzeit ändern. Ab 3. */
import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { setStil } from '../../../life';
import { tr } from '../../../i18n';
import { world } from '../../../world';
import { Kleiderschrank } from '../Kleiderschrank';
import { PlayerFace } from '../life/Header';
import { Sheet } from '../Sheet';

export function SpiegelSection({ game }: { game: Game }) {
  const { state } = game;
  const [open, setOpen] = useState(false);
  const look = world(state).appearance;
  if (state.character.age < 3 || !look) return null;
  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`🪞 Spiegel`}</h3>
      <div className="spiegel-zeile">
        <PlayerFace state={state} />
        <button type="button" className="btn btn-secondary btn-small" onClick={() => setOpen(true)}>{tr`Kleiderschrank öffnen`}</button>
      </div>
      {open && (
        <Sheet title={tr`Kleiderschrank`} onClose={() => setOpen(false)}>
          <Kleiderschrank look={look} age={state.character.age} n={state.seed} onChange={(stil) => game.apply((s) => setStil(s, stil))} />
          <div className="sheet-actions"><button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>{tr`Fertig`}</button></div>
        </Sheet>
      )}
    </section>
  );
}
