/**
 * WealthOS - Phase 7.2 Decision Intelligence Validators
 */

import { z } from 'zod';
import { Currency, PurchaseCategory } from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const moneyRegex = /^\d+(\.\d{1,2})?$/;

const positiveMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => moneyRegex.test(v), ValidationMessages.INVALID_DECIMAL)
  .refine((v) => Number(v) > 0, ValidationMessages.POSITIVE_AMOUNT);

const nonNegativeMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => moneyRegex.test(v), ValidationMessages.INVALID_DECIMAL);

const OneTimeCostSchema = z
  .object({
    registrationOrStampDuty: nonNegativeMoney.optional().default('0.00'),
    processingFees: nonNegativeMoney.optional().default('0.00'),
    otherOneTime: nonNegativeMoney.optional().default('0.00'),
  })
  .optional()
  .default({
    registrationOrStampDuty: '0.00',
    processingFees: '0.00',
    otherOneTime: '0.00',
  });

const OwnershipCostSchema = z
  .object({
    fuelOrUtilities: nonNegativeMoney.optional().default('0.00'),
    insurance: nonNegativeMoney.optional().default('0.00'),
    maintenance: nonNegativeMoney.optional().default('0.00'),
    parkingOrPropertyTax: nonNegativeMoney.optional().default('0.00'),
    otherRecurring: nonNegativeMoney.optional().default('0.00'),
  })
  .optional()
  .default({
    fuelOrUtilities: '0.00',
    insurance: '0.00',
    maintenance: '0.00',
    parkingOrPropertyTax: '0.00',
    otherRecurring: '0.00',
  });

export const PurchaseAnalysisSchema = z
  .object({
    purchaseCategory: z.nativeEnum(PurchaseCategory),
    name: z.string().trim().max(140).optional(),
    purchasePrice: positiveMoney,
    downPayment: nonNegativeMoney.optional().default('0.00'),
    annualInterestRate: nonNegativeMoney.optional().default('9.00'),
    tenureMonths: z.coerce.number().int().min(1).max(480),
    expectedPurchaseDate: z
      .string()
      .refine((v) => !Number.isNaN(Date.parse(v)), ValidationMessages.INVALID_DATE)
      .optional(),
    oneTimeCosts: OneTimeCostSchema,
    monthlyOwnershipCosts: OwnershipCostSchema,
    currency: z.nativeEnum(Currency).optional(),
    includeBuyNowVsSaveLater: z.boolean().optional().default(true),
  })
  .refine((d) => Number(d.downPayment) <= Number(d.purchasePrice), {
    message: 'Down payment cannot exceed purchase price.',
    path: ['downPayment'],
  });

export const PurchaseScenarioVariantSchema = z.object({
  label: z.string().trim().min(1).max(80),
  downPayment: nonNegativeMoney,
  tenureMonths: z.coerce.number().int().min(1).max(480),
  annualInterestRate: nonNegativeMoney.optional(),
});

export const PurchaseScenarioCompareSchema = z.object({
  baseInput: PurchaseAnalysisSchema,
  variants: z.array(PurchaseScenarioVariantSchema).max(6).optional().default([]),
});

export const SavePurchaseScenarioSchema = z.object({
  name: z.string().trim().min(1, ValidationMessages.REQUIRED('Scenario name')).max(140),
  inputAssumptions: PurchaseAnalysisSchema,
});

export const UpdatePurchaseScenarioSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  inputAssumptions: PurchaseAnalysisSchema.optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const FinancialHealthQuerySchema = z.object({
  lookbackMonths: z.coerce.number().int().min(1).max(24).optional().default(3),
  asOfDate: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), ValidationMessages.INVALID_DATE)
    .optional(),
});

export const WealthOpportunitiesQuerySchema = z.object({
  lookbackMonths: z.coerce.number().int().min(1).max(24).optional().default(3),
  asOfDate: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), ValidationMessages.INVALID_DATE)
    .optional(),
});

export type PurchaseAnalysisInput = z.input<typeof PurchaseAnalysisSchema>;
export type PurchaseScenarioCompareInput = z.input<typeof PurchaseScenarioCompareSchema>;
export type SavePurchaseScenarioInput = z.input<typeof SavePurchaseScenarioSchema>;
export type UpdatePurchaseScenarioInput = z.input<typeof UpdatePurchaseScenarioSchema>;
export type FinancialHealthQueryInput = z.input<typeof FinancialHealthQuerySchema>;
export type WealthOpportunitiesQueryInput = z.input<typeof WealthOpportunitiesQuerySchema>;
