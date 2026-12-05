/**
 * WealthOS - Loan, EMI & Liability Validators
 */

import { z } from 'zod';
import {
  Currency,
  InterestCalculationMethod,
  LoanStatus,
  LoanType,
  PrepaymentStrategy,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
} from '@/types/enums';
import { ValidationMessages } from '@/lib/constants/messages';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const monetaryRegex = /^\d+(\.\d{1,2})?$/;
const dateStringSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: ValidationMessages.INVALID_DATE });

const positiveAmount = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => monetaryRegex.test(v), { message: ValidationMessages.INVALID_DECIMAL })
  .refine((v) => Number(v) > 0, { message: ValidationMessages.POSITIVE_AMOUNT });

const nonNegativeAmount = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => monetaryRegex.test(v), { message: ValidationMessages.INVALID_DECIMAL })
  .refine((v) => Number(v) >= 0, { message: 'Amount cannot be negative.' });

export const CreateLoanSchema = z
  .object({
    name: z.string().trim().min(1, ValidationMessages.REQUIRED('Loan name')).max(120),
    lenderName: z.string().trim().min(1, ValidationMessages.REQUIRED('Lender name')).max(120),
    loanType: z.nativeEnum(LoanType),
    originalPrincipal: positiveAmount,
    currency: z.nativeEnum(Currency).optional(),
    annualInterestRate: nonNegativeAmount,
    interestMethod: z
      .nativeEnum(InterestCalculationMethod)
      .optional()
      .default(InterestCalculationMethod.REDUCING_BALANCE),
    startDate: dateStringSchema,
    firstPaymentDate: dateStringSchema,
    tenureInstallments: z.coerce.number().int().min(1).max(600),
    paymentFrequency: z
      .enum([
        RecurrenceFrequency.MONTHLY,
        RecurrenceFrequency.BIWEEKLY,
        RecurrenceFrequency.WEEKLY,
        RecurrenceFrequency.QUARTERLY,
      ])
      .optional()
      .default(RecurrenceFrequency.MONTHLY),
    paymentAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID),
    interestCategoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
    autoCreateRecurring: z.boolean().optional().default(false),
    recurringExecutionMode: z
      .nativeEnum(RecurrenceExecutionMode)
      .optional()
      .default(RecurrenceExecutionMode.MANUAL),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine((d) => new Date(d.firstPaymentDate) >= new Date(d.startDate), {
    message: 'First payment date must be on or after loan start date.',
    path: ['firstPaymentDate'],
  });

export const UpdateLoanSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  lenderName: z.string().trim().min(1).max(120).optional(),
  paymentAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  interestCategoryId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional().nullable(),
  status: z.enum([LoanStatus.ACTIVE, LoanStatus.PAUSED]).optional(),
  notes: z.string().trim().max(1000).optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const RecordLoanPaymentSchema = z.object({
  installmentId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  paymentAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  amount: positiveAmount.optional(),
  lateFeeAmount: nonNegativeAmount.optional().default('0.00'),
  paymentDate: dateStringSchema.optional(),
  isClosure: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const LoanPrepaymentSchema = z.object({
  amount: positiveAmount,
  strategy: z.nativeEnum(PrepaymentStrategy).default(PrepaymentStrategy.REDUCE_TENURE),
  paymentAccountId: z.string().regex(objectIdRegex, ValidationMessages.INVALID_ID).optional(),
  paymentDate: dateStringSchema.optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

export type CreateLoanInput = z.input<typeof CreateLoanSchema>;
export type UpdateLoanInput = z.input<typeof UpdateLoanSchema>;
export type RecordLoanPaymentInput = z.input<typeof RecordLoanPaymentSchema>;
export type LoanPrepaymentInput = z.input<typeof LoanPrepaymentSchema>;
