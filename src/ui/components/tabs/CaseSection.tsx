/* Die Akte: offene Rechtsfälle mit Fristen und Aktionen, ohne Fall unsichtbar. */
import { useState, type CSSProperties } from 'react';
import type { Game } from '../../../app/useGame';
import { formatMoney, lawAction, lawCases, type LawActionId, type LawActionView } from '../../../life';
import { tr } from '../../../i18n';
import { List } from '../List';

const ICON: Record<LawActionId, string> = { sichern: '🔎', anzeigen: '🚓', klagen: '⚖️', vergleich: '🤝', vergeben: '🕊️', ablegen: '📁' };
/** „die Firma“ am Zeilenanfang groß. */
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const isQuiet = (a: LawActionView) => a.id === 'vergeben' || a.id === 'ablegen';

/** Die Akte: offene Fälle, die man anzeigen, einklagen, vergleichen oder loslassen kann. Ohne Fall unsichtbar. */
export function CaseSection({ game }: { game: Game }) {
  const { state, content } = game;
  const cases = lawCases(state);
  const [open, setOpen] = useState<number | null>(cases.length === 1 ? cases[0].id : null);
  if (!cases.length) return null;

  return (
    <section className="activity-section">
      <h3 className="section-title">{tr`📁 Deine Akte`}</h3>
      <List className="job-list">
        {cases.map((c) => {
          const expanded = open === c.id;
          // Gilt für Klage und Vergleich derselbe Grund, reicht es, ihn einmal zu lesen.
          const sue = c.actions.find((a) => a.id === 'klagen');
          const main = c.actions.filter((a) => !isQuiet(a) && !(a.id === 'vergleich' && a.reason && a.reason === sue?.reason));
          const quiet = c.actions.find(isQuiet);
          return (
            <li key={c.id} className="crime case">
              <button type="button" className="crime-head case-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : c.id)}>
                <span className="bond" aria-hidden="true"><span style={{ transform: `scaleX(${c.evidence / 100})` }} /></span>
                <span className="job-emoji" aria-hidden="true">{c.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{c.title}</span>
                  <span className="muted small">{upper(c.opponent ?? tr`Unbekannt`)} · {formatMoney(c.claim, state)} · {tr`Beweise ${c.evidence} %`}</span>
                  <span className={`small${c.yearsLeft === 0 ? ' case-last' : ' muted'}`}>{tr`Frist: ${c.deadline}`}</span>
                </span>
              </button>
              {expanded && (
                <div className="case-acts">
                  <p className="small">{c.text}</p>
                  {main.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="case-act"
                      disabled={!a.eligible}
                      style={{ '--fill': a.eligible && a.chance !== undefined ? a.chance / 100 : 0 } as CSSProperties}
                      onClick={() => game.run((s) => lawAction(s, content, c.id, a.id))}
                    >
                      <span className="case-act-label">
                        {ICON[a.id]} {a.label}
                        {a.eligible && a.chance !== undefined && <span className="case-chance">{a.chance} %</span>}
                      </span>
                      <span className="small">{a.eligible ? a.hint : a.reason}{a.eligible && a.cost ? tr` Kostet ${formatMoney(a.cost, state)}.` : ''}</span>
                    </button>
                  ))}
                  {quiet && (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => game.run((s) => lawAction(s, content, c.id, quiet.id))}>
                      {ICON[quiet.id]} {quiet.label}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </List>
    </section>
  );
}
