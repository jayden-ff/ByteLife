import { jsx, jsxs, Fragment } from './jsx-runtime';

export type { JSX } from './jsx-runtime';

/** Entwicklungsvariante mit derselben Ersetzung (statische Kinder brauchen keine Keys). */
export function jsxDEV(type: Parameters<typeof jsx>[0], props: Parameters<typeof jsx>[1], key: Parameters<typeof jsx>[2], isStatic: boolean) {
  return isStatic ? jsxs(type, props, key) : jsx(type, props, key);
}

export { Fragment };
