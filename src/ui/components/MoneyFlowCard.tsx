import { useState } from 'react';
import type { Game } from '../../app/useGame';
import { formatMoney, life } from '../../life';
import { useT } from '../../i18n/useT';
import { tr } from '../../i18n';
import { FinanceCard } from './FinanceCard';

/**
 * Jahresbilanz auf der Hauptansicht: eine Zeile mit Netto, Ausgaben und dem, was übrig blieb.
 * Antippen öffnet die ganze Bilanz (Steuern, Lebenshaltung, Lebensstil). Ist das Konto im Minus,
 * steht hier eine Warnung mit dem, was man tun kann.
 */
export function MoneyFlowCard({ game }: { game: Game }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { state } = game;
  if (state.character.age < 16 || !state.character.alive) return null;
  const ly = life(state).lastYear;
  const lines = ly?.lines;
  const debt = state.character.money < 0;
  if (!lines && !debt) return null;
  const v = (k: string) => lines?.[k] ?? 0;
  const gross = v('lohn') + v('firma') + v('rente');
  const net = gross + v('steuer') + v('sozial');
  const depot = -v('sparplan');
  const change = ly?.change ?? 0;
  const money = (x: number) => formatMoney(Math.round(x), state);

  return (
    <section className={`history moneyflow${debt ? ' is-debt' : ''}`}>
      <button type="button" className="history-head" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="info-emoji" aria-hidden="true">{debt ? '⚠️' : '🧾'}</span>
        <span className="history-title">
          <span className="history-label">{debt ? tr`Konto im Minus` : tr`Letztes Jahr`}</span>
          {debt ? (
            <strong className="down">{money(state.character.money)}</strong>
          ) : (
            <span className="moneyflow-line small">
              {gross > 0 && <span>{tr`Netto`} <strong>{money(net)}</strong></span>}
              <span className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? tr`aufs Konto` : tr`vom Konto`} <strong>{change >= 0 ? '+' : '−'}{money(Math.abs(change))}</strong></span>
              {depot > 0 && <span>{tr`ins Depot`} <strong>+{money(depot)}</strong></span>}
            </span>
          )}
          {debt && <span className="muted small">{tr`Schulden kosten 9 % Zinsen. Lebensstil senken, Anlagen verkaufen oder mehr verdienen.`}</span>}
        </span>
        <span className="history-chevron" aria-hidden="true">›</span>
      </button>
      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="sheet sheet-tall" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <span />
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{t('action.close')}</button>
            </div>
            <FinanceCard game={game} />
          </div>
        </div>
      )}
    </section>
  );
}
