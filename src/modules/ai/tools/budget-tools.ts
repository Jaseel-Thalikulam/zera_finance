/**
 * WealthOS - Read-Only Budget Intelligence AI Tools
 * Reuses BudgetService for status, period comparison, variance, and pace forecasting.
 */

import { z } from 'zod';
import Decimal from 'decimal.js';
import { BudgetStatus, Currency } from '@/types/enums';
import { BudgetService } from '@/services/budget-service';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerBudgetTools(registry: AIToolRegistry): void {
  // 1. get_budget_status
  registry.register({
    name: 'get_budget_status',
    description:
      'Get budget allocation, actual spending, remaining budget, utilization percentage, and over-budget categories for a month.',
    inputSchema: z.object({
      year: z.coerce.number().int().min(2020).max(2100).optional(),
      month: z.coerce.number().int().min(1).max(12).optional(),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        hasBudget: z.boolean(),
        budgetName: z.string().optional(),
        effectiveOverallLimit: z.string(),
        actualSpending: z.string(),
        remainingBudget: z.string(),
        utilizationPercentage: z.number(),
        spendingStatus: z.string(),
        overBudgetCategories: z.array(z.string()),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        year: { type: 'integer' },
        month: { type: 'integer', minimum: 1, maximum: 12 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const istNow = BudgetService.getCurrentISTDateParts();
      const year = input.year ?? istNow.year;
      const month = input.month ?? istNow.month;
      const list = await BudgetService.listBudgets(userId, {
        year,
        month,
        status: BudgetStatus.ACTIVE,
        page: 1,
        limit: 5,
      });

      if (list.budgets.length === 0) {
        return buildEvidence({
          data: {
            hasBudget: false,
            effectiveOverallLimit: '0.00',
            actualSpending: '0.00',
            remainingBudget: '0.00',
            utilizationPercentage: 0,
            spendingStatus: 'NONE',
            overBudgetCategories: [],
          },
          currency: Currency.INR,
          period: `${year}-${String(month).padStart(2, '0')}`,
          source: 'ACTUAL_RECORDS',
          calculation: 'BudgetService.listBudgets lookup for active monthly budget.',
          missingData: [`No active budget configured for ${year}-${String(month).padStart(2, '0')}.`],
        });
      }

      const summary = await BudgetService.getBudgetSummary(userId, list.budgets[0].id);
      const overCats = summary.categories
        .filter((c) => new Decimal(c.overspentAmount).greaterThan(0))
        .map((c) => sanitizeUntrustedText(c.categoryName, 60));

      return buildEvidence({
        data: {
          hasBudget: true,
          budgetName: sanitizeUntrustedText(summary.name, 80),
          effectiveOverallLimit: summary.effectiveOverallLimit,
          actualSpending: summary.actualSpending,
          remainingBudget: summary.remainingBudget,
          utilizationPercentage: summary.utilizationPercentage,
          spendingStatus: summary.spendingStatus,
          overBudgetCategories: overCats,
        },
        currency: summary.currency,
        period: `${year}-${String(month).padStart(2, '0')} (${summary.financialYearLabel})`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'BudgetService.getBudgetSummary comparing effectiveLimit against split-aware actual spending.',
      });
    },
  });

  // 2. compare_budget_periods
  registry.register({
    name: 'compare_budget_periods',
    description: 'Compare budget limit, actual spending, and utilization between two months.',
    inputSchema: z.object({
      yearA: z.coerce.number().int().min(2020).max(2100),
      monthA: z.coerce.number().int().min(1).max(12),
      yearB: z.coerce.number().int().min(2020).max(2100),
      monthB: z.coerce.number().int().min(1).max(12),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        periodA: z.object({ limit: z.string(), actual: z.string(), utilization: z.number() }).nullable(),
        periodB: z.object({ limit: z.string(), actual: z.string(), utilization: z.number() }).nullable(),
        spendingDifference: z.string(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['yearA', 'monthA', 'yearB', 'monthB'],
      properties: {
        yearA: { type: 'integer' },
        monthA: { type: 'integer' },
        yearB: { type: 'integer' },
        monthB: { type: 'integer' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const fetchMonth = async (year: number, month: number) => {
        const list = await BudgetService.listBudgets(userId, { year, month, page: 1, limit: 1 });
        if (list.budgets.length === 0) return null;
        return BudgetService.getBudgetSummary(userId, list.budgets[0].id);
      };

      const [sumA, sumB] = await Promise.all([
        fetchMonth(input.yearA, input.monthA),
        fetchMonth(input.yearB, input.monthB),
      ]);

      const actA = sumA ? new Decimal(sumA.actualSpending) : new Decimal(0);
      const actB = sumB ? new Decimal(sumB.actualSpending) : new Decimal(0);

      return buildEvidence({
        data: {
          periodA: sumA
            ? {
                limit: sumA.effectiveOverallLimit,
                actual: sumA.actualSpending,
                utilization: sumA.utilizationPercentage,
              }
            : null,
          periodB: sumB
            ? {
                limit: sumB.effectiveOverallLimit,
                actual: sumB.actualSpending,
                utilization: sumB.utilizationPercentage,
              }
            : null,
          spendingDifference: actB.minus(actA).toFixed(2),
        },
        currency: sumB?.currency ?? sumA?.currency ?? Currency.INR,
        period: `${input.yearA}-${input.monthA} vs ${input.yearB}-${input.monthB}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'spendingDifference = periodB.actualSpending - periodA.actualSpending.',
        missingData: [
          ...(!sumA ? [`No budget found for ${input.yearA}-${input.monthA}.`] : []),
          ...(!sumB ? [`No budget found for ${input.yearB}-${input.monthB}.`] : []),
        ],
      });
    },
  });

  // 3. analyze_budget_variance
  registry.register({
    name: 'analyze_budget_variance',
    description: 'Analyze category-level budget variance (allocated vs actual vs remaining/overspent).',
    inputSchema: z.object({
      year: z.coerce.number().int().min(2020).max(2100).optional(),
      month: z.coerce.number().int().min(1).max(12).optional(),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        categories: z.array(
          z.object({
            categoryName: z.string(),
            effectiveLimit: z.string(),
            actualSpending: z.string(),
            variance: z.string(),
            status: z.string(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: { year: { type: 'integer' }, month: { type: 'integer' } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const istNow = BudgetService.getCurrentISTDateParts();
      const year = input.year ?? istNow.year;
      const month = input.month ?? istNow.month;
      const list = await BudgetService.listBudgets(userId, {
        year,
        month,
        status: BudgetStatus.ACTIVE,
        page: 1,
        limit: 1,
      });

      if (list.budgets.length === 0) {
        return buildEvidence({
          data: { categories: [] },
          currency: Currency.INR,
          period: `${year}-${String(month).padStart(2, '0')}`,
          source: 'ACTUAL_RECORDS',
          calculation: 'Category variance = effectiveLimit - actualSpending.',
          missingData: [`No active budget found for ${year}-${String(month).padStart(2, '0')}.`],
        });
      }

      const summary = await BudgetService.getBudgetSummary(userId, list.budgets[0].id);
      return buildEvidence({
        data: {
          categories: summary.categories.slice(0, 15).map((c) => ({
            categoryName: sanitizeUntrustedText(c.categoryName, 60),
            effectiveLimit: c.effectiveLimit,
            actualSpending: c.actualSpending,
            variance: new Decimal(c.effectiveLimit).minus(new Decimal(c.actualSpending)).toFixed(2),
            status: c.status,
          })),
        },
        currency: summary.currency,
        period: `${year}-${String(month).padStart(2, '0')}`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'variance = effectiveLimit - actualSpending (negative indicates overspend).',
      });
    },
  });

  // 4. forecast_budget_spending
  registry.register({
    name: 'forecast_budget_spending',
    description:
      'Forecast month-end budget spending pace and upcoming recurring commitments for the active budget.',
    inputSchema: z.object({}),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        averageDailySpending: z.string(),
        expectedMonthEndSpending: z.string(),
        projectedOverspendAmount: z.string(),
        upcomingCommitmentsTotal: z.string(),
        forecastedTotalWithCommitments: z.string(),
        categoriesAtRisk: z.array(z.string()),
      })
    ),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const istNow = BudgetService.getCurrentISTDateParts();
      const list = await BudgetService.listBudgets(userId, {
        year: istNow.year,
        month: istNow.month,
        status: BudgetStatus.ACTIVE,
        page: 1,
        limit: 1,
      });

      if (list.budgets.length === 0) {
        return buildEvidence({
          data: {
            averageDailySpending: '0.00',
            expectedMonthEndSpending: '0.00',
            projectedOverspendAmount: '0.00',
            upcomingCommitmentsTotal: '0.00',
            forecastedTotalWithCommitments: '0.00',
            categoriesAtRisk: [],
          },
          currency: Currency.INR,
          period: `${istNow.year}-${String(istNow.month).padStart(2, '0')}`,
          source: 'USER_ASSUMPTION_AND_PROJECTION',
          calculation: 'Linear daily pace projection via BudgetService.getBudgetSummary.',
          missingData: ['No active monthly budget found for the current month.'],
        });
      }

      const summary = await BudgetService.getBudgetSummary(userId, list.budgets[0].id);
      return buildEvidence({
        data: {
          averageDailySpending: summary.pace.averageDailySpending,
          expectedMonthEndSpending: summary.pace.expectedMonthEndSpending,
          projectedOverspendAmount: summary.pace.projectedOverspendAmount,
          upcomingCommitmentsTotal: summary.upcomingCommitments?.totalUpcomingExpense ?? '0.00',
          forecastedTotalWithCommitments:
            summary.upcomingCommitments?.forecastedTotalSpending ??
            summary.pace.expectedMonthEndSpending,
          categoriesAtRisk: summary.pace.categoriesAtRisk.map((c) =>
            sanitizeUntrustedText(c.categoryName, 60)
          ),
        },
        currency: summary.currency,
        period: `${istNow.year}-${String(istNow.month).padStart(2, '0')}`,
        source: 'MIXED_ACTUAL_AND_ESTIMATE',
        calculation:
          'expectedMonthEndSpending = actualSpending / elapsedDays * totalDaysInMonth; plus upcoming scheduled commitments.',
        assumptions: ['Assumes linear continuation of month-to-date daily spending pace.'],
      });
    },
  });
}
