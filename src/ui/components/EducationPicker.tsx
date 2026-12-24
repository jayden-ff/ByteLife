import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../core';
import { educationOptions, fieldOptions, getStage, parents, studySupport, TARGET_PRESTIGE, universityOptions, vocationOptions, yearlyStudyCost } from '../../life';
import { WORLD, formatLocalMoney, qualificationName, world } from '../../world';
import { tr } from '../../i18n';
import { List } from './List';
import { IchAls } from '../panorama/Bildchen';
import { Sym } from '../symbols/Sym';

interface Props {
  state: GameState;
  /** Nach der Schule gibt es zusätzlich "Direkt arbeiten". */
  showWork?: boolean;
  onStart: (stageId: string, vocationId?: string) => void;
  onApply: (stageId: string, universityId: string, fieldId: string) => void;
  onWork?: () => void;
}

type Step = { kind: 'list' } | { kind: 'vocation'; stageId: string } | { kind: 'field'; stageId: string } | { kind: 'uni'; stageId: string; fieldId: string };

const percent = (p: number) => (p >= 0.95 ? tr`sicher` : `${Math.max(1, Math.round(p * 100))} %`);

/** Bildungsweg wählen: Schule, Ausbildung (mit Beruf) oder Studium (Fach, dann Hochschule). */
export function EducationPicker({ state, showWork, onStart, onApply, onWork }: Props) {
  const [step, setStep] = useState<Step>({ kind: 'list' });
  const money = (v: number) => formatLocalMoney(state, v);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step.kind !== 'list') top.current?.closest('.decide, .area')?.scrollTo({ top: 0 }); }, [step.kind]);
  const back = (
    <button type="button" className="btn btn-ghost" onClick={() => setStep({ kind: 'list' })}>
      <Sym id="back" /> {tr`Zurück`}
    </button>
  );

  if (step.kind === 'vocation') {
    return (
      <div className="picker" ref={top}>
        {back}
        <List key="vocation" className="job-list">
          {vocationOptions(state).map(({ vocation: v, eligible, reason, wage }) => (
            <li key={v.id} className="job">
              <IchAls state={state} beruf={v.name} emoji={v.emoji} />
              <div className="job-info">
                <span className="job-title">{v.name}</span>
                <span className="muted small">{eligible ? tr`${money(wage)} brutto im Jahr` : reason}</span>
              </div>
              <button type="button" className="btn btn-primary btn-small" disabled={!eligible} onClick={() => onStart(step.stageId, v.id)}>
                {tr`Starten`}
              </button>
            </li>
          ))}
        </List>
      </div>
    );
  }

  if (step.kind === 'field') {
    const fields = fieldOptions(state, step.stageId);
    return (
      <div className="picker" ref={top}>
        {back}
        <List key="field" className="job-list">
          {fields.map((f) => (
            <li key={f.field.id}>
              <button type="button" className="job job-button" disabled={!f.eligible} onClick={() => setStep({ kind: 'uni', stageId: step.stageId, fieldId: f.field.id })}>
                <span className="job-emoji" aria-hidden="true">{f.field.emoji}</span>
                <span className="job-info">
                  <span className="job-title">{f.field.name}</span>
                  <span className="muted small">
                    {f.eligible ? tr`${f.open} von ${f.offered} Hochschulen möglich · beste Chance ${percent(f.bestChance)}` : tr`Note reicht nirgends`}
                  </span>
                </span>
                <Sym id="next" />
              </button>
            </li>
          ))}
        </List>
      </div>
    );
  }

  if (step.kind === 'uni') {
    const countryId = world(state).countryId;
    const stage = getStage(state, step.stageId);
    /** Jahreskosten mit Lebenshaltung, geteilt zwischen Eltern und Figur. */
    const split = (tuition: number) => {
      const cost = yearlyStudyCost(state, stage, tuition);
      const pay = studySupport(state, cost, state.character.age + 1);
      if (!parents(state).length || cost <= 0) return null;
      return pay >= cost ? tr`👪 Deine Eltern zahlen alles` : pay > 0 ? tr`👪 Eltern ${money(pay)}, du ${money(cost - pay)}` : tr`👪 Du zahlst alles selbst: ${money(cost)}`;
    };
    return (
      <div className="picker" ref={top}>
        <button type="button" className="btn btn-ghost" onClick={() => setStep({ kind: 'field', stageId: step.stageId })}>
          <Sym id="back" /> {tr`Fächer`}
        </button>
        <List key="uni" className="job-list">
          {universityOptions(state, step.stageId, step.fieldId).map((o) => (
            <li key={o.university.id} className="job">
              <span className="job-emoji" aria-hidden="true">{WORLD.universityKinds[o.university.kind]?.emoji ?? '🏛️'}</span>
              <div className="job-info">
                <span className="job-title">{o.university.name}</span>
                <span className="muted small">
                  {o.cityName} · {o.years} {tr`J. ·`} {qualificationName(o.degree, countryId)} · {o.tuition > 0 ? tr`${money(o.tuition)}/Jahr` : tr`gebührenfrei`}
                </span>
                {o.eligible && split(o.tuition) && <span className="muted small">{split(o.tuition)}</span>}
                <span className="muted small">{o.eligible ? tr`Chance ${percent(o.chance)}` : o.reason}</span>
                <UniPerks prestige={o.university.prestige} />
              </div>
              <button type="button" className="btn btn-primary btn-small" disabled={!o.eligible} onClick={() => onApply(step.stageId, o.university.id, step.fieldId)}>
                {tr`Bewerben`}
              </button>
            </li>
          ))}
        </List>
      </div>
    );
  }

  const options = educationOptions(state).filter((o) => !o.redundant);
  return (
    <div className="sheet-choices">
      {options.map((o, i) => (
        <button
          key={o.stage.id}
          type="button"
          className="btn btn-choice btn-choice-icon"
          style={{ animationDelay: `${80 + i * 30}ms` }}
          disabled={!o.eligible}
          onClick={() =>
            o.stage.pick === 'vocation'
              ? setStep({ kind: 'vocation', stageId: o.stage.id })
              : o.stage.pick === 'university'
                ? setStep({ kind: 'field', stageId: o.stage.id })
                : onStart(o.stage.id)
          }
        >
          <span className="choice-emoji" aria-hidden="true">{o.stage.emoji}</span>
          <span>
            {o.stage.name}
            <span className="btn-hint">{o.eligible ? o.hint : o.reason}</span>
          </span>
        </button>
      ))}
      {showWork && onWork && (
        <button type="button" className="btn btn-choice btn-choice-icon" onClick={onWork}>
          <span className="choice-emoji" aria-hidden="true">💼</span>
          <span>
            {tr`Direkt arbeiten`}
            <span className="btn-hint">{tr`Jobs ohne weiteren Abschluss`}</span>
          </span>
        </button>
      )}
    </div>
  );
}

/** Was eine Hochschule später bringt: Ansehen in Sternen, bei Target-Unis Gehaltsplus, Fast Track und Alumni-Netzwerk. */
function UniPerks({ prestige }: { prestige: number }) {
  const scale = 1 + (4 * (prestige - 45)) / 54;
  const stars = Math.max(1, Math.round(scale));
  const pay = Math.round(Math.max(-12, Math.min(12, 6 * (scale - 3))));
  return (
    <span className="muted small">
      {'⭐'.repeat(stars)} {pay !== 0 ? tr`${pay > 0 ? '+' : ''}${pay} % Gehalt` : tr`normales Gehalt`}
      {scale >= TARGET_PRESTIGE && <span className="scene-badge is-good"> {tr`🎯 Target-Uni: Fast Track, Alumni-Netzwerk`}</span>}
    </span>
  );
}
