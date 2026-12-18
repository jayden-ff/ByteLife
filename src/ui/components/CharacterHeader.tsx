import type { GameState } from '../../core';
import { useT } from '../../i18n/useT';
import { formatLocalMoney, place, world } from '../../world';
import { avatarEmoji } from '../emoji';
import { fameTier, peekFame } from '../../life';

export function CharacterHeader({ state }: { state: GameState }) {
  const t = useT();
  const { character } = state;
  const { country } = place(state);
  const avatar = avatarEmoji(character.age, character.alive, world(state).appearance);
  // Ab „Aufsteiger/in“ zeigt ein kleines Abzeichen, wie bekannt die Figur ist.
  const fame = peekFame(state)?.fame ?? 0;
  const tier = fame >= 25 ? fameTier(state, fame) : null;
  return (
    <div className="character">
      <div className="avatar" aria-hidden="true">
        <span key={avatar} className="avatar-emoji">{avatar}</span>
      </div>
      <div className="character-info">
        <h1 className="character-name">
          {character.firstName} {character.lastName}
        </h1>
        <p className="character-meta">
          <span aria-label={country.name}>{country.emoji}</span>{' '}
          {character.alive ? t('label.age', { age: character.age }) : t('label.dead', { age: character.age })}
          {tier && <span key={tier.emoji} className="fame-chip">{tier.emoji} {tier.name}</span>}
        </p>
      </div>
      <div className={`money${character.money < 0 ? ' money-debt' : ''}`} title={t('label.money')}>
        <span className="money-label">{country.currency === 'EUR' ? '💶' : country.currency === 'USD' ? '💵' : country.currency === 'GBP' ? '💷' : '💰'} {t('label.money')}</span>
        <span key={character.money} className="money-value">{formatLocalMoney(state, character.money)}</span>
      </div>
    </div>
  );
}
