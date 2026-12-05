/**
 * WealthOS - Precise Financial Calculation Engine
 * Uses Decimal.js to prevent JavaScript floating-point precision hazards (e.g. 0.1 + 0.2 !== 0.3).
 */

import Decimal from 'decimal.js';
import type { Types } from 'mongoose';
import { Currency } from '@/types/enums';
import { MoneyFormatOptions } from '@/types/money';
import { CURRENCY_SYMBOLS, SYSTEM_DEFAULTS } from '@/lib/constants';

// Configure Decimal.js for financial accuracy
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

export class MoneyUtil {
  /**
   * Instantiates a Decimal object safely from multiple input types.
   */
  public static toDecimal(value: string | number | Decimal | Types.Decimal128 | null | undefined): Decimal {
    if (value === null || value === undefined) {
      return new Decimal(0);
    }

    if (value instanceof Decimal) {
      return value;
    }

    if (typeof value === 'object') {
      return new Decimal(value.toString());
    }

    if (typeof value === 'number') {
        if (Number.isNaN(value) || !Number.isFinite(value)) {
          throw new TypeError('Invalid number passed to MoneyUtil.toDecimal: value is NaN or infinite');
        }
        return new Decimal(value.toString());
      }

      const trimmed = String(value).trim();
      if (trimmed === '') {
        return new Decimal(0);
      }

      return new Decimal(trimmed);
    }

  /**
   * Converts a value to MongoDB Decimal128 representation for persistence.
   */
  public static toDecimal128(value: string | number | Decimal | Types.Decimal128 | null | undefined): Types.Decimal128 {
    const decimal = this.toDecimal(value);
    // Dynamically require mongoose only on the server to prevent dragging Node.js built-ins into client bundles
    const mongooseModule = eval('require')('mongoose');
    return mongooseModule.Types.Decimal128.fromString(decimal.toFixed(2));
  }

  /**
   * Formats a Decimal128 or Decimal to a standard two-decimal string.
   */
  public static toFixed(value: string | number | Decimal | Types.Decimal128, decimals: number = 2): string {
    return this.toDecimal(value).toFixed(decimals);
  }

  /**
   * Adds two or more monetary values.
   */
  public static add(first: string | number | Decimal | Types.Decimal128, ...rest: (string | number | Decimal | Types.Decimal128)[]): Decimal {
    let result = this.toDecimal(first);
    for (const val of rest) {
      result = result.plus(this.toDecimal(val));
    }
    return result;
  }

  /**
   * Subtracts subsequent monetary values from the first.
   */
  public static subtract(minuend: string | number | Decimal | Types.Decimal128, ...subtrahends: (string | number | Decimal | Types.Decimal128)[]): Decimal {
    let result = this.toDecimal(minuend);
    for (const val of subtrahends) {
      result = result.minus(this.toDecimal(val));
    }
    return result;
  }

  /**
   * Multiplies a monetary value by a factor.
   */
  public static multiply(amount: string | number | Decimal | Types.Decimal128, factor: string | number | Decimal): Decimal {
    return this.toDecimal(amount).times(this.toDecimal(factor));
  }

  /**
   * Divides a monetary value by a divisor.
   */
  public static divide(amount: string | number | Decimal | Types.Decimal128, divisor: string | number | Decimal): Decimal {
    const d = this.toDecimal(divisor);
    if (d.isZero()) {
      throw new Error('Division by zero in financial calculation.');
    }
    return this.toDecimal(amount).dividedBy(d);
  }

  /**
   * Checks if an amount is strictly greater than zero.
   */
  public static isPositive(amount: string | number | Decimal | Types.Decimal128): boolean {
    return this.toDecimal(amount).greaterThan(0);
  }

  /**
   * Checks if an amount is zero.
   */
  public static isZero(amount: string | number | Decimal | Types.Decimal128): boolean {
    return this.toDecimal(amount).isZero();
  }

  /**
   * Checks if two monetary amounts are equal.
   */
  public static equals(a: string | number | Decimal | Types.Decimal128, b: string | number | Decimal | Types.Decimal128): boolean {
    return this.toDecimal(a).equals(this.toDecimal(b));
  }

  /**
   * Formats a monetary amount with currency symbol according to locale (default en-IN with Indian numbering e.g. ₹1,50,000.00).
   */
  public static format(
    amount: string | number | Decimal | Types.Decimal128,
    currency: Currency = SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
    options: MoneyFormatOptions = {}
  ): string {
    const decimal = this.toDecimal(amount);
    const num = decimal.toNumber();
    const locale = options.locale ?? (currency === Currency.INR ? 'en-IN' : 'en-US');
    const fractionDigits = options.fractionDigits ?? 2;

    const formattedNumber = new Intl.NumberFormat(locale, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(Math.abs(num));

    const symbol = options.showSymbol !== false ? (CURRENCY_SYMBOLS[currency] ?? currency) + ' ' : '';
    const sign = decimal.isNegative() ? '-' : options.showSign && decimal.greaterThan(0) ? '+' : '';

    return `${sign}${symbol}${formattedNumber}`;
  }
}
