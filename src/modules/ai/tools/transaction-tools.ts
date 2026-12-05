/**
 * WealthOS - Read-Only Transaction Intelligence AI Tools
 * Reuses TransactionService; enforces currency isolation, refund contra-expense accounting,
 * transfer exclusion, and split-transaction non-duplication.
 */

import { z } from 'zod';
import Decimal from 'decimal.js';
import { Currency, TransactionStatus, TransactionType } from '@/types/enums';
import { TransactionService } from '@/services/transaction-service';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

const TxSummaryItemSchema = z.object({
  date: z.string(),
  type: z.string(),
  amount: z.string(),
  currency: z.string(),
  description: z.string(),
  categoryName: z.string().optional(),
  accountName: z.string().optional(),
});

interface LeanTxRow {
  transactionDate: Date | string;
  type: TransactionType;
  amount: { toString(): string } | string | number;
  currency: Currency;
  description: string;
  accountId?: { name?: string } | null;
  categoryId?: { name?: string } | null;
}

export function registerTransactionTools(registry: AIToolRegistry): void {
  // 1. search_transactions
  registry.register({
    name: 'search_transactions',
    description:
      'Search user transactions with optional filters for date range, type, category, account, amount bounds, search text, and pagination.',
    inputSchema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      type: z.nativeEnum(TransactionType).optional(),
      categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
      accountId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
      minAmount: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
      maxAmount: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
      search: z.string().trim().max(120).optional(),
      page: z.coerce.number().int().min(1).optional().default(1),
      limit: z.coerce.number().int().min(1).max(25).optional().default(10),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalCount: z.number(),
        page: z.number(),
        limit: z.number(),
        transactions: z.array(TxSummaryItemSchema),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        type: { type: 'string', enum: Object.values(TransactionType) },
        search: { type: 'string' },
        minAmount: { type: 'string' },
        maxAmount: { type: 'string' },
        page: { type: 'integer' },
        limit: { type: 'integer', maximum: 25 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const res = await TransactionService.getTransactions(userId, {
        startDate: input.startDate,
        endDate: input.endDate,
        type: input.type,
        categoryId: input.categoryId,
        accountId: input.accountId,
        minAmount: input.minAmount,
        maxAmount: input.maxAmount,
        search: input.search,
        page: input.page,
        limit: input.limit,
      });

      const items = (res.transactions as unknown as LeanTxRow[]).map((t) => {
        return {
          date: new Date(t.transactionDate).toISOString().slice(0, 10),
          type: t.type,
          amount: String(t.amount),
          currency: t.currency,
          description: sanitizeUntrustedText(t.description, 120),
          ...(t.categoryId?.name
            ? { categoryName: sanitizeUntrustedText(t.categoryId.name, 60) }
            : {}),
          ...(t.accountId?.name
            ? { accountName: sanitizeUntrustedText(t.accountId.name, 60) }
            : {}),
        };
      });

      const currencies = Array.from(new Set(items.map((i) => i.currency)));
      return buildEvidence({
        data: {
          totalCount: res.pagination.total,
          page: res.pagination.page,
          limit: res.pagination.limit,
          transactions: items,
        },
        currency: currencies[0] ?? Currency.INR,
        period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
        source: 'ACTUAL_RECORDS',
        calculation: 'Filtered paginated ledger query via TransactionService.getTransactions.',
        warnings:
          currencies.length > 1
            ? ['Multiple currencies present in search results; values are not combined.']
            : [],
        missingData: items.length === 0 ? ['No matching transactions found.'] : [],
      });
    },
  });

  // 2. analyze_expenses
  registry.register({
    name: 'analyze_expenses',
    description:
      'Analyze net expenses (EXPENSE minus REFUND, excluding TRANSFER) in a date range for a specific currency.',
    inputSchema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
      accountId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        grossExpenses: z.string(),
        refunds: z.string(),
        netExpenses: z.string(),
        expenseTransactionCount: z.number(),
        refundTransactionCount: z.number(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        currency: { type: 'string', enum: Object.values(Currency) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const [expRes, refRes] = await Promise.all([
        TransactionService.getTransactions(userId, {
          startDate: input.startDate,
          endDate: input.endDate,
          accountId: input.accountId,
          type: TransactionType.EXPENSE,
          status: TransactionStatus.POSTED,
          page: 1,
          limit: 500,
        }),
        TransactionService.getTransactions(userId, {
          startDate: input.startDate,
          endDate: input.endDate,
          accountId: input.accountId,
          type: TransactionType.REFUND,
          status: TransactionStatus.POSTED,
          page: 1,
          limit: 500,
        }),
      ]);

      let gross = new Decimal(0);
      let expCount = 0;
      for (const t of expRes.transactions as unknown as LeanTxRow[]) {
        if (t.currency !== input.currency) continue;
        gross = gross.plus(new Decimal(String(t.amount)));
        expCount += 1;
      }
      let refunds = new Decimal(0);
      let refCount = 0;
      for (const t of refRes.transactions as unknown as LeanTxRow[]) {
        if (t.currency !== input.currency) continue;
        refunds = refunds.plus(new Decimal(String(t.amount)));
        refCount += 1;
      }
      const net = Decimal.max(0, gross.minus(refunds));

      return buildEvidence({
        data: {
          grossExpenses: gross.toFixed(2),
          refunds: refunds.toFixed(2),
          netExpenses: net.toFixed(2),
          expenseTransactionCount: expCount,
          refundTransactionCount: refCount,
        },
        currency: input.currency,
        period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'netExpenses = max(0, sum(POSTED EXPENSE) - sum(POSTED REFUND)); transfers excluded.',
        missingData: expCount === 0 ? ['No posted expense transactions found in period.'] : [],
      });
    },
  });

  // 3. analyze_income
  registry.register({
    name: 'analyze_income',
    description:
      'Analyze posted income transactions (excluding transfers and refunds) in a date range for a currency.',
    inputSchema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalIncome: z.string(),
        incomeTransactionCount: z.number(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        currency: { type: 'string', enum: Object.values(Currency) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const incRes = await TransactionService.getTransactions(userId, {
        startDate: input.startDate,
        endDate: input.endDate,
        type: TransactionType.INCOME,
        status: TransactionStatus.POSTED,
        page: 1,
        limit: 500,
      });

      let total = new Decimal(0);
      let count = 0;
      for (const t of incRes.transactions as unknown as LeanTxRow[]) {
        if (t.currency !== input.currency) continue;
        total = total.plus(new Decimal(String(t.amount)));
        count += 1;
      }

      return buildEvidence({
        data: {
          totalIncome: total.toFixed(2),
          incomeTransactionCount: count,
        },
        currency: input.currency,
        period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
        source: 'ACTUAL_RECORDS',
        calculation: 'sum(POSTED INCOME) in target currency; transfers and refunds excluded.',
        missingData: count === 0 ? ['No posted income transactions found in period.'] : [],
      });
    },
  });

  // 4. compare_transaction_periods
  registry.register({
    name: 'compare_transaction_periods',
    description:
      'Compare income, net expenses, and net cashflow between two date ranges (Period A vs Period B).',
    inputSchema: z.object({
      periodAStart: z.string(),
      periodAEnd: z.string(),
      periodBStart: z.string(),
      periodBEnd: z.string(),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        periodA: z.object({ income: z.string(), netExpenses: z.string(), netCashFlow: z.string() }),
        periodB: z.object({ income: z.string(), netExpenses: z.string(), netCashFlow: z.string() }),
        expenseChangeAmount: z.string(),
        incomeChangeAmount: z.string(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['periodAStart', 'periodAEnd', 'periodBStart', 'periodBEnd'],
      properties: {
        periodAStart: { type: 'string' },
        periodAEnd: { type: 'string' },
        periodBStart: { type: 'string' },
        periodBEnd: { type: 'string' },
        currency: { type: 'string', enum: Object.values(Currency) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const sumPeriod = async (startDate: string, endDate: string) => {
        const res = await TransactionService.getTransactions(userId, {
          startDate,
          endDate,
          status: TransactionStatus.POSTED,
          page: 1,
          limit: 500,
        });
        let inc = new Decimal(0);
        let exp = new Decimal(0);
        for (const t of res.transactions as unknown as LeanTxRow[]) {
          if (t.currency !== input.currency) continue;
          const amt = new Decimal(String(t.amount));
          if (t.type === TransactionType.INCOME) inc = inc.plus(amt);
          else if (t.type === TransactionType.EXPENSE) exp = exp.plus(amt);
          else if (t.type === TransactionType.REFUND) exp = exp.minus(amt);
        }
        if (exp.lessThan(0)) exp = new Decimal(0);
        return {
          income: inc,
          netExpenses: exp,
          netCashFlow: inc.minus(exp),
        };
      };

      const [a, b] = await Promise.all([
        sumPeriod(input.periodAStart, input.periodAEnd),
        sumPeriod(input.periodBStart, input.periodBEnd),
      ]);

      return buildEvidence({
        data: {
          periodA: {
            income: a.income.toFixed(2),
            netExpenses: a.netExpenses.toFixed(2),
            netCashFlow: a.netCashFlow.toFixed(2),
          },
          periodB: {
            income: b.income.toFixed(2),
            netExpenses: b.netExpenses.toFixed(2),
            netCashFlow: b.netCashFlow.toFixed(2),
          },
          expenseChangeAmount: b.netExpenses.minus(a.netExpenses).toFixed(2),
          incomeChangeAmount: b.income.minus(a.income).toFixed(2),
        },
        currency: input.currency,
        period: `${input.periodAStart}..${input.periodAEnd} vs ${input.periodBStart}..${input.periodBEnd}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'Delta = Period B - Period A using POSTED income and contra-refund expenses.',
      });
    },
  });

  // 5. analyze_category_spending
  registry.register({
    name: 'analyze_category_spending',
    description:
      'Get split-aware category spending breakdown (EXPENSE net of REFUND) for a date range.',
    inputSchema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      accountId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalSpending: z.string(),
        categories: z.array(
          z.object({
            categoryName: z.string(),
            netAmount: z.string(),
            percentage: z.number(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string' },
        endDate: { type: 'string' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const summary = await TransactionService.getCategorySpendingSummary(userId, {
        startDate: input.startDate,
        endDate: input.endDate,
        accountId: input.accountId,
        currency: input.currency,
      });

      return buildEvidence({
        data: {
          totalSpending: summary.totalSpending,
          categories: summary.breakdown.slice(0, 15).map((c) => ({
            categoryName: sanitizeUntrustedText(c.categoryName, 60),
            netAmount: c.netAmount,
            percentage: c.percentage,
          })),
        },
        currency: input.currency,
        period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation:
          'Split-aware aggregation via TransactionService.getCategorySpendingSummary (EXPENSE net of REFUND; transfers excluded).',
        missingData: summary.breakdown.length === 0 ? ['No categorized spending found.'] : [],
      });
    },
  });

  // 6. identify_unusual_expenses
  registry.register({
    name: 'identify_unusual_expenses',
    description:
      'Identify unusually large expense transactions (>= 2x average expense) within a date range.',
    inputSchema: z.object({
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        averageExpense: z.string(),
        thresholdAmount: z.string(),
        unusualExpenses: z.array(TxSummaryItemSchema),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string' },
        endDate: { type: 'string' },
        currency: { type: 'string', enum: Object.values(Currency) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const res = await TransactionService.getTransactions(userId, {
        startDate: input.startDate,
        endDate: input.endDate,
        type: TransactionType.EXPENSE,
        status: TransactionStatus.POSTED,
        page: 1,
        limit: 500,
      });

      const items = (res.transactions as unknown as LeanTxRow[]).filter(
        (t) => t.currency === input.currency
      );
      if (items.length === 0) {
        return buildEvidence({
          data: { averageExpense: '0.00', thresholdAmount: '0.00', unusualExpenses: [] },
          currency: input.currency,
          period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
          source: 'DETERMINISTIC_CALCULATION',
          calculation: 'Threshold = max(2 * averageExpense, 5000).',
          missingData: ['No expense transactions found to analyze anomalies.'],
        });
      }

      const sum = items.reduce(
        (acc, t) => acc.plus(new Decimal(String(t.amount))),
        new Decimal(0)
      );
      const avg = sum.dividedBy(items.length);
      const threshold = Decimal.max(avg.times(2), new Decimal('5000'));

      const unusual = items
        .filter((t) => new Decimal(String(t.amount)).gte(threshold))
        .slice(0, 10)
        .map((t) => ({
          date: new Date(t.transactionDate).toISOString().slice(0, 10),
          type: t.type,
          amount: String(t.amount),
          currency: t.currency,
          description: sanitizeUntrustedText(t.description, 120),
        }));

      return buildEvidence({
        data: {
          averageExpense: avg.toFixed(2),
          thresholdAmount: threshold.toFixed(2),
          unusualExpenses: unusual,
        },
        currency: input.currency,
        period: `${input.startDate ?? 'All'} to ${input.endDate ?? 'Present'}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'Flagged POSTED EXPENSE items >= max(2 * meanExpense, 5000.00).',
      });
    },
  });
}
