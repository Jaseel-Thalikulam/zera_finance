/**
 * WealthOS - Transfer Request Validators
 * Zod schemas for double-entry inter-account transfers.
 */

import { z } from 'zod';
import { Currency } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export const CreateTransferSchema = z
  .object({
    sourceAccountId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, 'Invalid source account ID'),
    destinationAccountId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, 'Invalid destination account ID'),
    amount: z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a positive decimal with up to 2 decimal places')
      .refine((val) => Number(val) > 0, 'Transfer amount must be strictly greater than zero'),
    currency: z.nativeEnum(Currency).default(SYSTEM_DEFAULTS.DEFAULT_CURRENCY),
    transactionDate: z
      .string()
      .datetime({ offset: true })
      .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
      .or(z.date()),
    description: z
      .string()
      .trim()
      .min(1, 'Transfer description is required')
      .max(500, 'Description cannot exceed 500 characters'),
  })
  .refine(
    (data) => data.sourceAccountId !== data.destinationAccountId,
    {
      message: 'Source and destination accounts must be different',
      path: ['destinationAccountId'],
    }
  );

export type CreateTransferInput = z.input<typeof CreateTransferSchema>;
