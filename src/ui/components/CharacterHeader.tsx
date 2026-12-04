import type { GameState } from '../../core';
import { useT } from '../../i18n/useT';
import { formatLocalMoney, place, world } from '../../world';
import { avatarEmoji } from '../emoji';

export function CharacterHeader({ state }: { state: GameState }) {
  const t = useT();
  const { character } = state;
  const { country } = place(state);
  const avatar = avatarEmoji(character.age, character.alive, world(state).appearance);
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
        </p>
      </div>
      <div className={`money${character.money < 0 ? ' money-debt' : ''}`} title={t('label.money')}>
        <span className="money-label">{country.currency === 'EUR' ? '💶' : country.currency === 'USD' ? '💵' : country.currency === 'GBP' ? '💷' : '💰'} {t('label.money')}</span>
        <span key={character.money} className="money-value">{formatLocalMoney(state, character.money)}</span>
      </div>
    </div>
  );
}
