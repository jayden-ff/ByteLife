import { describe, expect, it } from 'vitest';
import { translate } from './index';

describe('translate', () => {
  it('setzt Parameter ein', () => {
    expect(translate('de', 'label.age', { age: 7 })).toBe('7 Jahre');
  });

  it('übersetzt ins Englische', () => {
    expect(translate('en', 'action.ageUp')).toBe('Age up');
    expect(translate('en', 'label.age', { age: 7 })).toMatch(/7/);
  });

  it('zeigt bei unbekanntem Schlüssel den Schlüssel', () => {
    expect(translate('de', 'gibt.es.nicht')).toBe('gibt.es.nicht');
  });
});
