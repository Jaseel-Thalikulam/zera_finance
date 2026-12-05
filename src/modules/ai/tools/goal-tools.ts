/**
 * WealthOS - Read-Only Financial Goal Intelligence AI Tools
 * Reuses GoalPlanningService and GoalProjectionCalculator (never mutates goals or creates fake contributions).
 */

import { z } from 'zod';
import Decimal from 'decimal.js';
import { Currency } from '@/types/enums';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { GoalProjectionCalculator } from '@/services/goal-projection-calculator';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerGoalTools(registry: AIToolRegistry): void {
  // 1. get_goal_details
  registry.register({
    name: 'get_goal_details',
    description:
      'Get authoritative goal details, linked funding sources, and contribution ledger summary for a goal ID.',
    inputSchema: z.object({
      goalId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        name: z.string(),
        goalType: z.string(),
        targetAmount: z.string(),
        effectiveCurrentAmount: z.string(),
        remainingAmount: z.string(),
        progressPercentage: z.number(),
        targetDate: z.string(),
        requiredMonthlyContribution: z.string(),
        estimatedCompletionDate: z.string().nullable(),
        healthStatus: z.string(),
        contributionCount: z.number(),
        linkedSourcesCount: z.number(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['goalId'],
      properties: { goalId: { type: 'string' } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const detail = await GoalPlanningService.getGoalDetail(userId, input.goalId);
      const g = detail.goal;
      return buildEvidence({
        data: {
          name: sanitizeUntrustedText(g.name, 80),
          goalType: g.goalType,
          targetAmount: g.targetAmount,
          effectiveCurrentAmount: g.effectiveCurrentAmount,
          remainingAmount: g.remainingAmount,
          progressPercentage: g.progressPercentage,
          targetDate: g.targetDate.slice(0, 10),
          requiredMonthlyContribution: g.requiredMonthlyContribution,
          estimatedCompletionDate: g.estimatedCompletionDate
            ? g.estimatedCompletionDate.slice(0, 10)
            : null,
          healthStatus: g.healthStatus,
          contributionCount: detail.contributions.length,
          linkedSourcesCount: detail.linkedSources.length,
        },
        currency: g.currency,
        period: `Until ${g.targetDate.slice(0, 10)}`,
        source: 'MIXED_ACTUAL_AND_ESTIMATE',
        calculation: 'GoalPlanningService.getGoalDetail (authoritative manual + deduplicated linked asset values).',
      });
    },
  });

  // 2. analyze_goal_progress
  registry.register({
    name: 'analyze_goal_progress',
    description:
      'Analyze progress, health status, and monthly funding gaps across all active financial goals.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        activeGoalCount: z.number(),
        achievedGoalCount: z.number(),
        totalTargetAmount: z.string(),
        totalFundedAmount: z.string(),
        overallProgressPercentage: z.number(),
        totalRequiredMonthlySavings: z.string(),
        totalPlannedMonthlySavings: z.string(),
        goalsAtRiskOrBehind: z.array(z.string()),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: { currency: { type: 'string', enum: Object.values(Currency) } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const overview = await GoalPlanningService.listGoalsWithProgress(
        userId,
        input.currency,
        false
      );
      const behind = overview.goals
        .filter((g) => g.healthStatus === 'AT_RISK' || g.healthStatus === 'BEHIND')
        .map((g) => sanitizeUntrustedText(g.name, 60));

      return buildEvidence({
        data: {
          activeGoalCount: overview.activeGoalCount,
          achievedGoalCount: overview.achievedGoalCount,
          totalTargetAmount: overview.totalTargetAmount,
          totalFundedAmount: overview.totalFundedAmount,
          overallProgressPercentage: overview.overallProgressPercentage,
          totalRequiredMonthlySavings: overview.totalRequiredMonthlySavings,
          totalPlannedMonthlySavings: overview.totalPlannedMonthlySavings,
          goalsAtRiskOrBehind: behind,
        },
        currency: overview.currency,
        period: 'Active Goals',
        source: 'MIXED_ACTUAL_AND_ESTIMATE',
        calculation: 'GoalPlanningService.listGoalsWithProgress with shared-asset deduplication.',
        missingData:
          overview.activeGoalCount === 0 && overview.achievedGoalCount === 0
            ? ['No financial goals configured.']
            : [],
      });
    },
  });

  // 3. simulate_goal_contributions
  registry.register({
    name: 'simulate_goal_contributions',
    description:
      'Simulate how changing monthly contributions affects a goal completion timeline (read-only).',
    inputSchema: z.object({
      goalId: z.string().regex(/^[0-9a-fA-F]{24}$/),
      proposedMonthlyContribution: z
        .union([z.string(), z.number()])
        .transform((v) => String(v)),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        goalName: z.string(),
        currentEffectiveAmount: z.string(),
        targetAmount: z.string(),
        proposedMonthlyContribution: z.string(),
        estimatedMonthsToGoal: z.number().nullable(),
        estimatedCompletionDate: z.string().nullable(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['goalId', 'proposedMonthlyContribution'],
      properties: {
        goalId: { type: 'string' },
        proposedMonthlyContribution: { type: 'string' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const detail = await GoalPlanningService.getGoalDetail(userId, input.goalId);
      const g = detail.goal;
      const monthly = new Decimal(input.proposedMonthlyContribution);
      const months = GoalProjectionCalculator.estimateMonthsToGoal(
        new Decimal(g.effectiveCurrentAmount),
        new Decimal(g.targetAmount),
        monthly,
        new Decimal(g.expectedAnnualReturnRate)
      );

      let estDate: string | null = null;
      if (months !== null) {
        const d = new Date();
        d.setUTCMonth(d.getUTCMonth() + months);
        estDate = d.toISOString().slice(0, 10);
      }

      return buildEvidence({
        data: {
          goalName: sanitizeUntrustedText(g.name, 80),
          currentEffectiveAmount: g.effectiveCurrentAmount,
          targetAmount: g.targetAmount,
          proposedMonthlyContribution: monthly.toFixed(2),
          estimatedMonthsToGoal: months,
          estimatedCompletionDate: estDate,
        },
        currency: g.currency,
        period: 'Read-Only Contribution Simulation',
        source: 'USER_ASSUMPTION_AND_PROJECTION',
        calculation: 'GoalProjectionCalculator.estimateMonthsToGoal with monthly compounding.',
        assumptions: [`Assumes ${g.expectedAnnualReturnRate}% expected annual return (not guaranteed).`],
      });
    },
  });

  // 4. compare_goal_scenarios
  registry.register({
    name: 'compare_goal_scenarios',
    description:
      'Compare multiple monthly contribution levels for a specific goal side-by-side (read-only).',
    inputSchema: z.object({
      goalId: z.string().regex(/^[0-9a-fA-F]{24}$/),
      monthlyAmounts: z
        .array(z.union([z.string(), z.number()]).transform((v) => String(v)))
        .min(1)
        .max(5),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        goalName: z.string(),
        scenarios: z.array(
          z.object({
            monthlyContribution: z.string(),
            estimatedMonthsToGoal: z.number().nullable(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['goalId', 'monthlyAmounts'],
      properties: {
        goalId: { type: 'string' },
        monthlyAmounts: { type: 'array', items: { type: 'string' }, maxItems: 5 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const detail = await GoalPlanningService.getGoalDetail(userId, input.goalId);
      const g = detail.goal;
      const current = new Decimal(g.effectiveCurrentAmount);
      const target = new Decimal(g.targetAmount);
      const ret = new Decimal(g.expectedAnnualReturnRate);

      const scenarios = input.monthlyAmounts.map((amt) => {
        const mDec = new Decimal(amt);
        return {
          monthlyContribution: mDec.toFixed(2),
          estimatedMonthsToGoal: GoalProjectionCalculator.estimateMonthsToGoal(
            current,
            target,
            mDec,
            ret
          ),
        };
      });

      return buildEvidence({
        data: {
          goalName: sanitizeUntrustedText(g.name, 80),
          scenarios,
        },
        currency: g.currency,
        period: 'Goal Contribution Comparison',
        source: 'USER_ASSUMPTION_AND_PROJECTION',
        calculation: 'GoalProjectionCalculator.estimateMonthsToGoal evaluated per scenario.',
        assumptions: [`Assumes ${g.expectedAnnualReturnRate}% expected annual return (estimate only).`],
      });
    },
  });
}
