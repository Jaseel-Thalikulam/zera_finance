/**
 * WealthOS - Financial Planning Calculators & Simulators Service
 * Covers:
 * - Savings Capacity Calculator (historical vs. forecast separation, strict accounting rules)
 * - Read-only Loan & Debt Payoff Simulator (reuses LoanCalculator)
 * - Dedicated Retirement Planning Calculator (nominal & inflation-adjusted)
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  BudgetStatus,
  Currency,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
  LoanInstallmentStatus,
  LoanStatus,
  PrepaymentStrategy,
  RecurrenceFrequency,
  RecurringStatus,
  SubscriptionStatus,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import {
  DebtSimulationData,
  RetirementPlanData,
  RetirementProjectionYearPoint,
  SavingsCapacityData,
} from '@/types/goal';
import {
  Budget,
  InvestmentTransaction,
  Loan,
  LoanInstallment,
  RecurringTransaction,
  Subscription,
  Transaction,
  User,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { LoanService } from './loan-service';
import { LoanCalculator } from './loan-calculator';
import { GoalProjectionCalculator } from './goal-projection-calculator';
import { BadRequestError, NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  DebtSimulationInput,
  DebtSimulationSchema,
  RetirementPlanInput,
  RetirementPlanSchema,
  SavingsCapacityQueryInput,
  SavingsCapacityQuerySchema,
} from '@/lib/validators/goal.validator';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

function recurringToMonthlyFactor(freq: RecurrenceFrequency): Decimal {
  switch (freq) {
    case RecurrenceFrequency.DAILY:
      return new Decimal('30');
    case RecurrenceFrequency.WEEKLY:
      return new Decimal('52').dividedBy(12);
    case RecurrenceFrequency.BIWEEKLY:
      return new Decimal('26').dividedBy(12);
    case RecurrenceFrequency.QUARTERLY:
      return new Decimal('1').dividedBy(3);
    case RecurrenceFrequency.YEARLY:
      return new Decimal('1').dividedBy(12);
    case RecurrenceFrequency.MONTHLY:
    default:
      return new Decimal('1');
  }
}

export class FinancialPlanningService {
  /**
   * Computes realistic monthly savings capacity separating historical actuals
   * from forward recurring commitments, debt EMIs, and informational budgets.
   */
  public static async calculateSavingsCapacity(
    userId: string | mongoose.Types.ObjectId,
    rawInput: SavingsCapacityQueryInput = {}
  ): Promise<SavingsCapacityData> {
    const parsed = SavingsCapacityQuerySchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { lookbackMonths, asOfDate, currency: requestedCurrency } = parsed.data;
    const periodEnd = asOfDate ? new Date(asOfDate) : new Date();
    const periodStart = new Date(periodEnd);
    periodStart.setUTCMonth(periodStart.getUTCMonth() - lookbackMonths);

    const user = await User.findById(userId).select('currency').lean();
    const primaryCurrency = requestedCurrency || (user?.currency as Currency) || Currency.INR;

    const [
      historicalTxs,
      investmentTxs,
      liabilitySummary,
      recurringRules,
      activeSubscriptions,
      activeLoansWithRecurring,
      activeBudgets,
    ] = await Promise.all([
      Transaction.find({
        userId,
        currency: primaryCurrency,
        status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
        type: { $in: [TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.REFUND] },
        transactionDate: { $gte: periodStart, $lte: periodEnd },
      })
        .select('type amount')
        .lean(),
      InvestmentTransaction.find({
        userId,
        currency: primaryCurrency,
        status: InvestmentTransactionStatus.COMPLETED,
        transactionType: {
          $in: [InvestmentTransactionType.BUY, InvestmentTransactionType.CONTRIBUTION],
        },
        transactionDate: { $gte: periodStart, $lte: periodEnd },
      })
        .select('netAmount')
        .lean(),
      LoanService.getDashboardLiabilitySummary(userId, primaryCurrency, periodEnd),
      RecurringTransaction.find({
        userId,
        currency: primaryCurrency,
        status: RecurringStatus.ACTIVE,
        type: { $in: [TransactionType.INCOME, TransactionType.EXPENSE] },
      })
        .select('_id type amount frequency')
        .lean(),
      Subscription.find({
        userId,
        currency: primaryCurrency,
        status: SubscriptionStatus.ACTIVE,
      })
        .select('amount billingFrequency recurringTransactionId')
        .lean(),
      Loan.find({
        userId,
        currency: primaryCurrency,
        status: { $in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE] },
        recurringTransactionId: { $ne: null },
      })
        .select('recurringTransactionId')
        .lean(),
      Budget.find({
        userId,
        currency: primaryCurrency,
        status: BudgetStatus.ACTIVE,
        periodStart: { $lte: periodEnd },
        periodEnd: { $gte: periodEnd },
      })
        .select('overallLimit')
        .lean(),
    ]);

    let totalHistIncome = new Decimal(0);
    let totalHistExpenses = new Decimal(0);
    for (const tx of historicalTxs) {
      const amt = MoneyUtil.toDecimal(tx.amount);
      if (tx.type === TransactionType.INCOME) {
        totalHistIncome = totalHistIncome.plus(amt);
      } else if (tx.type === TransactionType.EXPENSE) {
        totalHistExpenses = totalHistExpenses.plus(amt);
      } else if (tx.type === TransactionType.REFUND) {
        totalHistExpenses = totalHistExpenses.minus(amt);
      }
    }
    if (totalHistExpenses.lessThan(0)) {
      totalHistExpenses = new Decimal(0);
    }

    let totalInvContrib = new Decimal(0);
    for (const itx of investmentTxs) {
      totalInvContrib = totalInvContrib.plus(MoneyUtil.toDecimal(itx.netAmount));
    }

    const monthsDivisor = new Decimal(lookbackMonths);
    const avgMonthlyIncome = totalHistIncome.dividedBy(monthsDivisor);
    const avgMonthlyExpenses = totalHistExpenses.dividedBy(monthsDivisor);
    const avgMonthlyInvestments = totalInvContrib.dividedBy(monthsDivisor);

    const monthlyDebtCommitments = MoneyUtil.toDecimal(
      liabilitySummary.monthlyEmiCommitments
    );

    // Exclude RecurringTransaction rules already linked 1-to-1 to active Subscriptions or Loan EMIs
    const linkedRecurringIds = new Set<string>();
    for (const sub of activeSubscriptions) {
      if (sub.recurringTransactionId) {
        linkedRecurringIds.add(sub.recurringTransactionId.toString());
      }
    }
    for (const loanRec of activeLoansWithRecurring) {
      if (loanRec.recurringTransactionId) {
        linkedRecurringIds.add(loanRec.recurringTransactionId.toString());
      }
    }

    let monthlyRecurringIncome = new Decimal(0);
    let monthlyRecurringExpenses = new Decimal(0);
    for (const rule of recurringRules) {
      if (linkedRecurringIds.has(rule._id.toString())) continue;
      const monthlyAmt = MoneyUtil.toDecimal(rule.amount).times(
        recurringToMonthlyFactor(rule.frequency)
      );
      if (rule.type === TransactionType.INCOME) {
        monthlyRecurringIncome = monthlyRecurringIncome.plus(monthlyAmt);
      } else if (rule.type === TransactionType.EXPENSE) {
        monthlyRecurringExpenses = monthlyRecurringExpenses.plus(monthlyAmt);
      }
    }

    let monthlySubscriptionCommitments = new Decimal(0);
    for (const sub of activeSubscriptions) {
      monthlySubscriptionCommitments = monthlySubscriptionCommitments.plus(
        MoneyUtil.toDecimal(sub.amount).times(recurringToMonthlyFactor(sub.billingFrequency))
      );
    }

    const monthlyRecurringCommitments = monthlyRecurringExpenses.plus(
      monthlySubscriptionCommitments
    );

    let monthlyBudgetAllocations = new Decimal(0);
    for (const b of activeBudgets) {
      monthlyBudgetAllocations = monthlyBudgetAllocations.plus(
        MoneyUtil.toDecimal(b.overallLimit)
      );
    }

    // Forecast cashflow uses the stronger income baseline if historical actuals exist,
    // and accounts for recurring commitments + loan EMIs separately from historical actuals.
    const effectiveIncomeBase = avgMonthlyIncome.greaterThan(0)
      ? avgMonthlyIncome
      : monthlyRecurringIncome;
    const effectiveExpenseBase = Decimal.max(avgMonthlyExpenses, monthlyRecurringCommitments);

    const estimatedMonthlySavingsCapacity = Decimal.max(
      0,
      effectiveIncomeBase.minus(effectiveExpenseBase).minus(monthlyDebtCommitments)
    );

    // Recommended maximum goal contribution reserves a 20% liquidity cushion and excludes
    // ongoing investment/SIP commitments so users do not over-allocate cashflow.
    const recommendedMaxGoalContribution = Decimal.max(
      0,
      estimatedMonthlySavingsCapacity.times('0.80').minus(avgMonthlyInvestments)
    );

    const historicalSurplus = avgMonthlyIncome.minus(avgMonthlyExpenses);
    const historicalSavingsRate = avgMonthlyIncome.greaterThan(0)
      ? historicalSurplus.dividedBy(avgMonthlyIncome).times(100).toDecimalPlaces(1).toNumber()
      : 0;

    const forecastSavingsRate = effectiveIncomeBase.greaterThan(0)
      ? estimatedMonthlySavingsCapacity
        .dividedBy(effectiveIncomeBase)
        .times(100)
        .toDecimalPlaces(1)
        .toNumber()
      : 0;

    return {
      isEstimate: true,
      disclaimer:
        'Estimated savings capacity is a planning guide derived from historical cashflow and active commitments, not guaranteed disposable income.',
      currency: primaryCurrency,
      lookbackMonths,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      averageMonthlyIncome: avgMonthlyIncome.toFixed(2),
      averageMonthlyExpenses: avgMonthlyExpenses.toFixed(2),
      averageMonthlyInvestmentContributions: avgMonthlyInvestments.toFixed(2),
      monthlyDebtCommitments: monthlyDebtCommitments.toFixed(2),
      monthlyRecurringIncome: monthlyRecurringIncome.toFixed(2),
      monthlyRecurringExpenses: monthlyRecurringExpenses.toFixed(2),
      monthlySubscriptionCommitments: monthlySubscriptionCommitments.toFixed(2),
      monthlyRecurringCommitments: monthlyRecurringCommitments.toFixed(2),
      monthlyBudgetAllocations: monthlyBudgetAllocations.toFixed(2),
      estimatedMonthlySavingsCapacity: estimatedMonthlySavingsCapacity.toFixed(2),
      recommendedMaxGoalContribution: recommendedMaxGoalContribution.toFixed(2),
      historicalSavingsRate,
      forecastSavingsRate,
      assumptions: [
        `Historical actuals averaged over ${lookbackMonths} month(s) (${periodStart.toISOString().slice(0, 10)} to ${periodEnd.toISOString().slice(0, 10)}).`,
        'Internal transfers, credit card bill payments, and investment purchases are excluded from expenses.',
        'Loan principal repayments are excluded from historical expenses; upcoming loan EMIs are deducted in monthly debt commitments.',
        'Active budgets are shown for reference only and are not treated as actual spending.',
        'Recommended maximum goal contribution applies a 20% safety buffer and subtracts average monthly investment contributions.',
      ],
    };
  }

  /**
   * Read-only loan & debt payoff simulation reusing LoanCalculator.
   * Never mutates Loan, LoanInstallment, LoanRepayment, or Transaction records.
   */
  public static async simulateDebtPayoff(
    userId: string | mongoose.Types.ObjectId,
    rawInput: DebtSimulationInput
  ): Promise<DebtSimulationData> {
    const parsed = DebtSimulationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const loan = await Loan.findOne({ _id: input.loanId, userId }).lean();
    if (!loan) {
      throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);
    }
    if (loan.status === LoanStatus.PAID_OFF || loan.status === LoanStatus.ARCHIVED) {
      throw new BadRequestError('Cannot simulate payoff on a paid-off or archived loan.');
    }

    const outstandingPrincipal = MoneyUtil.toDecimal(loan.outstandingPrincipal);
    if (outstandingPrincipal.lte(0)) {
      throw new BadRequestError('Loan has zero remaining principal.');
    }

    const oneTimePrepay = new Decimal(input.oneTimePrepayment);
    const extraMonthly = new Decimal(input.extraMonthlyPrincipal);

    if (oneTimePrepay.greaterThan(outstandingPrincipal)) {
      throw new BadRequestError(
        `One-time prepayment (${oneTimePrepay.toFixed(2)}) cannot exceed outstanding principal (${outstandingPrincipal.toFixed(2)}).`
      );
    }

    const remainingInstallments = await LoanInstallment.find({
      loanId: loan._id,
      userId,
      status: {
        $in: [
          LoanInstallmentStatus.PENDING,
          LoanInstallmentStatus.DUE,
          LoanInstallmentStatus.PARTIAL,
          LoanInstallmentStatus.OVERDUE,
        ],
      },
    })
      .sort({ installmentNumber: 1 })
      .lean();

    const remainingCount = Math.max(1, remainingInstallments.length || loan.tenureInstallments);
    const firstDueDate =
      remainingInstallments.length > 0
        ? new Date(remainingInstallments[0].dueDate)
        : new Date(loan.firstPaymentDate);
    const currentEmi = MoneyUtil.toDecimal(loan.emiAmount);
    const annualRate = MoneyUtil.toDecimal(loan.annualInterestRate);

    // 1. Baseline remaining schedule via LoanCalculator
    const originalSchedule = LoanCalculator.generateAmortizationSchedule({
      openingPrincipal: outstandingPrincipal,
      annualInterestRate: annualRate,
      tenureInstallments: remainingCount,
      method: loan.interestMethod,
      frequency: loan.paymentFrequency,
      firstDueDate,
      fixedEmiOverride: currentEmi,
    });

    const postPrepayPrincipal = Decimal.max(0, outstandingPrincipal.minus(oneTimePrepay));

    // 2. Simulated schedule
    let revisedEmi = currentEmi;
    let simulatedInterest = new Decimal(0);
    let simulatedMonths = 0;
    let revisedClosureDate = new Date();
    let totalMonthlyExtraPaid = new Decimal(0);

    if (postPrepayPrincipal.greaterThan(0)) {
      if (input.strategy === PrepaymentStrategy.REDUCE_EMI) {
        const recalculatedEmi = LoanCalculator.calculateEMI(
          postPrepayPrincipal,
          annualRate,
          remainingCount,
          loan.interestMethod,
          loan.paymentFrequency
        );
        revisedEmi = recalculatedEmi.plus(extraMonthly);
        const sim = LoanCalculator.generateAmortizationSchedule({
          openingPrincipal: postPrepayPrincipal,
          annualInterestRate: annualRate,
          tenureInstallments: remainingCount,
          method: loan.interestMethod,
          frequency: loan.paymentFrequency,
          firstDueDate,
          fixedEmiOverride: extraMonthly.greaterThan(0) ? revisedEmi : undefined,
        });
        simulatedInterest = sim.totalInterest;
        simulatedMonths = sim.rows.length;
        revisedClosureDate = sim.maturityDate;
      } else {
        // REDUCE_TENURE
        revisedEmi = currentEmi.plus(extraMonthly);
        const sim = LoanCalculator.generateAmortizationSchedule({
          openingPrincipal: postPrepayPrincipal,
          annualInterestRate: annualRate,
          tenureInstallments: remainingCount,
          method: loan.interestMethod,
          frequency: loan.paymentFrequency,
          firstDueDate,
          fixedEmiOverride: revisedEmi,
        });
        simulatedInterest = sim.totalInterest;
        simulatedMonths = sim.rows.length;
        revisedClosureDate = sim.maturityDate;
      }
      totalMonthlyExtraPaid = extraMonthly.times(simulatedMonths);
    }

    const interestSavings = Decimal.max(0, originalSchedule.totalInterest.minus(simulatedInterest));
    const monthsSaved = Math.max(0, originalSchedule.rows.length - simulatedMonths);
    const totalAdditionalContribution = oneTimePrepay.plus(totalMonthlyExtraPaid);

    return {
      isSimulation: true,
      readOnly: true,
      disclaimer:
        'This is a read-only debt payoff simulation using LoanCalculator. No loan schedules, balances, or transactions were modified.',
      loanId: loan._id.toString(),
      loanName: loan.name,
      currency: loan.currency,
      strategy: input.strategy,
      currentOutstandingPrincipal: outstandingPrincipal.toFixed(2),
      currentEmi: currentEmi.toFixed(2),
      originalClosureDate: originalSchedule.maturityDate.toISOString(),
      revisedClosureDate: revisedClosureDate.toISOString(),
      revisedEmi: revisedEmi.toFixed(2),
      originalRemainingInterest: originalSchedule.totalInterest.toFixed(2),
      simulatedRemainingInterest: simulatedInterest.toFixed(2),
      interestSavings: interestSavings.toFixed(2),
      monthsSaved,
      totalAdditionalContribution: totalAdditionalContribution.toFixed(2),
      extraMonthlyPrincipal: extraMonthly.toFixed(2),
      oneTimePrepayment: oneTimePrepay.toFixed(2),
      assumptions: [
        `Reuses LoanCalculator (${loan.interestMethod}, ${annualRate.toFixed(2)}% p.a., ${loan.paymentFrequency}).`,
        `Strategy: ${input.strategy}.`,
        'Assumes all simulated extra payments go directly toward reducing principal.',
      ],
    };
  }

  /**
   * Dedicated Retirement Planning Calculator (nominal & inflation-adjusted).
   */
  public static calculateRetirementPlan(rawInput: RetirementPlanInput): RetirementPlanData {
    const parsed = RetirementPlanSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const yearsUntilRetirement = input.retirementAge - input.currentAge;
    const retirementDurationYears = input.lifeExpectancy - input.retirementAge;
    const monthsUntilRetirement = yearsUntilRetirement * 12;

    const currentAssets = new Decimal(input.currentRetirementAssets);
    const currentMonthlyExp = new Decimal(input.currentMonthlyExpenses);
    const existingMonthlyContrib = new Decimal(input.existingMonthlyContribution);
    const infPct = new Decimal(input.expectedInflationRate);
    const preRetPct = new Decimal(input.preRetirementReturnRate);
    const postRetPct = new Decimal(input.postRetirementReturnRate);

    const infDecimal = infPct.dividedBy(100);
    const inflationFactorToRetire = new Decimal(1).plus(infDecimal).pow(yearsUntilRetirement);

    const inflationAdjustedMonthlyExpense = currentMonthlyExp
      .times(inflationFactorToRetire)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const inflationAdjustedAnnualExpense = inflationAdjustedMonthlyExpense
      .times(12)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    // Real annual return during retirement: (1 + r_post) / (1 + inf) - 1
    const postDecimal = postRetPct.dividedBy(100);
    const realReturnDuringRet = new Decimal(1)
      .plus(postDecimal)
      .dividedBy(new Decimal(1).plus(infDecimal))
      .minus(1);

    let requiredCorpusNominal: Decimal;
    if (realReturnDuringRet.abs().lessThan('0.00001')) {
      requiredCorpusNominal = inflationAdjustedAnnualExpense.times(retirementDurationYears);
    } else {
      // Present Value of inflation-indexed annuity-due for retirementDurationYears
      const onePlusReal = new Decimal(1).plus(realReturnDuringRet);
      const pvFactor = new Decimal(1)
        .minus(onePlusReal.pow(-retirementDurationYears))
        .dividedBy(realReturnDuringRet)
        .times(onePlusReal);
      requiredCorpusNominal = inflationAdjustedAnnualExpense.times(pvFactor);
    }
    requiredCorpusNominal = requiredCorpusNominal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const requiredCorpusReal = requiredCorpusNominal
      .dividedBy(inflationFactorToRetire)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    // Accumulation phase simulation (monthly compounding)
    const preMonthlyRate = preRetPct.dividedBy(1200);
    let balance = currentAssets;
    const yearlyTrajectory: RetirementProjectionYearPoint[] = [
      {
        age: input.currentAge,
        yearOffset: 0,
        phase: 'ACCUMULATION',
        nominalBalance: balance.toFixed(2),
        realBalance: balance.toFixed(2),
      },
    ];

    for (let yr = 1; yr <= yearsUntilRetirement; yr++) {
      for (let m = 1; m <= 12; m++) {
        balance = balance
          .times(new Decimal(1).plus(preMonthlyRate))
          .plus(existingMonthlyContrib);
      }
      const infAtYr = new Decimal(1).plus(infDecimal).pow(yr);
      yearlyTrajectory.push({
        age: input.currentAge + yr,
        yearOffset: yr,
        phase: 'ACCUMULATION',
        nominalBalance: balance.toDecimalPlaces(2).toFixed(2),
        realBalance: balance.dividedBy(infAtYr).toDecimalPlaces(2).toFixed(2),
      });
    }

    const projectedCorpusNominal = balance.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const projectedCorpusReal = projectedCorpusNominal
      .dividedBy(inflationFactorToRetire)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const shortfallOrSurplusNominal = projectedCorpusNominal.minus(requiredCorpusNominal);
    const shortfallOrSurplusReal = projectedCorpusReal.minus(requiredCorpusReal);
    const isOnTrack = shortfallOrSurplusNominal.gte(0);

    const requiredMonthlyContribution =
      GoalProjectionCalculator.calculateRequiredMonthlyContribution(
        currentAssets,
        requiredCorpusNominal,
        preRetPct,
        monthsUntilRetirement
      );

    // Retirement drawdown sustainability simulation
    let retBalance = projectedCorpusNominal;
    let annualWithdrawal = inflationAdjustedAnnualExpense;
    let estimatedSustainableYears = 0;
    let corpusDepletedAge: number | null = null;

    for (let ry = 1; ry <= retirementDurationYears; ry++) {
      const yearOffset = yearsUntilRetirement + ry;
      const age = input.retirementAge + ry;

      if (retBalance.greaterThan(0)) {
        // Withdraw at start of year, compound remainder at post-retirement return
        const afterWithdraw = retBalance.minus(annualWithdrawal);
        if (afterWithdraw.lte(0)) {
          retBalance = new Decimal(0);
          if (corpusDepletedAge === null) corpusDepletedAge = age;
        } else {
          retBalance = afterWithdraw.times(new Decimal(1).plus(postDecimal));
          estimatedSustainableYears += 1;
        }
      }

      const infAtYr = new Decimal(1).plus(infDecimal).pow(yearOffset);
      yearlyTrajectory.push({
        age,
        yearOffset,
        phase: 'RETIREMENT',
        nominalBalance: retBalance.toDecimalPlaces(2).toFixed(2),
        realBalance: retBalance.dividedBy(infAtYr).toDecimalPlaces(2).toFixed(2),
      });

      annualWithdrawal = annualWithdrawal.times(new Decimal(1).plus(infDecimal));
    }

    return {
      isEstimate: true,
      disclaimer:
        'Retirement projections are mathematical estimates based on user-supplied return, inflation, and longevity assumptions. Market returns are not guaranteed.',
      currency: input.currency,
      currentAge: input.currentAge,
      retirementAge: input.retirementAge,
      lifeExpectancy: input.lifeExpectancy,
      yearsUntilRetirement,
      retirementDurationYears,
      currentRetirementAssets: currentAssets.toFixed(2),
      currentMonthlyExpenses: currentMonthlyExp.toFixed(2),
      inflationAdjustedMonthlyExpense: inflationAdjustedMonthlyExpense.toFixed(2),
      inflationAdjustedAnnualExpense: inflationAdjustedAnnualExpense.toFixed(2),
      requiredCorpusNominal: requiredCorpusNominal.toFixed(2),
      requiredCorpusReal: requiredCorpusReal.toFixed(2),
      projectedCorpusNominal: projectedCorpusNominal.toFixed(2),
      projectedCorpusReal: projectedCorpusReal.toFixed(2),
      shortfallOrSurplusNominal: shortfallOrSurplusNominal.toFixed(2),
      shortfallOrSurplusReal: shortfallOrSurplusReal.toFixed(2),
      isOnTrack,
      requiredMonthlyContribution: requiredMonthlyContribution.toFixed(2),
      existingMonthlyContribution: existingMonthlyContrib.toFixed(2),
      estimatedSustainableYears,
      corpusDepletedAge,
      yearlyTrajectory,
      assumptions: [
        `Pre-retirement return: ${preRetPct.toFixed(2)}% p.a. compounded monthly over ${yearsUntilRetirement} year(s).`,
        `Post-retirement return: ${postRetPct.toFixed(2)}% p.a.; inflation: ${infPct.toFixed(2)}% p.a. over ${retirementDurationYears} year(s).`,
        'Required corpus models an inflation-indexed annuity-due covering expenses through expected lifespan.',
      ],
    };
  }
}
