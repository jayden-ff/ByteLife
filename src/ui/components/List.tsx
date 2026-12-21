import { Children, useState, type HTMLAttributes, type ReactNode } from 'react';
import { tr } from '../../i18n';

/** Ab so vielen Einträgen wird gekürzt, damit niemand vor einer Wand aus Optionen steht. */
const LIMIT = 7;
const SHOWN = 5;

/** Liste, die lange Auswahlen auf die ersten Einträge kürzt und den Rest auf Wunsch zeigt. */
export function List({ children, className = '', ...rest }: HTMLAttributes<HTMLUListElement> & { children?: ReactNode }) {
  const [all, setAll] = useState(false);
  const items = Children.toArray(children);
  const cut = !all && items.length > LIMIT;
  return (
    <>
      <ul className={className} {...rest}>{cut ? items.slice(0, SHOWN) : items}</ul>
      {cut && <button type="button" className="list-more" onClick={() => setAll(true)}>{tr`Alle ${items.length} zeigen`}</button>}
    </>
  );
}
