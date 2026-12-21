import { tr } from '../i18n';
import type { ShapeId } from './symbols/shapes';

/** Sechs Lebensbereiche um die Scheibe. Jeder bündelt höchstens vier Themen, die sich mit dem Alter freischalten. */
export type AreaId = 'ich' | 'menschen' | 'arbeit' | 'geld' | 'zuhause' | 'abenteuer';
export type TopicId = 'du' | 'menschen' | 'karriere' | 'sport' | 'militaer' | 'besitz' | 'wohnen' | 'anlegen' | 'firma' | 'projekte' | 'politik' | 'risiko' | 'berater' | 'ruhm';

export interface Topic { id: TopicId; label: string; minAge: number }
export interface Area { id: AreaId; label: string; shape: ShapeId; topics: Topic[] }

export const AREAS: readonly Area[] = [
  { id: 'ich', label: tr`Ich`, shape: 'person', topics: [{ id: 'du', label: tr`Ich`, minAge: 0 }] },
  { id: 'menschen', label: tr`Menschen`, shape: 'people', topics: [{ id: 'menschen', label: tr`Menschen`, minAge: 0 }] },
  {
    id: 'arbeit', label: tr`Arbeit`, shape: 'briefcase', topics: [
      { id: 'karriere', label: tr`Job`, minAge: 13 },
      { id: 'firma', label: tr`Firma`, minAge: 18 },
      { id: 'sport', label: tr`Sport`, minAge: 6 },
      { id: 'militaer', label: tr`Militär`, minAge: 16 },
    ],
  },
  {
    id: 'geld', label: tr`Geld`, shape: 'coins', topics: [
      { id: 'besitz', label: tr`Konto`, minAge: 16 },
      { id: 'anlegen', label: tr`Anlegen`, minAge: 18 },
      { id: 'berater', label: tr`Berater`, minAge: 16 },
    ],
  },
  { id: 'zuhause', label: tr`Zuhause`, shape: 'house', topics: [{ id: 'wohnen', label: tr`Zuhause`, minAge: 0 }] },
  {
    id: 'abenteuer', label: tr`Abenteuer`, shape: 'balloon', topics: [
      { id: 'projekte', label: tr`Projekte`, minAge: 8 },
      { id: 'ruhm', label: tr`Ruhm`, minAge: 12 },
      { id: 'politik', label: tr`Politik`, minAge: 16 },
      { id: 'risiko', label: tr`Risiko`, minAge: 10 },
    ],
  },
];

export const area = (id: AreaId): Area => AREAS.find((a) => a.id === id)!;
export const areaOfTopic = (topic: TopicId): Area => AREAS.find((a) => a.topics.some((t) => t.id === topic))!;
export const openTopics = (a: Area, age: number): Topic[] => a.topics.filter((t) => age >= t.minAge);
/** Ab welchem Alter der Bereich überhaupt etwas bietet. */
export const areaMinAge = (a: Area): number => Math.min(...a.topics.map((t) => t.minAge));
