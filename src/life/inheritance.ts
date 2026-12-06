import inheritanceDataRaw from '../content/world/inheritance.json';
import { localize } from '../i18n';

const inheritanceData = localize(inheritanceDataRaw);

/*
 * Erbschaftssteuer je Land (Daten: content/world/inheritance.json). Ohne weitere Abhängigkeiten,
 * damit people.ts sie beim Tod eines Elternteils nutzen kann, ohne dynasty.ts zu laden.
 */

export interface TaxRule {
  basis: 'heir' | 'estate';
  method: 'stepped' | 'marginal';
  childAllowance?: number;
  spouseAllowance?: number;
  homeAllowance?: number;
  childExempt?: boolean;
  spouseExempt?: boolean;
  brackets: [number | null, number][];
  businessRelief: number;
}

const RULES = inheritanceData.countries as unknown as Record<string, TaxRule>;

export function inheritanceRule(countryId: string): TaxRule {
  return RULES[countryId] ?? RULES.DE;
}

/** Steuer auf den steuerpflichtigen Betrag (nach Freibetrag). */
export function taxOn(rule: TaxRule, taxable: number): number {
  if (taxable <= 0 || !rule.brackets.length) return 0;
  if (rule.method === 'stepped') {
    const b = rule.brackets.find(([upTo]) => upTo === null || taxable <= upTo) ?? rule.brackets[rule.brackets.length - 1];
    return Math.round(taxable * b[1]);
  }
  let tax = 0;
  let lower = 0;
  for (const [upTo, rate] of rule.brackets) {
    const top = upTo ?? Infinity;
    if (taxable > lower) tax += (Math.min(taxable, top) - lower) * rate;
    lower = top;
  }
  return Math.round(tax);
}

/** Steuer eines Kindes auf einen geerbten Betrag (Landeswährung), mit Kinderfreibetrag. */
export function heirTax(countryId: string, amount: number): number {
  const rule = inheritanceRule(countryId);
  if (rule.childExempt || amount <= 0) return 0;
  return taxOn(rule, Math.max(0, amount - (rule.childAllowance ?? 0)));
}
