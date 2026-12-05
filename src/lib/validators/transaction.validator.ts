/**
 * WealthOS - Transaction Request Validators
 * Zod schemas for recording income, expenses, refunds, adjustments, and filtering transactions.
 */

import { z } from 'zod';
import Decimal from 'decimal.js';
import { Currency, TransactionSource, TransactionStatus, TransactionType } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

  export const SplitItemSchema = z.object({
    categoryId: z
      .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid category ID'),
    amount: z
      .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Split amount must be a positive decimal with up to 2 decimal places')
      .refine((val) => Number(val) > 0, 'Split amount must be strictly greater than 0'),
    description: z
      .string()
      .trim()
      .max(250, 'Split description cannot exceed 250 characters')
      .optional(),
  });

  export const CreateTransactionSchema = z
    .object({
      accountId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, 'Invalid account ID'),
      categoryId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, 'Invalid category ID')
        .nullable()
        .optional(),
      type: z.nativeEnum(TransactionType, {
        message: 'Please select a valid transaction type',
      }),
      amount: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a positive decimal with up to 2 decimal places')
        .refine((val) => Number(val) > 0, 'Amount must be strictly greater than 0'),
      currency: z.nativeEnum(Currency).default(SYSTEM_DEFAULTS.DEFAULT_CURRENCY),
      description: z
        .string()
        .trim()
        .min(1, 'Description is required')
        .max(500, 'Description cannot exceed 500 characters'),
      transactionDate: z
        .string()
        .datetime({ offset: true })
        .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
        .or(z.date()),
      source: z.nativeEnum(TransactionSource).default(TransactionSource.MANUAL),
      status: z.nativeEnum(TransactionStatus).default(TransactionStatus.POSTED),
      payee: z
        .string()
        .trim()
        .max(150, 'Payee name cannot exceed 150 characters')
        .optional(),
      notes: z
        .string()
        .trim()
        .max(1000, 'Notes cannot exceed 1000 characters')
        .optional(),
      tags: z.array(z.string().trim()).default([]),
      splits: z.array(SplitItemSchema).optional(),
      originalTransactionId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, 'Invalid original transaction ID')
        .nullable()
        .optional(),
      importBatchId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, 'Invalid import batch ID')
        .nullable()
        .optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
    })
    .refine(
      (data) => {
        if (!data.splits || data.splits.length === 0) return true;
        const splitSum = data.splits.reduce(
          (acc, s) => acc.plus(new Decimal(s.amount)),
          new Decimal(0)
        );
        const total = new Decimal(data.amount);
        return splitSum.equals(total);
      },
      {
        message: 'The sum of all split amounts must strictly equal the total transaction amount',
        path: ['splits'],
      }
    );

  export const UpdateTransactionSchema = z
    .object({
      categoryId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, 'Invalid category ID')
        .nullable()
        .optional(),
      amount: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a positive decimal with up to 2 decimal places')
        .refine((val) => Number(val) > 0, 'Amount must be strictly greater than 0')
        .optional(),
      description: z
        .string()
        .trim()
        .min(1, 'Description is required')
        .max(500, 'Description cannot exceed 500 characters')
        .optional(),
      transactionDate: z
        .string()
        .datetime({ offset: true })
        .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
        .or(z.date())
        .optional(),
      status: z.nativeEnum(TransactionStatus).optional(),
      payee: z
        .string()
        .trim()
        .max(150, 'Payee name cannot exceed 150 characters')
        .optional(),
      notes: z
        .string()
        .trim()
        .max(1000, 'Notes cannot exceed 1000 characters')
        .optional(),
      tags: z.array(z.string().trim()).optional(),
      splits: z.array(SplitItemSchema).optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
    })
    .refine(
      (data) => {
        if (!data.splits || data.splits.length === 0 || !data.amount) return true;
        const splitSum = data.splits.reduce(
          (acc, s) => acc.plus(new Decimal(s.amount)),
          new Decimal(0)
        );
        const total = new Decimal(data.amount);
        return splitSum.equals(total);
      },
      {
        message: 'The sum of all split amounts must strictly equal the updated transaction amount',
        path: ['splits'],
      }
    );

export const TransactionFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(SYSTEM_DEFAULTS.MAX_PAGE_SIZE).default(SYSTEM_DEFAULTS.DEFAULT_PAGE_SIZE),
  accountId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  type: z.nativeEnum(TransactionType).optional(),
  status: z.nativeEnum(TransactionStatus).optional(),
  startDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  endDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  search: z.string().trim().max(100).optional(),
  minAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  maxAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  sortBy: z.enum(['transactionDate', 'amount', 'createdAt']).default('transactionDate'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type CreateTransactionInput = z.input<typeof CreateTransactionSchema>;
export type UpdateTransactionInput = z.input<typeof UpdateTransactionSchema>;
export type TransactionFilterInput = z.input<typeof TransactionFilterSchema>;
