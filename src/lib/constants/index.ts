/**
 * WealthOS - System Constants
 * Core application constants, market configurations, and defaults.
 */

import { Currency } from '@/types/enums';

export * from './http-status';
export * from './messages';

export const SYSTEM_DEFAULTS = {
  APP_NAME: 'WealthOS',
  DEFAULT_CURRENCY: Currency.INR,
  DEFAULT_TIMEZONE: 'Asia/Kolkata',
  DEFAULT_LOCALE: 'en-IN',
  FINANCIAL_YEAR_START_MONTH: 4, // April (1-indexed)
  FINANCIAL_YEAR_END_MONTH: 3, // March (1-indexed)
  MAX_PAGE_SIZE: 100,
  DEFAULT_PAGE_SIZE: 20,
  PASSWORD_SALT_ROUNDS: 12,
  MAX_IMPORT_FILE_SIZE_BYTES: 10 * 1024 * 1024, // 10MB
} as const;

export const CURRENCY_SYMBOLS: Record<Currency, string> = {
  [Currency.INR]: '₹',
  [Currency.USD]: '$',
  [Currency.EUR]: '€',
  [Currency.GBP]: '£',
  [Currency.AED]: 'د.إ',
  [Currency.SGD]: 'S$',
};
