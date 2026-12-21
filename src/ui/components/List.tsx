/* Liste, die lange Inhalte von selbst kürzt. */
import { Children, useState, type HTMLAttributes, type ReactNode } from 'react';
import { tr } from '../../i18n';

/** Ab so vielen Einträgen wird gekürzt, damit niemand vor einer Wand aus Optionen steht. */
const LIMIT = 7;
const SHOWN = 5;
/** Sehr lange Listen (z. B. Hochschulen) wachsen schrittweise. */
const LONG = 30;
const STEP = 15;

/** Liste, die lange Auswahlen auf die ersten Einträge kürzt und den Rest auf Wunsch zeigt. */
export function List({ children, className = '', ...rest }: HTMLAttributes<HTMLUListElement> & { children?: ReactNode }) {
  const [shown, setShown] = useState(SHOWN);
  const items = Children.toArray(children);
  const left = items.length <= LIMIT ? 0 : Math.max(0, items.length - shown);
  const all = items.length <= LONG || left <= STEP;
  return (
    <>
      <ul className={className} {...rest}>{left ? items.slice(0, shown) : items}</ul>
      {left > 0 && (
        <button type="button" className="list-more" onClick={() => setShown(all ? Infinity : shown + STEP)}>
          {all ? tr`Alle ${items.length} zeigen` : tr`${STEP} weitere von ${items.length} zeigen`}
        </button>
      )}
    </>
  );
}
