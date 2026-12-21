import { Fragment, jsx as baseJsx, jsxs as baseJsxs } from 'react/jsx-runtime';
import type { JSX as ReactJSX, Key, ReactNode } from 'react';
import { Sym, splitSymbols } from '../symbols/Sym';

/**
 * JSX-Laufzeit der Oberfläche (tsconfig: jsxImportSource "#ui").
 * Jeder Text, der in einem HTML-Element landet, wird nach Emojis durchsucht; bekannte Emojis werden durch die
 * eigenen Symbole aus src/ui/symbols ersetzt. So müssen weder Inhaltsdaten noch Übersetzungen geändert werden,
 * und neue Inhalte bekommen die Symbole automatisch.
 */
export namespace JSX {
  export type Element = ReactJSX.Element;
  export type ElementType = ReactJSX.ElementType;
  export type ElementClass = ReactJSX.ElementClass;
  export type ElementAttributesProperty = ReactJSX.ElementAttributesProperty;
  export type ElementChildrenAttribute = ReactJSX.ElementChildrenAttribute;
  export type LibraryManagedAttributes<C, P> = ReactJSX.LibraryManagedAttributes<C, P>;
  export type IntrinsicAttributes = ReactJSX.IntrinsicAttributes;
  export type IntrinsicClassAttributes<T> = ReactJSX.IntrinsicClassAttributes<T>;
  export type IntrinsicElements = ReactJSX.IntrinsicElements;
}

type Props = { children?: ReactNode } & Record<string, unknown>;

/** In diesen Elementen ist nur reiner Text erlaubt. */
const PLAIN = new Set<unknown>(['option', 'title', 'textarea', 'style', 'script', 'text']);

function withSymbols(node: ReactNode): ReactNode {
  if (typeof node !== 'string') return node;
  const parts = splitSymbols(node);
  if (!parts) return node;
  const items = parts.map((p) => (typeof p === 'string' ? p : baseJsx(Sym, { id: p.shape })));
  return items.length === 1 ? items[0] : baseJsxs(Fragment, { children: items });
}

function transform(type: unknown, props: Props): Props {
  const { children } = props;
  if (children === undefined || (typeof type !== 'string' && type !== Fragment) || PLAIN.has(type)) return props;
  if (typeof children === 'string') {
    const next = withSymbols(children);
    return next === children ? props : { ...props, children: next };
  }
  if (Array.isArray(children)) {
    const next = children.map(withSymbols);
    return next.some((c, i) => c !== children[i]) ? { ...props, children: next } : props;
  }
  return props;
}

type ElementArg = Parameters<typeof baseJsx>[0];

export function jsx(type: ElementArg, props: Props, key?: Key) {
  return baseJsx(type, transform(type, props), key);
}

export function jsxs(type: ElementArg, props: Props, key?: Key) {
  return baseJsxs(type, transform(type, props), key);
}

export { Fragment };
