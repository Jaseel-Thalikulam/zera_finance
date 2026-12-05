/**
 * WealthOS - Financial Goals & Wealth Projections Validators
 */

import { z } from 'zod';
import {
  Currency,
  GoalContributionType,
  GoalPriority,
  GoalStatus,
  GoalType,
  PrepaymentStrategy,
} from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const moneyRegex = /^\d+(\.\d{1,2})?$/;
const dateStringSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: ValidationMessages.INVALID_DATE });

const positiveMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => moneyRegex.test(v), ValidationMessages.INVALID_DECIMAL)
  .refine((v) => Number(v) > 0, ValidationMessages.POSITIVE_AMOUNT);

const nonNegativeMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => moneyRegex.test(v), ValidationMessages.INVALID_DECIMAL);

export const CreateFinancialGoalSchema = z
  .object({
    name: z.string().trim().min(1, ValidationMessages.REQUIRED('Goal name')).max(140),
    description: z.string().trim().max(500).optional(),
    goalType: z.nativeEnum(GoalType),
    targetAmount: positiveMoney,
    currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    currentAmount: nonNegativeMoney.optional().default('0.00'),
    startDate: dateStringSchema.optional().default(() => new Date().toISOString()),
    targetDate: dateStringSchema,
    priority: z.nativeEnum(GoalPriority).optional().default(GoalPriority.MEDIUM),
    expectedAnnualReturnRate: nonNegativeMoney.optional().default('0.00'),
    inflationRate: nonNegativeMoney.optional().default('0.00'),
    monthlyContributionTarget: nonNegativeMoney.optional().default('0.00'),
    linkedAccountIds: z.array(z.string().regex(objectIdRegex)).optional().default([]),
    linkedHoldingIds: z.array(z.string().regex(objectIdRegex)).optional().default([]),
    linkedAssetIds: z.array(z.string().regex(objectIdRegex)).optional().default([]),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .refine((d) => new Date(d.targetDate) > new Date(d.startDate), {
    message: 'Target date must be after start date.',
    path: ['targetDate'],
  });

export const UpdateFinancialGoalSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(500).optional(),
  goalType: z.nativeEnum(GoalType).optional(),
  targetAmount: positiveMoney.optional(),
  currentAmount: nonNegativeMoney.optional(),
  targetDate: dateStringSchema.optional(),
  priority: z.nativeEnum(GoalPriority).optional(),
  expectedAnnualReturnRate: nonNegativeMoney.optional(),
  inflationRate: nonNegativeMoney.optional(),
  monthlyContributionTarget: nonNegativeMoney.optional(),
  linkedAccountIds: z.array(z.string().regex(objectIdRegex)).optional(),
  linkedHoldingIds: z.array(z.string().regex(objectIdRegex)).optional(),
  linkedAssetIds: z.array(z.string().regex(objectIdRegex)).optional(),
  status: z.nativeEnum(GoalStatus).optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const GoalContributionSchema = z.object({
  amount: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^-?\d+(\.\d{1,2})?$/.test(v), ValidationMessages.INVALID_DECIMAL)
    .refine((v) => Number(v) !== 0, 'Contribution amount cannot be zero.'),
  contributionType: z.nativeEnum(GoalContributionType).optional(),
  contributionDate: dateStringSchema.optional(),
  sourceType: z.enum(['ACCOUNT', 'INVESTMENT_HOLDING', 'ASSET', 'MANUAL']).optional(),
  sourceId: z.string().regex(objectIdRegex).optional().nullable(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const WealthProjectionQuerySchema = z.object({
  horizonYears: z.coerce.number().int().min(1).max(40).optional().default(15),
  monthlySavingsOverride: nonNegativeMoney.optional(),
  conservativeReturnRate: nonNegativeMoney.optional().default('6.00'),
  moderateReturnRate: nonNegativeMoney.optional().default('10.00'),
  optimisticReturnRate: nonNegativeMoney.optional().default('14.00'),
  inflationRate: nonNegativeMoney.optional().default('6.00'),
  annualExpensesOverride: nonNegativeMoney.optional(),
  safeWithdrawalRate: nonNegativeMoney.optional().default('4.00'),
});

export const SavingsCapacityQuerySchema = z.object({
  lookbackMonths: z.coerce.number().int().min(1).max(24).optional().default(3),
  asOfDate: dateStringSchema.optional(),
  currency: z.nativeEnum(Currency).optional(),
});

export const DebtSimulationSchema = z
  .object({
    loanId: z.string().regex(objectIdRegex, 'Valid loanId is required.'),
    extraMonthlyPrincipal: nonNegativeMoney.optional().default('0.00'),
    oneTimePrepayment: nonNegativeMoney.optional().default('0.00'),
    strategy: z.nativeEnum(PrepaymentStrategy).optional().default(PrepaymentStrategy.REDUCE_TENURE),
  })
  .refine(
    (d) => Number(d.extraMonthlyPrincipal) > 0 || Number(d.oneTimePrepayment) > 0,
    {
      message: 'Provide either an extra monthly principal payment or a one-time prepayment.',
      path: ['extraMonthlyPrincipal'],
    }
  );

export const RetirementPlanSchema = z
  .object({
    currentAge: z.coerce.number().int().min(18).max(85),
    retirementAge: z.coerce.number().int().min(25).max(95),
    lifeExpectancy: z.coerce.number().int().min(40).max(110).optional().default(85),
    currentRetirementAssets: nonNegativeMoney.optional().default('0.00'),
    currentMonthlyExpenses: positiveMoney,
    expectedInflationRate: nonNegativeMoney.optional().default('6.00'),
    preRetirementReturnRate: nonNegativeMoney.optional().default('10.00'),
    postRetirementReturnRate: nonNegativeMoney.optional().default('7.00'),
    existingMonthlyContribution: nonNegativeMoney.optional().default('0.00'),
    safeWithdrawalRate: nonNegativeMoney.optional().default('4.00'),
    currency: z.nativeEnum(Currency).optional().default(Currency.INR),
  })
  .refine((d) => d.retirementAge > d.currentAge, {
    message: 'Planned retirement age must be greater than current age.',
    path: ['retirementAge'],
  })
  .refine((d) => d.lifeExpectancy > d.retirementAge, {
    message: 'Expected lifespan must be greater than planned retirement age.',
    path: ['lifeExpectancy'],
  });

export type CreateFinancialGoalInput = z.input<typeof CreateFinancialGoalSchema>;
export type UpdateFinancialGoalInput = z.input<typeof UpdateFinancialGoalSchema>;
export type GoalContributionInput = z.input<typeof GoalContributionSchema>;
export type WealthProjectionQueryInput = z.input<typeof WealthProjectionQuerySchema>;
export type SavingsCapacityQueryInput = z.input<typeof SavingsCapacityQuerySchema>;
export type DebtSimulationInput = z.input<typeof DebtSimulationSchema>;
export type RetirementPlanInput = z.input<typeof RetirementPlanSchema>;
