/**
 * WealthOS - Account Request Validators
 * Zod schemas for account creation, updates, and balance queries.
 */

import { z } from 'zod';
import { AccountType, Currency } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

const nonNegativeMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a valid non-negative monetary value');

export const CreditCardDetailsSchema = z.object({
  creditLimit: nonNegativeMoney.optional().nullable(),
  statementDayOfMonth: z.coerce.number().int().min(1).max(31).optional().nullable(),
  paymentDueDayOfMonth: z.coerce.number().int().min(1).max(31).optional().nullable(),
  latestStatementBalance: nonNegativeMoney.optional().nullable(),
  minimumAmountDue: nonNegativeMoney.optional().nullable(),
  statementGeneratedAt: z.string().optional().nullable(),
});

export const CreateAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Account name is required')
    .max(100, 'Account name cannot exceed 100 characters'),
  accountType: z.nativeEnum(AccountType, {
    message: 'Please select a valid account type',
  }),
  currency: z.nativeEnum(Currency).default(SYSTEM_DEFAULTS.DEFAULT_CURRENCY),
  openingBalance: z
    .string()
    .regex(/^-?\d+(\.\d{1,2})?$/, 'Balance must be a valid monetary value with up to 2 decimal places')
    .default('0.00'),
  institutionName: z
    .string()
    .trim()
    .max(100, 'Institution name cannot exceed 100 characters')
    .optional(),
  accountNumberLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Account number last 4 must be exactly 4 numeric digits')
    .optional(),
  description: z
    .string()
    .trim()
    .max(500, 'Description cannot exceed 500 characters')
    .optional(),
  color: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Color must be a valid hex code')
    .default('#10B981'),
  icon: z.string().trim().default('landmark'),
  creditCardDetails: CreditCardDetailsSchema.optional(),
});

export const UpdateAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Account name is required')
    .max(100, 'Account name cannot exceed 100 characters')
    .optional(),
  accountType: z
    .nativeEnum(AccountType, {
      message: 'Please select a valid account type',
    })
    .optional(),
  invertBalanceSign: z.boolean().optional(),
  institutionName: z
    .string()
    .trim()
    .max(100, 'Institution name cannot exceed 100 characters')
    .optional(),
  accountNumberLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'Account number last 4 must be exactly 4 numeric digits')
    .optional(),
  description: z
    .string()
    .trim()
    .max(500, 'Description cannot exceed 500 characters')
    .optional(),
  color: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Color must be a valid hex code')
    .optional(),
  icon: z.string().trim().optional(),
  isActive: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  creditCardDetails: CreditCardDetailsSchema.optional(),
});

export type CreateAccountInput = z.infer<typeof CreateAccountSchema>;
export type UpdateAccountInput = z.infer<typeof UpdateAccountSchema>;
