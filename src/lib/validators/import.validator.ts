/**
 * WealthOS - Statement Import Validators
 * Zod schemas for statement parsing, column mapping, duplicate resolution,
 * transfer linking, and import verification.
 */

import { z } from 'zod';
import { ImportFileType, StatementClassification, TransactionType } from '@/types/enums';

export const ColumnMappingConfigSchema = z
  .object({
    dateColumn: z.string().min(1, 'Date column mapping is required'),
    descriptionColumn: z.string().min(1, 'Description / Narration column mapping is required'),
    debitColumn: z.string().optional(),
    creditColumn: z.string().optional(),
    amountColumn: z.string().optional(),
    typeColumn: z.string().optional(),
    referenceColumn: z.string().optional(),
    balanceColumn: z.string().optional(),
    dateFormat: z.string().optional().default('AUTO'),
    hasHeaderRow: z.boolean().optional().default(true),
    headerRowIndex: z.number().int().min(0).optional().default(0),
  })
  .refine(
    (data) => Boolean((data.debitColumn && data.creditColumn) || data.amountColumn),
    {
      message: 'Either separate Debit and Credit columns or a single Amount column must be mapped',
      path: ['amountColumn'],
    }
  );

export const CreateImportBatchSchema = z.object({
  accountId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid account ID'),
  filename: z
    .string()
    .trim()
    .min(1, 'Filename is required'),
  fileType: z.nativeEnum(ImportFileType, {
    message: 'Supported formats are CSV and XLSX. Legacy .xls files must be saved as .xlsx or .csv.',
  }),
});

export const PreviewImportSchema = z.object({
  importBatchId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid import batch ID'),
  accountId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid account ID'),
  mapping: ColumnMappingConfigSchema,
  userSpecifiedOpeningBalance: z.string().optional(),
  userSpecifiedClosingBalance: z.string().optional(),
});

export const ConfirmImportRowSchema = z.object({
  rowNumber: z.number().int().min(1).optional().default(1),
  date: z.string().min(1, 'Date is required'),
  description: z.string().trim().min(1, 'Description is required'),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Invalid amount format')
    .refine((v) => Number(v) > 0, 'Amount must be strictly positive'),
  type: z.nativeEnum(TransactionType, {
    message: 'Valid transaction type is required',
  }),
  classification: z.nativeEnum(StatementClassification).optional(),
  categoryId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid category ID')
    .nullable()
    .optional(),
  payee: z.string().trim().optional(),
  bankReference: z.string().trim().optional(),
  isDuplicateApproved: z.boolean().optional(),
  isTransfer: z.boolean().optional(),
  linkedAccountId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid linked account ID')
    .optional(),
  linkedTransactionId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid linked transaction ID')
    .optional(),
  action: z.enum(['IMPORT', 'SKIP']).optional().default('IMPORT'),
  rawRow: z.record(z.string(), z.string()).optional(),
});

export const ConfirmImportSchema = z.object({
  importBatchId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid import batch ID'),
  accountId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, 'Invalid account ID'),
  rows: z.array(ConfirmImportRowSchema).min(1, 'At least one transaction row must be evaluated'),
  createAdjustmentIfDiscrepant: z.boolean().optional(),
  adjustmentReason: z.string().trim().optional(),
});

export type ColumnMappingConfigInput = z.infer<typeof ColumnMappingConfigSchema>;
export type CreateImportBatchInput = z.infer<typeof CreateImportBatchSchema>;
export type PreviewImportInput = z.infer<typeof PreviewImportSchema>;
export type ConfirmImportRowInput = z.infer<typeof ConfirmImportRowSchema>;
export type ConfirmImportInput = z.infer<typeof ConfirmImportSchema>;
