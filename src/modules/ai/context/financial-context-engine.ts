/**
 * WealthOS - Controlled Financial Context Engine
 * Retrieves minimal, domain-relevant financial context for each user query
 * strictly via trusted backend domain services (never direct MongoDB access).
 */

import { Currency } from '@/types/enums';
import { DashboardPeriod } from '@/lib/validators/dashboard.validator';
import { DashboardService } from '@/services/dashboard-service';
import { BudgetService } from '@/services/budget-service';
import { RecurringService } from '@/services/recurring-service';
import { LoanService } from '@/services/loan-service';
import { InvestmentService } from '@/services/investment-service';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { sanitizeUntrustedText } from '../prompts/system-prompt';

export type FinancialContextDomain =
  | 'TRANSACTIONS'
  | 'BUDGETS'
  | 'RECURRING'
  | 'LOANS'
  | 'INVESTMENTS'
  | 'GOALS'
  | 'WEALTH_RETIREMENT'
  | 'PURCHASES'
  | 'OVERVIEW';

export interface FinancialQueryContext {
  detectedDomains: FinancialContextDomain[];
  currency: string;
  hasMixedCurrencies: boolean;
  nonPrimaryCurrencies: string[];
  missingData: string[];
  staleValuations: string[];
  slices: Record<string, unknown>;
  sources: string[];
}

const DOMAIN_KEYWORDS: Array<{ domain: FinancialContextDomain; pattern: RegExp }> = [
  {
    domain: 'TRANSACTIONS',
    pattern: /\b(transaction|spend|spent|expense|income|refund|category|merchant|unusual|cashflow)\b/i,
  },
  {
    domain: 'BUDGETS',
    pattern: /\b(budget|limit|overspend|variance|pace|allocat)\b/i,
  },
  {
    domain: 'RECURRING',
    pattern: /\b(recurring|subscription|bill|netflix|spotify|renewal|commitments)\b/i,
  },
  {
    domain: 'LOANS',
    pattern: /\b(loan|emi|debt|mortgage|interest|prepay|credit\s*card|utilization|liability)\b/i,
  },
  {
    domain: 'INVESTMENTS',
    pattern: /\b(invest|portfolio|stock|mutual\s*fund|etf|fd|allocation|xirr|holding|valuation)\b/i,
  },
  {
    domain: 'GOALS',
    pattern: /\b(goal|target|milestone|emergency\s*fund|corpus|saving\s*for)\b/i,
  },
  {
    domain: 'WEALTH_RETIREMENT',
    pattern: /\b(retire|retirement|wealth|projection|fi|fire|savings\s*capacity|surplus)\b/i,
  },
  {
    domain: 'PURCHASES',
    pattern: /\b(afford|buy|car|home|house|purchase|down\s*payment)\b/i,
  },
];

export class FinancialContextEngine {
  public static detectDomains(query: string): FinancialContextDomain[] {
    const matched = DOMAIN_KEYWORDS.filter((d) => d.pattern.test(query)).map((d) => d.domain);
    if (matched.length === 0) {
      return ['OVERVIEW'];
    }
    return Array.from(new Set(matched)).slice(0, 3);
  }

  public static async buildQueryContext(
    userId: string,
    query: string,
    referenceDate: Date = new Date()
  ): Promise<FinancialQueryContext> {
    const detectedDomains = this.detectDomains(query);
    const missingData: string[] = [];
    const staleValuations: string[] = [];
    const slices: Record<string, unknown> = {};
    const sources: string[] = [];

    const dash = await DashboardService.getDashboardOverview(userId, {
      period: DashboardPeriod.CURRENT_MONTH,
    });
    const currency = (dash.financialSummary.currency as Currency) || Currency.INR;
    const hasMixedCurrencies = dash.financialSummary.hasMixedCurrencies;
    const nonPrimaryCurrencies = dash.financialSummary.nonPrimaryCurrencies;

    if (
      Number(dash.financialSummary.periodIncome) === 0 &&
      Number(dash.financialSummary.periodExpenses) === 0
    ) {
      missingData.push('No posted income or expense transactions in the current month.');
    }

    if (detectedDomains.includes('OVERVIEW') || detectedDomains.includes('TRANSACTIONS')) {
      slices.overview = {
        liquidAssets: dash.financialSummary.totalLiquidAssets,
        creditCardDebt: dash.financialSummary.totalCreditCardDebt,
        netLiquidPosition: dash.financialSummary.netLiquidPosition,
        currentMonthIncome: dash.financialSummary.periodIncome,
        currentMonthExpenses: dash.financialSummary.periodExpenses,
        netWorth: dash.netWorthSummary?.netWorth ?? dash.financialSummary.netLiquidPosition,
      };
      sources.push('DashboardService.getDashboardOverview');
    }

    if (detectedDomains.includes('BUDGETS')) {
      const budget = await BudgetService.getCurrentMonthDashboardSummary(userId);
      slices.budget = budget;
      sources.push('BudgetService.getCurrentMonthDashboardSummary');
      if (!budget.hasActiveBudget) {
        missingData.push('No active monthly budget configured for the current month.');
      }
    }

    if (detectedDomains.includes('RECURRING')) {
      const rec = await RecurringService.getDashboardRecurringSummary(userId, currency);
      slices.recurring = rec;
      sources.push('RecurringService.getDashboardRecurringSummary');
    }

    if (detectedDomains.includes('LOANS')) {
      const liability = await LoanService.getDashboardLiabilitySummary(
        userId,
        currency,
        referenceDate
      );
      slices.debt = liability;
      sources.push('LoanService.getDashboardLiabilitySummary');
    }

    if (detectedDomains.includes('INVESTMENTS')) {
      const portfolio = await InvestmentService.getPortfolioAndHoldings(userId, currency, false);
      slices.investments = {
        totalCurrentValue: portfolio.analytics.totalCurrentValue,
        totalInvestedCostBasis: portfolio.analytics.totalInvestedCostBasis,
        unrealizedGainLoss: portfolio.analytics.totalUnrealizedGainLoss,
        holdingCount: portfolio.holdings.length,
        allocations: portfolio.analytics.allocations,
      };
      sources.push('InvestmentService.getPortfolioAndHoldings');
      if (portfolio.holdings.length === 0) {
        missingData.push('No active investment holdings recorded.');
      }
      const thirtyDaysAgoMs = referenceDate.getTime() - 30 * 24 * 60 * 60 * 1000;
      for (const h of portfolio.holdings) {
        if (!h.lastValuationDate || new Date(h.lastValuationDate).getTime() < thirtyDaysAgoMs) {
          staleValuations.push(sanitizeUntrustedText(h.investmentName, 80));
        }
      }
    }

    if (detectedDomains.includes('GOALS')) {
      const goals = await GoalPlanningService.listGoalsWithProgress(
        userId,
        currency,
        false,
        referenceDate
      );
      slices.goals = {
        activeGoalCount: goals.activeGoalCount,
        achievedGoalCount: goals.achievedGoalCount,
        totalTargetAmount: goals.totalTargetAmount,
        totalFundedAmount: goals.totalFundedAmount,
        totalRequiredMonthlySavings: goals.totalRequiredMonthlySavings,
      };
      sources.push('GoalPlanningService.listGoalsWithProgress');
      if (goals.activeGoalCount === 0 && goals.achievedGoalCount === 0) {
        missingData.push('No financial goals configured.');
      }
    }

    if (detectedDomains.includes('WEALTH_RETIREMENT') || detectedDomains.includes('PURCHASES')) {
      const cap = await FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths: 3,
        asOfDate: referenceDate.toISOString(),
        currency,
      });
      slices.savingsCapacity = {
        averageMonthlyIncome: cap.averageMonthlyIncome,
        averageMonthlyExpenses: cap.averageMonthlyExpenses,
        estimatedMonthlySavingsCapacity: cap.estimatedMonthlySavingsCapacity,
        recommendedMaxGoalContribution: cap.recommendedMaxGoalContribution,
      };
      sources.push('FinancialPlanningService.calculateSavingsCapacity');
    }

    return {
      detectedDomains,
      currency,
      hasMixedCurrencies,
      nonPrimaryCurrencies,
      missingData,
      staleValuations,
      slices,
      sources,
    };
  }
}
