import { createContext, useContext } from 'react';
import { createTranslator, type Translate } from './index';

export const TranslateContext = createContext<Translate>(createTranslator('de'));

export function useT(): Translate {
  return useContext(TranslateContext);
}
