import { useState } from 'react';
import type { Game } from '../../../app/useGame';
import {
  dissolveMovement,
  formatMoney,
  foundMovement,
  handOverMovement,
  holdGathering,
  movementForecast,
  movementGatheringCost,
  movementKind,
  movementKindOptions,
  movementNameOptions,
  movementPlace,
  movementPlaceOptions,
  movementRuleOptions,
  MOVEMENT_DATA,
  peekMovement,
  setMovementSetting,
  toggleMovementRule,
  upgradeMovementPlace,
} from '../../../life';
import { tr } from '../../../i18n';
import { Choice, fmtInt, Kpis, Meter, ProjectHero, Row } from './common';
import { List } from '../List';

/** Eigene Bewegung: Ausrichtung, Treffpunkt, Werbung, Spenden, Gehalt, Regeln. */
export function MovementSection({ game }: { game: Game }) {
  const { state } = game;
  const m = peekMovement(state);
  const [kindId, setKindId] = useState(MOVEMENT_DATA.kinds[0].id);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<'' | 'uebergeben' | 'aufloesen'>('');

  if (!m) {
    const kinds = movementKindOptions(state);
    const names = movementNameOptions(kindId);
    const picked = names.includes(name) ? name : names[0];
    const chosen = kinds.find((k) => k.kind.id === kindId);
    return (
      <>
        <section className="activity-section">
          <h3 className="section-title">{tr`🕯️ Eigene Bewegung`}</h3>
          <p className="muted small">{tr`Du hast eine Idee, die andere mitreißt. Aus vier Freunden im Wohnzimmer kann eine Gemeinschaft mit Tausenden werden. Wie offen, wie streng und wie teuer sie wird, entscheidest du.`}</p>
          <List className="job-list">
            {kinds.map((o) => (
              <Row
                key={o.kind.id}
                emoji={o.kind.emoji}
                title={o.kind.name}
                sub={o.kind.desc}
                action={
                  <button type="button" className={`btn btn-small ${kindId === o.kind.id ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={kindId === o.kind.id} disabled={!o.eligible} onClick={() => { setKindId(o.kind.id); setName(''); }}>
                    {o.eligible ? (kindId === o.kind.id ? tr`Gewählt` : tr`Wählen`) : o.reason}
                  </button>
                }
              />
            ))}
          </List>
        </section>
        <section className="activity-section">
          <span className="muted small">{tr`Name`}</span>
          <div className="chip-row">
            {names.map((n) => (
              <button key={n} type="button" className="chip" role="radio" aria-checked={picked === n} onClick={() => setName(n)}>{n}</button>
            ))}
          </div>
          <button type="button" className="btn btn-primary" disabled={!chosen?.eligible} onClick={() => game.run((s) => foundMovement(s, kindId, picked))}>
            {chosen?.eligible ? tr`${chosen.kind.emoji} ${picked} gründen` : chosen?.reason}
          </button>
        </section>
      </>
    );
  }

  const k = movementKind(m);
  const place = movementPlace(m);
  const f = movementForecast(state, m);
  const net = f.recruits - f.leave;
  const rules = movementRuleOptions(state);
  const nextPlace = movementPlaceOptions(state).find((o) => o.index === m.place + 1);
  const festCost = movementGatheringCost(state, m);
  const festDone = (state.extra.life as { bewegungFest?: number } | undefined)?.bewegungFest === state.character.age;
  const warn = m.suspicion >= 70 ? tr`Die Behörden schauen genau hin.` : m.suspicion >= 45 ? tr`Es wird über euch geredet.` : undefined;

  return (
    <>
      <section className="activity-section">
        <ProjectHero emoji={k.emoji} title={m.name} sub={tr`${k.name} seit ${m.since} · ${place.emoji} ${place.name}`}>
          <Meter emoji="🔥" label={tr`Hingabe`} value={m.devotion} />
          <Meter emoji="🌤️" label={tr`Ansehen`} value={m.image} />
          <Meter emoji="🔎" label={tr`Verdacht`} value={m.suspicion} hint={warn} />
          <Kpis
            items={[
              { label: tr`👥 Mitglieder`, value: fmtInt(m.members) },
              { label: tr`📈 Nächstes Jahr`, value: `${net >= 0 ? '+' : '−'}${fmtInt(Math.abs(net))}`, tone: net >= 0 ? 'up' : 'down' },
              { label: tr`🙏 Spenden`, value: formatMoney(f.income, state) },
              { label: tr`🧾 Kosten`, value: formatMoney(f.costs, state) },
              { label: tr`💼 Dein Gehalt`, value: formatMoney(f.salary, state) },
              { label: tr`🏦 Kasse`, value: formatMoney(m.treasury, state), tone: f.toTreasury >= 0 ? 'up' : 'down' },
            ]}
          />
          {f.overCap && <p className="muted small">{tr`${place.emoji} Der Treffpunkt ist zu klein für ${fmtInt(m.members)} Mitglieder (Platz für ${fmtInt(place.cap)}). Das bremst das Wachstum.`}</p>}
          <p className="muted small">{tr`Die Kasse gehört der Bewegung, nicht dir. Reicht sie nicht, zahlst du drauf.`}</p>
        </ProjectHero>
        <button type="button" className="btn btn-secondary" disabled={festDone} onClick={() => game.run(holdGathering)}>
          {festDone ? tr`🎉 Dieses Jahr schon gefeiert` : tr`🎉 Großes Treffen (${formatMoney(festCost, state)})`}
        </button>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`⚙️ Führung`}</h3>
        <Choice label={tr`Neue Mitglieder gewinnen`} value={m.recruit} options={MOVEMENT_DATA.recruit.map((r) => ({ id: r.id, label: r.name, emoji: r.emoji }))} onPick={(id) => game.run((s) => setMovementSetting(s, 'recruit', id))} />
        <p className="muted small">{MOVEMENT_DATA.recruit.find((r) => r.id === m.recruit)?.desc}</p>
        <Choice label={tr`Spenden`} value={m.dues} options={MOVEMENT_DATA.dues.map((d) => ({ id: d.id, label: d.name, emoji: d.emoji }))} onPick={(id) => game.run((s) => setMovementSetting(s, 'dues', id))} />
        <p className="muted small">{MOVEMENT_DATA.dues.find((d) => d.id === m.dues)?.desc}</p>
        <Choice label={tr`Dein Gehalt`} value={m.salary} options={MOVEMENT_DATA.salary.map((d) => ({ id: d.id, label: d.name, emoji: d.emoji }))} onPick={(id) => game.run((s) => setMovementSetting(s, 'salary', id))} />
        <p className="muted small">{MOVEMENT_DATA.salary.find((d) => d.id === m.salary)?.desc}</p>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`📜 Lehren und Regeln (${m.rules.length}/${place.slots})`}</h3>
        <List className="job-list">
          {rules.map((o) => (
            <Row
              key={o.rule.id}
              emoji={o.rule.emoji}
              title={o.rule.name}
              sub={o.rule.desc}
              action={
                <button type="button" className={`btn btn-small ${o.on ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={o.on} disabled={!o.eligible} onClick={() => game.run((s) => toggleMovementRule(s, o.rule.id))}>
                  {o.on ? tr`Gilt` : o.eligible ? tr`Einführen` : o.reason}
                </button>
              }
            />
          ))}
        </List>
      </section>

      <section className="activity-section">
        <h3 className="section-title">{tr`🏠 Treffpunkt`}</h3>
        {nextPlace ? (
          <List className="job-list">
            <Row
              emoji={nextPlace.place.emoji}
              title={nextPlace.place.name}
              sub={tr`${nextPlace.place.desc} Platz für ${fmtInt(nextPlace.place.cap)}, ${nextPlace.place.slots} Regeln.${nextPlace.fromTreasury > 0 ? tr` Aus der Kasse: ${formatMoney(nextPlace.fromTreasury, state)}.` : ''}`}
              action={<button type="button" className="btn btn-small btn-primary" disabled={!nextPlace.eligible} onClick={() => game.run((s) => upgradeMovementPlace(s))}>{nextPlace.eligible ? formatMoney(nextPlace.own, state) : nextPlace.reason}</button>}
            />
          </List>
        ) : (
          <p className="muted small">{tr`Größer geht es nicht.`}</p>
        )}
      </section>

      <section className="activity-section">
        {confirm ? (
          <div className="plan-row">
            <span className="small">{confirm === 'uebergeben' ? tr`Die Leitung abgeben? Die Bewegung lebt ohne dich weiter.` : tr`Die Bewegung auflösen? Die Kasse geht an gemeinnützige Vereine.`}</span>
            <div className="chip-row">
              <button type="button" className="btn btn-small btn-danger" onClick={() => { setConfirm(''); game.run(confirm === 'uebergeben' ? handOverMovement : dissolveMovement); }}>{tr`Ja`}</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm('')}>{tr`Abbrechen`}</button>
            </div>
          </div>
        ) : (
          <div className="chip-row">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm('uebergeben')}>{tr`🕊️ Leitung abgeben`}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm('aufloesen')}>{tr`🕯️ Auflösen`}</button>
          </div>
        )}
      </section>
    </>
  );
}
