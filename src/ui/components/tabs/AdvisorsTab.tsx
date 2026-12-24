import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import { advisorOptions, advisorReport, fireAdvisor, formatMoney, hireAdvisor } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';
import { NameFace } from '../PersonFace';
import type { OutfitId } from '../../symbols/outfits';

/** Kleidung der Berater auf ihrem Bild. */
const KLEIDUNG: Record<string, OutfitId> = { anwalt: 'robe', steuer: 'krawatte', finanz: 'anzug', makler: 'blazer', coach: 'rolli', pr: 'bluse', arzt: 'kittel' };

/** Berater anheuern: Anwalt, Steuerberater, Finanzberater, Makler, Coach, PR, Privatarzt. */
export function AdvisorsTab({ game }: { game: Game }) {
  const { state, content } = game;
  const [open, setOpen] = useState<string | null>(null);
  const options = advisorOptions(state);
  const report = advisorReport(state);
  const fees = report.reduce((s, r) => s + r.fee, 0);
  const gained = report.reduce((s, r) => s + r.lastGain, 0);

  return (
    <>
      <section className="activity-section">
        <h3 className="section-title">{tr`🧑‍💼 Dein Team`}</h3>
        {report.length === 0 ? (
          <p className="muted small">{tr`Noch niemand unter Vertrag. Berater kosten ein Jahreshonorar, helfen dafür in schwierigen Lagen und tauchen in passenden Gesprächen als eigene Antwort auf.`}</p>
        ) : (
          <>
            <div className="row"><span>{tr`Honorare pro Jahr`}</span><strong>{formatMoney(fees, state)}</strong></div>
            <div className="row"><span className="muted">{tr`Messbar gebracht letztes Jahr`}</span><span>{formatMoney(gained, state)}</span></div>
            <p className="muted small">{tr`Gezählt wird, was sich in Geld fassen lässt (Steuern, Rendite, Mieten, gewonnene Streits). Gerichtsurteile, Jobzusagen und Gesundheit kommen dazu.`}</p>
          </>
        )}
      </section>

      <section className="activity-section">
        <List className="job-list">
          {options.map(({ def, hired, tiers, reason }) => {
            const row = report.find((r) => r.def.id === def.id);
            const expanded = open === def.id;
            return (
              <li key={def.id} className="job advisor">
                {hired ? <NameFace name={hired.person} outfit={KLEIDUNG[def.id]} /> : <span className="job-emoji" aria-hidden="true">{def.emoji}</span>}
                <div className="job-info">
                  <span className="job-title">{def.name}{hired ? ` · ${hired.person}` : ''}</span>
                  <span className="muted small">
                    {row
                      ? tr`${row.tierName} · ${formatMoney(row.fee, state)}/Jahr${row.totalGain > 0 ? tr` · bisher gebracht ${formatMoney(row.totalGain, state)}` : ''}`
                      : reason ?? def.pitch}
                  </span>
                  {expanded && (
                    <>
                      <ul className="perk-list">
                        {def.perks.map((p) => <li key={p} className="muted small">✔️ {p}</li>)}
                      </ul>
                      <div className="chip-row">
                        {tiers.map((t) => (
                          <button
                            key={t.tier}
                            type="button"
                            className={`btn btn-small ${hired?.tier === t.tier ? 'btn-primary' : 'btn-secondary'}`}
                            disabled={!t.eligible}
                            onClick={() => game.run((s) => hireAdvisor(s, content, def.id, t.tier))}
                          >
                            {'⭐'.repeat(t.tier)} {t.name} · {formatMoney(t.fee, state)}
                          </button>
                        ))}
                        {hired && (
                          <button type="button" className="btn btn-ghost btn-danger btn-small" onClick={() => game.run((s) => fireAdvisor(s, def.id))}>
                            {tr`Kündigen`}
                          </button>
                        )}
                      </div>
                      <p className="muted small">{tr`Das Honorar fürs erste Jahr ist sofort fällig, danach jährlich. Mehr Sterne: bessere Chancen und mehr Wirkung.`}</p>
                    </>
                  )}
                </div>
                <button type="button" className="btn btn-ghost btn-small" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : def.id)}>
                  {expanded ? tr`Schließen` : hired ? tr`Ändern` : tr`Ansehen`}
                </button>
              </li>
            );
          })}
        </List>
      </section>
    </>
  );
}
