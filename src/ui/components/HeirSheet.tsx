import { useState } from 'react';
import type { GameState } from '../../core';
import { estatePlan, formatMoney, heirOptions, inheritanceRule, type Will } from '../../life';
import { getCountry } from '../../world';
import { world } from '../../life';
import { tr } from '../../i18n';

/**
 * Nach dem Tod: Kind auswählen, Testament festlegen, Erbe in der Vorschau sehen, dann als Kind weiterspielen.
 * Alle Zahlen kommen aus estatePlan(), die Oberfläche rechnet nichts selbst.
 */
export function HeirSheet({ state, onContinue, onClose }: { state: GameState; onContinue: (heirId: string, will: Will) => void; onClose: () => void }) {
  const heirs = heirOptions(state);
  const [heirId, setHeirId] = useState(heirs[0]?.person.id ?? '');
  const [will, setWill] = useState<Will>('gerecht');
  if (!heirs.length) return null;
  const plan = estatePlan(state, heirId, will);
  const heir = heirs.find((h) => h.person.id === heirId)!;
  const money = (v: number) => formatMoney(v, state);
  const country = getCountry(world.countryId(state));
  const rule = inheritanceRule(country.id);
  const taxNote = rule.childExempt
    ? tr`In ${country.name} zahlen Kinder keine Erbschaftssteuer.`
    : rule.basis === 'estate'
      ? tr`In ${country.name} wird der ganze Nachlass besteuert (Freibetrag ${money(rule.childAllowance ?? 0)}).`
      : tr`In ${country.name} hat jedes Kind ${money(rule.childAllowance ?? 0)} Freibetrag.`;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" role="dialog" aria-modal="true" aria-labelledby="heir-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="heir-title" className="sheet-title">{tr`🌳 Weiterspielen als …`}</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{tr`Schließen`}</button>
        </div>
        <ul className="job-list" role="radiogroup" aria-label={tr`Kind auswählen`}>
          {heirs.map((h) => (
            <li key={h.person.id}>
              <button type="button" role="radio" aria-checked={h.person.id === heirId} className={`job job-button heir${h.person.id === heirId ? ' is-selected' : ''}`} onClick={() => setHeirId(h.person.id)}>
                <span className="job-emoji" aria-hidden="true">{h.age < 4 ? '👶' : h.age < 13 ? (h.person.gender === 'f' ? '👧' : '👦') : h.age < 60 ? (h.person.gender === 'f' ? '👩' : '👨') : h.person.gender === 'f' ? '👵' : '👴'}</span>
                <span className="job-info">
                  <span className="job-title">{h.person.firstName} {h.person.lastName}</span>
                  <span className="muted small">{h.age} {tr`Jahre`}{h.minor ? tr` · Erbe erst mit 18` : ''}</span>
                  <span className="bond" aria-label={tr`Bindung ${h.person.bond} von 100`}><span style={{ transform: `scaleX(${h.person.bond / 100})` }} /></span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        {heirs.length > 1 && (
          <>
            <h3 className="summary-subtitle">{tr`📜 Testament`}</h3>
            <div className="segmented" role="tablist">
              <button type="button" role="tab" aria-selected={will === 'gerecht'} className={will === 'gerecht' ? 'is-active' : ''} onClick={() => setWill('gerecht')}>{tr`⚖️ Gerecht teilen`}</button>
              <button type="button" role="tab" aria-selected={will === 'alleinerbe'} className={will === 'alleinerbe' ? 'is-active' : ''} onClick={() => setWill('alleinerbe')}>{tr`👑 Alles an`} {heir.person.firstName}</button>
            </div>
            <p className="muted small">{will === 'gerecht' ? tr`Alle Kinder bekommen gleich viel. Häuser, die nicht in den Anteil passen, werden verkauft.` : tr`Geschwister bekommen nur den Pflichtteil. Das gibt Streit in der Familie.`}</p>
          </>
        )}

        <h3 className="summary-subtitle">{tr`💶 Erbe`}</h3>
        {plan.declined ? (
          <p className="muted">{tr`Der Nachlass ist überschuldet. Die Familie schlägt das Erbe aus, die Schulden verfallen.`}</p>
        ) : (
          <dl className="summary-grid estate">
            {plan.lines.map((line, i) => (
              <div key={i} className={`summary-pair${i === plan.lines.length - 1 ? ' estate-total' : ''}`}>
                <dt>{line.label}</dt>
                <dd>{money(line.value)}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="muted small">{taxNote}{plan.business > 0 && !plan.minor && rule.businessRelief > 0 ? tr` Die Firma ist zu ${Math.round(rule.businessRelief * 100)} % steuerfrei, wenn ${heir.person.firstName} sie weiterführt.` : ''}{plan.minor && plan.business > 0 ? tr` Die Firma wird verkauft, weil das Kind noch minderjährig ist.` : ''}</p>

        <button type="button" className="btn btn-primary btn-age heir-go" onClick={() => onContinue(heirId, will)}>
          <span className="btn-emoji" aria-hidden="true">🌱</span>
          {tr`Als`} {heir.person.firstName} {tr`weiterspielen`}
        </button>
      </div>
    </div>
  );
}
