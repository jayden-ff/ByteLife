/* Jahresbilanz mit Einnahmen und Ausgaben je Zeile und Wahl des Lebensstils. Neue Kostenarten in lineInfo eintragen. */
import { useState } from 'react';
import type { Game } from '../../app/useGame';
import { formatMoney, life, lifestyleOf, lifestylePreview, setLifestyle, INFO_LINES, type LifestyleId } from '../../life';
import { tr } from '../../i18n';

type Group = 'in' | 'abzug' | 'aus' | 'umbuchung';

/** Anzeige der Zeilen der Jahresbilanz (Schlüssel aus finance.ts, hooks.ts book). */
export function lineInfo(key: string): { emoji: string; label: string; group: Group } {
  const m: Record<string, [string, string, Group]> = {
    lohn: ['💼', tr`Gehalt (brutto)`, 'in'],
    firma: ['🏢', tr`Gewinn eigene Firma`, 'in'],
    rente: ['👵', tr`Rente (brutto)`, 'in'],
    verguetung: ['🧑‍🔧', tr`Ausbildungsvergütung, Nebenjob (netto)`, 'in'],
    mieteinnahmen: ['👥', tr`Mieteinnahmen`, 'in'],
    dividende: ['💸', tr`Ausschüttung deiner Firma`, 'in'],
    zoo: ['🦁', tr`Zoo (Ergebnis, Tiere, Ausbau)`, 'in'],
    casino: ['🎰', tr`Casino (Ergebnis, Ausbau)`, 'in'],
    museum: ['🏺', tr`Sammlung und Museum`, 'in'],
    bewegung: ['🕯️', tr`Bewegung (Spenden, Kosten)`, 'in'],
    staat: ['🏳️', tr`Dein Staat (Gehalt, Zuschüsse)`, 'in'],
    film: ['🎬', tr`Film (Gagen, Budgets)`, 'in'],
    musik: ['🎸', tr`Musik (Gagen, Platten, Studio)`, 'in'],
    rennsport: ['🏁', tr`Motorsport (Preisgeld, Budget)`, 'in'],
    agentur: ['🕵️', tr`Agentur und Einsätze`, 'in'],
    beteiligungen: ['🦄', tr`Startup-Beteiligungen`, 'umbuchung'],
    luxus: ['🛥️', tr`Luxus (Kauf, Unterhalt)`, 'aus'],
    stiftung: ['🎗️', tr`Stiftung`, 'umbuchung'],
    grundsicherung: ['🤝', tr`Grundsicherung`, 'in'],
    zinsen: ['🏦', tr`Zinsen aufs Guthaben`, 'in'],
    krone: ['👑', tr`Königshaus (steuerfrei)`, 'in'],
    geschenke: ['🎁', tr`Geschenke`, 'in'],
    eltern: ['👪', tr`Von deinen Eltern`, 'in'],
    erbe: ['📜', tr`Erbe`, 'in'],
    nebeneinkommen: ['🎨', tr`Nebeneinkommen`, 'in'],
    militaer: ['🎖️', tr`Militär: Zulagen, Übergangsbeihilfe (steuerfrei)`, 'in'],
    ruhm: ['🤳', tr`Ruhm (Gagen, Merch, Kosten für Content)`, 'in'],
    sicherheit: ['🕶️', tr`Personenschutz`, 'aus'],
    versicherung: ['🛡️', tr`Versicherung zahlt`, 'in'],
    steuerberater: ['🧾', tr`Steuerersparnis`, 'in'],
    steuer: ['🏛️', tr`Lohn- und Einkommensteuer`, 'abzug'],
    sozial: ['🩺', tr`Sozialabgaben (Rente, Kranken-, Arbeitslosenversicherung)`, 'abzug'],
    wohnen: ['🏠', tr`Wohnen (Miete, Nebenkosten, Eigentum)`, 'aus'],
    alltag: ['🛒', tr`Alltag (Essen, Kleidung, Handy, Fahrkarten)`, 'aus'],
    lebensstil: ['🎉', tr`Lebensstil (Ausgehen, Reisen, Shopping)`, 'aus'],
    auto: ['🚗', tr`Auto (Versicherung, Sprit, Wartung)`, 'aus'],
    autokredit: ['🚗', tr`Autokredit`, 'aus'],
    leasing: ['🚗', tr`Leasingrate`, 'aus'],
    kredit: ['🏦', tr`Immobilienkredit`, 'aus'],
    reparaturen: ['🛠️', tr`Reparaturen und Schäden`, 'aus'],
    umzug: ['📦', tr`Umzug`, 'aus'],
    kinder: ['🧸', tr`Kinder`, 'aus'],
    hobbys: ['🎸', tr`Hobbys`, 'aus'],
    sport: ['🏅', tr`Leistungssport (Klinik, Trainerschein)`, 'aus'],
    wehrersatz: ['🪖', tr`Wehrpflichtersatz`, 'aus'],
    berater: ['🧑‍💼', tr`Berater und Anwälte`, 'aus'],
    rechtsstreit: ['⚖️', tr`Rechtsstreit`, 'aus'],
    steuern: ['🏛️', tr`Steuernachzahlung`, 'aus'],
    bildung: ['🎓', tr`Schule, Studium, Gebühren`, 'aus'],
    pflege: ['🧑‍⚕️', tr`Pflege`, 'aus'],
    sucht: ['🎰', tr`Spielsucht`, 'aus'],
    politik: ['🗳️', tr`Partei und Steuergesetze`, 'aus'],
    schuldzinsen: ['📉', tr`Schuldzinsen`, 'aus'],
    firmaNachschuss: ['🏢', tr`Geld für deine Firma`, 'aus'],
    insolvenz: ['🧹', tr`Schulden erlassen`, 'in'],
    schoenheit: ['💉', tr`Schönheitsklinik`, 'aus'],
    haustier: ['🐾', tr`Haustiere`, 'aus'],
    reisen: ['✈️', tr`Reisen`, 'aus'],
    weltlage: ['🌍', tr`Weltlage`, 'aus'],
    sonstiges: ['✨', tr`Ereignisse und Sonstiges`, 'aus'],
    sparplan: ['🔁', tr`Sparplan (ins Depot)`, 'umbuchung'],
    anlagen: ['📈', tr`Anlagen verkauft`, 'umbuchung'],
  };
  const x = m[key];
  return x ? { emoji: x[0], label: x[1], group: x[2] } : { emoji: '•', label: key, group: 'aus' };
}

/** "Wohnen (Miete, Nebenkosten)" → fett "Wohnen", darunter klein "Miete, Nebenkosten". */
function LedgerLabel({ text }: { text: string }) {
  const m = /^(.*?) \((.*)\)$/.exec(text);
  if (!m) return <span className="ledger-label">{text}</span>;
  return (
    <span className="ledger-label">
      {m[1]}
      <span className="ledger-sub">{m[2]}</span>
    </span>
  );
}

const LIFESTYLE_TEXT: Record<LifestyleId, () => { name: string; desc: string }> = {
  sparsam: () => ({ name: tr`Sparsam`, desc: tr`Wenig ausgehen, billig einkaufen, Zahnarzt verschieben. Du sparst viel, wirst aber unglücklicher und knauserig.` }),
  normal: () => ({ name: tr`Normal`, desc: tr`Du gönnst dir, was die meisten sich gönnen.` }),
  gehoben: () => ({ name: tr`Gehoben`, desc: tr`Gutes Essen, schöne Reisen, schicke Kleidung. Macht glücklicher und attraktiver.` }),
  luxus: () => ({ name: tr`Luxus`, desc: tr`Das Beste vom Besten. Lohnt sich nur mit hohem Einkommen, sonst wachsen die Schulden.` }),
};

/** Jahresbilanz: Brutto → Netto, Ausgaben nach Posten, Lebensstil-Wahl. */
export function FinanceCard({ game }: { game: Game }) {
  const { state } = game;
  const [monthly, setMonthly] = useState(false);
  const l = life(state);
  const ly = l.lastYear;
  const div = monthly ? 12 : 1;
  const fmt = (v: number) => formatMoney(Math.round(v / div), state);
  const per = monthly ? tr`/Monat` : tr`/Jahr`;
  const lines = ly?.lines ?? {};
  const entries = Object.entries(lines)
    .filter(([k]) => !INFO_LINES.includes(k))
    .map(([k, v]) => ({ key: k, value: v, ...lineInfo(k) }));
  const gross = (lines.lohn ?? 0) + (lines.firma ?? 0) + (lines.rente ?? 0);
  const tax = -(lines.steuer ?? 0) - (lines.steuerberater ?? 0);
  const social = -(lines.sozial ?? 0);
  const net = Math.max(0, gross - tax - social);
  const otherIn = entries.filter((e) => e.group === 'in' && !['lohn', 'firma', 'rente', 'steuerberater'].includes(e.key) && e.value > 0);
  const outs = entries
    .filter((e) => e.group === 'aus' || (e.group === 'in' && e.value < 0))
    .map((e) => ({ ...e, value: -e.value }))
    .filter((e) => e.value !== 0)
    .sort((a, b) => b.value - a.value);
  const transfers = entries.filter((e) => e.group === 'umbuchung');
  const outTotal = outs.reduce((s, e) => s + Math.max(0, e.value), 0);
  const inTotal = net + otherIn.reduce((s, e) => s + e.value, 0);
  const change = ly?.change ?? 0;
  const saved = lines.mieteGespart ?? 0;
  const adult = state.character.age >= 18;

  return (
    <section className="activity-section">
      <div className="sheet-head">
        <h3 className="section-title">{tr`🧾 Jahresbilanz`}</h3>
        <div className="segmented compact" role="tablist">
          <button type="button" className={!monthly ? 'is-active' : ''} onClick={() => setMonthly(false)}>{tr`Jahr`}</button>
          <button type="button" className={monthly ? 'is-active' : ''} onClick={() => setMonthly(true)}>{tr`Monat`}</button>
        </div>
      </div>
      {!ly?.lines ? (
        <p className="muted small">{tr`Nach dem nächsten Jahr siehst du hier, woher dein Geld kommt und wohin es geht.`}</p>
      ) : (
        <>
          {gross > 0 && (
            <div className="flow">
              <div className="row"><span>{tr`💼 Brutto`}</span><strong>{fmt(gross)}{per}</strong></div>
              <div className="flowbar" aria-hidden="true">
                <span className="flow-net" style={{ flexGrow: net }} />
                <span className="flow-social" style={{ flexGrow: social }} />
                <span className="flow-tax" style={{ flexGrow: Math.max(0, tax) }} />
              </div>
              <div className="flow-legend small">
                <span><i className="dot flow-net" />{tr`Netto`} {fmt(net)} · {Math.round((net / gross) * 100)} %</span>
                <span><i className="dot flow-social" />{tr`Sozialabgaben`} {fmt(social)}</span>
                <span><i className="dot flow-tax" />{tr`Steuer`} {fmt(Math.max(0, tax))}</span>
              </div>
              {(lines.steuerberater ?? 0) > 0 && <p className="muted small">{tr`🧾 Davon durch Steuerberatung gespart:`} {fmt(lines.steuerberater)}</p>}
            </div>
          )}
          {otherIn.length > 0 && (
            <ul className="ledger">
              {otherIn.map((e) => (
                <li key={e.key} className="ledger-row">
                  <span className="ledger-emoji" aria-hidden="true">{e.emoji}</span>
                  <LedgerLabel text={e.label} />
                  <span className="ledger-value up">+{fmt(e.value)}</span>
                </li>
              ))}
            </ul>
          )}
          <h4 className="ledger-title">{tr`Ausgaben`} <span className="muted">{fmt(outTotal)}{per}</span></h4>
          <ul className="ledger">
            {outs.map((e) => (
              <li key={e.key} className="ledger-row">
                <span className="ledger-emoji" aria-hidden="true">{e.emoji}</span>
                <LedgerLabel text={e.label} />
                <span className={`ledger-value${e.value < 0 ? ' up' : ''}`}>{e.value < 0 ? `+${fmt(-e.value)}` : fmt(e.value)}</span>
                <span className="ledger-bar" aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, Math.max(0, e.value) / Math.max(1, inTotal, outTotal))})` }} /></span>
              </li>
            ))}
          </ul>
          {saved > 0 && <p className="muted small">{tr`🏡 Im eigenen Zuhause sparst du`} {fmt(saved)}{per} {tr`Miete. Das steckt schon in „Wohnen“.`}</p>}
          {transfers.length > 0 && (
            <p className="muted small">
              {transfers.map((e) => `${e.emoji} ${e.label} ${e.value > 0 ? '+' : '−'}${fmt(Math.abs(e.value))}`).join(' · ')}
            </p>
          )}
          {(lines.sparplan ?? 0) < 0 && (
            <div className="row small"><span>{tr`🔁 Gespart im Depot (Sparplan)`}</span><strong className="up">+{fmt(-(lines.sparplan ?? 0))}{per}</strong></div>
          )}
          <div className={`ledger-total ${change >= 0 ? 'up' : 'down'}`}>
            <span>{change >= 0 ? tr`💰 Aufs Konto` : tr`🔻 Vom Konto`}</span>
            <strong>{change >= 0 ? '+' : '−'}{fmt(Math.abs(change))}{per}</strong>
          </div>
          {gross > 0 && (
            <p className="muted small">
              {tr`So kommt es zustande: Von ${fmt(gross)} brutto bleiben nach Steuern und Sozialabgaben ${fmt(net)}. Davon gehen der Grundbedarf am Wohnort und je nach Lebensstil ein Großteil des Rests für Alltag, Wohnen und Freizeit drauf. Sparsamer leben oder ein Sparplan lassen mehr übrig.`}
            </p>
          )}
          {state.character.money < 0 && <p className="small down">{tr`⚠️ Dein Konto ist im Minus. Schulden kosten 9 % Zinsen im Jahr. Anlagen werden zum Jahreswechsel automatisch verkauft, falls vorhanden.`}</p>}
        </>
      )}
      {adult && <LifestylePicker game={game} />}
    </section>
  );
}

function LifestylePicker({ game }: { game: Game }) {
  const { state } = game;
  const cur = lifestyleOf(state);
  const preview = lifestylePreview(state);
  const curSpend = preview.find((p) => p.def.id === cur.id)?.spend ?? 0;
  const text = LIFESTYLE_TEXT[cur.id]();
  return (
    <div className="lifestyle">
      <h4 className="ledger-title">{tr`Lebensstil`}</h4>
      <div className="segmented" role="tablist">
        {preview.map(({ def }) => (
          <button key={def.id} type="button" className={def.id === cur.id ? 'is-active' : ''} onClick={() => game.apply((s) => setLifestyle(s, def.id))}>
            <span className="lifestyle-emoji" aria-hidden="true">{def.emoji}</span>
            {LIFESTYLE_TEXT[def.id]().name}
          </button>
        ))}
      </div>
      <p className="muted small">
        {text.desc} {cur.happiness !== 0 && <span className={cur.happiness > 0 ? 'up' : 'down'}>{cur.happiness > 0 ? '+' : ''}{cur.happiness} 😊{tr`/Jahr`}</span>}
      </p>
      <div className="lifestyle-compare small">
        {preview.filter((p) => p.def.id !== cur.id).map((p) => {
          const d = curSpend - p.spend;
          return (
            <span key={p.def.id}>
              {p.def.emoji} {d >= 0 ? tr`spart` : tr`kostet`} <strong className={d >= 0 ? 'up' : 'down'}>{formatMoney(Math.abs(d), state)}</strong>{tr`/Jahr`}
            </span>
          );
        })}
      </div>
    </div>
  );
}
