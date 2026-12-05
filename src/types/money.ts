/**
 * WealthOS - Money & Precision Types
 * Strict typing for financial values to eliminate floating-point inaccuracies.
 */

import { Currency } from './enums';

export interface MonetaryAmount {
  readonly amount: string; // Serialized high-precision decimal representation
  readonly currency: Currency;
}

export interface MoneyFormatOptions {
  readonly locale?: string;
  readonly showSymbol?: boolean;
  readonly showSign?: boolean;
  readonly fractionDigits?: number;
}
