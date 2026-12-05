/**
 * WealthOS - Comprehensive Financial Health & Wealth Improvement Engine
 * Computes multi-dimensional financial health reports with missing-data neutrality
 * and generates deterministic, evidence-backed wealth opportunities.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AccountType,
  Currency,
  DataConfidence,
  GoalHealthStatus,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
  LoanStatus,
  RecommendationCategory,
  RecommendationPriority,
} from '@/types/enums';
import {
  FinancialHealthReport,
  HealthDimensionScore,
  WealthOpportunitiesReport,
  WealthOpportunityItem,
} from '@/types/intelligence';
import { InvestmentTransaction, Loan, User } from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import {
  FINANCIAL_HEALTH_WEIGHTS,
  OPPORTUNITY_THRESHOLDS,
} from '@/lib/constants/intelligence';
import { ResponseMessages } from '@/lib/constants/messages';
import { ValidationError } from '@/lib/errors/app-error';
import { BalanceService } from './balance-service';
import { LoanService } from './loan-service';
import { InvestmentService } from './investment-service';
import { GoalPlanningService } from './goal-planning-service';
import { FinancialPlanningService } from './financial-planning-service';
import {
  FinancialHealthQueryInput,
  FinancialHealthQuerySchema,
  WealthOpportunitiesQueryInput,
  WealthOpportunitiesQuerySchema,
} from '@/lib/validators/intelligence.validator';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export class FinancialHealthService {
  public static async generateHealthReport(
    userId: string | mongoose.Types.ObjectId,
    rawInput: FinancialHealthQueryInput = {},
    referenceDate?: Date
  ): Promise<FinancialHealthReport> {
    const parsed = FinancialHealthQuerySchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { lookbackMonths, asOfDate } = parsed.data;
    const periodEnd = asOfDate ? new Date(asOfDate) : referenceDate ?? new Date();
    const periodStart = new Date(periodEnd);
    periodStart.setUTCMonth(periodStart.getUTCMonth() - lookbackMonths);

    const user = await User.findById(userId).select('currency').lean();
    const primaryCurrency = (user?.currency as Currency) || Currency.INR;

    const [
      capacity,
      accountsRes,
      liabilitySummary,
      activeLoans,
      portfolioRes,
      recentInvTxs,
      goalsOverview,
    ] = await Promise.all([
      FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths,
        asOfDate: periodEnd.toISOString(),
      }),
      BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      LoanService.getDashboardLiabilitySummary(userId, primaryCurrency, periodEnd),
      Loan.find({
        userId,
        currency: primaryCurrency,
        status: { $in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE] },
      })
        .select('name outstandingPrincipal annualInterestRate')
        .lean(),
      InvestmentService.getPortfolioAndHoldings(userId, primaryCurrency, false),
      InvestmentTransaction.find({
        userId,
        currency: primaryCurrency,
        status: InvestmentTransactionStatus.COMPLETED,
        transactionType: {
          $in: [InvestmentTransactionType.BUY, InvestmentTransactionType.CONTRIBUTION],
        },
        transactionDate: { $gte: periodStart, $lte: periodEnd },
      })
        .select('transactionDate')
        .lean(),
      GoalPlanningService.listGoalsWithProgress(userId, primaryCurrency, false, periodEnd),
    ]);

    // 1. Liquidity Health (Strictly liquid bank/cash accounts; never investments/physical assets)
    let liquidAssets = new Decimal(0);
    let creditCardOutstanding = new Decimal(0);
    for (const acc of accountsRes.accounts) {
      if (acc.currency !== primaryCurrency) continue;
      const bal = MoneyUtil.toDecimal(acc.currentBalance);
      if (acc.accountType === AccountType.CREDIT_CARD) {
        if (bal.greaterThan(0)) creditCardOutstanding = creditCardOutstanding.plus(bal);
      } else {
        liquidAssets = liquidAssets.plus(bal);
      }
    }
    const netLiquidPosition = liquidAssets.minus(creditCardOutstanding);

    const monthlyIncome = MoneyUtil.toDecimal(capacity.averageMonthlyIncome);
    const monthlyExpenses = MoneyUtil.toDecimal(capacity.averageMonthlyExpenses);
    const monthlySavings = monthlyIncome.minus(monthlyExpenses);
    const monthlyRecurring = MoneyUtil.toDecimal(capacity.monthlyRecurringCommitments);
    const monthlyEssential = Decimal.max(monthlyExpenses, monthlyRecurring);
    const monthlyEmi = MoneyUtil.toDecimal(liabilitySummary.monthlyEmiCommitments);
    const totalLoanOutstanding = MoneyUtil.toDecimal(
      liabilitySummary.totalOutstandingLoanPrincipal
    );

    const emergencyMonths = monthlyEssential.greaterThan(0)
      ? liquidAssets.dividedBy(monthlyEssential).toDecimalPlaces(1).toNumber()
      : liquidAssets.greaterThan(0)
        ? 12
        : 0;

    // 2. Debt Health
    const dtiPct = monthlyIncome.greaterThan(0)
      ? monthlyEmi.dividedBy(monthlyIncome).times(100).toDecimalPlaces(1).toNumber()
      : monthlyEmi.greaterThan(0)
        ? 100
        : 0;

    let monthlyInterestBurden = new Decimal(0);
    for (const l of activeLoans) {
      const p = MoneyUtil.toDecimal(l.outstandingPrincipal);
      const r = MoneyUtil.toDecimal(l.annualInterestRate);
      monthlyInterestBurden = monthlyInterestBurden.plus(p.times(r).dividedBy(1200));
    }

    // 3. Investment Health
    const totalPortfolioValue = MoneyUtil.toDecimal(portfolioRes.analytics.totalCurrentValue);
    const allocList = portfolioRes.analytics.allocations.map((a) => ({
      assetClass: a.assetClass,
      value: a.marketValue,
      percentage: a.percentage,
    }));
    let highestClass: string | null = null;
    let highestPct = 0;
    for (const a of allocList) {
      if (a.percentage > highestPct) {
        highestPct = a.percentage;
        highestClass = a.assetClass;
      }
    }
    const invMonthsSet = new Set(
      recentInvTxs.map((t) => new Date(t.transactionDate).toISOString().slice(0, 7))
    );

    // 4. Goal Health
    let onTrack = 0;
    let atRisk = 0;
    let behind = 0;
    for (const g of goalsOverview.goals) {
      if (
        g.healthStatus === GoalHealthStatus.ON_TRACK ||
        g.healthStatus === GoalHealthStatus.ACHIEVED
      ) {
        onTrack += 1;
      } else if (g.healthStatus === GoalHealthStatus.AT_RISK) {
        atRisk += 1;
      } else {
        behind += 1;
      }
    }

    // 5. Transparent Scoring Dimensions (Missing data is neutral, never penalized)
    const dimensions: HealthDimensionScore[] = [];

    // 5a. Cash Flow
    const hasCashFlowData = monthlyIncome.greaterThan(0);
    dimensions.push({
      key: 'cashFlow',
      label: 'Cash Flow Stability',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.cashFlow,
      weight: FINANCIAL_HEALTH_WEIGHTS.cashFlow,
      hasSufficientData: hasCashFlowData,
      confidence: hasCashFlowData ? DataConfidence.HIGH : DataConfidence.LOW,
      score: hasCashFlowData
        ? monthlySavings.gte(0)
          ? Math.round(
            FINANCIAL_HEALTH_WEIGHTS.cashFlow *
            Math.min(1, Math.max(0.4, 0.5 + capacity.historicalSavingsRate / 100))
          )
          : Math.round(FINANCIAL_HEALTH_WEIGHTS.cashFlow * 0.15)
        : null,
      explanation: hasCashFlowData
        ? monthlySavings.gte(0)
          ? `Positive monthly cashflow surplus of ${monthlySavings.toFixed(2)} (${capacity.historicalSavingsRate}% savings rate).`
          : `Monthly expenses exceed income by ${monthlySavings.abs().toFixed(2)}.`
        : 'No recorded income history in the analysis window.',
      formula: 'Weight * clamp(0.5 + savingsRate / 100, 0.4, 1.0) when surplus >= 0',
    });

    // 5b. Savings Discipline
    const hasSavingsData = monthlyIncome.greaterThan(0);
    let savingsRatioScore = 0;
    if (capacity.historicalSavingsRate >= 25) savingsRatioScore = 1;
    else if (capacity.historicalSavingsRate >= 15) savingsRatioScore = 0.8;
    else if (capacity.historicalSavingsRate >= 5) savingsRatioScore = 0.55;
    else if (capacity.historicalSavingsRate > 0) savingsRatioScore = 0.35;
    else savingsRatioScore = 0.15;

    dimensions.push({
      key: 'savingsDiscipline',
      label: 'Savings Discipline',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.savingsDiscipline,
      weight: FINANCIAL_HEALTH_WEIGHTS.savingsDiscipline,
      hasSufficientData: hasSavingsData,
      confidence: hasSavingsData ? DataConfidence.HIGH : DataConfidence.LOW,
      score: hasSavingsData
        ? Math.round(FINANCIAL_HEALTH_WEIGHTS.savingsDiscipline * savingsRatioScore)
        : null,
      explanation: hasSavingsData
        ? `Historical savings rate is ${capacity.historicalSavingsRate}%.`
        : 'Insufficient income/expense history to evaluate savings discipline.',
      formula: 'Tiered benchmark: >=25% (100%), >=15% (80%), >=5% (55%), >0% (35%)',
    });

    // 5c. Debt Management
    const hasDebtData =
      monthlyIncome.greaterThan(0) ||
      totalLoanOutstanding.greaterThan(0) ||
      creditCardOutstanding.greaterThan(0);
    let debtFactor = 1;
    if (totalLoanOutstanding.isZero() && creditCardOutstanding.isZero()) {
      debtFactor = 1;
    } else if (dtiPct <= 20 && creditCardOutstanding.isZero()) {
      debtFactor = 0.9;
    } else if (dtiPct <= 35) {
      debtFactor = 0.75;
    } else if (dtiPct <= 45) {
      debtFactor = 0.5;
    } else {
      debtFactor = 0.25;
    }
    dimensions.push({
      key: 'debtManagement',
      label: 'Debt & Leverage Management',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.debtManagement,
      weight: FINANCIAL_HEALTH_WEIGHTS.debtManagement,
      hasSufficientData: hasDebtData,
      confidence: monthlyIncome.greaterThan(0) ? DataConfidence.HIGH : DataConfidence.MEDIUM,
      score: hasDebtData
        ? Math.round(FINANCIAL_HEALTH_WEIGHTS.debtManagement * debtFactor)
        : null,
      explanation: hasDebtData
        ? `Debt-to-Income ratio is ${dtiPct}% with ${creditCardOutstanding.toFixed(2)} credit card balance.`
        : 'No income or liability data available.',
      formula: '0 debt (100%), DTI<=20% (90%), DTI<=35% (75%), DTI<=45% (50%), >45% (25%)',
    });

    // 5d. Emergency Reserves
    const hasLiquidityData = monthlyEssential.greaterThan(0) || liquidAssets.greaterThan(0);
    let emFactor = 0.2;
    if (emergencyMonths >= 6) emFactor = 1;
    else if (emergencyMonths >= 3) emFactor = 0.7;
    else if (emergencyMonths >= 1) emFactor = 0.4;
    dimensions.push({
      key: 'emergencyReserves',
      label: 'Emergency Liquidity',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.emergencyReserves,
      weight: FINANCIAL_HEALTH_WEIGHTS.emergencyReserves,
      hasSufficientData: hasLiquidityData,
      confidence: monthlyEssential.greaterThan(0) ? DataConfidence.HIGH : DataConfidence.MEDIUM,
      score: hasLiquidityData
        ? Math.round(FINANCIAL_HEALTH_WEIGHTS.emergencyReserves * emFactor)
        : null,
      explanation: hasLiquidityData
        ? `Liquid cash reserves cover approximately ${emergencyMonths} month(s) of expenses (excluding investments/illiquid assets).`
        : 'No liquid account balances or expense baseline found.',
      formula: '>=6m (100%), >=3m (70%), >=1m (40%), <1m (20%)',
    });

    // 5e. Investment Diversification
    const hasInvData = totalPortfolioValue.greaterThan(0);
    let invFactor = 0.5;
    if (highestPct <= 50 && allocList.length >= 2) invFactor = 1;
    else if (highestPct <= 70) invFactor = 0.75;
    else invFactor = 0.45;
    dimensions.push({
      key: 'investmentDiversification',
      label: 'Investment Allocation',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.investmentDiversification,
      weight: FINANCIAL_HEALTH_WEIGHTS.investmentDiversification,
      hasSufficientData: hasInvData,
      confidence: hasInvData ? DataConfidence.MEDIUM : DataConfidence.LOW,
      score: hasInvData
        ? Math.round(FINANCIAL_HEALTH_WEIGHTS.investmentDiversification * invFactor)
        : null,
      explanation: hasInvData
        ? `Portfolio holds ${allocList.length} asset class(es); largest allocation is ${highestClass} at ${highestPct}%.`
        : 'No active investment holdings recorded yet (excluded from penalty).',
      formula: '>=2 classes & max<=50% (100%), max<=70% (75%), >70% (45%)',
    });

    // 5f. Goal Progress
    const totalGoalsCount = goalsOverview.activeGoalCount + goalsOverview.achievedGoalCount;
    const hasGoalData = totalGoalsCount > 0;
    const onTrackRatio = hasGoalData ? onTrack / Math.max(1, goalsOverview.goals.length) : 0;
    dimensions.push({
      key: 'goalProgress',
      label: 'Goal Readiness',
      maxScore: FINANCIAL_HEALTH_WEIGHTS.goalProgress,
      weight: FINANCIAL_HEALTH_WEIGHTS.goalProgress,
      hasSufficientData: hasGoalData,
      confidence: hasGoalData ? DataConfidence.HIGH : DataConfidence.LOW,
      score: hasGoalData
        ? Math.round(
          FINANCIAL_HEALTH_WEIGHTS.goalProgress * Math.max(0.25, Math.min(1, onTrackRatio))
        )
        : null,
      explanation: hasGoalData
        ? `${onTrack} of ${goalsOverview.goals.length} goal(s) are on track or achieved.`
        : 'No financial goals configured yet (excluded from penalty).',
      formula: 'Weight * clamp(onTrackGoals / totalGoals, 0.25, 1.0)',
    });

    let activeWeight = 0;
    let earnedScore = 0;
    for (const d of dimensions) {
      if (d.hasSufficientData && d.score !== null) {
        activeWeight += d.weight;
        earnedScore += d.score;
      }
    }

    const overallScore = activeWeight > 0 ? Math.round((earnedScore / activeWeight) * 100) : 0;
    const dataCoveragePercentage = activeWeight;
    const confidence =
      dataCoveragePercentage >= 80
        ? DataConfidence.HIGH
        : dataCoveragePercentage >= 45
          ? DataConfidence.MEDIUM
          : DataConfidence.LOW;

    return {
      isEstimate: true,
      disclaimer:
        'This Financial Health Score is an educational summary derived from your recorded Ledger, Debt, Liquidity, Investment, and Goal data. It is not a credit score or regulated financial advice.',
      currency: primaryCurrency,
      lookbackMonths,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      overallScore,
      maxPossibleScore: 100,
      dataCoveragePercentage,
      confidence,
      cashFlowHealth: {
        monthlyIncome: monthlyIncome.toFixed(2),
        monthlyExpenses: monthlyExpenses.toFixed(2),
        monthlySavings: monthlySavings.toFixed(2),
        savingsRatePercentage: capacity.historicalSavingsRate,
        incomeStabilityNote:
          monthlyIncome.greaterThan(0)
            ? `Based on ${lookbackMonths}-month trailing posted income averages.`
            : 'No posted income transactions found in analysis period.',
      },
      debtHealth: {
        totalLoanOutstanding: totalLoanOutstanding.toFixed(2),
        monthlyEmiCommitments: monthlyEmi.toFixed(2),
        creditCardOutstanding: creditCardOutstanding.toFixed(2),
        debtToIncomePercentage: dtiPct,
        monthlyInterestBurdenEstimate: monthlyInterestBurden.toFixed(2),
      },
      liquidityHealth: {
        liquidAssets: liquidAssets.toFixed(2),
        netLiquidPosition: netLiquidPosition.toFixed(2),
        monthlyEssentialExpenses: monthlyEssential.toFixed(2),
        emergencyFundCoverageMonths: emergencyMonths,
        nearTermCommitments: monthlyEmi.plus(monthlyRecurring).toFixed(2),
      },
      investmentHealth: {
        totalPortfolioValue: totalPortfolioValue.toFixed(2),
        uninvestedAccountCash: liquidAssets.toFixed(2),
        allocationByAssetClass: allocList,
        highestConcentrationClass: highestClass,
        highestConcentrationPercentage: highestPct,
        recentContributionMonths: invMonthsSet.size,
      },
      goalHealth: {
        activeGoals: goalsOverview.activeGoalCount,
        onTrackGoals: onTrack,
        atRiskGoals: atRisk,
        behindGoals: behind,
        requiredMonthlyContributions: goalsOverview.totalRequiredMonthlySavings,
        availableSavingsCapacity: capacity.estimatedMonthlySavingsCapacity,
      },
      dimensions,
    };
  }

  public static async generateWealthOpportunities(
    userId: string | mongoose.Types.ObjectId,
    rawInput: WealthOpportunitiesQueryInput = {},
    referenceDate?: Date
  ): Promise<WealthOpportunitiesReport> {
    const parsed = WealthOpportunitiesQuerySchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { lookbackMonths, asOfDate } = parsed.data;
    const report = await this.generateHealthReport(
      userId,
      { lookbackMonths, asOfDate },
      referenceDate
    );

    const periodLabel = `${report.periodStart.slice(0, 10)} to ${report.periodEnd.slice(0, 10)}`;
    const opportunitiesMap = new Map<string, WealthOpportunityItem>();

    const monthlyIncome = new Decimal(report.cashFlowHealth.monthlyIncome);
    const monthlyExpenses = new Decimal(report.cashFlowHealth.monthlyExpenses);
    const monthlyEmi = new Decimal(report.debtHealth.monthlyEmiCommitments);
    const ccDebt = new Decimal(report.debtHealth.creditCardOutstanding);
    const liquidAssets = new Decimal(report.liquidityHealth.liquidAssets);
    const monthlyEssential = new Decimal(report.liquidityHealth.monthlyEssentialExpenses);
    const savingsCapacity = new Decimal(report.goalHealth.availableSavingsCapacity);
    const requiredGoals = new Decimal(report.goalHealth.requiredMonthlyContributions);

    const [expensiveLoans, goalsOverview] = await Promise.all([
      Loan.find({
        userId,
        currency: report.currency,
        status: { $in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE] },
      })
        .select('name outstandingPrincipal annualInterestRate emiAmount')
        .lean(),
      GoalPlanningService.listGoalsWithProgress(userId, report.currency, false, new Date(report.periodEnd)),
    ]);

    // 1. High Expense Ratio
    if (monthlyIncome.greaterThan(0)) {
      const expenseRatio = monthlyExpenses.dividedBy(monthlyIncome).times(100);
      if (expenseRatio.gte(OPPORTUNITY_THRESHOLDS.HIGH_EXPENSE_RATIO_PCT)) {
        const targetExpense = monthlyIncome.times('0.70');
        const monthlyImpact = Decimal.max(0, monthlyExpenses.minus(targetExpense));
        opportunitiesMap.set('HIGH_EXPENSE_RATIO', {
          id: 'HIGH_EXPENSE_RATIO',
          title: 'Reduce Elevated Monthly Expense Ratio',
          description: `Your expenses consume ${expenseRatio.toFixed(1)}% of average monthly income, leaving limited room for goals and reserves.`,
          category: RecommendationCategory.CASH_FLOW,
          priority: RecommendationPriority.HIGH,
          supportingEvidence: `Average income ${monthlyIncome.toFixed(2)}/mo vs. average expenses ${monthlyExpenses.toFixed(2)}/mo.`,
          ruleOrCalculation: 'Triggered when (monthlyExpenses / monthlyIncome) >= 80%. Target benchmark: 70%.',
          estimatedMonthlyImpact: monthlyImpact.toFixed(2),
          estimatedAnnualImpact: monthlyImpact.times(12).toFixed(2),
          risksAndTradeoffs: 'Requires trimming discretionary categories without cutting essential obligations.',
          requiredAction: 'Review top expense categories in Budgets and cap non-essential spend.',
          confidence: DataConfidence.HIGH,
          reportingPeriod: periodLabel,
        });
      }
    }

    // 2. Expensive Debt / Credit Card Balance
    const highRateLoans = expensiveLoans.filter((l) =>
      MoneyUtil.toDecimal(l.annualInterestRate).gte(OPPORTUNITY_THRESHOLDS.EXPENSIVE_DEBT_APR_PCT)
    );
    if (ccDebt.greaterThan(0) || highRateLoans.length > 0) {
      let monthlyIntEst = new Decimal(0);
      const loanNames: string[] = [];
      for (const l of highRateLoans) {
        loanNames.push(`${l.name} (${MoneyUtil.toDecimal(l.annualInterestRate).toFixed(1)}%)`);
        monthlyIntEst = monthlyIntEst.plus(
          MoneyUtil.toDecimal(l.outstandingPrincipal)
            .times(MoneyUtil.toDecimal(l.annualInterestRate))
            .dividedBy(1200)
        );
      }
      if (ccDebt.greaterThan(0)) {
        // Conservative 24% APR illustrative estimate for revolving CC debt if carried
        monthlyIntEst = monthlyIntEst.plus(ccDebt.times('0.24').dividedBy(12));
      }
      const lowReserveWarning =
        report.liquidityHealth.emergencyFundCoverageMonths < 3
          ? ' Note: Your emergency reserve is currently under 3 months; preserve a minimum liquidity buffer before making large lump-sum prepayments.'
          : '';
      opportunitiesMap.set('EXPENSIVE_DEBT', {
        id: 'EXPENSIVE_DEBT',
        title: 'Prioritize High-Cost Debt Repayment',
        description: `Clearing ${ccDebt.greaterThan(0) ? 'credit card balances and ' : ''}high-interest loans reduces recurring interest drag.${lowReserveWarning}`,
        category: RecommendationCategory.DEBT,
        priority: RecommendationPriority.HIGH,
        supportingEvidence: `Credit card balance: ${ccDebt.toFixed(2)}; high-APR loans: ${loanNames.join(', ') || 'None'}. Emergency coverage: ${report.liquidityHealth.emergencyFundCoverageMonths}m.`,
        ruleOrCalculation: `Triggered when credit card balance > 0 or loan APR >= ${OPPORTUNITY_THRESHOLDS.EXPENSIVE_DEBT_APR_PCT}%.`,
        estimatedMonthlyImpact: monthlyIntEst.toFixed(2),
        estimatedAnnualImpact: monthlyIntEst.times(12).toFixed(2),
        risksAndTradeoffs: `Directing cash to debt prepayment reduces short-term liquid cash reserves.${lowReserveWarning}`,
        requiredAction: 'Test extra monthly principal or lump-sum payoff in the Debt Payoff Simulator.',
        confidence: DataConfidence.HIGH,
        reportingPeriod: periodLabel,
      });
    }

    // 3. Inadequate Emergency Reserves
    if (
      monthlyEssential.greaterThan(0) &&
      report.liquidityHealth.emergencyFundCoverageMonths <
      OPPORTUNITY_THRESHOLDS.TARGET_EMERGENCY_MONTHS
    ) {
      const targetEmergency = monthlyEssential.times(OPPORTUNITY_THRESHOLDS.TARGET_EMERGENCY_MONTHS);
      const gap = Decimal.max(0, targetEmergency.minus(liquidAssets));
      const monthlyStep = Decimal.min(
        gap.dividedBy(6),
        savingsCapacity.greaterThan(0) ? savingsCapacity.times('0.50') : gap.dividedBy(12)
      );
      opportunitiesMap.set('INADEQUATE_EMERGENCY_FUND', {
        id: 'INADEQUATE_EMERGENCY_FUND',
        title: 'Build 6-Month Emergency Cash Reserve',
        description: `Liquid reserves currently cover ${report.liquidityHealth.emergencyFundCoverageMonths} month(s) of essential expenses.`,
        category: RecommendationCategory.EMERGENCY_FUND,
        priority:
          report.liquidityHealth.emergencyFundCoverageMonths < 3
            ? RecommendationPriority.HIGH
            : RecommendationPriority.MEDIUM,
        supportingEvidence: `Liquid assets ${liquidAssets.toFixed(2)} vs. 6-month target ${targetEmergency.toFixed(2)} (${monthlyEssential.toFixed(2)}/mo).`,
        ruleOrCalculation: 'Triggered when liquidAssets / monthlyEssentialExpenses < 6 months.',
        estimatedMonthlyImpact: monthlyStep.toDecimalPlaces(2).toFixed(2),
        estimatedAnnualImpact: monthlyStep.times(12).toDecimalPlaces(2).toFixed(2),
        risksAndTradeoffs: 'Holding cash in liquid savings earns lower nominal returns than equities.',
        requiredAction: 'Create or fund an Emergency Reserve goal in liquid bank accounts.',
        confidence: DataConfidence.HIGH,
        reportingPeriod: periodLabel,
      });
    }

    // 4. Goal Contribution Shortfall
    if (report.goalHealth.atRiskGoals + report.goalHealth.behindGoals > 0) {
      const planned = MoneyUtil.toDecimal(goalsOverview.totalPlannedMonthlySavings);
      const shortfall = Decimal.max(0, requiredGoals.minus(planned));
      opportunitiesMap.set('GOAL_SHORTFALL', {
        id: 'GOAL_SHORTFALL',
        title: 'Bridge Monthly Goal Funding Gap',
        description: `${report.goalHealth.atRiskGoals + report.goalHealth.behindGoals} active goal(s) are currently behind or at risk based on planned monthly savings.`,
        category: RecommendationCategory.GOALS,
        priority: RecommendationPriority.MEDIUM,
        supportingEvidence: `Required monthly savings ${requiredGoals.toFixed(2)} vs. planned ${planned.toFixed(2)}.`,
        ruleOrCalculation: 'Triggered when active goals have AT_RISK or BEHIND health status.',
        estimatedMonthlyImpact: shortfall.toFixed(2),
        estimatedAnnualImpact: shortfall.times(12).toFixed(2),
        risksAndTradeoffs: 'Increasing goal allocations may require extending non-critical timelines or trimming expenses.',
        requiredAction: 'Adjust target dates or monthly contribution targets on affected goals.',
        confidence: DataConfidence.HIGH,
        reportingPeriod: periodLabel,
      });
    }

    // 5. Unused Monthly Savings Capacity
    const plannedGoals = MoneyUtil.toDecimal(goalsOverview.totalPlannedMonthlySavings);
    const unallocatedSurplus = savingsCapacity.minus(plannedGoals);
    if (unallocatedSurplus.gte(OPPORTUNITY_THRESHOLDS.UNUSED_SAVINGS_MIN_AMOUNT)) {
      opportunitiesMap.set('UNUSED_SAVINGS_CAPACITY', {
        id: 'UNUSED_SAVINGS_CAPACITY',
        title: 'Allocate Unassigned Monthly Savings Capacity',
        description: `You have approximately ${unallocatedSurplus.toFixed(2)}/month in unassigned cashflow capacity beyond planned goal contributions.`,
        category: RecommendationCategory.CASH_FLOW,
        priority: RecommendationPriority.LOW,
        supportingEvidence: `Estimated savings capacity ${savingsCapacity.toFixed(2)}/mo vs. planned goal savings ${plannedGoals.toFixed(2)}/mo.`,
        ruleOrCalculation: 'Triggered when (savingsCapacity - plannedGoalSavings) >= 5000.',
        estimatedMonthlyImpact: unallocatedSurplus.toFixed(2),
        estimatedAnnualImpact: unallocatedSurplus.times(12).toFixed(2),
        risksAndTradeoffs: 'Retaining a 15-20% buffer protects against irregular monthly expenses.',
        requiredAction: 'Allocate part of this surplus to emergency reserves, debt prepayment, or long-term goals.',
        confidence: DataConfidence.MEDIUM,
        reportingPeriod: periodLabel,
      });
    }

    // 6. Portfolio Concentration (Educational only, no return promises)
    if (
      new Decimal(report.investmentHealth.totalPortfolioValue).greaterThan(0) &&
      report.investmentHealth.highestConcentrationPercentage >=
      OPPORTUNITY_THRESHOLDS.HIGH_CONCENTRATION_PCT
    ) {
      opportunitiesMap.set('ASSET_CONCENTRATION', {
        id: 'ASSET_CONCENTRATION',
        title: 'Review Single Asset Class Concentration',
        description: `${report.investmentHealth.highestConcentrationClass} represents ${report.investmentHealth.highestConcentrationPercentage}% of your tracked investment portfolio (educational observation only).`,
        category: RecommendationCategory.INVESTMENTS,
        priority: RecommendationPriority.MEDIUM,
        supportingEvidence: `Tracked portfolio value: ${report.investmentHealth.totalPortfolioValue}.`,
        ruleOrCalculation: `Triggered when top asset class share >= ${OPPORTUNITY_THRESHOLDS.HIGH_CONCENTRATION_PCT}%.`,
        estimatedMonthlyImpact: '0.00',
        estimatedAnnualImpact: '0.00',
        risksAndTradeoffs: 'Rebalancing across asset classes may trigger taxes or exit loads and does not guarantee higher returns.',
        requiredAction: 'Review your asset allocation relative to your horizon and risk tolerance.',
        confidence: DataConfidence.MEDIUM,
        reportingPeriod: periodLabel,
      });
    }

    // 7. Conflicting Commitments
    const netCashBeforeGoalsAndEmi = monthlyIncome.minus(monthlyExpenses);
    if (
      monthlyIncome.greaterThan(0) &&
      monthlyEmi.plus(requiredGoals).greaterThan(netCashBeforeGoalsAndEmi)
    ) {
      const conflictGap = monthlyEmi.plus(requiredGoals).minus(netCashBeforeGoalsAndEmi);
      opportunitiesMap.set('CONFLICTING_COMMITMENTS', {
        id: 'CONFLICTING_COMMITMENTS',
        title: 'Resolve Over-Committed Debt & Goal Cashflow',
        description: 'Combined loan EMIs and required goal contributions exceed your current monthly net cashflow.',
        category: RecommendationCategory.COMMITMENTS,
        priority: RecommendationPriority.HIGH,
        supportingEvidence: `EMIs (${monthlyEmi.toFixed(2)}) + Goal Requirements (${requiredGoals.toFixed(2)}) exceed post-expense cashflow (${netCashBeforeGoalsAndEmi.toFixed(2)}).`,
        ruleOrCalculation: 'Triggered when (monthlyEMI + requiredGoalMonthly) > (monthlyIncome - monthlyExpenses).',
        estimatedMonthlyImpact: conflictGap.toFixed(2),
        estimatedAnnualImpact: conflictGap.times(12).toFixed(2),
        risksAndTradeoffs: 'Continuing over-commitment can deplete liquid savings.',
        requiredAction: 'Defer optional goal deadlines or refinance/prepay high-EMI obligations.',
        confidence: DataConfidence.HIGH,
        reportingPeriod: periodLabel,
      });
    }

    const priorityOrder: Record<RecommendationPriority, number> = {
      [RecommendationPriority.HIGH]: 0,
      [RecommendationPriority.MEDIUM]: 1,
      [RecommendationPriority.LOW]: 2,
    };

    const opportunities = Array.from(opportunitiesMap.values()).sort(
      (a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]
    );

    return {
      isEstimate: true,
      disclaimer:
        'Opportunities are rule-based observations from your historical records. Estimated impacts are illustrative and not guaranteed savings or investment returns.',
      currency: report.currency,
      lookbackMonths,
      generatedAt: new Date().toISOString(),
      opportunities,
    };
  }
}
