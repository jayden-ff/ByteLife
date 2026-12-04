import { describe, expect, it } from 'vitest';
import { translate } from './index';

describe('translate', () => {
  it('setzt Parameter ein', () => {
    expect(translate('de', 'label.age', { age: 7 })).toBe('7 Jahre');
  });

  it('fällt bei fehlendem englischen Text auf Deutsch zurück', () => {
    expect(translate('en', 'action.ageUp')).toBe('Altern');
  });

  it('zeigt bei unbekanntem Schlüssel den Schlüssel', () => {
    expect(translate('de', 'gibt.es.nicht')).toBe('gibt.es.nicht');
  });
});
