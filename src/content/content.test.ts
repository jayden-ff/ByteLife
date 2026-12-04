import { describe, expect, it } from 'vitest';
import { validateEvents } from '../core';
import events from './de/events.json';

describe('Inhaltsdaten (de)', () => {
  it('sind gültig', () => {
    expect(validateEvents(events)).toEqual([]);
  });
});
