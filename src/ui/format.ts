import { numberLocale } from '../i18n';
const money = new Intl.NumberFormat(numberLocale(), { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export function formatMoney(value: number): string {
  return money.format(value);
}
