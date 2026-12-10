/**
 * WealthOS - Recurring Transactions & Subscriptions Validators
 */

import { z } from 'zod';
import {
  Currency,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  SubscriptionStatus,
  TransactionType,
} from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const monetaryRegex = /^\d+(\.\d{1,2})?$/;
const dateStringSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: ValidationMessages.INVALID_DATE });

const positiveAmountSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => monetaryRegex.test(val), { message: ValidationMessages.INVALID_DECIMAL })
  .refine((val) => Number(val) > 0, { message: ValidationMessages.POSITIVE_AMOUNT });

export const CreateRecurringTransactionSchema = z
  .object({
    name: z.string().trim().min(1, ValidationMessages.REQUIRED('Name')).max(120),
    description: z.string().trim().min(1, ValidationMessages.REQUIRED('Description')).max(500),
    type: z.enum([TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.TRANSFER]),
    amount: positiveAmountSchema,
    currency: z.nativeEnum(Currency).optional(),
    accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
    destinationAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
    categoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
    holdingId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
    frequency: z.nativeEnum(RecurrenceFrequency),
    interval: z.coerce.number().int().min(1).max(365).optional().default(1),
    startDate: dateStringSchema,
    endDate: dateStringSchema.optional().nullable(),
    executionMode: z.nativeEnum(RecurrenceExecutionMode).optional().default(RecurrenceExecutionMode.MANUAL),
    missedPolicy: z
      .nativeEnum(RecurrenceMissedPolicy)
      .optional()
      .default(RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION),
    reminderConfig: z
      .object({
        enabled: z.boolean().default(true),
        daysBefore: z.coerce.number().int().min(0).max(30).default(3),
      })
      .optional()
      .default({ enabled: true, daysBefore: 3 }),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .refine(
    (d) => {
      if (d.type === TransactionType.TRANSFER) {
        return Boolean(d.destinationAccountId) && d.destinationAccountId !== d.accountId;
      }
      return true;
    },
    {
      message: 'Recurring transfers require a distinct destination account.',
      path: ['destinationAccountId'],
    }
  )
  .refine(
    (d) => {
      if (d.endDate) {
        return new Date(d.endDate) >= new Date(d.startDate);
      }
      return true;
    },
    {
      message: 'End date must be on or after start date.',
      path: ['endDate'],
    }
  );

export const UpdateRecurringTransactionSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().min(1).max(500).optional(),
  type: z
    .enum([TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.TRANSFER])
    .optional(),
  amount: positiveAmountSchema.optional(),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  destinationAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  categoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  frequency: z.nativeEnum(RecurrenceFrequency).optional(),
  interval: z.coerce.number().int().min(1).max(365).optional(),
  startDate: dateStringSchema.optional(),
  endDate: dateStringSchema.optional().nullable(),
  nextOccurrenceDate: dateStringSchema.optional().nullable(),
  status: z.enum([RecurringStatus.ACTIVE, RecurringStatus.PAUSED]).optional(),
  executionMode: z.nativeEnum(RecurrenceExecutionMode).optional(),
  missedPolicy: z.nativeEnum(RecurrenceMissedPolicy).optional(),
  reminderConfig: z
    .object({
      enabled: z.boolean(),
      daysBefore: z.coerce.number().int().min(0).max(30),
    })
    .optional(),
});

export const ExecuteOccurrenceSchema = z.object({
  scheduledDate: dateStringSchema.optional(),
  occurrenceId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  overrideAmount: positiveAmountSchema.optional(),
});

export const SkipOccurrenceSchema = z.object({
  scheduledDate: dateStringSchema.optional(),
  occurrenceId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  reason: z.string().trim().max(250).optional(),
});

export const CreateSubscriptionSchema = z.object({
  name: z.string().trim().min(1, ValidationMessages.REQUIRED('Subscription name')).max(120),
  merchantName: z.string().trim().min(1, ValidationMessages.REQUIRED('Merchant name')).max(120),
  amount: positiveAmountSchema,
  currency: z.nativeEnum(Currency).optional(),
  billingFrequency: z.nativeEnum(RecurrenceFrequency),
  interval: z.coerce.number().int().min(1).max(365).optional().default(1),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
  categoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
  startDate: dateStringSchema,
  endDate: dateStringSchema.optional().nullable(),
  executionMode: z.nativeEnum(RecurrenceExecutionMode).optional().default(RecurrenceExecutionMode.AUTOMATIC),
  notes: z.string().trim().max(500).optional(),
});

export const UpdateSubscriptionSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  merchantName: z.string().trim().min(1).max(120).optional(),
  amount: positiveAmountSchema.optional(),
  billingFrequency: z.nativeEnum(RecurrenceFrequency).optional(),
  interval: z.coerce.number().int().min(1).max(365).optional(),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  categoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  endDate: dateStringSchema.optional().nullable(),
  notes: z.string().trim().max(500).optional(),
  status: z.nativeEnum(SubscriptionStatus).optional(),
});

export const ConvertRecurringToSubscriptionSchema = z.object({
  merchantName: z.string().trim().min(1, ValidationMessages.REQUIRED('Merchant name')).max(120),
  name: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const RecurringListQuerySchema = z.object({
  status: z.nativeEnum(RecurringStatus).optional(),
  type: z.enum([TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.TRANSFER]).optional(),
  executionMode: z.nativeEnum(RecurrenceExecutionMode).optional(),
});

export type CreateRecurringTransactionInput = z.input<typeof CreateRecurringTransactionSchema>;
export type UpdateRecurringTransactionInput = z.input<typeof UpdateRecurringTransactionSchema>;
export type ExecuteOccurrenceInput = z.input<typeof ExecuteOccurrenceSchema>;
export type SkipOccurrenceInput = z.input<typeof SkipOccurrenceSchema>;
export type CreateSubscriptionInput = z.input<typeof CreateSubscriptionSchema>;
export type UpdateSubscriptionInput = z.input<typeof UpdateSubscriptionSchema>;
export type ConvertRecurringToSubscriptionInput = z.input<typeof ConvertRecurringToSubscriptionSchema>;
