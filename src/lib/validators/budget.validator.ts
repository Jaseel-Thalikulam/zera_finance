/**
 * WealthOS - Budget & Monthly Planning Validators
 * Strict Zod validation schemas for budget creation, updates, copying, and querying.
 */

import { z } from 'zod';
import {
  BudgetPeriodType,
  BudgetRolloverOverspendPolicy,
  BudgetStatus,
  Currency,
} from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const monetaryRegex = /^\d+(\.\d{1,2})?$/;

export const BudgetAllocationItemSchema = z.object({
  categoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
  limit: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => monetaryRegex.test(val), {
      message: ValidationMessages.INVALID_DECIMAL,
    })
    .refine((val) => Number(val) >= 0, {
      message: 'Category allocation limit cannot be negative.',
    }),
  rolloverEnabled: z.boolean().optional().default(true),
  notes: z.string().trim().max(250).optional(),
});

export const BudgetRolloverConfigSchema = z.object({
  enabled: z.boolean().default(false),
  overspendPolicy: z
    .nativeEnum(BudgetRolloverOverspendPolicy)
    .optional()
    .default(BudgetRolloverOverspendPolicy.RESET_TO_ZERO),
  maxCarryoverPercent: z
    .number()
    .min(0, 'Max carryover percent cannot be negative')
    .max(200, 'Max carryover percent cannot exceed 200%')
    .nullable()
    .optional()
    .default(null),
});

export const BudgetAlertThresholdsSchema = z
  .object({
    approachingPercent: z.number().int().min(1).max(99).optional().default(85),
    exhaustedPercent: z.number().int().min(50).max(100).optional().default(100),
  })
  .refine((t) => t.approachingPercent < t.exhaustedPercent, {
    message: 'Approaching threshold must be strictly less than exhausted threshold.',
    path: ['approachingPercent'],
  });

export const CreateBudgetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, ValidationMessages.REQUIRED('Budget name'))
    .max(120, 'Budget name cannot exceed 120 characters')
    .optional(),
  currency: z.nativeEnum(Currency).optional().default(Currency.INR),
  periodType: z.nativeEnum(BudgetPeriodType).optional().default(BudgetPeriodType.MONTHLY),
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  overallLimit: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => monetaryRegex.test(val), {
      message: ValidationMessages.INVALID_DECIMAL,
    })
    .refine((val) => Number(val) >= 0, {
      message: 'Overall spending limit cannot be negative.',
    }),
  allocations: z.array(BudgetAllocationItemSchema).optional().default([]),
  rolloverConfig: BudgetRolloverConfigSchema.optional().default({
    enabled: false,
    overspendPolicy: BudgetRolloverOverspendPolicy.RESET_TO_ZERO,
    maxCarryoverPercent: null,
  }),
  alertThresholds: BudgetAlertThresholdsSchema.optional().default({
    approachingPercent: 85,
    exhaustedPercent: 100,
  }),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const UpdateBudgetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, ValidationMessages.REQUIRED('Budget name'))
    .max(120, 'Budget name cannot exceed 120 characters')
    .optional(),
  overallLimit: z
    .union([z.string(), z.number()])
    .transform((val) => String(val).trim())
    .refine((val) => monetaryRegex.test(val), {
      message: ValidationMessages.INVALID_DECIMAL,
    })
    .refine((val) => Number(val) >= 0, {
      message: 'Overall spending limit cannot be negative.',
    })
    .optional(),
  allocations: z.array(BudgetAllocationItemSchema).optional(),
  rolloverConfig: BudgetRolloverConfigSchema.optional(),
  alertThresholds: BudgetAlertThresholdsSchema.optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const CopyBudgetSchema = z.object({
  targetYear: z.coerce.number().int().min(2000).max(2100),
  targetMonth: z.coerce.number().int().min(1).max(12),
  name: z.string().trim().min(1).max(120).optional(),
  includeRolloverConfig: z.boolean().optional().default(true),
});

export const BudgetListQuerySchema = z.object({
  status: z.nativeEnum(BudgetStatus).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  currency: z.nativeEnum(Currency).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(12),
});

export type CreateBudgetInput = z.input<typeof CreateBudgetSchema>;
export type UpdateBudgetInput = z.input<typeof UpdateBudgetSchema>;
export type CopyBudgetInput = z.input<typeof CopyBudgetSchema>;
export type BudgetListQueryInput = z.input<typeof BudgetListQuerySchema>;
