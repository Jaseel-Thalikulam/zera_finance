/**
 * WealthOS - Investments & Assets Validators
 */

import { z } from 'zod';
import {
  AssetStatus,
  AssetType,
  CompoundingFrequency,
  CostBasisMethod,
  Currency,
  InvestmentAssetClass,
  InvestmentHoldingStatus,
  InvestmentInstrumentType,
  InvestmentTransactionType,
} from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const decimalRegex = /^\d+(\.\d{1,6})?$/;
const moneyRegex = /^\d+(\.\d{1,2})?$/;
const dateStringSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: ValidationMessages.INVALID_DATE });

const nonNegativeDecimal = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => decimalRegex.test(v), 'Must be a valid non-negative decimal');

const positiveDecimal = nonNegativeDecimal.refine((v) => Number(v) > 0, 'Must be greater than zero');

const nonNegativeMoney = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => moneyRegex.test(v), ValidationMessages.INVALID_DECIMAL);

export const CreateInvestmentHoldingSchema = z.object({
  investmentName: z.string().trim().min(1, ValidationMessages.REQUIRED('Investment name')).max(160),
  assetClass: z.nativeEnum(InvestmentAssetClass),
  instrumentType: z.nativeEnum(InvestmentInstrumentType),
  symbol: z.string().trim().max(32).optional(),
  exchange: z.string().trim().max(24).optional(),
  isin: z.string().trim().max(16).optional(),
  schemeCode: z.string().trim().max(32).optional(),
  folioNumberLast4: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{1,8}$/, 'Folio reference should be masked/short (max 8 chars)')
    .optional(),
  currency: z.nativeEnum(Currency).optional().default(Currency.INR),
  costBasisMethod: z.nativeEnum(CostBasisMethod).optional().default(CostBasisMethod.WEIGHTED_AVERAGE),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  acquisitionDate: dateStringSchema,
  currentPrice: nonNegativeDecimal.optional().default('0.00'),
  fixedDepositDetails: z
    .object({
      institutionName: z.string().trim().max(120).optional(),
      principal: nonNegativeMoney.optional(),
      interestRate: nonNegativeMoney.optional(),
      compoundingFrequency: z.nativeEnum(CompoundingFrequency).optional(),
      startDate: dateStringSchema.optional(),
      maturityDate: dateStringSchema.optional(),
      expectedMaturityValue: nonNegativeMoney.optional(),
      prematurePenaltyRate: nonNegativeMoney.optional(),
    })
    .optional(),
});

export const UpdateInvestmentHoldingSchema = z.object({
  investmentName: z.string().trim().min(1).max(160).optional(),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  folioNumberLast4: z.string().trim().max(8).optional(),
  status: z.enum([InvestmentHoldingStatus.ACTIVE, InvestmentHoldingStatus.ARCHIVED]).optional(),
});

export const RecordInvestmentTransactionSchema = z.object({
  holdingId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
  accountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  transactionType: z.nativeEnum(InvestmentTransactionType),
  transactionDate: dateStringSchema,
  quantity: nonNegativeDecimal.optional().default('0'),
  unitPrice: nonNegativeDecimal.optional().default('0.00'),
  grossAmount: nonNegativeMoney.optional(),
  fees: nonNegativeMoney.optional().default('0.00'),
  taxes: nonNegativeMoney.optional().default('0.00'),
  splitRatio: positiveDecimal.optional(),
  incomeCategoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const RecordHoldingValuationSchema = z.object({
  unitPrice: nonNegativeDecimal,
  valuationDate: dateStringSchema.optional(),
  valuationSource: z.string().trim().max(64).optional().default('MANUAL'),
  notes: z.string().trim().max(500).optional(),
});

export const CreateAssetSchema = z.object({
  name: z.string().trim().min(1, ValidationMessages.REQUIRED('Asset name')).max(140),
  assetType: z.nativeEnum(AssetType),
  institutionName: z.string().trim().max(120).optional(),
  acquisitionDate: dateStringSchema,
  acquisitionCost: nonNegativeMoney,
  currentValuation: nonNegativeMoney,
  currency: z.nativeEnum(Currency).optional().default(Currency.INR),
  valuationDate: dateStringSchema.optional(),
  ownershipPercentage: z.coerce.number().min(0.01).max(100).optional().default(100),
  maturityDate: dateStringSchema.optional().nullable(),
  isLiquid: z.boolean().optional().default(false),
  notes: z.string().trim().max(1000).optional(),
});

export const UpdateAssetSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  institutionName: z.string().trim().max(120).optional(),
  ownershipPercentage: z.coerce.number().min(0.01).max(100).optional(),
  maturityDate: dateStringSchema.optional().nullable(),
  notes: z.string().trim().max(1000).optional(),
  status: z.enum([AssetStatus.ACTIVE, AssetStatus.SOLD, AssetStatus.ARCHIVED]).optional(),
});

export const UpdateAssetValuationSchema = z.object({
  currentValuation: nonNegativeMoney,
  valuationDate: dateStringSchema.optional(),
  notes: z.string().trim().max(250).optional(),
});

export type CreateInvestmentHoldingInput = z.input<typeof CreateInvestmentHoldingSchema>;
export type UpdateInvestmentHoldingInput = z.input<typeof UpdateInvestmentHoldingSchema>;
export type RecordInvestmentTransactionInput = z.input<typeof RecordInvestmentTransactionSchema>;
export type RecordHoldingValuationInput = z.input<typeof RecordHoldingValuationSchema>;
export type CreateAssetInput = z.input<typeof CreateAssetSchema>;
export type UpdateAssetInput = z.input<typeof UpdateAssetSchema>;
export type UpdateAssetValuationInput = z.input<typeof UpdateAssetValuationSchema>;
