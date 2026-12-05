/**
 * WealthOS - Read-Only Retirement, Wealth Projections & Savings Capacity AI Tools
 * Reuses FinancialPlanningService and GoalPlanningService.
 */

import { z } from 'zod';
import { Currency } from '@/types/enums';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerWealthTools(registry: AIToolRegistry): void {
  // 1. analyze_retirement_scenario
  registry.register({
    name: 'analyze_retirement_scenario',
    description:
      'Run a dedicated retirement corpus, inflation-adjusted expense, shortfall/surplus, and sustainability analysis.',
    inputSchema: z.object({
      currentAge: z.coerce.number().int().min(18).max(85),
      retirementAge: z.coerce.number().int().min(25).max(95),
      lifeExpectancy: z.coerce.number().int().min(40).max(110).optional().default(85),
      currentRetirementAssets: z
        .union([z.string(), z.number()])
        .optional()
        .default('0')
        .transform((v) => String(v)),
      currentMonthlyExpenses: z.union([z.string(), z.number()]).transform((v) => String(v)),
      expectedInflationRate: z
        .union([z.string(), z.number()])
        .optional()
        .default('6')
        .transform((v) => String(v)),
      preRetirementReturnRate: z
        .union([z.string(), z.number()])
        .optional()
        .default('10')
        .transform((v) => String(v)),
      postRetirementReturnRate: z
        .union([z.string(), z.number()])
        .optional()
        .default('7')
        .transform((v) => String(v)),
      existingMonthlyContribution: z
        .union([z.string(), z.number()])
        .optional()
        .default('0')
        .transform((v) => String(v)),
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        yearsUntilRetirement: z.number(),
        inflationAdjustedMonthlyExpense: z.string(),
        requiredCorpusNominal: z.string(),
        requiredCorpusReal: z.string(),
        projectedCorpusNominal: z.string(),
        projectedCorpusReal: z.string(),
        requiredMonthlyContribution: z.string(),
        isOnTrack: z.boolean(),
        estimatedSustainableYears: z.number(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['currentAge', 'retirementAge', 'currentMonthlyExpenses'],
      properties: {
        currentAge: { type: 'integer' },
        retirementAge: { type: 'integer' },
        lifeExpectancy: { type: 'integer' },
        currentRetirementAssets: { type: 'string' },
        currentMonthlyExpenses: { type: 'string' },
        expectedInflationRate: { type: 'string' },
        preRetirementReturnRate: { type: 'string' },
        postRetirementReturnRate: { type: 'string' },
        existingMonthlyContribution: { type: 'string' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (_userId, input) => {
      const plan = FinancialPlanningService.calculateRetirementPlan(input);
      return buildEvidence({
        data: {
          yearsUntilRetirement: plan.yearsUntilRetirement,
          inflationAdjustedMonthlyExpense: plan.inflationAdjustedMonthlyExpense,
          requiredCorpusNominal: plan.requiredCorpusNominal,
          requiredCorpusReal: plan.requiredCorpusReal,
          projectedCorpusNominal: plan.projectedCorpusNominal,
          projectedCorpusReal: plan.projectedCorpusReal,
          requiredMonthlyContribution: plan.requiredMonthlyContribution,
          isOnTrack: plan.isOnTrack,
          estimatedSustainableYears: plan.estimatedSustainableYears,
        },
        currency: plan.currency,
        period: `${plan.yearsUntilRetirement}y accumulation + ${plan.retirementDurationYears}y retirement`,
        source: 'USER_ASSUMPTION_AND_PROJECTION',
        calculation: 'FinancialPlanningService.calculateRetirementPlan (inflation-indexed annuity-due).',
        assumptions: plan.assumptions,
        warnings: [plan.disclaimer],
      });
    },
  });

  // 2. compare_wealth_scenarios
  registry.register({
    name: 'compare_wealth_scenarios',
    description:
      'Compare Conservative, Moderate, and Optimistic multi-year wealth and FI projections grounded in live Net Worth.',
    inputSchema: z.object({
      horizonYears: z.coerce.number().int().min(1).max(40).optional().default(15),
      monthlySavingsOverride: z
        .union([z.string(), z.number()])
        .transform((v) => String(v))
        .optional(),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        baselineNetWorth: z.string(),
        usedMonthlySavings: z.string(),
        fiTargetCorpus: z.string(),
        scenarios: z.array(
          z.object({
            scenarioName: z.string(),
            annualReturnRate: z.string(),
            projectedNominalEndValue: z.string(),
            projectedRealEndValue: z.string(),
            estimatedYearsToFI: z.number().nullable().optional(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        horizonYears: { type: 'integer', minimum: 1, maximum: 40 },
        monthlySavingsOverride: { type: 'string' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const proj = await GoalPlanningService.generateWealthProjections(userId, {
        horizonYears: input.horizonYears,
        monthlySavingsOverride: input.monthlySavingsOverride,
      });
      return buildEvidence({
        data: {
          baselineNetWorth: proj.baselineNetWorth,
          usedMonthlySavings: proj.usedMonthlySavings,
          fiTargetCorpus: proj.fiTargetCorpus,
          scenarios: proj.scenarios.map((s) => ({
            scenarioName: s.scenarioName,
            annualReturnRate: s.annualReturnRate,
            projectedNominalEndValue: s.projectedNominalEndValue,
            projectedRealEndValue: s.projectedRealEndValue,
            estimatedYearsToFI: s.estimatedYearsToFI ?? null,
          })),
        },
        currency: proj.currency,
        period: `${proj.horizonYears} Years`,
        source: 'MIXED_ACTUAL_AND_ESTIMATE',
        calculation: 'GoalPlanningService.generateWealthProjections (monthly compounding from live Net Worth).',
        assumptions: [
          `Inflation: ${proj.inflationRate}% p.a., Safe Withdrawal Rate: ${proj.safeWithdrawalRate}%.`,
        ],
        warnings: [proj.disclaimer],
      });
    },
  });

  // 3. analyze_savings_capacity
  registry.register({
    name: 'analyze_savings_capacity',
    description:
      'Analyze realistic monthly savings capacity separating historical actuals, recurring commitments, loan EMIs, and informational budgets.',
    inputSchema: z.object({
      lookbackMonths: z.coerce.number().int().min(1).max(24).optional().default(3),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        averageMonthlyIncome: z.string(),
        averageMonthlyExpenses: z.string(),
        averageMonthlyInvestmentContributions: z.string(),
        monthlyDebtCommitments: z.string(),
        monthlyRecurringCommitments: z.string(),
        monthlyBudgetAllocations: z.string(),
        estimatedMonthlySavingsCapacity: z.string(),
        recommendedMaxGoalContribution: z.string(),
        historicalSavingsRate: z.number(),
        forecastSavingsRate: z.number(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        lookbackMonths: { type: 'integer', minimum: 1, maximum: 24 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const cap = await FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths: input.lookbackMonths,
      });
      return buildEvidence({
        data: {
          averageMonthlyIncome: cap.averageMonthlyIncome,
          averageMonthlyExpenses: cap.averageMonthlyExpenses,
          averageMonthlyInvestmentContributions: cap.averageMonthlyInvestmentContributions,
          monthlyDebtCommitments: cap.monthlyDebtCommitments,
          monthlyRecurringCommitments: cap.monthlyRecurringCommitments,
          monthlyBudgetAllocations: cap.monthlyBudgetAllocations,
          estimatedMonthlySavingsCapacity: cap.estimatedMonthlySavingsCapacity,
          recommendedMaxGoalContribution: cap.recommendedMaxGoalContribution,
          historicalSavingsRate: cap.historicalSavingsRate,
          forecastSavingsRate: cap.forecastSavingsRate,
        },
        currency: cap.currency,
        period: `${cap.lookbackMonths} Months`,
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'FinancialPlanningService.calculateSavingsCapacity (zero double-counting of linked rules).',
        assumptions: cap.assumptions,
        warnings: [cap.disclaimer],
      });
    },
  });
}
