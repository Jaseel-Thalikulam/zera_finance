/**
 * WealthOS - Read-Only Recurring Payments & Subscription Intelligence AI Tools
 * Prevents double-counting between linked subscriptions, loan EMIs, and recurring rules.
 */

import { z } from 'zod';
import { Currency, RecurringStatus } from '@/types/enums';
import { RecurringService } from '@/services/recurring-service';
import { SubscriptionService } from '@/services/subscription-service';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerRecurringTools(registry: AIToolRegistry): void {
  // 1. get_recurring_expenses
  registry.register({
    name: 'get_recurring_expenses',
    description:
      'Get active recurring expense rules and upcoming scheduled recurring payments over the next 30 days.',
    inputSchema: z.object({
      daysAhead: z.coerce.number().int().min(1).max(90).optional().default(30),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        activeRuleCount: z.number(),
        upcomingTotal: z.string(),
        rules: z.array(
          z.object({
            name: z.string(),
            amount: z.string(),
            frequency: z.string(),
            nextDate: z.string().nullable(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: { daysAhead: { type: 'integer', minimum: 1, maximum: 90 } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const now = new Date();
      const end = new Date(now.getTime() + input.daysAhead * 24 * 60 * 60 * 1000);
      const rulesRes = await RecurringService.listRecurring(userId, {
        status: RecurringStatus.ACTIVE,
      });
      const currency = rulesRes.rules[0]?.currency ?? Currency.INR;
      const upcoming = await RecurringService.getUpcomingCommitmentsInRange(
        userId,
        currency,
        now,
        end
      );

      return buildEvidence({
        data: {
          activeRuleCount: rulesRes.rules.length,
          upcomingTotal: upcoming.totalExpenseCommitment.toFixed(2),
          rules: rulesRes.rules.slice(0, 15).map((r) => ({
            name: sanitizeUntrustedText(r.name, 80),
            amount: r.amount,
            frequency: r.frequency,
            nextDate: r.nextOccurrenceDate ? r.nextOccurrenceDate.slice(0, 10) : null,
          })),
        },
        currency,
        period: `Next ${input.daysAhead} days`,
        source: 'ACTUAL_RECORDS',
        calculation: 'RecurringService.listRecurring + getUpcomingCommitmentsInRange.',
        missingData: rulesRes.rules.length === 0 ? ['No active recurring rules configured.'] : [],
      });
    },
  });

  // 2. get_subscription_summary
  registry.register({
    name: 'get_subscription_summary',
    description:
      'Get active, paused, and cancelled subscriptions with monthly/annualized cost and overlapping category/merchant alerts.',
    inputSchema: z.object({}),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        activeCount: z.number(),
        pausedCount: z.number(),
        cancelledCount: z.number(),
        monthlyRecurringTotal: z.string(),
        annualRecurringTotal: z.string(),
        overlappingCategories: z.array(z.string()),
        subscriptions: z.array(
          z.object({
            name: z.string(),
            merchantName: z.string(),
            monthlyEquivalent: z.string(),
            status: z.string(),
          })
        ),
      })
    ),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const res = await SubscriptionService.listAndAnalyze(userId);
      const overlappingCategories = res.analytics.byCategory
        .filter((c) => c.count > 1)
        .map((c) => `${sanitizeUntrustedText(c.categoryName, 50)} (${c.count} subscriptions)`);

      return buildEvidence({
        data: {
          activeCount: res.analytics.activeCount,
          pausedCount: res.analytics.pausedCount,
          cancelledCount: res.analytics.cancelledCount,
          monthlyRecurringTotal: res.analytics.monthlyRecurringTotal,
          annualRecurringTotal: res.analytics.annualRecurringTotal,
          overlappingCategories,
          subscriptions: res.subscriptions.slice(0, 15).map((s) => ({
            name: sanitizeUntrustedText(s.name, 80),
            merchantName: sanitizeUntrustedText(s.merchantName, 60),
            monthlyEquivalent: s.monthlyEquivalent,
            status: s.status,
          })),
        },
        currency: res.analytics.currency,
        period: 'Monthly & Annualized',
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'SubscriptionService.listAndAnalyze normalizing billing frequencies to monthly/annual equivalents.',
        missingData: res.subscriptions.length === 0 ? ['No subscriptions tracked.'] : [],
      });
    },
  });

  // 3. analyze_recurring_commitments
  registry.register({
    name: 'analyze_recurring_commitments',
    description:
      'Analyze combined monthly and annualized recurring expenses, subscriptions, and debt EMIs without double-counting linked rules.',
    inputSchema: z.object({}),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        standaloneRecurringExpensesMonthly: z.string(),
        subscriptionsMonthly: z.string(),
        debtEmisMonthly: z.string(),
        totalMonthlyFixedCommitments: z.string(),
        totalAnnualizedCommitments: z.string(),
      })
    ),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const cap = await FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths: 3,
      });
      const totalMonthly = (
        Number(cap.monthlyRecurringCommitments) + Number(cap.monthlyDebtCommitments)
      ).toFixed(2);
      const totalAnnual = (Number(totalMonthly) * 12).toFixed(2);

      return buildEvidence({
        data: {
          standaloneRecurringExpensesMonthly: cap.monthlyRecurringExpenses,
          subscriptionsMonthly: cap.monthlySubscriptionCommitments,
          debtEmisMonthly: cap.monthlyDebtCommitments,
          totalMonthlyFixedCommitments: totalMonthly,
          totalAnnualizedCommitments: totalAnnual,
        },
        currency: cap.currency,
        period: 'Monthly & Annualized',
        source: 'DETERMINISTIC_CALCULATION',
        calculation:
          'FinancialPlanningService.calculateSavingsCapacity deduplicates 1-to-1 Subscription and Loan RecurringTransaction links.',
      });
    },
  });
}
