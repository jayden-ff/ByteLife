import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { AGENT_DATA, agentApplyCheck, agentRankTitle, applyToAgency, isAgent, leaveAgency, missionOptions, peekAgent, runMission } from '../../../life';
import { tr } from '../../../i18n';
import { Choice, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

/** Geheimdienst: Bewerbung, Aufträge mit Vorgehensweise, Rang, Tarnung, Doppelleben. */
export function AgentSection({ game }: { game: Game }) {
  const { state } = game;
  const a = peekAgent(state);
  const [track, setTrack] = useState<'aussen' | 'analyse'>('aussen');
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);

  if (!isAgent(state)) {
    const check = agentApplyCheck(state);
    return (
      <section className="activity-section">
        <h3 className="section-title">{tr`🕶️ ${AGENT_DATA.agency}`}</h3>
        <p className="muted small">{tr`Der Auslandsgeheimdienst sucht kluge Köpfe, die schweigen können. Draußen im Einsatz oder drinnen in der Analyse: Niemand wird je erfahren, was du tust.`}</p>
        {a?.stage === 'ende' && <p className="small">{tr`Du warst ${a.missions} Mal im Einsatz, ${a.success} davon erfolgreich. Mehr darfst du nicht sagen.`}</p>}
        <Choice label={tr`Bewerben für`} value={track} options={[{ id: 'aussen', label: tr`Außendienst`, emoji: '🧳' }, { id: 'analyse', label: tr`Analyse`, emoji: '🗺️' }]} onPick={setTrack} />
        <button type="button" className="btn btn-primary" disabled={!check.ok} onClick={() => game.run((s) => applyToAgency(s, track))}>
          {check.ok ? tr`📨 Bewerben (${Math.round(check.chance * 100)} %)` : check.reason}
        </button>
      </section>
    );
  }

  const ag = a!;
  const missions = missionOptions(state);
  const left = Math.max(0, 2 - ag.doneThisYear);

  return (
    <>
      <section className="activity-section">
        <ProjectHero emoji="🕶️" title={agentRankTitle(ag)} sub={tr`Deckname „${ag.codename}“ · ${ag.track === 'aussen' ? tr`Außendienst` : tr`Analyse`}`}>
          <Meter emoji="🏛️" label={tr`Ansehen im Dienst`} value={ag.standing} />
          <Meter emoji="🎭" label={tr`Tarnung`} value={ag.cover} hint={ag.cover < 20 ? tr`verbrannt` : undefined} />
          <Kpis
            items={[
              { label: tr`🎯 Einsätze`, value: ag.missions },
              { label: tr`✅ Erfolge`, value: ag.success, tone: 'up' },
              { label: tr`❌ Fehlschläge`, value: ag.failed, tone: ag.failed ? 'down' : undefined },
            ]}
          />
          {ag.double && <p className="small">{tr`🧨 Du lebst ein Doppelleben. Jedes Jahr kann es auffliegen.`}</p>}
        </ProjectHero>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`📂 Aufträge (${left} von 2 übrig)`}</h3>
        {left === 0 || !missions.length ? (
          <p className="muted small">{tr`Für dieses Jahr ist dein Schreibtisch leer. Nächstes Jahr gibt es neue Aufträge.`}</p>
        ) : (
          <List className="job-list">
            {missions.map((m) => (
              <Row
                key={m.mission.id}
                emoji={m.def.emoji}
                title={`${m.def.name} · ${m.mission.city}`}
                sub={`${m.text} ${'⭐'.repeat(m.mission.difficulty)}`}
                action={open !== m.mission.id ? <button type="button" className="btn btn-small btn-secondary" onClick={() => setOpen(m.mission.id)}>{tr`Planen`}</button> : undefined}
              >
                {open === m.mission.id && (
                  <span className="chip-row">
                    {m.approaches.map((ap) => (
                      <button key={ap.id} type="button" className="btn btn-small btn-primary" onClick={() => { setOpen(null); game.run((s) => runMission(s, m.mission.id, ap.id)); }}>
                        {ap.emoji} {ap.label} · {ap.chance} %
                      </button>
                    ))}
                  </span>
                )}
              </Row>
            ))}
          </List>
        )}
      </section>

      <section className="activity-section">
        {confirm ? (
          <div className="chip-row">
            <button type="button" className="btn btn-small btn-danger" onClick={() => { setConfirm(false); game.run(leaveAgency); }}>{tr`Ja, aussteigen`}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(false)}>{tr`Abbrechen`}</button>
          </div>
        ) : (
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(true)}>{tr`🚪 Den Dienst verlassen`}</button>
        )}
      </section>
    </>
  );
}
