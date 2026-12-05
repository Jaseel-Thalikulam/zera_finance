/**
 * WealthOS - Initial Read-Only AI Financial Tools
 * Reuses existing domain services with strict Zod I/O schemas and untrusted-text sanitization.
 * Zero direct database queries.
 */

import { z } from 'zod';
import Decimal from 'decimal.js';
import { AccountType, Currency, PurchaseCategory } from '@/types/enums';
import { DashboardPeriod } from '@/lib/validators/dashboard.validator';
import { DashboardService } from '@/services/dashboard-service';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { FinancialHealthService } from '@/services/financial-health-service';
import { LoanService } from '@/services/loan-service';
import { BalanceService } from '@/services/balance-service';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { PurchaseAffordabilityService } from '@/services/purchase-affordability-service';
import { MoneyUtil } from '@/lib/utils/money';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { registerTransactionTools } from './transaction-tools';
import { registerBudgetTools } from './budget-tools';
import { registerRecurringTools } from './recurring-tools';
import { registerLoanTools } from './loan-tools';
import { registerInvestmentTools } from './investment-tools';
import { registerGoalTools } from './goal-tools';
import { registerWealthTools } from './wealth-tools';

export function createFinancialToolRegistry(): AIToolRegistry {
  const registry = new AIToolRegistry();

  registerTransactionTools(registry);
  registerBudgetTools(registry);
  registerRecurringTools(registry);
  registerLoanTools(registry);
  registerInvestmentTools(registry);
  registerGoalTools(registry);
  registerWealthTools(registry);

  // 1. get_financial_overview
  registry.register({
    name: 'get_financial_overview',
    description:
      'Get the authenticated user net worth, net liquid position, liquid assets, and total liabilities.',
    inputSchema: z.object({}),
    outputSchema: z.object({
      currency: z.string(),
      liquidAssets: z.string(),
      creditCardDebt: z.string(),
      netLiquidPosition: z.string(),
      investmentValue: z.string(),
      trackedAssetsValue: z.string(),
      loanPrincipal: z.string(),
      totalLiabilities: z.string(),
      netWorth: z.string(),
    }),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const dash = await DashboardService.getDashboardOverview(userId, {
        period: DashboardPeriod.CURRENT_MONTH,
      });
      return {
        currency: dash.financialSummary.currency,
        liquidAssets: dash.financialSummary.totalLiquidAssets,
        creditCardDebt: dash.financialSummary.totalCreditCardDebt,
        netLiquidPosition: dash.financialSummary.netLiquidPosition,
        investmentValue: dash.netWorthSummary?.totalInvestmentValue ?? '0.00',
        trackedAssetsValue: dash.netWorthSummary?.totalTrackedAssetsValue ?? '0.00',
        loanPrincipal: dash.netWorthSummary?.totalLoanPrincipal ?? '0.00',
        totalLiabilities: dash.netWorthSummary?.totalLiabilities ?? '0.00',
        netWorth: dash.netWorthSummary?.netWorth ?? dash.financialSummary.netLiquidPosition,
      };
    },
  });

  // 2. get_cashflow_summary
  registry.register({
    name: 'get_cashflow_summary',
    description:
      'Get average monthly income, expenses, savings capacity, savings rate, and commitments over a lookback period.',
    inputSchema: z.object({
      lookbackMonths: z.coerce.number().int().min(1).max(12).optional().default(3),
    }),
    outputSchema: z.object({
      currency: z.string(),
      lookbackMonths: z.number(),
      averageMonthlyIncome: z.string(),
      averageMonthlyExpenses: z.string(),
      estimatedMonthlySavingsCapacity: z.string(),
      historicalSavingsRate: z.number(),
      forecastSavingsRate: z.number(),
      monthlyDebtCommitments: z.string(),
      monthlyRecurringCommitments: z.string(),
      isEstimate: z.literal(true),
    }),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        lookbackMonths: { type: 'integer', minimum: 1, maximum: 12 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const cap = await FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths: input.lookbackMonths,
      });
      return {
        currency: cap.currency,
        lookbackMonths: cap.lookbackMonths,
        averageMonthlyIncome: cap.averageMonthlyIncome,
        averageMonthlyExpenses: cap.averageMonthlyExpenses,
        estimatedMonthlySavingsCapacity: cap.estimatedMonthlySavingsCapacity,
        historicalSavingsRate: cap.historicalSavingsRate,
        forecastSavingsRate: cap.forecastSavingsRate,
        monthlyDebtCommitments: cap.monthlyDebtCommitments,
        monthlyRecurringCommitments: cap.monthlyRecurringCommitments,
        isEstimate: true as const,
      };
    },
  });

  // 3. get_financial_health
  registry.register({
    name: 'get_financial_health',
    description:
      'Get the overall financial health score, data coverage, confidence, and dimension breakdown.',
    inputSchema: z.object({
      lookbackMonths: z.coerce.number().int().min(1).max(12).optional().default(3),
    }),
    outputSchema: z.object({
      currency: z.string(),
      overallScore: z.number(),
      dataCoveragePercentage: z.number(),
      confidence: z.string(),
      emergencyFundCoverageMonths: z.number(),
      debtToIncomePercentage: z.number(),
      dimensions: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          score: z.number().nullable(),
          maxScore: z.number(),
          hasSufficientData: z.boolean(),
        })
      ),
      isEstimate: z.literal(true),
    }),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        lookbackMonths: { type: 'integer', minimum: 1, maximum: 12 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const report = await FinancialHealthService.generateHealthReport(userId, {
        lookbackMonths: input.lookbackMonths,
      });
      return {
        currency: report.currency,
        overallScore: report.overallScore,
        dataCoveragePercentage: report.dataCoveragePercentage,
        confidence: report.confidence,
        emergencyFundCoverageMonths: report.liquidityHealth.emergencyFundCoverageMonths,
        debtToIncomePercentage: report.debtHealth.debtToIncomePercentage,
        dimensions: report.dimensions.map((d) => ({
          key: d.key,
          label: d.label,
          score: d.score,
          maxScore: d.maxScore,
          hasSufficientData: d.hasSufficientData,
        })),
        isEstimate: true as const,
      };
    },
  });

  // 4. get_debt_summary
  registry.register({
    name: 'get_debt_summary',
    description:
      'Get outstanding loan principal, monthly EMI commitments, and credit card outstanding debt.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: z.object({
      currency: z.string(),
      upcomingEmiCount30Days: z.number(),
      totalOutstandingLoanPrincipal: z.string(),
      monthlyEmiCommitments: z.string(),
      creditCardOutstanding: z.string(),
      totalDebtLiabilities: z.string(),
    }),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        currency: { type: 'string', enum: Object.values(Currency) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const [liability, accountsRes] = await Promise.all([
        LoanService.getDashboardLiabilitySummary(userId, input.currency),
        BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      ]);
      let ccDebt = new Decimal(0);
      for (const acc of accountsRes.accounts) {
        if (acc.currency === input.currency && acc.accountType === AccountType.CREDIT_CARD) {
          const bal = MoneyUtil.toDecimal(acc.currentBalance);
          if (bal.greaterThan(0)) ccDebt = ccDebt.plus(bal);
        }
      }
      const totalDebt = MoneyUtil.toDecimal(liability.totalOutstandingLoanPrincipal).plus(ccDebt);
      return {
        currency: input.currency,
        upcomingEmiCount30Days: liability.upcomingEmiCount30Days,
        totalOutstandingLoanPrincipal: liability.totalOutstandingLoanPrincipal,
        monthlyEmiCommitments: liability.monthlyEmiCommitments,
        creditCardOutstanding: ccDebt.toFixed(2),
        totalDebtLiabilities: totalDebt.toFixed(2),
      };
    },
  });

  // 5. get_goals_summary
  registry.register({
    name: 'get_goals_summary',
    description:
      'Get active financial goals, overall funding progress, and required monthly savings.',
    inputSchema: z.object({}),
    outputSchema: z.object({
      currency: z.string(),
      activeGoalCount: z.number(),
      achievedGoalCount: z.number(),
      totalTargetAmount: z.string(),
      totalFundedAmount: z.string(),
      overallProgressPercentage: z.number(),
      totalRequiredMonthlySavings: z.string(),
      goals: z.array(
        z.object({
          name: z.string(),
          goalType: z.string(),
          progressPercentage: z.number(),
          requiredMonthlyContribution: z.string(),
          healthStatus: z.string(),
        })
      ),
    }),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const overview = await GoalPlanningService.listGoalsWithProgress(
        userId,
        Currency.INR,
        false
      );
      return {
        currency: overview.currency,
        activeGoalCount: overview.activeGoalCount,
        achievedGoalCount: overview.achievedGoalCount,
        totalTargetAmount: overview.totalTargetAmount,
        totalFundedAmount: overview.totalFundedAmount,
        overallProgressPercentage: overview.overallProgressPercentage,
        totalRequiredMonthlySavings: overview.totalRequiredMonthlySavings,
        goals: overview.goals.slice(0, 10).map((g) => ({
          name: sanitizeUntrustedText(g.name, 80),
          goalType: g.goalType,
          progressPercentage: g.progressPercentage,
          requiredMonthlyContribution: g.requiredMonthlyContribution,
          healthStatus: g.healthStatus,
        })),
      };
    },
  });

  // 6. get_wealth_opportunities
  registry.register({
    name: 'get_wealth_opportunities',
    description:
      'Get prioritized, evidence-backed financial improvement opportunities with risks and trade-offs.',
    inputSchema: z.object({
      lookbackMonths: z.coerce.number().int().min(1).max(12).optional().default(3),
    }),
    outputSchema: z.object({
      currency: z.string(),
      opportunities: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          priority: z.string(),
          estimatedMonthlyImpact: z.string(),
          estimatedAnnualImpact: z.string(),
          risksAndTradeoffs: z.string(),
          requiredAction: z.string(),
        })
      ),
      isEstimate: z.literal(true),
    }),
    parametersJsonSchema: {
      type: 'object',
      properties: {
        lookbackMonths: { type: 'integer', minimum: 1, maximum: 12 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const report = await FinancialHealthService.generateWealthOpportunities(userId, {
        lookbackMonths: input.lookbackMonths,
      });
      return {
        currency: report.currency,
        opportunities: report.opportunities.slice(0, 8).map((o) => ({
          id: o.id,
          title: sanitizeUntrustedText(o.title, 120),
          priority: o.priority,
          estimatedMonthlyImpact: o.estimatedMonthlyImpact,
          estimatedAnnualImpact: o.estimatedAnnualImpact,
          risksAndTradeoffs: sanitizeUntrustedText(o.risksAndTradeoffs, 200),
          requiredAction: sanitizeUntrustedText(o.requiredAction, 200),
        })),
        isEstimate: true as const,
      };
    },
  });

  // 7. analyze_purchase_affordability
  registry.register({
    name: 'analyze_purchase_affordability',
    description:
      'Evaluate whether a Car, Home, or Other major purchase is affordable against live liquidity, debt, and goals.',
    inputSchema: z.object({
      purchaseCategory: z.nativeEnum(PurchaseCategory),
      purchasePrice: z.union([z.string(), z.number()]).transform((v) => String(v)),
      downPayment: z
        .union([z.string(), z.number()])
        .optional()
        .default('0')
        .transform((v) => String(v)),
      annualInterestRate: z
        .union([z.string(), z.number()])
        .optional()
        .default('9.00')
        .transform((v) => String(v)),
      tenureMonths: z.coerce.number().int().min(1).max(360),
    }),
    outputSchema: z.object({
      currency: z.string(),
      classification: z.string(),
      proposedEmi: z.string(),
      projectedMonthlySurplusAfterPurchase: z.string(),
      debtToIncomeRatioPercentage: z.number(),
      postPurchaseEmergencyFundMonths: z.number(),
      classificationReasons: z.array(z.string()),
      isSimulation: z.literal(true),
    }),
    parametersJsonSchema: {
      type: 'object',
      required: ['purchaseCategory', 'purchasePrice', 'tenureMonths'],
      properties: {
        purchaseCategory: { type: 'string', enum: Object.values(PurchaseCategory) },
        purchasePrice: { type: 'string' },
        downPayment: { type: 'string' },
        annualInterestRate: { type: 'string' },
        tenureMonths: { type: 'integer', minimum: 1, maximum: 360 },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const result = await PurchaseAffordabilityService.analyzePurchase(userId, {
        purchaseCategory: input.purchaseCategory,
        purchasePrice: input.purchasePrice,
        downPayment: input.downPayment,
        annualInterestRate: input.annualInterestRate,
        tenureMonths: input.tenureMonths,
      });
      return {
        currency: result.currency,
        classification: result.classification,
        proposedEmi: result.amortization.proposedEmi,
        projectedMonthlySurplusAfterPurchase: result.projectedMonthlySurplusAfterPurchase,
        debtToIncomeRatioPercentage: result.debtToIncomeRatioPercentage,
        postPurchaseEmergencyFundMonths: result.postPurchaseEmergencyFundMonths,
        classificationReasons: result.classificationReasons,
        isSimulation: true as const,
      };
    },
  });

  return registry;
}
