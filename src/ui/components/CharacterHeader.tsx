import type { Character } from '../../core';
import { useT } from '../../i18n/useT';
import { avatarEmoji } from '../emoji';
import { formatMoney } from '../format';

export function CharacterHeader({ character }: { character: Character }) {
  const t = useT();
  const avatar = avatarEmoji(character.age, character.alive);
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
          {character.alive ? t('label.age', { age: character.age }) : t('label.dead', { age: character.age })}
        </p>
      </div>
      <div className={`money${character.money < 0 ? ' money-debt' : ''}`} title={t('label.money')}>
        <span className="money-label">💶 {t('label.money')}</span>
        <span key={character.money} className="money-value">{formatMoney(character.money)}</span>
      </div>
    </div>
  );
}
